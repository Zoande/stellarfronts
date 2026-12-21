import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASE_POPULATION_GROWTH_RATE_PER_WEEK,
  calculateFamineProjection,
  calculateFoodSupplyGrowthMultiplier,
  developedPopulationSupport,
  MAX_NATURAL_OVERFLOW,
  calculateMigrationAttractiveness,
  calculateMigrationIntakeCapacity,
  calculatePopulationCapacityMultiplier,
  calculatePopulationQuality,
  calculateWeeklyNaturalGrowthRate,
} from "../../src/data/Population";
import type { SpeciesState } from "../../src/data/Species";
import type { PopGroup } from "../../src/data/Economy";
import {
  createPlanetStateFromSeed,
  applyPopulationGrowth,
  applyPopulationDeltaToSpecies,
  applyPopulationGrowthFraction,
  calculatePlanetCapacity,
  createPlanetBuildingState,
  recalculatePlanetStateEconomy,
  sumSpeciesPopulation,
} from "../../src/data/Economy";
import { MIGRATION_PACT_ARTICLE_ID, createInitialDiplomacyState } from "../../src/data/Diplomacy";
import { createInitialGovernmentState } from "../../src/data/Government";
import { processMonthlyMigration } from "../game/population-migration";
import { processMonthlyFamine } from "../game/population-famine";
import type { RuntimeContext } from "../game/types";
import { SHORTAGE_EFFECTS } from "../../src/data/ShortageConsequences";

test("weekly natural growth has the neutral 0.025% base and can never be negative", () => {
  assert.equal(BASE_POPULATION_GROWTH_RATE_PER_WEEK, 0.00025);
  assert.equal(calculateWeeklyNaturalGrowthRate(1, 1, 1, 1), 0.00025);
  assert.equal(calculateWeeklyNaturalGrowthRate(-1, 1, 1, 1), 0);
  assert.equal(calculateWeeklyNaturalGrowthRate(1, 1, -2, 1), 0);
});

test("population pressure curve matches all authored anchors", () => {
  assert.equal(calculatePopulationCapacityMultiplier(0), 1.3);
  assert.equal(calculatePopulationCapacityMultiplier(0.5), 1.3);
  assert.equal(calculatePopulationCapacityMultiplier(0.75), 1);
  assert.equal(calculatePopulationCapacityMultiplier(0.9), 0.7);
  assert.ok(calculatePopulationCapacityMultiplier(0.99) > 0);
  assert.equal(calculatePopulationCapacityMultiplier(1), 0.25);
  assert.ok(calculatePopulationCapacityMultiplier(1.05) > calculatePopulationCapacityMultiplier(1.10));
  assert.ok(calculatePopulationCapacityMultiplier(1.10) > 0);
  for (const pressure of [1 + MAX_NATURAL_OVERFLOW, 1.5, 2, 3]) assert.equal(calculatePopulationCapacityMultiplier(pressure), 0);
});

test("food shortages taper births before famine and resupply restores growth without changing species totals", () => {
  assert.equal(calculateFoodSupplyGrowthMultiplier(), 1);
  assert.equal(calculateFoodSupplyGrowthMultiplier(-1), 1);
  assert.equal(calculateFoodSupplyGrowthMultiplier(17), 0.5);
  assert.equal(calculateFoodSupplyGrowthMultiplier(34), 0);
  assert.equal(calculateFoodSupplyGrowthMultiplier(100), 0);
  assert.equal(calculateFoodSupplyGrowthMultiplier(NaN), 1);
  const limits = { city: 12, generator: 6, mining: 6, agriculture: 6 };
  const planet = createPlanetStateFromSeed({ id: "nutrition", starId: 0, planetIndex: 0,
    isHabited: true, habitability: 80, builtDistricts: { city: 0, generator: 0, mining: 0, agriculture: 0 }, districtLimits: limits });
  // A specialist planet may import all its food: local deficit is not famine.
  planet.builtDistricts.agriculture = 0;
  planet.builtDistricts.mining += 2; // Hold total jobs constant to isolate the food supply effect.
  const fed = applyPopulationGrowth(planet, limits, 1, [], { species: [], foodShortageProgress: 0 });
  const hungry = applyPopulationGrowth(planet, limits, 1, [], { species: [], foodShortageProgress: 17 });
  const famine = applyPopulationGrowth(planet, limits, 1, [], { species: [], foodShortageProgress: 50 });
  assert.ok(planet.economy.net.food < 0);
  assert.ok(fed.population > planet.population);
  assert.ok(hungry.population > planet.population && hungry.population < fed.population);
  assert.equal(famine.population, planet.population);
  assert.equal(famine.economy.populationGrowth.factors.foodSupplyMultiplier, 0);
  const resupplied = applyPopulationGrowth(famine, limits, 1, [], { species: [], foodShortageProgress: 0 });
  assert.equal(resupplied.population, fed.population);
  for (const result of [fed, hungry, famine, resupplied]) assert.equal(sumSpeciesPopulation(result.speciesPopulations), result.population);
});

