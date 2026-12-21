import { remainingGrowth } from "../../src/data/Population";
import {
  applyPopulationDeltaToSpecies, calculatePlanetEconomy, createPlanetBuildingState, getActiveModifiers,
  getPlanetBuildingKind, getPlanetBuildingLevel, isBuildingCompatible, isPlanetBuildingEnabled, RESOURCE_KINDS,
  type PlanetEconomySpeciesContext, type PlanetEconomySummary, type PlanetState, type ResourceCounts,
} from "../../src/data/Economy";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";

type PlanetEntry = PlannerObservation["planets"]["planets"][number];

/** Only copy fields the hypothetical orders can change. The input may be
 * deeply frozen, and can never be the engine's working copy of a colony. */
function copyPlanet(planet: PlanetState): PlanetState {
  return {
    ...planet,
    builtDistricts: { ...planet.builtDistricts },
    buildings: { city: [...planet.buildings.city], mining: [...planet.buildings.mining],
      generator: [...planet.buildings.generator], agriculture: [...planet.buildings.agriculture] },
    urbanSubDistricts: planet.urbanSubDistricts.map((sub) => ({ ...sub, buildings: [...sub.buildings] })),
    jobLocks: [...planet.jobLocks],
  };
}

function applyProject(planet: PlanetState, action: GameAction): boolean {
  if (!("planetId" in action) || action.planetId !== planet.id) return false;
  if (action.type === "buildDistrict") planet.builtDistricts[action.districtKind]++;
  else if (action.type === "setUrbanSubDistrict") {
    const sub = planet.urbanSubDistricts[action.subDistrictIndex];
    if (!sub) return false;
    sub.kind = action.subDistrictKind;
    sub.buildings = sub.buildings.map((slot) => {
      const kind = getPlanetBuildingKind(slot);
      return kind && isBuildingCompatible(kind, "urbanSubDistrict", sub.kind) ? slot : null;
    });
  } else if (action.type === "setPlanetJobLock") {
    planet.jobLocks = planet.jobLocks.filter((lock) => lock.job !== action.job);
    if (action.locked) {
      const allocations = new Map<string, number>();
      for (const group of planet.economy.popGroups) if (group.job === action.job && group.population > 0) {
        allocations.set(group.speciesId, (allocations.get(group.speciesId) ?? 0) + group.population);
      }
      if (!allocations.size) return false;
      planet.jobLocks.push({ job: action.job, allocations: [...allocations].sort(([a], [b]) => a.localeCompare(b))
        .map(([speciesId, population]) => ({ speciesId, population })) });
    }
  } else if (action.type === "buildPlanetBuilding" || action.type === "upgradePlanetBuilding" || action.type === "setPlanetBuildingEnabled") {
    const slots = action.area === "urbanSubDistrict" ? planet.urbanSubDistricts[action.subDistrictIndex ?? -1]?.buildings : planet.buildings[action.area];
    if (!slots || action.slotIndex < 0 || action.slotIndex >= slots.length) return false;
    const slot = slots[action.slotIndex], kind = action.type === "buildPlanetBuilding" ? action.buildingKind : getPlanetBuildingKind(slot);
    if (!kind || action.type === "buildPlanetBuilding" && slot) return false;
    const level = action.type === "buildPlanetBuilding" ? 1 : getPlanetBuildingLevel(slot) + Number(action.type === "upgradePlanetBuilding");
    const enabled = action.type === "setPlanetBuildingEnabled" ? action.enabled : !slot || isPlanetBuildingEnabled(slot);
    slots[action.slotIndex] = createPlanetBuildingState(kind, level, enabled);
  } else return false;
  return true;
}

function completeQueue(planet: PlanetState): void {
  for (const item of planet.constructionQueue) {
    if (item.kind === "district" && item.districtKind) planet.builtDistricts[item.districtKind]++;
    if ((item.kind === "building" || item.kind === "buildingUpgrade") && item.buildingKind && item.area && item.slotIndex !== undefined) {
      const slots = item.area === "urbanSubDistrict" ? planet.urbanSubDistricts[item.subDistrictIndex ?? -1]?.buildings : planet.buildings[item.area];
      if (!slots) continue;
      const slot = slots[item.slotIndex];
      slots[item.slotIndex] = createPlanetBuildingState(item.buildingKind, item.targetLevel ?? 1, !slot || isPlanetBuildingEnabled(slot));
    }
  }
}

export function productionChange(before: PlanetEconomySummary, after: PlanetEconomySummary): ResourceCounts {
  return Object.fromEntries(RESOURCE_KINDS.map((r) => [r, after.net[r] - before.net[r]])) as ResourceCounts;
}

/** Visible species, laws and planet modifiers materially affect jobs. Recompute
 * local modifiers (including a capital upgrade) once, leaving only current
 * external effects. Future shocks and migration are deliberately unknown. */
export function planetForecast(view: PlannerObservation, entry: PlanetEntry, months = 0, queued = false) {
  const planet = copyPlanet(entry.planetState);
  const local = new Set(getActiveModifiers(planet).map((m) => m.id));
  const external = planet.economy.activeModifiers.filter((m) => !local.has(m.id));
  const species: PlanetEconomySpeciesContext = { species: view.society.species, rightsBySpeciesId: view.society.rights?.rightsBySpeciesId };
  if (queued) completeQueue(planet);
  if (months > 0) {
    const growth = remainingGrowth(planet.economy.populationGrowth.capacity, planet.population, planet.economy.populationGrowth.netPerWeek * months * 30 / 7);
    planet.speciesPopulations = applyPopulationDeltaToSpecies(planet.speciesPopulations, growth, species);
    planet.population += growth;
  }
  const calculate = (p: PlanetState) => calculatePlanetEconomy(p, entry.planet.objectDetails.districtLimits, external, species);
  const before = calculate(planet);
  return { before, population: planet.population, after(...actions: GameAction[]) {
    const changed = copyPlanet(planet);
    for (const action of actions) if (!applyProject(changed, action)) return;
    return calculate(changed);
  } };
}

export function projectChange(view: PlannerObservation, first: GameAction, next?: GameAction) {
  if (!("planetId" in first)) return;
  const entry = view.planets.planets.find(({ planetState }) => planetState.id === first.planetId && planetState.ownerId === view.factionId);
  if (!entry) return;
  const model = planetForecast(view, entry);
  const result = next ? model.after(first, next) : model.after(first);
  return result && productionChange(model.before, result);
}
