import { test } from "node:test";
import assert from "node:assert/strict";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { advanceFleet, startPositionOrder, processContinuousFleetCombat } from "../game/fleet-combat";
import { createEmptyResourceCounts } from "../../src/data/Economy";

function setup() {
  const { state, game } = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 9, factionCount: 2 } }).exportCheckpoint();
  return createGameCore(game, createMemoryAuth(), { initialState: state }).context;
}

test("tactical movement cancels an active transit without discarding the tactical order", () => {
  const ctx = setup();
  const fleet = ctx.state.fleets[0];
  const target = { x: 34, y: 4.8, z: 31 };
  startPositionOrder(ctx, fleet, fleet.currentStarId, "move", target);
  assert.ok(fleet.movementPlan);
  assert.equal(fleet.phase, "movingSystem");
  fleet.currentTacticalOrder = { type: "move", targetPosition: { x: -40, y: 4.8, z: -13 } };
  processContinuousFleetCombat(ctx, 0.1, 0.1 / 24);
  assert.equal(fleet.phase, "idle");
  assert.equal(fleet.combatStatus, "maneuvering");
  assert.equal(fleet.currentTacticalOrder?.type, "move");
  assert.equal(fleet.movementPlan, null);
  assert.deepEqual(fleet.route, [fleet.currentStarId]);
  assert.equal(fleet.routeIndex, 0);
});

test("old interrupted saves settle in one update and refund at most one reservation", () => {
  const ctx = setup();
  const fleet = ctx.state.fleets[0];
  const economy = ctx.state.factionEconomies.find((e) => e.factionId === fleet.ownerId)!;
  const before = economy.stockpiles.minerals;
  fleet.phase = "movingSystem";
  fleet.movementPlan = null;
  fleet.pendingStarbaseBuildCost = { ...createEmptyResourceCounts(), minerals: 50 };
  fleet.orderType = "move";
  fleet.routeIndex = 5;
  advanceFleet(ctx, fleet, 10);
  assert.equal(fleet.phase, "idle");
  advanceFleet(ctx, fleet, 90 * 24000);
  assert.equal(economy.stockpiles.minerals, before + 50);
  assert.equal(fleet.pendingStarbaseBuildCost, null);
  assert.equal(fleet.routeIndex, 0);
  assert.equal(ctx.hasDirtyState, true);
});

test("a retreat to the current friendly base ends instead of retrying after repairs", () => {
  const ctx = setup();
  const fleet = ctx.state.fleets[0];
  const base = ctx.state.starbases.find((b) => b.ownerId === fleet.ownerId)!;
  fleet.currentStarId = base.starId;
  fleet.currentTacticalOrder = { type: "retreat" };
  fleet.retreatState = null;
  fleet.combatStatus = "retreating";
  let skipped = 0;
  processContinuousFleetCombat(ctx, 48, 2, { onIdleSkip: (hours) => skipped += hours });
  assert.equal(fleet.currentTacticalOrder, null);
  assert.equal(fleet.retreatState, null);
  assert.equal(fleet.combatStatus, "idle");
  assert.ok(skipped > 40);
});

test("low durability away from combat does not cancel a repair journey", () => {
  const ctx = setup();
  const fleet = ctx.state.fleets[0];
  for (const ship of ctx.state.ships.filter((s) => s.fleetId === fleet.id)) {
    ship.shield = 0;
    ship.armor = 0;
    ship.hull = 1;
  }
  fleet.combatSettings.retreatPreset = "preserveFleet";
  startPositionOrder(ctx, fleet, fleet.currentStarId, "move", { x: 41, y: 4.8, z: 12 });
  const plan = fleet.movementPlan;
  assert.ok(plan);
  processContinuousFleetCombat(ctx, 0.1, 0.1 / 24);
  assert.equal(fleet.movementPlan, plan);
  assert.equal(fleet.retreatState, null);
});