test("developed capacity allows a limited labor reserve and accounts for housing use", () => {
  const support = developedPopulationSupport(10e9, 12e9);
  assert.equal(support.housingLimit, 10.5e9);
  assert.equal(support.employmentLimit, 12.73e9);
  assert.ok(developedPopulationSupport(10e9, 12e9, 0.9).housingLimit > support.housingLimit);
});

test("quality of life equally weights housing, amenities, stability, and safety", () => {
  const perfect = calculatePopulationQuality({ housingRatio: 1, amenityRatio: 1, stability: 100, crime: 0 });
  const disastrous = calculatePopulationQuality({ housingRatio: 0, amenityRatio: 0, stability: 0, crime: 100 });
  const mixed = calculatePopulationQuality({ housingRatio: 1, amenityRatio: 0, stability: 100, crime: 100 });
  assert.ok(Math.abs(perfect.multiplier - 1.3) < 1e-12);
  assert.equal(disastrous.multiplier, 0.7);
  assert.equal(mixed.score, 0.5);
  assert.equal(mixed.multiplier, 1);
});

test("migration attractiveness and intake use the authored weights and capital table", () => {
  const result = calculateMigrationAttractiveness({
    happiness: 100,
    stability: 100,
    crime: 0,
    amenityRatio: 1,
    vacantProductiveJobs: 20_000_000,
    population: 100_000_000,
  });
  assert.equal(result.attractiveness, 100);
  assert.equal(calculateMigrationIntakeCapacity(1, 0), 5_000_000);
  assert.equal(calculateMigrationIntakeCapacity(3, 4), 30_000_000);
  assert.equal(calculateMigrationIntakeCapacity(5, 2), 85_000_000);
});

test("food shortage linear UI penalties remain separate from the nutrition growth curve", () => {
  const effects = SHORTAGE_EFFECTS.food ?? [];
  assert.deepEqual(
    effects.map((effect) => [effect.label, effect.full]),
    [
      ["Population happiness", -40],
      ["Planet stability", -22],
      ["All job output", -0.15],
      ["Fleet speed", -0.08],
      ["Fleet weapon damage", -0.08],
    ],
  );
  assert.equal(effects.some((effect) => effect.label.includes("growth")), false);
});

function group(
  speciesId: string,
  job: PopGroup["job"],
  jobClass: PopGroup["class"],
  population: number,
): PopGroup {
  return {
    speciesId,
    speciesName: speciesId,
    job,
    class: jobClass,
    habitability: 100,
    happiness: 50,
    population,
  };
}

test("famine gates at 34, scales by local deficit and crisis, and protects farmers and upper class", () => {
  const groups = [
    group("laborers", "miner", "lower", 100_000_000),
    group("farmers", "farmer", "lower", 100_000_000),
    group("specialists", "researcher", "middle", 100_000_000),
    group("rulers", "ruler", "upper", 100_000_000),
  ];
  const below = calculateFamineProjection({
    population: 400_000_000,
    groups,
    foodProduction: 0,
    foodUpkeep: 100,
    shortageProgress: 33,
  });
  const threshold = calculateFamineProjection({
    population: 400_000_000,
    groups,
    foodProduction: 0,
    foodUpkeep: 100,
    shortageProgress: 34,
  });
  const full = calculateFamineProjection({
    population: 400_000_000,
    groups,
    foodProduction: 0,
    foodUpkeep: 100,
    shortageProgress: 100,
  });
  assert.equal(below.active, false);
  assert.equal(threshold.active, true);
  assert.equal(threshold.netPerMonth, 0);
  assert.equal(full.classChanges.find((entry) => entry.class === "lower")?.deltaPerMonth, -202_000);
  assert.equal(full.classChanges.find((entry) => entry.class === "middle")?.deltaPerMonth, -50_000);
  assert.equal(full.classChanges.find((entry) => entry.class === "upper")?.deltaPerMonth, 0);
});

