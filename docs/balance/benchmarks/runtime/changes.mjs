// Inspect which parts of an ordinary update actually change. Use only a
// synthetic checkpoint produced by this laboratory.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createHeadlessGame } = await imp("server/game/headless-game");
const { sourceArchive } = await imp("server/game/active-lab");
const [label, input, length] = process.argv.slice(2);
const out = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(out);
const source = sourceArchive(out);
const fixture = deserialize(gunzipSync(readFileSync(new URL(input + "/checkpoint.v8.gz", import.meta.url))));
delete fixture.checkpoint.activeFactionIds;
const game = createHeadlessGame({ checkpoint: fixture.checkpoint, enablePassiveAi: true, enableActiveAi: true });
const rows = [];
const state = game.diagnosticState();
const domains = ["planetStates","starbases","ships","fleets","armies","factionEconomies","factionTechnologies","leaders","situations","events"];
function snapshot() {
  const result = {};
  for (const key of domains) {
    result[key] = new Map(state[key].map(obj => [obj.id ?? obj.factionId,
      new Map(Object.entries(obj).map(([field,value]) => [field, JSON.stringify(value)]))]));
  }
  return result;
}
let before = snapshot();
for (let tick = 1; tick <= Number(length); tick++) {
  game.step();
  const after = snapshot();
  const counts = {};
  const note = field => counts[field] = (counts[field] ?? 0) + 1;
  for (const key of domains) {
    for (const [id, fields] of after[key]) {
      const prev = before[key].get(id);
      if (!prev) { note(key + ".created"); continue; }
      for (const field of new Set([...prev.keys(),...fields.keys()])) {
        if (fields.get(field) !== prev.get(field) || fields.has(field) !== prev.has(field)) note(key + "." + field);
      }
    }
    for (const id of before[key].keys()) if (!after[key].has(id)) note(key + ".removed");
  }
  rows.push({ tick, counts });
  before = after;
}
writeFileSync(resolve(out,"changes.json"), JSON.stringify({source, input, initial:fixture.digest, final: game.digest(), rows},null,2)+"\n");
console.log(rows[1],rows[9]);
