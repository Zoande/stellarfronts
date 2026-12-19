import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { battleRecord, readBattleJournal, trialParameters } from "../balance/battle-journal";
import { battleContext, battleTemplate, battleDesign, hullValue, runBattle, type BattleSetup } from "../balance/battles";
import { simulateHeadlessCombat } from "../game/combat-simulator";
import { buildContinuousCombatActors, effectiveActorDistance } from "../game/fleet-combat";

const template = battleTemplate();
const raid: BattleSetup = { attack: "corvette", ships: 4, station: "outpost", guard: "defensePlatform", guards: 0, entry: 38 };

test("a pair of fixed platforms is cheaper than an early four-ship garrison for each loadout", () => {
  for (const model of ["stock", "Patrol", "Guard"] as const) {
    const fixed = hullValue("defensePlatform", model);
    const escort = hullValue("corvette", model);
    const ratio = 2 * fixed.value / (4 * escort.value);
    assert.ok(ratio > 0.85 && ratio < 0.95, model);
    assert.ok(fixed.value < hullValue("destroyer", model).value);
    assert.ok(fixed.crewDemand <= escort.crewDemand);
    assert.ok(fixed.buildDays >= 2 * escort.buildDays);
  }
});

test("a battle journal resumes at the next composition only for identical settings, trials and source", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sf-battles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const meta = { source: "previous+source:abc", samples: 1, start: 0, runtime: process.version, suite: "duels" };
  writeFileSync(join(dir, "settings.json"), JSON.stringify(meta));
  const { entry, seed } = trialParameters(0);
  const setup = { attack: "corvette", ships: 1, guard: "corvette", guards: 1, wings: false, station: undefined } as const;
  const setups = [setup, { ...setup, ships: 2 }];
  const result = battleRecord(setup, 100, 100, [{ entry, ...runBattle(template, { ...setup, entry }, seed) }]);
  const save = () => writeFileSync(join(dir, "trials.json.gz"), gzipSync(JSON.stringify([result])));
  assert.deepEqual(readBattleJournal(dir, meta, setups), []);
  save();
  const anotherCommit = { ...meta, source: "new+source:abc" };
  assert.deepEqual(readBattleJournal(dir, anotherCommit, setups), JSON.parse(JSON.stringify([result])));
  assert.throws(() => readBattleJournal(dir, { ...meta, start: 1 }, setups), /same source/);
  assert.throws(() => readBattleJournal(dir, { ...meta, source: "new+source:def" }, setups), /same source/);
  assert.throws(() => readBattleJournal(dir, meta, [...setups].reverse()), /inconsistent/);
  result.rows[0].seed++;
  save();
  assert.throws(() => readBattleJournal(dir, meta, setups), /inconsistent/);
});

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

test("line fleets converge on the preferred band from either side and honor a hold order", () => {
  for (const entry of [0, 62, -62]) {
    const ctx = battleContext(template, { ...raid, attack: "destroyer", ships: 1, entry });
    simulateHeadlessCombat(ctx, { seed: 1, stepHours: 6, maxHours: 72 });
    const actors = buildContinuousCombatActors(ctx, new Map(ctx.state.ships.map(s => [s.id, s])));
    const distance = effectiveActorDistance(actors[0], actors[1]);
    assert.ok(distance >= 16 && distance <= 46, `entry ${entry} reached ${distance}`);
  }
  const ctx = battleContext(template, { ...raid, attack: "destroyer", ships: 1, entry: 62 });
  const ship = ctx.state.fleets[0];
  const initial = { ...ship.systemPosition };
  ship.combatStance = "holdPosition";
  simulateHeadlessCombat(ctx, { seed: 1, stepHours: 6, maxHours: 72 });
  assert.deepEqual(ship.systemPosition, initial);
});

test("destroyers approaching from afar finish a duel within the tactical trial", () => {
  const battle = runBattle(template, { attack: "destroyer", guard: "destroyer", guards: 1, ships: 1, entry: 62 }, 3);
  assert.ok(battle.hours < 24 * 75 && (battle.attackers === 0 || battle.guards === 0));
});

test("the grouped trial preserves every ship while keeping both sides in command", () => {
  const setup = { ...raid, attack: "battleship", ships: 5, guard: "cruiser", guards: 7, wings: true } as const;
  for (const wings of [false, true]) {
    const ctx = battleContext(template, { ...setup, wings });
    const { ships, fleets } = ctx.state;
    buildContinuousCombatActors(ctx, new Map(ships.map(s => [s.id, s])));
    assert.equal(ships.length, 12);
    assert.equal(fleets.length, wings ? 5 : 2);
    assert.equal(fleets.every(f => f.commandUsed !== undefined && f.commandCapacity !== undefined && f.commandUsed <= f.commandCapacity), wings);
    assert.equal(new Set(fleets.flatMap(f => f.shipIds)).size, 12);
  }
});

test("an early raid risks damage at either approach, with platforms adding protection", () => {
  for (const entry of [-62, -38, 38, 62]) {
    const small = runBattle(template, { ...raid, ships: 3, entry }, 1303);
    assert.ok(small.attackers < 3, "a bare outpost can respond");
    const larger = runBattle(template, { ...raid, ships: 8, entry }, 1303);
    const protectedBase = runBattle(template, { ...raid, ships: 8, guards: 2, entry }, 1303);
    assert.ok(larger.captured && protectedBase.attackers < larger.attackers);
  }
});

test("a fleet under pursuit keeps one encounter open even while avoiding engagement", () => {
  const ctx = battleContext(template, { attack: "corvette", ships: 1, guard: "corvette", guards: 1, entry: 110 });
  const defender = ctx.state.fleets[1];
  defender.combatSettings.engagementRule = "avoid";
  simulateHeadlessCombat(ctx, { seed: 1, maxHours: 3, stepHours: 3 });
  assert.equal(defender.currentTargetId, null);
  assert.ok(defender.battleSnapshot);
  assert.equal(ctx.state.combatReports.length, 0);
  ctx.state.diplomacy.wars[0].endedAtYear = ctx.state.clock.year;
  simulateHeadlessCombat(ctx, { seed: 1, maxHours: 64, stepHours: 8 });
  assert.equal(ctx.state.combatReports.filter(r => r.ownerId === defender.ownerId).length, 1);
  assert.equal(defender.battleSnapshot, null);
});

test("trials use the requested designs and prices independently for ships and platforms", () => {
  const upgraded = battleTemplate("Guard", "Patrol");
  const ctx = battleContext(upgraded, { ...raid, guards: 2 });
  for (const ship of ctx.state.ships) {
    const model = ship.ownerId === 0 ? "Guard" : "Patrol";
    const kind = ship.ownerId === 0 ? "corvette" : "defensePlatform";
    const actual = ctx.state.shipDesigns.find(d => d.id === ship.designId && d.ownerId === ship.ownerId)!;
    const expected = battleDesign(kind, model, ship.ownerId);
    assert.deepEqual(actual.weaponModuleIds, expected.weaponModuleIds);
    assert.deepEqual(actual.defenseModuleIds, expected.defenseModuleIds);
    assert.notEqual(hullValue(kind, model).value, hullValue(kind).value);
  }
  const trial = { ...raid, guards: 2, ships: 9, wings: true };
  assert.deepEqual(runBattle(upgraded, trial, 42), runBattle(upgraded, trial, 42, false));
  assert.deepEqual(runBattle(template, trial, 42), runBattle(battleTemplate("stock", "stock"), trial, 42));
});
