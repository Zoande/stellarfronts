import assert from "node:assert/strict";
import test from "node:test";
import { createGameCore } from "../game-runtime";
import { BUILD_DURATION_MS } from "../game/constants";
import { advanceFleet, createStarbaseOrbitTarget, onlyInterpolatingFleets, phaseDuration, startMoveOrder } from "../game/fleet-combat";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { RANGE_BAND_SYSTEM_DISTANCE } from "../../src/game/CombatTypes";

test("finishing an outpost consumes no further movement steps in a stable orbit", () => {
  const saved = createHeadlessGame({
    worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  const { context: ctx } = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state });
  const { stars, starbases, fleets, ships } = ctx.state;
  const site = stars.find(s => !starbases.some(b => b.starId === s.id))!;
  const builder = fleets.find(f => ships.some(s => s.fleetId === f.id && s.shipKind === "constructionShip"))!;
  builder.orderType = "build";
  builder.currentStarId = builder.targetStarId = site.id;
  ctx.setFleetPhase(builder, "buildingStarbase");
  builder.phaseElapsedMs = BUILD_DURATION_MS - 1;

  // A restored save can have millions of milliseconds left after the
  // outpost finishes. Count extra movement steps through speed reads.
  const speed = builder.speed;
  let reads = 0;
  Object.defineProperty(builder, "speed", { get() { reads++; return speed; } });
  advanceFleet(ctx, builder, 128.5);
  assert.equal(builder.phase, "orbiting");
  assert.equal(builder.orbitTarget?.kind, "starbase");
  assert.equal(starbases.filter(b => b.starId === site.id).length, 1);
  assert.ok(reads < 10, `evaluated fleet speed ${reads} times`);
  assert.equal(builder.phaseElapsedMs, 0);
  assert.equal(builder.phaseProgress, 0);
  const orbit = structuredClone(builder);
  assert.equal(advanceFleet(ctx, builder, 48_000_000), false);
  assert.deepEqual(builder, orbit);
});

test("finishing an arrival at an existing starbase leaves its orbit unadvanced", () => {
  const saved = createHeadlessGame({
    worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  const { context: ctx } = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state });
  const port = ctx.state.starbases[0];
  const fleet = ctx.state.fleets.find(f => f.ownerId === port.ownerId)!;
  fleet.currentStarId = fleet.targetStarId = port.starId;
  fleet.orderType = "move";
  fleet.route = [ctx.state.stars.find(s => s.id !== port.starId)!.id, port.starId];
  fleet.routeIndex = 1;
  fleet.movementPlan = null;
  fleet.orbitTarget = createStarbaseOrbitTarget(port);
  ctx.setFleetPhase(fleet, "arrivingSystem");
  const remaining = phaseDuration(ctx, "arrivingSystem", fleet);
  assert.equal(advanceFleet(ctx, fleet, remaining + 53.75), true);
  assert.equal(fleet.phase, "orbiting");
  assert.equal(fleet.phaseProgress, 0);
  assert.equal(fleet.phaseElapsedMs, 0);
  assert.equal(fleet.orbitTarget.starbaseId, port.id);
});

test("only uninterrupted travel can coalesce a sensor refresh at the new clock time", () => {
  const saved = createHeadlessGame({
    worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  const run = (both: boolean) => {
    const { context: ctx } = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
    const { fleets, clock } = ctx.state;
    const fleet = fleets[0];
    assert.equal(onlyInterpolatingFleets(fleets, clock.year), false, "no later refresh without travel");
    startMoveOrder(ctx, fleet, fleet.currentStarId, { ...fleet.systemPosition, x: fleet.systemPosition.x + 30 });
    const plan = fleet.movementPlan!;
    const mid = (clock.year + plan.endsAtYear) / 2;
    assert.equal(onlyInterpolatingFleets(fleets, mid), true);
    assert.equal(onlyInterpolatingFleets(fleets, plan.endsAtYear), false);
    for (const other of [
      { ...fleets[1], orderType: "merge" as const },
      { ...fleets[1], phase: "missingInAction" as const },
      { ...fleets[1], phase: "buildingStarbase" as const },
      { ...fleet, phase: "jumpingHyperlane" as const },
      { ...fleet, currentStarId: fleet.currentStarId + 1 },
    ]) assert.equal(onlyInterpolatingFleets([fleet, other], mid), false);
    clock.year = mid;
    if (both) ctx.refreshDiscovery();
    advanceFleet(ctx, fleet, 100);
    ctx.refreshDiscovery();
    return ctx.state.intelligenceByFaction;
  };
  assert.deepEqual(run(false), run(true));
});

test("local merges retain pre-move sightings on approach, loss of contact and arrival", () => {
  const saved = createHeadlessGame({
    worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  function run(both: boolean) {
    const { context: ctx } = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
    const { fleets, clock } = ctx.state;
    const [source, target] = fleets.filter(f => f.ownerId === 0);
    const rival = fleets.find(f => f.ownerId !== 0)!;
    const location = (x: number) => ({ x: 10000 + x, y: source.systemPosition.y, z: 0 });
    for (const fleet of [source, target, rival]) {
      fleet.currentStarId = source.currentStarId;
      fleet.orbitTargetPlanetId = null;
      fleet.movementPlan = null;
      fleet.phase = "idle";
    }
    source.phase = "movingSystem";
    source.orderType = "merge";
    source.mergeTargetFleetId = target.id;
    source.systemPosition = location(0);
    target.systemPosition = location(70);
    const step = { ctx, scaledMs: 100 };
    const close = RANGE_BAND_SYSTEM_DISTANCE.pointBlank;
    const stable = () => onlyInterpolatingFleets(fleets, clock.year, step);
    rival.systemPosition = location(-close + 1e-6);
    assert.equal(stable(), false, "leaving visual range");
    rival.systemPosition = location(close + 1e-6);
    assert.equal(stable(), false, "gaining a visual contact");
    rival.systemPosition = location(120);
    assert.equal(onlyInterpolatingFleets(fleets, clock.year, { ctx, scaledMs: 1e12 }), false, "arrival");
    assert.equal(stable(), true);
    ctx.refreshDiscovery();
    clock.year += 0.00001;
    if (both) ctx.refreshDiscovery();
    advanceFleet(ctx, source, step.scaledMs);
    ctx.refreshDiscovery();
    return ctx.state.intelligenceByFaction;
  }
  assert.deepEqual(run(false), run(true));
});
