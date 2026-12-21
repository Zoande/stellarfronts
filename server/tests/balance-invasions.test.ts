import assert from "node:assert/strict";
import test from "node:test";
import { invasionObserver, invasionTotals, type InvasionHistory } from "../balance/invasions";

test("invasion accounting separates reinforcements, captures and recaptures even across a checkpoint", () => {
  const history: InvasionHistory = {};
  const battle = { id: "first", planetId: "home", attackerFactionId: 2, defenderFactionId: 0,
    attackerArmyIds: ["a"], defenderArmyIds: ["b"], startedAtYear: 2101, lastProcessedDay: 0 };
  const entries: unknown[] = [];
  const landed = invasionObserver(history, () => 20, e => entries.push(e));
  landed(battle, "landing");
  battle.attackerArmyIds.push("c");
  landed(battle, "landing");
  assert.equal(invasionTotals([history]).active, 1);
  assert.equal(history.first.attackingUnits, 1);
  const resumed = structuredClone(history);
  let day = 25;
  const observe = invasionObserver(resumed, () => day, e => entries.push(e));
  observe(battle, "captured");
  day = 30;
  const relief = { ...battle, id: "second", attackerFactionId: 0, defenderFactionId: 2 };
  observe(relief, "landing");
  day++;
  observe(relief, "captured");
  assert.equal(resumed.first.start, 20);
  assert.equal(resumed.first.end, 25);
  assert.equal(history.first.outcome, undefined);
  assert.deepEqual(invasionTotals([resumed, { other: resumed.second }]), {
    started: 3, reinforcements: 1, captured: 3, recaptured: 1, distinct: 2, defended: 0, withdrawn: 0,
    peace: 0, cancelled: 0, active: 0,
  });
  assert.equal(entries.length, 5);
  assert.throws(() => observe(relief, "captured"), /Unmatched/);
  assert.throws(() => observe({ ...battle, id: "lost" }, "defended"), /Unmatched/);
});
