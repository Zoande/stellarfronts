import test from "node:test";
import assert from "node:assert/strict";
import { LEADER_POOL_DAYS, leaderPoolStartDay, nextLeaderPoolMinutes } from "../../src/data/Leaders";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { createGameCore } from "../game-runtime";
import { processLeaderDays } from "../game/leader-lifecycle";

const beginning = GAME_START_YEAR * GAME_DAYS_PER_YEAR;
const game = () => createHeadlessGame({ worldSeed: 11, simulationSeed: 29, initialWorld: { starCount: 12, factionCount: 2 } });

test("hiring, dismissal and reload cannot reroll the same candidates or replace a missing official", () => {
  const g = game(), actor = g.createAiActor(0);
  const own = g.diagnosticState().leaders.filter(l => l.factionId === 0);
  const official = own.find(l => l.status === "recruited" && l.class === "civilian")!;
  const candidate = own.find(l => l.status === "pool" && l.class === "civilian")!;
  assert.ok(g.act(actor, { type: "recruitLeader", leaderId: candidate.id }).ok);
  for (const leader of [candidate, official]) {
    assert.ok(g.act(actor, { type: "dismissLeader", leaderId: leader.id }).ok);
  }
  g.step(100);
  g.step(REAL_MS_PER_GAME_DAY);
  const reloaded = createHeadlessGame({ checkpoint: g.exportCheckpoint() });
  for (const h of [g, reloaded]) {
    const current = h.diagnosticState().leaders.filter(l => l.factionId === 0);
    assert.equal(current.filter(l => l.status === "pool").length, 5);
    assert.equal(current.filter(l => l.status === "recruited" && l.class === "civilian").length, 0);
    assert.equal(current.filter(l => l.id === candidate.id).length, 1);
    assert.equal(current.find(l => l.id === candidate.id)?.status, "dead");
  }
  const normalized = createHeadlessGame({ checkpoint: reloaded.exportCheckpoint() }).diagnosticState().leaders;
  assert.deepEqual(normalized, reloaded.diagnosticState().leaders);
});

test("leader cohorts change on the game clock, regardless of catch-up steps, without slowing XP", () => {
  assert.equal(LEADER_POOL_DAYS * REAL_MS_PER_GAME_DAY, 6 * 3_600_000);
  assert.equal(leaderPoolStartDay(beginning), beginning);
  assert.equal(nextLeaderPoolMinutes(GAME_START_YEAR), 360);
  assert.equal(nextLeaderPoolMinutes(GAME_START_YEAR + (LEADER_POOL_DAYS - 1) / GAME_DAYS_PER_YEAR), 1);
  function run(steps: number[]) {
    const { game: config, state } = game().exportCheckpoint();
    const { context: ctx } = createGameCore(config, createMemoryAuth(), { initialState: state });
    const official = state.leaders.find(l => l.status === "recruited" && l.class === "civilian")!;
    official.assignment = { kind: "government", targetId: "president" };
    const startXp = official.xp;
    const pool = () => state.leaders.filter(l => l.status === "pool");
    const initial = pool();
    for (const days of steps) {
      state.clock.year = GAME_START_YEAR + days / GAME_DAYS_PER_YEAR;
      processLeaderDays(ctx, beginning + days);
      if (days < LEADER_POOL_DAYS) assert.deepEqual(pool(), initial);
      else assert.ok(pool().every(l => !initial.some(before => before.id === l.id)));
      assert.equal(pool().length, 12);
      assert.ok(Math.abs(official.xp - (startXp + days * 0.16)) < 1e-8);
      assert.equal(processLeaderDays(ctx, beginning + days).leadersChanged, false);
    }
    return pool();
  }
  assert.deepEqual(run([1, LEADER_POOL_DAYS - 1, LEADER_POOL_DAYS, LEADER_POOL_DAYS + 7]), run([LEADER_POOL_DAYS + 7]));
});
