import { RESOURCE_KINDS, PLANET_DEFENSE_BUILDING_DEFINITIONS, type ResourceCounts } from "../../src/data/Economy";
import { OUTPOST_CONSTRUCTION_COST, STARBASE_BUILDING_DEFINITIONS, STARBASE_LEVEL_DEFINITIONS } from "../../src/data/Starbase";
import { calculateShipDesignStats } from "../../src/data/ShipDesigns";
import type { PlannerObservation } from "./ai-observation";
import { getAiCandidates } from "./ai-candidates";
import type { GameAction } from "./actions";
import type { ActiveEpisode } from "./types";
import { aiActionCost, aiResourceReserve, decidePassive } from "./passive";
import { developmentForecast, jobLockKey, workforceForecast } from "./active-economy";
import { hasPeaceExpansionGoal } from "./active-strategy";
import { exportAmount, marketCost, tradeBudget } from "./active-trade";

const FLOORS: ResourceCounts = { food: 300, minerals: 700, energy: 1000, goods: 300, alloys: 500, research: 0 };
const COMMODITIES = ["food", "minerals", "goods", "alloys"] as const;
const PROJECTS = new Set(["buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding", "buildPlanetDefenseBuilding", "buildStarbase", "buildStarbaseBuilding", "buildStarbaseShip", "buildPlanetShip"]);

/** Counterfactual affordability is advisory only. Real commands and actual
 * reserve checks still use the original detached observation and inventory. */
export function projectPlanningView(observation: PlannerObservation): PlannerObservation {
  return { ...observation, snapshot: { ...observation.snapshot, factionEconomies: observation.snapshot.factionEconomies.map((entry) => entry.factionId === observation.factionId
    ? { ...entry, stockpiles: Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, 1e12])) as ResourceCounts } : entry) } };
}

function projectUpkeep(observation: PlannerObservation, project: GameAction): Partial<ResourceCounts> {
  const change = developmentForecast(observation, project);
  if (change) return Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, -change[resource]]));
  if (project.type === "buildStarbaseShip" || project.type === "buildPlanetShip") {
    const design = observation.fleets.shipDesigns.find((entry) => entry.id === project.designId && entry.ownerId === observation.factionId);
    if (!design) return { energy: Infinity };
    const multiplier = Math.max(observation.newShipUpkeepMultiplier, ...Object.values(observation.fleetUpkeepMultipliers));
    const upkeep = calculateShipDesignStats(design).upkeep;
    return Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, upkeep[resource] * multiplier]));
  }
  if (project.type === "buildStarbase") return STARBASE_LEVEL_DEFINITIONS.outpost.upkeep;
  if (project.type === "buildStarbaseBuilding") return STARBASE_BUILDING_DEFINITIONS[project.buildingKind].upkeep;
  if (project.type === "buildPlanetDefenseBuilding") return PLANET_DEFENSE_BUILDING_DEFINITIONS[project.buildingKind].levels[1].upkeep;
  return {};
}

/** Relative to ordinary consumption and protected stocks, not resource units
 * alone. A large mineral stock still has value when it funds the next outpost. */
export function resourceAllocation(observation: PlannerObservation, retryYears?: Record<string, number>) {
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === observation.factionId)!;
  const expansion = hasPeaceExpansionGoal(observation, retryYears);
  const pending = aiResourceReserve(observation, undefined, true);
  return Object.fromEntries(RESOURCE_KINDS.filter((resource) => resource !== "research").map((resource) => {
    const consumption = observation.planets.planets.filter(({ planetState }) => planetState.ownerId === observation.factionId)
      .reduce((sum, { planetState }) => sum + planetState.economy.upkeep[resource], 0);
    const threshold = Math.max(FLOORS[resource] * 2, consumption * 6, pending[resource])
      + (expansion ? OUTPOST_CONSTRUCTION_COST[resource] : 0);
    return [resource, { threshold, stockToThreshold: economy.stockpiles[resource] / Math.max(1, threshold),
      surplus: Math.max(0, economy.stockpiles[resource] - threshold), net: economy.monthlyDelta[resource] }];
  }));
}

/** Release only AI-created staffing reservations. A healthy mineral surplus
 * can give way to research or less abundant production without a shortage.
 * Keeping profitable output is preferable to disabling it merely to flatten
 * stockpiles, so require a useful worker transfer and sustainable trade. */
