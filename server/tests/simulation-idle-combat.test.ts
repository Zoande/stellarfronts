import { FLEET_SOFT_SEPARATION_FACTOR } from "../game/constants";
import assert from "node:assert/strict";
import test from "node:test";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth, stateDigest } from "../game/headless-game";
import { buildContinuousCombatActors, fireFleetWeaponsAtTarget, fireStarbaseWeaponsAtTarget, processContinuousFleetCombat, applyFleetSoftSeparation } from "../game/fleet-combat";
import { GAME_HOURS_PER_YEAR } from "../../src/game/GameTime";
import { prepareScenario } from "../game/simulation-scenarios";
import { createFleet, createShipFromDesign } from "../game/fleet-factory";
import { resolveShipDesign } from "../game/ship-designs";

test("idle combat shortcut matches every authoritative field and RNG counter of full substeps", () => {
  const saved = createHeadlessGame({ worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  for (const cooldown of [0, 1, 25]) {
    const starting = structuredClone(saved.state);
    const ship = starting.ships[0];
    ship.weaponCooldowns = { test: cooldown };
    starting.clock.year += 24 / GAME_HOURS_PER_YEAR;
    const fast = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(starting) });
    const slow = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(starting) });
    let skippedHours = 0;
    const fastEffects = processContinuousFleetCombat(fast.context, 24, 1, { onIdleSkip: (hours) => skippedHours += hours });
    const slowEffects = processContinuousFleetCombat(slow.context, 24, 1, { disableIdleSkip: true });
    assert.deepEqual(fastEffects, slowEffects);
    assert.equal(stateDigest(fast.context.state), stateDigest(slow.context.state), `cooldown ${cooldown}`);
    if (cooldown < 24) assert.ok(skippedHours > 20, "the shortcut actually skips settled substeps");
  }
});

test("small tactical steps accumulate until a fleet reaches its ordered destination", () => {
  const saved = createHeadlessGame({ worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const { context: ctx } = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state });
  const fleet = ctx.state.fleets[0];
  ctx.state.fleets = [fleet];
  fleet.speed = 0.5;
  fleet.phase = "idle";
  fleet.systemPosition = { x: 100, y: 4.8, z: 0 };
  fleet.currentTacticalOrder = { type: "move", targetPosition: { x: 101, y: 4.8, z: 0 } };
  processContinuousFleetCombat(ctx, 0.1, 0.1 / 24);
  assert.ok(fleet.systemPosition.x > 100 && fleet.systemPosition.x < 100.05);
  assert.equal(fleet.currentTacticalOrder?.type, "move");
  ctx.state.clock.year += 12 / GAME_HOURS_PER_YEAR;
  processContinuousFleetCombat(ctx, 12, 0.5);
  assert.ok(Math.abs(fleet.systemPosition.x - 101) <= 0.05);
  assert.equal(fleet.currentTacticalOrder, null);
});

test("soft separation reports no movement when a tiny push rounds to unchanged positions", () => {
  const saved = createHeadlessGame({ worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const core = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state });
  processContinuousFleetCombat(core.context, 0.1, 0.1 / 24);
  const [left, right] = core.context.state.fleets.filter((fleet) => fleet.ownerId === 0);
  const minimum = (left.tacticalRadius + right.tacticalRadius) * 0.78;
  left.systemPosition = { x: 100, y: left.systemPosition.y, z: 0 };
  right.systemPosition = { x: 100 + minimum - Number.EPSILON * 100, y: right.systemPosition.y, z: 0 };
  const before = structuredClone([left.systemPosition, right.systemPosition]);
  assert.ok(right.systemPosition.x - left.systemPosition.x < minimum);
  const changed = applyFleetSoftSeparation(core.context, new Map(core.context.state.ships.map((ship) => [ship.id, ship])));
  assert.deepEqual([left.systemPosition, right.systemPosition], before);
  assert.equal(changed, false);
});

test("active combat keeps its ordinary substeps and identical authoritative outcomes", () => {
  const saved = prepareScenario("combat-repair", { worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } });
  const fast = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
  const slow = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
  fast.context.state.clock.year += 1 / GAME_HOURS_PER_YEAR;
  slow.context.state.clock.year += 1 / GAME_HOURS_PER_YEAR;
  let skippedHours = 0;
  const fastEffects = processContinuousFleetCombat(fast.context, 1, 1 / 24, { onIdleSkip: (hours) => skippedHours += hours });
  const slowEffects = processContinuousFleetCombat(slow.context, 1, 1 / 24, { disableIdleSkip: true });
  assert.deepEqual(fastEffects, slowEffects);
  assert.equal(stateDigest(fast.context.state), stateDigest(slow.context.state));
  assert.equal(skippedHours, 0);
});

