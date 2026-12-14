import test from "node:test";
import assert from "node:assert/strict";
import { decisionAt, decisionWindow, seatActivity, GAME_DAYS_PER_REAL_DAY, nextStep } from "../balance/schedule";
import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import { createHeadlessGame } from "../game/headless-game";

test("regular and competitive seats have bounded sessions, overnight gaps and reproducible contrasts", () => {
  assert.equal(GAME_DAYS_PER_REAL_DAY, 3600);
  for (const [activity, visits, turns] of [["three", 3, 9], ["regular", 4, 12], ["competitive", 8, 38]] as const) {
    const windows = Array.from({ length: 3600 }, (_, day) => decisionAt(activity, day * REAL_MS_PER_GAME_DAY)).filter(Boolean);
    assert.equal(windows.filter((entry) => entry?.visit).length, visits);
    assert.equal(windows.length, turns);
    assert.ok(windows.at(-1)!.day < 2400);
    assert.equal(decisionAt(activity, 100), undefined);
  }
  assert.equal(decisionWindow("absent", 3600 * 6).day, 3600 * 7);
  assert.equal(decisionWindow("absent", 3600 * 12).day, 3600 * 14);
  assert.deepEqual([0, 1, 2].map((n) => seatActivity("mixed", n, 2)), ["competitive", "three", "regular"]);
});

test("a fast schedule hits every requested window without drift after fractional steps", () => {
  const state = createHeadlessGame({ initialWorld: { starCount: 6, factionCount: 2 } }).diagnosticState();
  for (const profile of ["monthly", "sweep"] as const) {
    const end = 3600 * REAL_MS_PER_GAME_DAY;
    let now = 100;
    const visited = [0];
    while (now < end) {
      const { ms } = nextStep(state, profile, now, end, ["competitive", "three"]);
      assert.ok(ms > 0);
      now += ms;
      if (decisionAt("competitive", now) && now < end) visited.push(now);
    }
    assert.equal(now, end);
    assert.equal(visited.length, 38);
  }
});
