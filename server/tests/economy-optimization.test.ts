import test from "node:test";
import assert from "node:assert/strict";
import { getPlanetSpeciesContext, getPlanetTechnologyModifiers, planetEconomyBatch } from "../game/state-queries";
import { SHORTAGE_SITUATION_ID, situationInstanceId } from "../../src/data/Situations";
import { MARKET_RESOURCE_KINDS } from "../../src/data/Market";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth, stateDigest } from "../game/headless-game";
import { GAME_HOURS_PER_DAY, GAME_HOURS_PER_MONTH, GAME_HOURS_PER_WEEK } from "../../src/game/GameTime";
import { processPopulationPeriods } from "../game/population";
import { calculateFactionMonthlyDelta, calculateFactionResourceFlow, calculatePlayerMarketQuote, isDormantPlanet, marketQuoteBatch, recalculatePlanetEconomies } from "../game/economy-market";
import { processEconomyHours, processShipRepairs, processShipShortageEffects } from "../game/economy-tick";

test("settlement, modifier expiry and empty worlds agree with a full economy recalculation", () => {
  const saved = createHeadlessGame({ worldSeed: 42, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const ctx = createGameCore(saved.game, createMemoryAuth(), { initialState: saved.state }).context;
  const empty = ctx.state.planetStates.find(isDormantPlanet)!;
  const home = ctx.state.planetStates.find((p) => p.ownerId === 0)!;
  const expected = structuredClone(ctx.state);
  recalculatePlanetEconomies(expected);
  ctx.recalculatePlanetEconomies();
  assert.equal(stateDigest(ctx.state), stateDigest(expected));
  assert.equal(ctx.state.planetStates.find((p) => p.id === empty.id), empty);

  empty.modifiers = [{ id: "expiry", source: "fixture", label: "Trial", target: "stability",
    operation: "add", value: 1, expiresAtYear: ctx.state.clock.year }];
  const refreshed = new Set<string>();
  ctx.queuePlanetDetailRefresh = (id) => { refreshed.add(id); };
  processEconomyHours(ctx, ctx.state.factionEconomies[0].lastProcessedHour!);
  assert.ok(refreshed.has(empty.id));
  const settled = ctx.state.planetStates.find((p) => p.id === empty.id)!;
  settled.ownerId = 0;
  settled.isHabited = true;
  settled.speciesPopulations = structuredClone(home.speciesPopulations);
  settled.population = home.population;
  const reference = structuredClone(ctx.state);
  recalculatePlanetEconomies(reference);
  ctx.recalculatePlanetEconomies();
  assert.equal(stateDigest(ctx.state), stateDigest(reference));
});

test("batched prices match isolated calculations across trade partners and new supply", () => {
  const state = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint().state;
  state.diplomacy.treaties.push({ id: "market", factionIds: [0, 1], articleIds: ["tradePrivilege"],
    proposedByFactionId: 0, acceptedByFactionId: 1, startedAtYear: 2100, minimumEndYear: 2105 });
  const first = marketQuoteBatch(state);
  for (const faction of [0, 1]) for (const resource of MARKET_RESOURCE_KINDS) {
    assert.deepEqual(first(resource, faction), calculatePlayerMarketQuote(resource, faction, state));
  }
  const old = first("food", 1).pricing.monthlyProduction;
  state.planetStates.find((p) => p.ownerId === 0)!.economy.production.food += 100;
  const fresh = marketQuoteBatch(state)("food", 1);
  assert.ok(Math.abs(fresh.pricing.monthlyProduction - old - 100) < 1e-6);
  assert.deepEqual(fresh, calculatePlayerMarketQuote("food", 1, state));
});

test("grouping adjacent weeks still applies all growth, capacity and migration changes", () => {
  const saved = createHeadlessGame({ worldSeed: 51, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const context = () => createGameCore(saved.game, createMemoryAuth(), { initialState: structuredClone(saved.state) }).context;
  const grouped = context();
  const daily = context();
  const start = saved.state.clock.year * 12 * GAME_HOURS_PER_MONTH;
  for (let day = 1; day <= 217; day++) {
    const hour = start + day * GAME_HOURS_PER_DAY;
    const week = Math.floor(hour / GAME_HOURS_PER_WEEK);
    const month = Math.floor(hour / GAME_HOURS_PER_MONTH);
    processPopulationPeriods(daily, week, month);
    if (day % 90 === 0 || day === 217) {
      processPopulationPeriods(grouped, week, month);
      assert.equal(stateDigest(grouped.state), stateDigest(daily.state));
    }
  }
});

test("repeated ship costs are local to an order and count each surviving hull once", () => {
  const state = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint().state;
  const ship = state.ships.find((s) => s.ownerId === 0 && s.shipKind === "corvette")!;
  const before = calculateFactionMonthlyDelta(state, 0);
  const original = calculateFactionResourceFlow(state, 0);
  const copy = { ...ship, id: "another" };
  state.ships.push(copy);
  const after = calculateFactionMonthlyDelta(state, 0);
  const doubled = calculateFactionResourceFlow(state, 0);
  assert.ok(after.energy < before.energy);
  assert.ok(Math.abs((before.energy - after.energy) - (doubled.consumption.energy - original.consumption.energy)) < 1e-8);
  copy.hull = 0;
  assert.deepEqual(calculateFactionMonthlyDelta(state, 0), before);
  assert.deepEqual(calculateFactionResourceFlow(state, 0), original);
});

test("shield limits refresh after relief and a full hull still receives shipyard subsystem repairs", () => {
  const saved = createHeadlessGame({ worldSeed: 42, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const ctx = createGameCore(saved.game, createMemoryAuth(), { initialState: saved.state }).context;
  const state = ctx.state;
  const ship = state.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  const fleet = state.fleets.find(f => f.id === ship.fleetId)!;
  const base = state.starbases.find(b => b.ownerId === 0 && b.starId === fleet.currentStarId)!;
  fleet.orbitTarget = { kind: "starbase", starId: base.starId, position: fleet.systemPosition, starbaseId: base.id };
  base.buildingSlots = ["shipyard"];
  ship.maxShield = ship.shield = 100;
  ship.hull = ship.maxHull;
  ship.armor = ship.maxArmor;
  ship.subsystemState = { engineDisabled: true, disabledWeaponKeys: ["0"], emergencyMobility: false };
  const twin = { ...structuredClone(ship), id: "twin" };
  state.ships.push(twin);
  fleet.shipIds.push(twin.id);
  processShipRepairs(ctx, 1);
  assert.equal(ship.subsystemState.engineDisabled, false);
  assert.deepEqual(twin.subsystemState?.disabledWeaponKeys, []);
  state.situations.push({
    id: situationInstanceId(SHORTAGE_SITUATION_ID, 0, "energy"), defId: SHORTAGE_SITUATION_ID,
    factionId: 0, subject: "energy", progress: 100, startedAtYear: state.clock.year, lastThreshold: 0,
  });
  processShipShortageEffects(ctx);
  assert.ok(ship.shield < 50);
  assert.equal(twin.shield, ship.shield);
  state.situations = [];
  processShipRepairs(ctx, 150);
  assert.ok(ship.shield > 80);
  assert.equal(twin.shield, ship.shield);
});

test("an economy pass respects local effects and reads national conditions anew after a change", () => {
  const state = createHeadlessGame({ worldSeed: 139, initialWorld: { starCount: 48, factionCount: 4 } }).exportCheckpoint().state;
  const home = state.planetStates.find(p => p.ownerId === 0 && p.isHabited)!;
  const other = state.planetStates.find(p => p.ownerId === 1 && p.isHabited)!;
  const colony = state.planetStates.find(isDormantPlanet)!;
  colony.ownerId = 0;
  colony.isHabited = true;
  const initial = planetEconomyBatch(state);
  assert.equal(initial(home).species?.foodShortageProgress, 0);
  state.situations.push({
    id: situationInstanceId(SHORTAGE_SITUATION_ID, 0, "food"), defId: SHORTAGE_SITUATION_ID,
    factionId: 0, subject: "food", progress: 50, startedAtYear: state.clock.year, lastThreshold: 0,
  });
  const changed = planetEconomyBatch(state);
  for (const planet of [home, other, colony, ...state.planetStates]) {
    const { modifiers, species } = changed(planet);
    assert.deepEqual(modifiers, getPlanetTechnologyModifiers(state, planet));
    assert.deepEqual(species, getPlanetSpeciesContext(state, planet));
  }
  assert.equal(changed(colony).species?.foodShortageProgress, 50);
  assert.equal(changed(other).species?.foodShortageProgress, 0);
  state.situations = [];
  assert.equal(planetEconomyBatch(state)(colony).species?.foodShortageProgress, 0);
});
