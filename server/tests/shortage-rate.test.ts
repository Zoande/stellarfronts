import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { SHORTAGE_PROGRESS_RISE_PER_DAY } from "../game/constants";
import { calculateFactionResourceFlow } from "../game/economy-market";
import { computeShortageSeverity } from "../game/state-queries";
import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";

test("shortage severity follows unmet demand and stops when inventory covers the gap", () => {
  assert.equal(computeShortageSeverity(0, -3, 100), 0.03);
  assert.equal(computeShortageSeverity(0, -100, 100), 1);
  assert.equal(computeShortageSeverity(0, 0, 100), 0);
  assert.equal(computeShortageSeverity(1, -100, 100), 0);
});

test("the normal server tick passes a monthly deficit and monthly consumption in the same units", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 116, simulationSeed: (116 ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: 80, factionCount: 6 }, epochMs: 1_700_000_000_000 }).exportCheckpoint();
  checkpoint.state.factionEconomies.find((row) => row.factionId === 2)!.stockpiles.goods = 0;
  const game = createHeadlessGame({ checkpoint });
  game.step(100);
  const state = game.exportCheckpoint().state;
  const { consumption, production } = calculateFactionResourceFlow(state, 2);
  const deficit = (consumption.goods - production.goods) / consumption.goods;
  assert.ok(deficit > 0.01 && deficit < 0.2, "fixture should have a modest deficit");
  const progress = state.situations.find((s) => s.subject === "goods" && s.factionId === 2)!.progress;
  assert.ok(Math.abs(progress / SHORTAGE_PROGRESS_RISE_PER_DAY * REAL_MS_PER_GAME_DAY / 100 - deficit) < 1e-8);
});
