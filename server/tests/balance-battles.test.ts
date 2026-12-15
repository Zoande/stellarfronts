import assert from "node:assert/strict";
import test from "node:test";
import { battleContext, battleTemplate, runBattle, type BattleSetup } from "../balance/battles";
import { simulateHeadlessCombat } from "../game/combat-simulator";

const template = battleTemplate();
const raid: BattleSetup = { attack: "corvette", ships: 4, station: "outpost", guard: "defensePlatform", guards: 0, entry: 38 };

test("the trial seed changes combat even with checkpoint RNG, preserving IDs and other streams", () => {
  const ctx = battleContext(template, raid);
  const before = structuredClone(ctx.state.determinism!);
  assert.throws(() => simulateHeadlessCombat(ctx, { seed: 5, stepHours: 0 }));
  const { elapsedHours } = simulateHeadlessCombat(ctx, { seed: 5, maxHours: 0.05, stepHours: 12 });
  assert.equal(elapsedHours, 0.05);
  const after = ctx.state.determinism!;
  assert.equal(after.streams.leaders, before.streams.leaders);
  assert.equal(after.streams.events, before.streams.events);
  assert.ok(after.idCounter >= before.idCounter);
  const first = runBattle(template, raid, 123);
  assert.ok(first.hours > 12 && first.resolved > 0, "a bare station keeps fighting");
  assert.deepEqual(first, runBattle(template, raid, 123));
  assert.notEqual(first.stream, runBattle(template, raid, 234).stream);
});

test("station trials obey capacity and return the same results with full sensor refresh", () => {
  assert.throws(() => battleContext(template, { ...raid, guards: 3 }), /platform/);
  const defended = { ...raid, guards: 2, ships: 7 };
  assert.deepEqual(runBattle(template, defended, 81), runBattle(template, defended, 81, false));
});