test("upper-class famine deaths begin only when lower and middle classes were already absent", () => {
  const projection = calculateFamineProjection({
    population: 100_000_000,
    groups: [group("rulers", "ruler", "upper", 100_000_000)],
    foodProduction: 0,
    foodUpkeep: 100,
    shortageProgress: 100,
  });
  assert.equal(projection.netPerMonth, -20_000);
});

function migrationContext(reverse = false): RuntimeContext {
  const limits = { city: 12, generator: 6, mining: 6, agriculture: 6 };
  const districts = { city: 0, generator: 0, mining: 0, agriculture: 0 };
  const sourceSeed = createPlanetStateFromSeed({
    id: "source",
    starId: 0,
    planetIndex: 0,
    ownerId: 0,
    isHabited: true,
    habitability: 80,
    builtDistricts: districts,
    districtLimits: limits,
  });
  const targetSeed = createPlanetStateFromSeed({
    id: "target",
    starId: 1,
    planetIndex: 0,
    ownerId: 0,
    isHabited: true,
    habitability: 80,
    builtDistricts: districts,
    districtLimits: limits,
  });
  const source = recalculatePlanetStateEconomy({
    ...sourceSeed,
    population: 30_000_000_000,
    speciesPopulations: [{ speciesId: "human", population: 30_000_000_000 }],
  }, limits);
  const target = recalculatePlanetStateEconomy({
    ...targetSeed,
    population: 1_000_000_000,
    speciesPopulations: [{ speciesId: "human", population: 1_000_000_000 }],
  }, limits);
  const planetStates = reverse ? [target, source] : [source, target];
  return {
    state: {
      planetStates,
      stars: [],
      species: [],
      speciesRights: [],
      governments: [createInitialGovernmentState(0)],
      diplomacy: createInitialDiplomacyState([0]),
      situations: [],
      adjacency: [[1], [0]],
    },
    queuePlanetDetailRefresh: () => undefined,
    hasDirtyState: false,
  } as unknown as RuntimeContext;
}

test("monthly migration conserves population, respects intake, records ledgers, and ignores array order", () => {
  const run = (reverse: boolean) => {
    const ctx = migrationContext(reverse);
    const before = ctx.state.planetStates.reduce((sum, planet) => sum + planet.population, 0);
    assert.equal(processMonthlyMigration(ctx, 25_201), true);
    const after = ctx.state.planetStates.reduce((sum, planet) => sum + planet.population, 0);
    const source = ctx.state.planetStates.find((planet) => planet.id === "source")!;
    const target = ctx.state.planetStates.find((planet) => planet.id === "target")!;
    assert.equal(after, before);
    assert.equal(sumSpeciesPopulation(source.speciesPopulations), source.population);
    assert.equal(sumSpeciesPopulation(target.speciesPopulations), target.population);
    assert.equal(target.populationMigration.inbound, source.populationMigration.outbound);
    assert.ok(target.populationMigration.inbound > 0);
    assert.ok(target.populationMigration.inbound <= target.economy.migration.monthlyIntakeCapacity);
    assert.equal(target.populationMigration.intakeCapacity, target.economy.migration.monthlyIntakeCapacity);
    assert.ok(source.population >= 1_000_000);
    assert.equal(target.populationMigration.monthIndex, 25_201);
    return target.populationMigration.inbound;
  };
  assert.equal(run(false), run(true));
});

