import assert from "node:assert/strict";
import test from "node:test";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { createFleet, createShipFromDesign } from "../game/fleet-factory";
import { resolveShipDesign } from "../game/ship-designs";
import {
  applyFleetSoftSeparation, buildContinuousCombatActors, fireFleetWeaponsAtTarget,
  getFleetAuthoritativeSystemPosition, startMoveOrder, startOrbitOrder, updateFleetCombatMovement,
} from "../game/fleet-combat";

function defense() {
  const saved = createHeadlessGame({
    worldSeed: 19, simulationSeed: 71, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  const core = createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state });
  const ctx = core.context;
  const s = ctx.state;
  const home = s.planetStates.find((p) => p.ownerId === 0 && p.isHabited)!;
  const ship = createShipFromDesign(ctx, 0, "fixed", resolveShipDesign(s.shipDesigns, 0, "defensePlatform"));
  const platform = createFleet(ctx, 0, home.starId, [ship.id], "fixed");
  platform.stationaryPlanetId = home.id;
  platform.speed = 0;
  startOrbitOrder(ctx, platform, home.id);
  s.ships.push(ship);
  s.fleets.push(platform);
  ctx.syncFleetMembership();
  return { core, ctx, s, home, platform };
}

test("planetary defenses start in orbit and reject navigation, retreat, and merging in either direction", () => {
  const { core, s, home, platform } = defense();
  assert.equal(platform.phase, "orbitingPlanet");
  assert.equal(platform.movementPlan, null);
  assert.equal(platform.orbitTargetPlanetId, home.id);
  const mobile = s.fleets.find((f) => f.ownerId === 0 && f !== platform)!;
  const actor = core.createAiActor(0);
  const fleetId = platform.id, targetStarId = home.starId;
  const initial = structuredClone([platform, mobile]);
  for (const command of [
    { type: "moveFleet", fleetId, targetStarId },
    { type: "orbitPlanet", fleetId, planetId: home.id },
    { type: "stopFleet", fleetId },
    { type: "attackSystem", fleetId, targetStarId },
    { type: "issueFleetTacticalOrder", fleetId, order: { type: "retreat" } },
    { type: "retreatFleetTo", fleetId, targetStarId },
    { type: "emergencyRetreatFleetTo", fleetId, targetStarId },
    { type: "mergeFleets", targetFleetId: fleetId, sourceFleetIds: [mobile.id] },
    { type: "mergeFleets", targetFleetId: mobile.id, sourceFleetIds: [fleetId] },
  ]) {
    const result = core.executeGameCommand(actor, command);
    assert.equal(result.ok, false, command.type);
    assert.match(result.message, /stationary|platforms|cannot accept orders|cannot currently merge/i, command.type);
    assert.deepEqual([platform, mobile], initial);
  }
});

test("planetary platforms track the planet and fire but cannot pursue or flee", () => {
  const { ctx, s, platform } = defense();
  s.diplomacy.wars.push({ id: "hostile-visitor", attackerFactionId: 1, defenderFactionId: 0,
    startedAtYear: s.clock.year, endedAtYear: null, preWarOwnership: [] });
  const ships = new Map(s.ships.map((ship) => [ship.id, ship]));
  const actors = buildContinuousCombatActors(ctx, ships);
  const actor = actors.find((a) => a.id === platform.id);
  const target = actors.find((a) => a.kind === "fleet" && a.ownerId === 1)!;
  assert.ok(actor?.kind === "fleet");
  target.starId = actor.starId;
  target.position = { ...actor.position, x: actor.position.x + actor.radius + target.radius + 100 };
  platform.currentTacticalOrder = { type: "retreat" };
  assert.equal(updateFleetCombatMovement(ctx, actor, target, 1, ships), false);
  assert.equal(platform.currentTacticalOrder, null);
  assert.equal(platform.retreatState, null);
  assert.equal(updateFleetCombatMovement(ctx, actor, target, 1, ships), false);
  target.position.x = actor.position.x + actor.radius + target.radius + 20;
  assert.equal(updateFleetCombatMovement(ctx, actor, target, 1, ships), false);
  assert.equal(platform.combatStatus, "firing");
  assert.ok(fireFleetWeaponsAtTarget(ctx, actor, target, ships).contactsChanged);
  assert.ok(s.combatProjectiles.length > 0);
  assert.notDeepEqual(getFleetAuthoritativeSystemPosition(ctx, platform, s.clock.year + 0.1), actor.position);
});

test("separation displaces free neighbors without accumulating drift on orbits and movement plans", () => {
  const { ctx, s, platform, home } = defense();
  const ships = new Map(s.ships.map((ship) => [ship.id, ship]));
  const mobile = s.fleets.find((f) => f.ownerId === 0 && f !== platform)!;
  s.fleets = [mobile, platform];
  buildContinuousCombatActors(ctx, ships);
  const start = getFleetAuthoritativeSystemPosition(ctx, platform);
  mobile.systemPosition = { ...start, x: start.x + 0.1 };
  const initial = structuredClone(platform);
  assert.ok(applyFleetSoftSeparation(ctx, ships));
  assert.ok(mobile.systemPosition.x > start.x + 0.1);
  assert.deepEqual(platform, initial);
  mobile.systemPosition = { ...start, x: start.x + 0.1 };
  startMoveOrder(ctx, mobile, home.starId, { ...start, x: start.x + 10 });
  assert.ok(mobile.movementPlan);
  const before = structuredClone(s.fleets);
  assert.equal(applyFleetSoftSeparation(ctx, ships), false);
  assert.deepEqual(s.fleets, before);
});
