import test from "node:test";
import assert from "node:assert/strict";
import { MARKET_RESOURCE_KINDS } from "../../src/data/Market";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth, stateDigest } from "../game/headless-game";
import { calculatePlayerMarketQuote, isDormantPlanet, marketQuoteBatch, recalculatePlanetEconomies } from "../game/economy-market";
import { processEconomyHours } from "../game/economy-tick";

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
