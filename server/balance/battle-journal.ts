import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import type { BattleSetup, runBattle } from "./battles";

export type Composition = Omit<BattleSetup, "entry">;
export type Trial = ReturnType<typeof runBattle> & { entry: number };

// Interleave approach angles, and spread neighbouring trial numbers over
// the combat PRNG. Every composition has the same list of entry and seed pairs.
export function trialParameters(index: number) {
  return { entry: [38, -38, 62, -62][(index + 3) % 4], seed: Math.imul(index, 0x9e3779b9) >>> 0 };
}

export function battleRecord(setup: Composition, offense: number, defense: number, rows: Trial[]) {
  return { ...setup, offense, defense, wins: rows.filter(r => r.winner === 0).length,
    defends: rows.filter(r => r.winner === 1).length, draws: rows.filter(r => r.winner === null).length, rows };
}

type Settings = { source: string; start: number; samples: number };
export function readBattleJournal(dir: string, meta: Settings, setups: Composition[]) {
  const saved = JSON.parse(readFileSync(dir + "/settings.json", "utf8"));
  // A commit may have archived results with no change to the engine.
  const comparable = (settings: Settings) => ({ ...settings, source: settings.source.split("+source:").at(-1) });
  if (meta.source === "unavailable" || !isDeepStrictEqual(comparable(saved), comparable(meta))) {
    throw new Error("Resume needs the same source, Node version and battle settings.");
  }
  const file = dir + "/trials.json.gz";
  if (!existsSync(file)) return []; // Interrupted before finishing the first composition.
  const records: ReturnType<typeof battleRecord>[] = JSON.parse(gunzipSync(readFileSync(file)).toString());
  if (!Array.isArray(records) || records.length > setups.length) throw new Error("Unexpected number of battle records.");
  for (const [i, record] of records.entries()) {
    const { offense, defense, rows } = record;
    if (!Array.isArray(rows) || rows.length !== meta.samples || !Number.isFinite(offense) || !Number.isFinite(defense)
      || rows.some((r, j) => {
        const expected = trialParameters(meta.start + j);
        return r.entry !== expected.entry || r.seed !== expected.seed || ![0, 1, null].includes(r.winner);
      }) || !isDeepStrictEqual(record, JSON.parse(JSON.stringify(battleRecord(setups[i], offense, defense, rows))))) {
      throw new Error("Incomplete or inconsistent battle record at composition " + i);
    }
  }
  return records;
}
