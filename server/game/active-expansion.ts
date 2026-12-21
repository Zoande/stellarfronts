import { getEffectivePlanetDistrictLimits, type ResourceCounts } from "../../src/data/Economy";
import type { PlannerObservation } from "./ai-observation";
import type { GameAction } from "./actions";

type Settlement = Extract<GameAction, { type: "colonizePlanet" }>;

/** Ship procurement and the eventual order use the same shortlist. Recompute
 * it on arrival of information about ownership, supply, or a new candidate. */
export function settlementChoices(view: PlannerObservation) {
  const { factionId, snapshot, planets, diplomacy } = view;
  const economy = snapshot.factionEconomies.find((row) => row.factionId === factionId);
  if (!economy || diplomacy.countries.some((country) => country.atWar)) return [];
  const owners = new Map(snapshot.starOwnership);
  const own = planets.planets.filter(({ planetState: p }) => p.isHabited && p.ownerId === factionId);
  const young = own.filter(({ planetState: p }) => p.population < 1e9).length;
  const established = own.reduce((sum, { planetState: p }) => sum + Math.max(0, p.economy.employedPopulation - 1e9), 0);
  // One new administration at a time for a starting empire. Developed
  // colonies support further simultaneous settlement without a global cap.
  if (!own.length || young >= Math.max(1, Math.floor(1 + established / 20e9))) return [];
  if (own.some(({ planetState: p }) => p.economy.populationDecline.active)) return [];
  const first = own.length === 1;
  const overhead: Partial<ResourceCounts> = { food: 12, goods: 4, energy: 7, minerals: 4 };
  const reserves: Partial<ResourceCounts> = { food: 300, goods: 100, energy: 500, minerals: 800 };
  for (const r of ["energy", "food", "goods", "minerals"] as const) {
    const draw = Math.max(0, overhead[r]! - economy.monthlyDelta[r]);
    if (economy.stockpiles[r] < reserves[r]! + draw * (first ? 24 : 48)) return [];
  }
  return planets.planets.flatMap((entry) => {
    const p = entry.planetState;
    if (p.isHabited || !entry.colonizationEligibility?.eligible || owners.get(entry.starId) !== factionId) return [];
    const suitability = entry.colonizationEligibility.foundingSpeciesHabitability;
    if (suitability < (first ? 25 : 45)) return [];
    const limits = getEffectivePlanetDistrictLimits(entry.planet.objectDetails.districtLimits, p.features);
    const priorities = { agriculture: "food", mining: "minerals", generator: "energy" } as const;
    const support = (["agriculture", "mining", "generator"] as const).reduce((sum, district) =>
      sum + Math.min(7, limits[district]) * (economy.monthlyDelta[priorities[district]] < 10 ? 2 : 1), 0);
    const proximity = own.some((other) => other.starId === entry.starId) ? 5 : 0;
    return [{ id: p.id, score: suitability * 2 + support + Math.min(15, limits.city) + proximity }];
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

export function chooseSettlement(view: PlannerObservation, candidates: GameAction[], busy: ReadonlySet<string>) {
  for (const site of settlementChoices(view)) {
    const route = candidates.find((action): action is Settlement =>
      action.type === "colonizePlanet" && action.planetId === site.id && !busy.has(action.fleetId));
    if (route) return route;
  }
}

/** Value additional unexplored directions and short, connected borders.
 * Use only lanes and owners disclosed to this country. */
export function frontierScore(view: PlannerObservation, target: number) {
  const owners = new Map(view.snapshot.starOwnership);
  let score = 0;
  for (const [a, b] of view.snapshot.hyperlanes) {
    const neighbor = a === target ? b : b === target ? a : -1;
    if (neighbor < 0) continue;
    const owner = owners.get(neighbor) ?? -1;
    score += owner < 0 ? 2 : owner === view.factionId ? 1 : -0.5;
  }
  return score;
}
