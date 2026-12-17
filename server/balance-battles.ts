import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { gzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { atomicWrite, json } from "./balance/experiment";
import { battleRecord, readBattleJournal, trialParameters } from "./balance/battle-journal";
import { battleTemplate, hullValue, runBattle, stationValue, mobileHulls,
  type BattleSetup, type BattleModel, type TrialHull, type MobileHull } from "./balance/battles";
import { sourceArchive } from "./game/active-lab";
import { STARBASE_LEVEL_ORDER, type StarbaseLevel } from "../src/data/Starbase";

const { values } = parseArgs({ options: {
  out: { type: "string" }, suite: { type: "string", default: "opening" },
  samples: { type: "string", default: "8" }, start: { type: "string", default: "1" },
  attacker: { type: "string", default: "stock" }, defender: { type: "string", default: "stock" },
  wings: { type: "boolean" }, full: { type: "boolean" }, resume: { type: "boolean" }, help: { type: "boolean" },
} });
if (values.help) {
  console.log("balance:battles --out directory [--suite opening|line|late|duels] [--samples 8] [--start 1] [--attacker stock|Patrol|Guard] [--defender stock|Patrol|Guard] [--wings] [--full] [--resume]");
  process.exit(0);
}
function model(value: string): BattleModel {
  if (value === "stock" || value === "Patrol" || value === "Guard") return value;
  throw new Error("Unknown model. Use stock, Patrol or Guard.");
}
const { out, suite } = values;
const attacker = model(values.attacker), defender = model(values.defender);
const samples = Number(values.samples), start = Number(values.start);
if (!out || !Number.isSafeInteger(samples) || samples < 1 || !Number.isSafeInteger(start) || start < 0 ||
    !Number.isSafeInteger(start + samples) || start + samples > 2 ** 32) throw new Error("Provide an output directory and valid trial range.");
const setups: Omit<BattleSetup, "entry">[] = [];
function line(station: StarbaseLevel | undefined, guard: TrialHull, guards: number, attack: MobileHull, counts: number[]) {
  for (const ships of counts) setups.push({ wings: !!values.wings, station, guard, guards, attack, ships });
}
if (suite === "opening") {
  for (const [guard, guards] of [["defensePlatform", 0], ["defensePlatform", 2], ["corvette", 4], ["destroyer", 2]] as const) {
    line("outpost", guard, guards, "corvette", [4, 6, 8, 10, 12, 14, 16]);
    line("outpost", guard, guards, "destroyer", [2, 3, 4, 5, 6, 8]);
    line("outpost", guard, guards, "cruiser", [1, 2, 3, 4]);
    line("outpost", guard, guards, "battleship", [1, 2]);
  }
} else if (suite === "line") {
  for (const [guard, guards] of [["defensePlatform", 0], ["defensePlatform", 4], ["destroyer", 4], ["cruiser", 2]] as const) {
    line("starbase", guard, guards, "corvette", [12, 18, 24, 30]);
    line("starbase", guard, guards, "destroyer", [6, 8, 10, 12, 16]);
    line("starbase", guard, guards, "cruiser", [3, 4, 5, 6, 8]);
    line("starbase", guard, guards, "battleship", [1, 2, 3, 4]);
  }
} else if (suite === "late") {
  for (const station of ["starhold", "starFortress"] as const) {
    const count = station === "starhold" ? 8 : 12;
    for (const [guard, guards] of [["defensePlatform", 0], ["defensePlatform", count], ["cruiser", count / 2]] as const) {
      line(station, guard, guards, "cruiser", [5, 8, 10, 13, 16, 20]);
      line(station, guard, guards, "battleship", [3, 4, 5, 6, 7, 9, 12]);
    }
  }
} else if (suite === "duels") {
  for (const [idx, guard] of mobileHulls.entries()) for (const attack of mobileHulls.slice(0, idx + 1)) {
    const equal = hullValue(guard, defender).value / hullValue(attack, attacker).value;
    const nearby = [0.75, 1, 1.25, 1.5].map((r) => Math.max(1, Math.round(equal * r)));
    line(undefined, guard, 1, attack, [...new Set(nearby)]);
  }
} else throw new Error("Unknown battle suite");

if (values.resume && !existsSync(out + "/settings.json")) throw new Error("No battle suite to resume.");
mkdirSync(dirname(out), { recursive: true });
if (!values.resume) mkdirSync(out, { recursive: false });
const sourceDir = values.resume ? out + "/resume-source" : out;
if (values.resume) mkdirSync(sourceDir, { recursive: true });
const source = sourceArchive(sourceDir);
if (source === "unavailable") throw new Error("Cannot identify source. Run from the repository root.");
const catalogue = (fit: BattleModel) => Object.fromEntries([...mobileHulls, "defensePlatform" as const].map(h => [h, hullValue(h, fit)]));
const meta = { source, runtime: process.version, suite, start, samples, wings: !!values.wings, laboratory: !values.full,
  attacker, defender, hulls: catalogue(attacker), defendingHulls: catalogue(defender),
  stations: Object.fromEntries(STARBASE_LEVEL_ORDER.map((level) => [level, stationValue(level)])) };
if (!values.resume) atomicWrite(out + "/settings.json", json(meta));
const results = values.resume ? readBattleJournal(out, meta, setups) : [];
const template = battleTemplate(attacker, defender);
for (const setup of setups.slice(results.length)) {
  const rows = Array.from({ length: samples }, (_, i) => {
    const { entry, seed } = trialParameters(start + i);
    return { entry, ...runBattle(template, { ...setup, entry }, seed, !values.full) };
  });
  const offense = setup.ships * hullValue(setup.attack, attacker).value;
  const defense = setup.guards * hullValue(setup.guard, defender).value + (setup.station ? stationValue(setup.station) : 0);
  results.push(battleRecord(setup, offense, defense, rows));
  atomicWrite(out + "/trials.json.gz", gzipSync(JSON.stringify(results)));
}
console.log(`${results.length * samples} battles, ${results.reduce((n, r) => n + r.draws, 0)} unresolved or mutual losses`);