test("migration protects staffed locked workers but leaves unlocked workers eligible", () => {
  const run = (locked: boolean): number => {
    const ctx = migrationContext();
    const sourceIndex = ctx.state.planetStates.findIndex((planet) => planet.id === "source");
    const targetIndex = ctx.state.planetStates.findIndex((planet) => planet.id === "target");
    const source = ctx.state.planetStates[sourceIndex];
    const target = ctx.state.planetStates[targetIndex];
    const population = 500_000_000;
    ctx.state.planetStates[sourceIndex] = {
      ...source,
      population,
      speciesPopulations: [{ speciesId: "human", population }],
      jobLocks: locked
        ? [{ job: "colonizer", allocations: [{ speciesId: "human", population }] }]
        : [],
      economy: {
        ...source.economy,
        jobCapacity: { ...source.economy.jobCapacity, colonizer: population },
        popGroups: [{
          speciesId: "human",
          speciesName: "Human",
          job: "colonizer",
          class: "lower",
          population,
          habitability: 80,
          happiness: 50,
        }],
        migration: {
          ...source.economy.migration,
          attractiveness: 0,
        },
      },
    };
    ctx.state.planetStates[targetIndex] = {
      ...target,
      economy: {
        ...target.economy,
        migration: {
          ...target.economy.migration,
          attractiveness: 100,
        },
      },
    };
    processMonthlyMigration(ctx, 25_202);
    return ctx.state.planetStates.find((planet) => planet.id === "source")!.populationMigration.outbound;
  };

  assert.ok(run(false) > 0);
  assert.equal(run(true), 0);
});

test("famine can reduce a locked species without erasing its lock target", () => {
  const ctx = migrationContext();
  const sourceIndex = ctx.state.planetStates.findIndex((planet) => planet.id === "source");
  const source = ctx.state.planetStates[sourceIndex];
  const lockedPopulation = 500_000_000;
  ctx.state.planetStates[sourceIndex] = {
    ...source,
    population: lockedPopulation,
    speciesPopulations: [{ speciesId: "human", population: lockedPopulation }],
    jobLocks: [{ job: "colonizer", allocations: [{ speciesId: "human", population: lockedPopulation }] }],
    economy: {
      ...source.economy,
      populationDecline: {
        active: true,
        cause: "famine",
        netPerMonth: -10_000_000,
        foodDeficitRatio: 1,
        shortageProgress: 100,
        crisisFactor: 1,
        speciesChanges: [{ speciesId: "human", deltaPerMonth: -10_000_000 }],
        classChanges: [{ class: "lower", deltaPerMonth: -10_000_000 }],
      },
    },
  };
  assert.equal(processMonthlyFamine(ctx), true);
  const reduced = ctx.state.planetStates.find((planet) => planet.id === "source")!;
  assert.equal(reduced.population, lockedPopulation - 10_000_000);
  assert.equal(reduced.jobLocks[0].allocations[0].population, lockedPopulation);
});

function foreignMigrationContext(withPact: boolean, atWar = false): RuntimeContext {
  const ctx = migrationContext();
  const targetIndex = ctx.state.planetStates.findIndex((planet) => planet.id === "target");
  ctx.state.planetStates[targetIndex] = { ...ctx.state.planetStates[targetIndex], ownerId: 1 };
  ctx.state.governments = [createInitialGovernmentState(0), createInitialGovernmentState(1)];
  ctx.state.speciesRights = [0, 1].map((factionId) => ({
    factionId,
    rightsBySpeciesId: {
      human: {
        livingStandard: "basic",
        citizenship: "fullCitizenship",
        migration: "free",
        workEligibility: "allJobs",
      },
    },
  }));
  ctx.state.diplomacy = createInitialDiplomacyState([0, 1]);
  ctx.state.diplomacy.borders.forEach((border) => {
    border.policy = "open";
  });
  if (withPact) {
    ctx.state.diplomacy.treaties.push({
      id: "migration-pact",
      factionIds: [0, 1],
      articleIds: [MIGRATION_PACT_ARTICLE_ID],
      proposedByFactionId: 0,
      acceptedByFactionId: 1,
      startedAtYear: 2100,
      minimumEndYear: 2110,
    });
  }
  if (atWar) {
    ctx.state.diplomacy.wars.push({
      id: "war",
      attackerFactionId: 0,
      defenderFactionId: 1,
      startedAtYear: 2101,
      endedAtYear: null,
      preWarOwnership: [],
    });
  }
  return ctx;
}

test("foreign migration requires an unsuspended pact; open borders alone are insufficient", () => {
  const openBordersOnly = foreignMigrationContext(false);
  processMonthlyMigration(openBordersOnly, 1);
  assert.equal(
    openBordersOnly.state.planetStates.find((planet) => planet.id === "target")!.populationMigration.inbound,
    0,
  );

  const pact = foreignMigrationContext(true);
  processMonthlyMigration(pact, 1);
  assert.ok(pact.state.planetStates.find((planet) => planet.id === "target")!.populationMigration.inbound > 0);

  const suspended = foreignMigrationContext(true, true);
  processMonthlyMigration(suspended, 1);
  assert.equal(
    suspended.state.planetStates.find((planet) => planet.id === "target")!.populationMigration.inbound,
    0,
  );
});

