import assert from "node:assert/strict";
import test from "node:test";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth, stateDigest } from "../game/headless-game";
import { createAiObservation, createPlannerObservation, type PlannerObservation } from "../game/ai-observation";
import { createActiveEpisode, decideActive } from "../game/active";
import { createPassiveEpisode, decidePassive } from "../game/passive";
import { createCaretakerEpisode, decideCaretaker } from "../game/caretaker";
import { getCurrentStarIds, getKnownDiscreteEntityViews, grantOneShotIntelReport, getIntelEntityView, withIntelViewAssembly, refreshIntelligence, useLaboratoryIntelRoots } from "../game/intelligence";

test("scoped views preserve full observations and compact observations preserve decisions", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 19, initialWorld: { starCount: 12, factionCount: 3 } }).exportCheckpoint();
  const core = createGameCore(checkpoint.game, createMemoryAuth(), { initialState: checkpoint.state, now: () => checkpoint.nowMs });
  for (const faction of core.context.state.factions) createAiObservation(core.context, faction.id);
  const before = stateDigest(core.context.state);
  for (const faction of core.context.state.factions) {
    const reference = createAiObservation(core.context, faction.id, { disableViewCache: true, fullMetadata: true });
    const cached = createAiObservation(core.context, faction.id, { fullMetadata: true });
    const compact = createAiObservation(core.context, faction.id);
    assert.deepEqual(cached, reference);
    assert.deepEqual(compact, createAiObservation(core.context, faction.id, { disableViewCache: true }));
    const episode = createActiveEpisode(reference, null, 0, 0);
    assert.deepEqual(decideActive(compact, structuredClone(episode), true), decideActive(reference, structuredClone(episode), true));
    assert.ok(Object.isFrozen(compact.planets.planets[0].planetState));
    assert.throws(() => { compact.planets.planets[0].planetState.population = 0; });
    assert.deepEqual(structuredClone(compact), compact, "no lazy view or borrowed value escapes assembly");
  }
  assert.equal(stateDigest(core.context.state), before);
  assert.throws(() => withIntelViewAssembly(core.context.state, () => { throw new Error("assembly failed"); }));
  const planet = core.context.state.planetStates.find((entry) => entry.ownerId === 0)!;
  const view = getIntelEntityView(core.context.state, 0, "planet", planet.id)!;
  const population = view.fields.population;
  assert.notEqual(population.status, "unknown");
  if (population.status !== "unknown") population.value = 0;
  const fresh = getIntelEntityView(core.context.state, 0, "planet", planet.id)!.fields.population;
  assert.notEqual(fresh.status !== "unknown" ? fresh.value : undefined, 0, "ordinary client views remain detached after a failed assembly");
});

test("every planning value comes from the human view, including stale contacts", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 23, initialWorld: { starCount: 45, factionCount: 4 } }).exportCheckpoint();
  const { context: ctx } = createGameCore(checkpoint.game, createMemoryAuth(), { initialState: checkpoint.state, now: () => checkpoint.nowMs });
  const scout = ctx.state.fleets[0];
  const home = scout.currentStarId;
  function choices(view: PlannerObservation) {
    const active = createActiveEpisode(view, null, 0, 0);
    const passive = createPassiveEpisode(view, null, 0, 0);
    const caretaker = createCaretakerEpisode(view, 1, 0, 0);
    return {
      orders: [decideActive(view, active, true), decidePassive(view, passive), decideCaretaker(view, caretaker)],
      active, passive, caretaker,
    };
  }
  for (const where of [home, ctx.state.factions[1].homeStarId, home]) {
    ctx.state.clock.year += 0.01;
    scout.currentStarId = where;
    refreshIntelligence(ctx.state);
    const before = stateDigest(ctx.state);
    for (const { id } of ctx.state.factions) {
      const view = createPlannerObservation(ctx, id);
      const full = createAiObservation(ctx, id);
      const { clock, factionEconomies, starOwnership, knownStarIds, hyperlanes, habitedPlanetSystemIds,
        technologies, armies, groundBattles, situations, intelligence, leaders, governments } = full.snapshot;
      assert.ok(leaders.every(l => l.factionId === id && l.status !== "dead"));
      assert.ok(governments.every(g => g.factionId === id));
      const { fleets, ships, shipDesigns, combatReports, starbases } = full.fleets;
      assert.deepEqual(view, {
        factionId: id, fleetUpkeepMultipliers: full.fleetUpkeepMultipliers, newShipUpkeepMultiplier: full.newShipUpkeepMultiplier,
        snapshot: { clock, factionEconomies, starOwnership, knownStarIds, hyperlanes, habitedPlanetSystemIds,
          technologies, armies, groundBattles, situations, leaders, governments, intelligence: { entities: intelligence.entities } },
        planets: { planets: full.planets.planets }, fleets: { fleets, ships, shipDesigns, combatReports, starbases },
        society: { species: full.society.species, rights: full.society.rights, legalOptions: full.society.legalOptions },
        market: { marketFee: full.market.marketFee, resources: full.market.resources.map(({ resourceId, buyPrice, sellPrice, ownedAmount, monthlyProduction, monthlyUpkeep, tradeBalance }) =>
          ({ resourceId, buyPrice, sellPrice, ownedAmount, monthlyProduction, monthlyUpkeep, tradeBalance })) },
        diplomacy: full.diplomacy,
      });
      assert.ok(Object.isFrozen(view.snapshot.factionEconomies[0].stockpiles));
      assert.deepEqual(choices(view), choices(full));
    }
    assert.equal(stateDigest(ctx.state), before);
  }
});

