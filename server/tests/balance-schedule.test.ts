import test from "node:test";
import assert from "node:assert/strict";
import { decisionAt, decisionWindow, seatActivity, GAME_DAYS_PER_REAL_DAY, nextStep } from "../balance/schedule";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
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

test("the batch policy applies real order limits and cannot order between visits", () => {
  const orders: Array<{ factionId: number }> = [];
  const epochMs = 1_700_000_000_000;
  const game = createHeadlessGame({
    worldSeed: 11, simulationSeed: 31, initialWorld: { starCount: 8, factionCount: 2 },
    epochMs, stepMs: 30 * REAL_MS_PER_GAME_DAY, enableActiveAi: true, activeFactionIds: [0, 1],
    laboratory: { profile: "sweep", orderLimit: (id, now) => id === 1 && now === epochMs ? 1 : 0 },
    onAiAction: (record) => orders.push(record),
  });
  game.advanceRealTime(0);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].factionId, 1);
  game.step(30 * REAL_MS_PER_GAME_DAY);
  assert.equal(orders.length, 1);
  assert.equal(game.realNow(), epochMs + 30 * REAL_MS_PER_GAME_DAY);
  assert.equal(game.diagnosticState().activeEpisodes?.[0], undefined);
  assert.equal(game.diagnosticState().clock.year, 2100 + 1 / 12);
});

test("resuming a same-version synthetic batch preserves ordinary decisions and all gameplay fields", () => {
  for (const profile of ["monthly", "sweep"] as const) {
    const options = {
      worldSeed: 17, simulationSeed: 41, initialWorld: { starCount: 8, factionCount: 2 },
      stepMs: 30 * REAL_MS_PER_GAME_DAY, enableActiveAi: true, activeFactionIds: [0, 1],
      laboratory: { profile, orderLimit: () => 3 },
    };
    const game = createHeadlessGame(options);
    game.advanceRealTime(0);
    game.step();
    const checkpoint = game.exportCheckpoint();
    const continuation = createHeadlessGame({ ...options, checkpoint, laboratory: { ...options.laboratory, resume: true } });
    assert.equal(game.digest(), continuation.digest());
    game.step();
    continuation.step();
    assert.equal(game.digest(), continuation.digest());
  }
});

test("coarse war schedules separate the last tick of travel from the approach", () => {
  const state = createHeadlessGame({ initialWorld: { starCount: 6, factionCount: 2 } }).diagnosticState();
  const day = REAL_MS_PER_GAME_DAY, year = day * GAME_DAYS_PER_YEAR;
  const start = state.clock.year;
  const fleet = state.fleets[0];
  const arrival = 12 * day;
  const at = (ms: number) => start + ms / year;
  fleet.movementPlan = { segments: [{ endYear: at(arrival) }] } as typeof fleet.movementPlan;
  state.diplomacy.wars.push({ id: "w", startedAtYear: start, endedAtYear: null, preWarOwnership: [],
    attackerFactionId: fleet.ownerId, defenderFactionId: 1 - fleet.ownerId });
  for (const profile of ["monthly", "sweep"] as const) {
    state.clock.year = start;
    assert.deepEqual(nextStep(state, profile, 0, 60 * day, []), { ms: arrival - 100, reason: "approach" });
    state.clock.year = at(arrival - 100);
    assert.deepEqual(nextStep(state, profile, arrival - 100, 60 * day, []), { ms: 100, reason: "travel" });
    state.clock.year = at(arrival);
    assert.ok(nextStep(state, profile, arrival, 60 * day, []).ms > day);
  }
  state.clock.year = start;
  state.diplomacy.wars[0].endedAtYear = start;
  assert.deepEqual(nextStep(state, "monthly", 0, 60 * day, []), { ms: arrival, reason: "travel" });
});
