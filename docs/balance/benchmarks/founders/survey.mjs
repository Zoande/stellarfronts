// node --import tsx docs/balance/benchmarks/founders/survey.mjs
import { execFileSync } from "node:child_process";
import { createPlanetStateFromSeed, createPlanetBuildingState, createFrontierSettlementModifiers,
  calculatePlanetEconomy, CAPITAL_TIER_DEFINITIONS, JOB_DEFINITIONS } from "../../../../src/data/Economy.ts";
import { materialValue } from "../../../../server/balance/settlements.ts";

// Compare the first public construction options and the effect of reserving
// the original 499 million colonizers. No species or government bonuses.
const rows = [];
// In-process catalog experiments only. Hold 375 amenities per 500M fully
// staffed settlers constant while varying the share supplied by the prefab.
const trials = process.argv.includes("--shares") ? [0, 125, 187.5, 225, 250, 300] : [null];
for (const fixed of trials) {
if (fixed !== null) {
  JOB_DEFINITIONS.colonizer.amenities = (375 - fixed) / 500;
  CAPITAL_TIER_DEFINITIONS[1].modifiers = fixed ? [{ id: "survey", label: "Colony Headquarters",
    source: "building:planetaryCapital:1", target: "amenities", operation: "add", value: fixed }] : [];
}
for (const habitability of [45, 65, 80]) for (const frontier of [true, false]) {
  for (const population of [500e6, 750e6, 1e9, 1.5e9, 2e9]) {
    for (const districts of [[], ["city"], ["mining"], ["agriculture"], ["generator"], ["city", "mining"], ["city", "agriculture"]]) {
      for (const lock of [true, false]) {
        const districtLimits = { city: 10, mining: 4, agriculture: 4, generator: 4 };
        const builtDistricts = Object.fromEntries(Object.keys(districtLimits).map(d => [d, Number(districts.includes(d))]));
        const p = createPlanetStateFromSeed({ id: "survey", starId: 0, planetIndex: 0, isHabited: true,
          habitability, districtLimits, builtDistricts, starterInfrastructure: false, startingPopulation: population }, {
          isHabited: true, population, speciesPopulations: [{ speciesId: "founder", population }], builtDistricts,
          modifiers: frontier ? createFrontierSettlementModifiers(2100) : [],
          jobLocks: lock ? [{ job: "colonizer", allocations: [{ speciesId: "founder", population: 499e6 }] }] : [],
          buildings: { city: [createPlanetBuildingState("planetaryCapital", 1), null, null, null, null, null],
            agriculture: [null, null, null], mining: [null, null, null], generator: [null, null, null] },
        });
        const e = calculatePlanetEconomy(p, districtLimits);
        rows.push({ fixed, habitability, frontier, population, districts, lock, stability: e.stability, crime: e.crime,
          housing: e.housing, capacity: e.populationGrowth.capacity, growth: e.populationGrowth.netPerWeek,
          amenities: e.amenities, resources: e.net, monthlyValue: materialValue(e.net) });
      }
    }
  }
}
}
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
console.log(JSON.stringify({ source, rows }));