test("a missing fleet is handled by travel and does not keep combat substeps alive", () => {
  const saved = createHeadlessGame({ worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const fast = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
  const slow = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
  for (const core of [fast, slow]) {
    const { state } = core.context;
    const fleet = state.fleets[0];
    fleet.phase = "missingInAction";
    fleet.retreatState = { mode: "lostInTransit", status: "mia", targetStarId: fleet.currentStarId,
      startedAtYear: state.clock.year, miaUntilYear: state.clock.year + 0.25 };
    state.clock.year += 24 / GAME_HOURS_PER_YEAR;
  }
  let skipped = 0;
  const fastEffects = processContinuousFleetCombat(fast.context, 24, 1, { onIdleSkip: (hours) => skipped += hours });
  const slowEffects = processContinuousFleetCombat(slow.context, 24, 1, { disableIdleSkip: true });
  assert.deepEqual(fastEffects, slowEffects);
  assert.equal(stateDigest(fast.context.state), stateDigest(slow.context.state));
  assert.ok(skipped > 20);
});

test("returning after years without contact grants exactly the same turn as a freshly ready fleet", () => {
  const saved = prepareScenario("combat-repair", { worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 } });
  const run = (age: number) => {
    const ctx = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) }).context;
    const now = ctx.state.clock.year;
    const ships = new Map(ctx.state.ships.map((ship) => [ship.id, ship]));
    const actors = buildContinuousCombatActors(ctx, ships);
    const fleet = actors.find((actor) => actor.ownerId === 0 && actor.kind === "fleet" && actor.maxWeaponRange > 0);
    const target = actors.find((actor) => actor.ownerId === 1 && actor.kind === "fleet" && actor.maxWeaponRange > 0);
    const base = actors.find((actor) => actor.ownerId === 0 && actor.kind === "starbase");
    assert.ok(fleet?.kind === "fleet" && base?.kind === "starbase" && target?.kind === "fleet");
    for (const actor of [fleet, base]) {
      target.position = { ...actor.position, x: actor.position.x + actor.radius + target.radius + 25 };
      const fire = () => actor.kind === "fleet" ? fireFleetWeaponsAtTarget(ctx, actor, target, ships)
        : fireStarbaseWeaponsAtTarget(ctx, actor, target, ships);
      // First call discovers the exact mount keys for this design.
      assert.ok(fire().contactsChanged);
      const systems = actor.kind === "fleet" ? actor.fleet.shipIds.map((id) => ships.get(id)!) : [actor.starbase];
      for (const unit of systems) for (const key of Object.keys(unit.weaponReadyAtYears ?? {})) {
        unit.weaponReadyAtYears![key] = now - age;
      }
      const before = ctx.state.combatProjectiles.length;
      assert.ok(fire().contactsChanged);
      assert.ok(ctx.state.combatProjectiles.length > before);
      assert.ok(ctx.state.combatProjectiles.every((p) => p.launchYear >= now));
      assert.ok(!fire().contactsChanged);
    }
    return stateDigest(ctx.state);
  };
  assert.equal(run(0), run(30));
});

test("equal-speed cruisers sharing an orbit separate and engage without drifting out of the system", () => {
  const saved = createHeadlessGame({ worldSeed: 11, simulationSeed: 43, initialWorld: {
    starCount: 12, factionCount: 2,
  } }).exportCheckpoint();
  for (const owners of [[0, 1], [1, 0]]) {
    const { context: ctx } = createGameCore(saved.game, createMemoryAuth(), { initialState: structuredClone(saved.state) });
    const s = ctx.state;
    s.fleets = [];
    s.ships = [];
    s.starbases = [];
    for (const owner of owners) {
      const design = resolveShipDesign(s.shipDesigns, owner, "cruiser");
      const id = "lead-" + owner;
      const ship = createShipFromDesign(ctx, owner, id, design);
      s.ships.push(ship);
      const fleet = createFleet(ctx, owner, 1, [ship.id], id);
      fleet.systemPosition = { x: 10.7, y: 4.8, z: -10.5 };
      fleet.orbitTarget = null;
      fleet.combatSettings.retreatPreset = "fightOn";
      s.fleets.push(fleet);
    }
    s.diplomacy.wars.push({ id: "disputed-orbit", attackerFactionId: 0, defenderFactionId: 1,
      startedAtYear: s.clock.year, endedAtYear: null, preWarOwnership: [] });
    ctx.refreshDiscovery();
    s.clock.year += 24 / GAME_HOURS_PER_YEAR;
    processContinuousFleetCombat(ctx, 24, 1);
    assert.ok(s.fleets.find((f) => f.ownerId === 0)!.systemPosition.x < 10.7);
    assert.ok(s.fleets.find((f) => f.ownerId === 1)!.systemPosition.x > 10.7);
    assert.ok(s.combatProjectiles.length || s.recentCombatContacts.length);
  }
});

test("two opposing neighbors cannot hold the combat loop open with zero net displacement", () => {
  const saved = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 12, factionCount: 3 } }).exportCheckpoint();
  const core = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: structuredClone(saved.state) });
  const ctx = core.context;
  ctx.state.fleets = ctx.state.fleets.slice(0, 3);
  const [left, middle, right] = ctx.state.fleets;
  left.stationaryStarbaseId = "left";
  right.stationaryStarbaseId = "right";
  for (const fleet of ctx.state.fleets) {
    fleet.currentStarId = left.currentStarId;
    fleet.orbitTargetPlanetId = null;
    fleet.tacticalRadius = 1;
    fleet.systemPosition = { x: 0, y: 4.8, z: 0 };
  }
  const ships = new Map(ctx.state.ships.map((ship) => [ship.id, ship]));
  const push = (2 * 0.78 - 1) * FLEET_SOFT_SEPARATION_FACTOR;
  left.systemPosition.x = -1;
  right.systemPosition.x = 1 + push;
  const before = middle.systemPosition;
  assert.equal(applyFleetSoftSeparation(ctx, ships), false);
  assert.notEqual(middle.systemPosition, before);
  assert.deepEqual(middle.systemPosition, before);
  // A tiny x residual used to oscillate indefinitely at this equilibrium.
  right.systemPosition.x += 1e-14;
  for (let i = 0; i < 10; ++i) {
    assert.equal(applyFleetSoftSeparation(ctx, ships), false);
    assert.deepEqual(middle.systemPosition, before);
  }
  right.systemPosition.x += 0.25;
  assert.equal(applyFleetSoftSeparation(ctx, ships), true);
  assert.ok(middle.systemPosition.x > 0);
});