test("developed job levels raise a labor-limited planet's capacity while unbuilt slots do nothing", () => {
  const limits = { city: 16, generator: 6, mining: 6, agriculture: 8 };
  const planet = migrationContext().state.planetStates.find((p) => p.id === "target")!;
  planet.builtDistricts.city = 10;
  planet.buildings.agriculture[0] = createPlanetBuildingState("foodProcessingPlant", 1);
  const baseline = calculatePlanetCapacity(planet, limits);
  assert.equal(calculatePlanetCapacity(planet, { ...limits, agriculture: 20, city: 45 }), baseline);
  planet.buildings.agriculture[0] = createPlanetBuildingState("foodProcessingPlant", 3);
  const upgraded = calculatePlanetCapacity(planet, limits);
  assert.ok(upgraded > baseline);
  planet.buildings.agriculture[0] = createPlanetBuildingState("foodProcessingPlant", 3, false);
  assert.ok(calculatePlanetCapacity(planet, limits) < baseline);
  planet.builtDistricts.city = 1;
  const cramped = calculatePlanetCapacity(planet, limits);
  planet.buildings.agriculture[0] = createPlanetBuildingState("foodProcessingPlant", 3);
  assert.equal(calculatePlanetCapacity(planet, limits), cramped);
});

test("large growth steps respect the limit and lost infrastructure never removes residents", () => {
  const planet = migrationContext().state.planetStates.find((p) => p.id === "target")!;
  const grown = applyPopulationGrowthFraction(planet, undefined, 1_000_000);
  const capacity = grown.economy.populationGrowth.capacity;
  assert.equal(grown.population, capacity + Math.floor(capacity * MAX_NATURAL_OVERFLOW));
  assert.equal(sumSpeciesPopulation(grown.speciesPopulations), grown.population);
  assert.equal(grown.economy.populationGrowth.netPerWeek, 0);
  assert.equal(grown.economy.migration.monthlyIntakeCapacity, 0);
  grown.builtDistricts.city -= 1;
  const over = applyPopulationGrowth(grown, undefined, 200);
  assert.ok(over.population > over.economy.populationGrowth.capacity);
  assert.equal(over.population, grown.population);
  assert.equal(over.economy.populationGrowth.netPerWeek, 0);
  over.builtDistricts.city += 2;
  over.builtDistricts.generator++;
  assert.ok(applyPopulationGrowth(over).population > grown.population);
});

test("migration respects the remaining capacity of a nearly full destination", () => {
  const ctx = migrationContext();
  const target = ctx.state.planetStates.find((p) => p.id === "target")!;
  target.economy.populationGrowth.capacity = target.population + 173;
  processMonthlyMigration(ctx, 42);
  const moved = ctx.state.planetStates.find((p) => p.id === "target")!;
  assert.equal(moved.populationMigration.inbound, 173);
  assert.equal(moved.population, target.economy.populationGrowth.capacity);
});

test("ordinary births cross the support line, with low growth and no new intake above it", () => {
  const planet = migrationContext().state.planetStates.find((p) => p.id === "target")!;
  const capacity = planet.economy.populationGrowth.capacity;
  const population = capacity - 1;
  const start = recalculatePlanetStateEconomy({
    ...planet, population, speciesPopulations: [{ speciesId: "human", population }],
  });
  const result = applyPopulationGrowth(start, undefined, 60);
  assert.ok(result.population > capacity);
  assert.ok(result.population < 1.01 * capacity);
  assert.equal(result.economy.migration.monthlyIntakeCapacity, 0);
  assert.ok(result.economy.populationGrowth.netPerWeek > 0);
  assert.ok(result.economy.populationGrowth.netPerWeek < start.economy.populationGrowth.netPerWeek);
  assert.equal(sumSpeciesPopulation(result.speciesPopulations), result.population);
});