export function activeAllocationAction(observation: PlannerObservation, episode: ActiveEpisode): GameAction | undefined {
  if (!episode.managedJobLocks?.length) return;
  const allocation = resourceAllocation(observation, episode.outpostRetryYearByStar);
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === observation.factionId)!;
  const atWar = observation.diplomacy.countries.some((country) => country.atWar);
  for (const { planetState } of observation.planets.planets.filter(({ planetState }) => planetState.ownerId === observation.factionId)) {
    for (const lock of planetState.jobLocks) {
      // Development ranks release of colony services with a full stability
      // forecast. Resource abundance alone cannot justify an early release.
      if (lock.job === "colonizer") continue;
      const action = { type: "setPlanetJobLock", planetId: planetState.id, job: lock.job, locked: false } as const;
      if (!episode.managedJobLocks?.includes(jobLockKey(action))) continue;
      const change = workforceForecast(observation, action);
      if (!change || atWar && change.alloys < -1) continue;
      const reduced = Object.entries(allocation).filter(([resource]) => change[resource as keyof ResourceCounts] < -1);
      if (!reduced.length || reduced.some(([resource, data]) => data.stockToThreshold < 2
        || economy.monthlyDelta[resource as keyof ResourceCounts] + change[resource as keyof ResourceCounts] < 5)) continue;
      const abundant = Math.min(...reduced.map(([, data]) => data.stockToThreshold));
      const useful = change.research > 1 || Object.entries(allocation).some(([resource, data]) =>
        change[resource as keyof ResourceCounts] > 1 && data.stockToThreshold * 2 < abundant);
      if (useful && tradeBudget(observation, Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, -change[resource]]))).sustainable) return action;
    }
  }
}

/** Find expansion and naval plans irrespective of available inventory.
 * Leave economic development to the forecast-based planner. */
export function infrastructureProject(observation: PlannerObservation, episode: ActiveEpisode) {
  const projected = projectPlanningView(observation);
  return decidePassive(projected, structuredClone(episode), true, getAiCandidates(projected, true), false)
    .find(({ action }) => PROJECTS.has(action.type))?.action;
}

/** Convert genuinely available surplus into the selected project. Reserve its
 * inputs, existing queues, six months of forecast deficits and peace expansion
 * funds before selling. A single real trade is issued per decision. */
export function fundActiveProject(observation: PlannerObservation, project: GameAction, retryYears?: Record<string, number>): GameAction | undefined {
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === observation.factionId)!;
  const extra = projectUpkeep(observation, project);
  if (!tradeBudget(observation, extra).sustainable) return;
  const cost = aiActionCost(observation, project), reserve = aiResourceReserve(observation, project, true);
  const expansion = project.type !== "buildStarbase" && hasPeaceExpansionGoal(observation, retryYears);
  const targets = Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, (cost[resource] ?? 0) + Math.max(reserve[resource], FLOORS[resource],
    -(economy.monthlyDelta[resource] - (extra[resource] ?? 0)) * 6) + (expansion ? OUTPOST_CONSTRUCTION_COST[resource] : 0)])) as ResourceCounts;
  const missing = COMMODITIES.filter((resource) => economy.stockpiles[resource] + 1e-6 < targets[resource]);
  if (!missing.length && economy.stockpiles.energy >= targets.energy) return;
  const purchaseCost = missing.reduce((sum, resource) => sum + marketCost(observation, resource, Math.ceil(targets[resource] - economy.stockpiles[resource])), 0);
  if (missing.length && economy.stockpiles.energy >= targets.energy + purchaseCost) {
    const resource = missing[0];
    return { type: "marketTrade", resourceId: resource, tradeType: "buy", amount: Math.ceil(targets[resource] - economy.stockpiles[resource]) };
  }
  const atWar = observation.diplomacy.countries.some((country) => country.atWar);
  const allocation = resourceAllocation(observation, retryYears);
  const sales = COMMODITIES.filter((resource) => economy.monthlyDelta[resource] > 0).map((resource) => {
    const threshold = Math.max(targets[resource], allocation[resource].threshold, FLOORS[resource] * (atWar && resource === "alloys" ? 4 : 2));
    const available = Math.min(1_000_000, Math.floor(economy.stockpiles[resource] - threshold));
    return { resource, available, profit: marketCost(observation, resource, available, "sell") };
  }).filter((sale) => sale.available > 100 && sale.profit > 0).sort((a, b) => b.profit - a.profit);
  const sale = sales[0];
  if (sale && Number.isFinite(purchaseCost)) {
    const needed = targets.energy + purchaseCost - economy.stockpiles.energy + Math.max(100, -economy.monthlyDelta.energy);
    const amount = exportAmount(observation, sale.resource, sale.available, needed);
    if (amount > 0) return { type: "marketTrade", resourceId: sale.resource, tradeType: "sell", amount };
  }
}