test("the laboratory can omit nested tooltips without changing any player-visible planning input", () => {
  const saved = createHeadlessGame({ worldSeed: 39, initialWorld: { starCount: 18, factionCount: 3 } }).exportCheckpoint();
  const full = createGameCore(saved.game, createMemoryAuth(), { initialState: structuredClone(saved.state) }).context;
  const lab = createGameCore(saved.game, createMemoryAuth(), { initialState: structuredClone(saved.state) }).context;
  refreshIntelligence(full.state, true);
  useLaboratoryIntelRoots(lab.state);
  assert.ok(JSON.stringify(lab.state.intelligenceByFaction).length < JSON.stringify(full.state.intelligenceByFaction).length);
  for (const star of [0, 1, 0]) {
    for (const ctx of [full, lab]) {
      ctx.state.fleets[0].currentStarId = ctx.state.factions[star].homeStarId;
      ctx.state.planetStates.find((p) => p.ownerId === 0)!.economy.production.food++;
      ctx.state.clock.year += 0.1;
      refreshIntelligence(ctx.state);
    }
    for (const { id } of lab.state.factions) {
      assert.deepEqual(createPlannerObservation(lab, id), createPlannerObservation(full, id));
    }
  }
});

test("an isolated destroyed fleet leaves its owner's roster without revealing the loss to a foreign observer", () => {
  const { state } = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 48, factionCount: 2 } }).exportCheckpoint();
  refreshIntelligence(state);
  const known = new Set([...getCurrentStarIds(state, 0), ...getCurrentStarIds(state, 1)]);
  const remote = state.stars.find((star) => !known.has(star.id))!;
  const fleet = state.fleets.find((f) => f.ownerId === 0)!;
  const ship = state.ships.find((s) => s.fleetId === fleet.id)!;
  fleet.currentStarId = remote.id;
  refreshIntelligence(state);
  const sees = (id: number, kind: "fleet" | "ship", key: string) =>
    getKnownDiscreteEntityViews(state, id, kind).some((entry) => entry.id === key);
  for (const [kind, key] of [["fleet", fleet.id], ["ship", ship.id]] as const) {
    assert.ok(sees(0, kind, key));
    assert.ok(grantOneShotIntelReport(state, 1, kind, key));
    assert.ok(sees(1, kind, key));
  }
  state.fleets = state.fleets.filter((f) => f.id !== fleet.id);
  state.ships = state.ships.filter((s) => s.fleetId !== fleet.id);
  refreshIntelligence(state);
  for (const [kind, key] of [["fleet", fleet.id], ["ship", ship.id]] as const) {
    assert.equal(sees(0, kind, key), false);
    assert.ok(sees(1, kind, key));
    assert.equal(getIntelEntityView(state, 1, kind, key)?.fields.existence.status, "stale");
  }
});
