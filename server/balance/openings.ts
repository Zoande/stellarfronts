import { getEffectiveSpeciesHabitability, RESOURCE_KINDS } from "../../src/data/Economy";
import { createHeadlessGame } from "../game/headless-game";
import { computeJumpDistances } from "../game/pure-helpers";
import { spread } from "./analysis";

/** Omniscient map audit. Never used to supply an observation to a controller. */
export function openingSeats(seed: number, starCount: number, factionCount: number) {
  const game = createHeadlessGame({ worldSeed: seed, simulationSeed: (seed ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount, factionCount }, epochMs: 1_700_000_000_000 });
  const state = game.diagnosticState();
  if (state.factions.length !== factionCount) throw new Error(`Seed ${seed} did not create ${factionCount} countries.`);
  return state.factions.map(({ id, homeStarId, foundingSpeciesId }) => {
    const home = state.planetStates.find((p) => p.ownerId === id && p.starId === homeStarId && p.isHabited)!;
    const economy = state.factionEconomies.find((row) => row.factionId === id)!;
    const species = state.species.find((s) => s.id === foundingSpeciesId)!;
    const distance = computeJumpDistances(state.adjacency, homeStarId, state.stars.length);
    const rivals = state.factions.filter((f) => f.id !== id).map((f) => distance.get(f.homeStarId) ?? Infinity);
    const nearby = state.planetStates.filter((p) => !p.isHabited && (distance.get(p.starId) ?? Infinity) <= 2
      && (p.starId === homeStarId || state.starOwnership[p.starId] < 0));
    const candidates = nearby.map((p) => getEffectiveSpeciesHabitability(p, species.id, { species: state.species }));
    const net = economy.monthlyDelta;
    const runway = Math.min(...RESOURCE_KINDS.filter((k) => net[k] < 0).map((k) => economy.stockpiles[k] / -net[k]));
    return {
      seed, id, actualStars: state.stars.length, homeStarId, home: home.id, planetType: state.stars[homeStarId].system.planets[home.planetIndex].type,
      features: home.features, traits: species.traitIds, districts: home.builtDistricts,
      population: home.population, capacity: home.economy.populationGrowth.capacity,
      employed: home.economy.employedPopulation, growth: home.economy.populationGrowth.netPerWeek,
      stability: home.economy.stability, net, stocks: economy.stockpiles,
      firstDepletionMonths: Number.isFinite(runway) ? runway : null,
      exits: state.adjacency[homeStarId].length, rivalJumps: Number.isFinite(Math.min(...rivals)) ? Math.min(...rivals) : null,
      reachableStars: distance.size,
      nearbySites: candidates.filter((h) => h >= 50).length, bestNearby: Math.max(0, ...candidates),
    };
  });
}
export type OpeningSeat = ReturnType<typeof openingSeats>[number];

export function openingStats(rows: OpeningSeat[]) {
  return {
    seats: rows.length, maps: new Set(rows.map((r) => r.seed)).size,
    flows: Object.fromEntries(RESOURCE_KINDS.map((k) => [k, {
      ...spread(rows.map((r) => r.net[k])), deficits: rows.filter((r) => r.net[k] < 0).length,
    }])),
    shortBeforeMorning: rows.filter((r) => r.firstDepletionMonths !== null && r.firstDepletionMonths < 45).length,
    overCapacity: rows.filter((r) => r.population > r.capacity).length,
    disconnected: rows.filter((r) => r.reachableStars !== r.actualStars).length,
    noReachableRival: rows.filter((r) => r.rivalJumps === null).length,
    closeRivals: rows.filter((r) => r.rivalJumps !== null && r.rivalJumps < 3).length,
    noNearbySites: rows.filter((r) => !r.nearbySites).length,
    localSites: spread(rows.map((r) => r.nearbySites)),
    support: spread(rows.map((r) => r.capacity)),
    weeklyBirths: spread(rows.map((r) => r.growth)),
  };
}