test("crowding encourages housed workers to move locally and under a pact, preserving migration law", () => {
  function run(pressure: number, border: "own" | "pact" | "closed" | "war" | "restricted") {
    const ctx = border === "own" ? migrationContext() : foreignMigrationContext(border !== "closed", border === "war");
    const [source, target] = ctx.state.planetStates;
    if (border === "restricted") ctx.state.speciesRights[1].rightsBySpeciesId.human.migration = "internalOnly";
    source.economy.populationGrowth.capacity = Math.floor(source.population / pressure);
    source.economy.popGroups = [{ ...source.economy.popGroups[0], population: source.population, job: "farmer", class: "lower" }];
    source.economy.migration.attractiveness = 70;
    target.economy.migration.attractiveness = 70;
    const before = source.population + target.population;
    processMonthlyMigration(ctx, 1);
    const [from, to] = ctx.state.planetStates;
    assert.equal(from.population + to.population, before);
    assert.equal(from.populationMigration.outbound, to.populationMigration.inbound);
    return to.populationMigration.inbound;
  }
  for (const border of ["own", "pact"] as const) {
    assert.equal(run(1, border), 0);
    assert.ok(run(1.06, border) > 0);
  }
  for (const border of ["closed", "war", "restricted"] as const) assert.equal(run(1.2, border), 0);
});

test("simultaneous outbound awards for several species cannot empty the last settlement", () => {
  const ctx = migrationContext();
  const [source] = ctx.state.planetStates;
  source.population = 1_000_100;
  source.speciesPopulations = ["human", "alien"].map((speciesId) => ({ speciesId, population: source.population / 2 }));
  source.economy.popGroups = source.speciesPopulations.map((group) => ({
    ...source.economy.popGroups[0], ...group, job: "unemployed", class: "lower",
  }));
  processMonthlyMigration(ctx, 1);
  assert.equal(ctx.state.planetStates[0].population, 1_000_000);
  assert.equal(ctx.state.planetStates[1].populationMigration.inbound, 100);
});

test("migration diagnostics count every person who actually moves, including pressure and borders", () => {
  for (const ctx of [migrationContext(), foreignMigrationContext(true)]) {
    const [source, target] = ctx.state.planetStates;
    source.economy.populationGrowth.capacity = source.population - 1;
    let moved = 0;
    processMonthlyMigration(ctx, 1, (from, to, people, crowded) => {
      assert.equal(from, source.ownerId);
      assert.equal(to, target.ownerId);
      assert.ok(crowded);
      moved += people;
    });
    assert.ok(moved > 0);
    assert.equal(moved, ctx.state.planetStates[1].populationMigration.inbound);
  }
});

test("growth traits divide births without changing the species of existing residents", () => {
  const species: SpeciesState[] = [
    { id: "rapid", name: "Rapid", archetypeId: "humanoid", traitIds: ["rapidBreeders"], originFactionId: 0 },
    { id: "slow", name: "Slow", archetypeId: "humanoid", traitIds: ["slowBreeders"], originFactionId: 1 },
  ];
  const initial = species.map((s) => ({ speciesId: s.id, population: 5e9 }));
  const births = applyPopulationDeltaToSpecies(initial, 200_000, { species });
  assert.equal(births[0].population, 5e9 + 110_000);
  assert.equal(births[1].population, 5e9 + 90_000);
  const mixed = [{ speciesId: "rapid", population: 1e6 }, { speciesId: "slow", population: 10e9 }];
  let current = mixed;
  for (let week = 0; week < 500; week++) {
    const next = applyPopulationDeltaToSpecies(current, 2_500_001, { species });
    assert.ok(next.every((entry, i) => entry.population >= current[i].population));
    current = next;
  }
  assert.equal(sumSpeciesPopulation(current), 10e9 + 1e6 + 500 * 2_500_001);
  assert.ok(current[0].population < 1_200_000);
  assert.ok(current[1].population > 11e9);
});

test("integer redistributions conserve totals across input ordering, small deltas, and population loss", () => {
  const groups = [9, 7, 7, 5, 2, 1].map((population, i) => ({ speciesId: String(i), population }));
  for (let delta = -35; delta <= 35; delta++) {
    const result = applyPopulationDeltaToSpecies(groups, delta);
    assert.deepEqual(result, applyPopulationDeltaToSpecies([...groups].reverse(), delta).reverse());
    assert.equal(sumSpeciesPopulation(result), Math.max(0, 31 + delta));
    for (const entry of result) assert.ok((entry.population - groups[Number(entry.speciesId)].population) * delta >= 0);
  }
});
