// Run from the repository root with node docs/balance/benchmarks/m5-cutoff-input/compare.mjs m5-isolated m5-detours
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
import assert from "node:assert/strict";
const root = "docs/balance/benchmarks/";
let initial;
const result = [];
for (const label of process.argv.slice(2)) {
  const dir = root + label + "/";
  const replay = JSON.parse(readFileSync(dir + "replay.json", "utf8"));
  initial ??= replay.initialDigest;
  assert.equal(replay.initialDigest, initial);
  const orders = JSON.parse(gunzipSync(readFileSync(dir + "orders.json.gz")));
  const { state } = deserialize(gunzipSync(readFileSync(dir + "final.v8.gz")));
  const seats = state.factions.map(({ id }) => {
    const issued = orders.filter(([, country]) => country === id);
    const count = ok => Object.fromEntries(Object.entries(Object.groupBy(issued.filter(o => o[3] === ok), o => o[2].type))
      .map(([type, matching]) => [type, matching.length]).sort());
    return { id, accepted: count(true), refused: count(false),
      systems: state.starOwnership.filter(owner => owner === id).length,
      colonies: state.planetStates.filter(p => p.ownerId === id && p.isHabited).length,
      warships: state.ships.filter(s => s.ownerId === id && ["corvette", "destroyer", "cruiser", "battleship"].includes(s.shipKind)).length };
  });
  result.push({ label, start: replay.startDay, duration: replay.days, initial, seats,
    accepted: orders.filter(o => o[3]).length, refused: orders.filter(o => !o[3]).length });
}
console.log(JSON.stringify(result, null, 2));
