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
