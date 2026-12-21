// Run from any directory using the two trusted synthetic day-20 replays.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
import assert from "node:assert/strict";

const root = new URL("../", import.meta.url);
function read(name) {
  const file = f => readFileSync(new URL(name + "/" + f, root));
  const trace = file("timing.log").toString().split("\n").filter(l=>l.startsWith("end "));
  const replay = JSON.parse(file("replay.json"));
  assert.equal(trace.length, replay.steps.length);
  return {state: deserialize(gunzipSync(file("final.v8.gz"))),
    cpuMs: trace.reduce((s,l)=>s+Number(l.split(" ")[2]),0), replay};
}
const a = read("m8-convoy-day"), b = read("m8-settled-day");
const counts = {}, samples = [];
let maxAbsolute = 0, differences = 0;
function diff(l, r, path) {
  if (Object.is(l, r)) return;
  if (l && r && typeof l === "object" && typeof r === "object") {
    assert.equal(Array.isArray(l), Array.isArray(r));
    for (const k of new Set([...Object.keys(l),...Object.keys(r)])) {
      if (!(k in l && k in r)) throw new Error("Missing field " + path + "." + k);
      diff(l[k], r[k], path + "." + k);
    }
    return;
  }
  const position = /^checkpoint\.state\.fleets\.\d+\.(systemPosition|movementPlan\.(destinationPosition|destinationOrbitTarget\.position|segments\.\d+\.(from|to)))\.[xyz]$/;
  const sighting = /^checkpoint\.state\.intelligenceByFaction\.\d+\.entities\.fleet:[^.]+\.fields\.telemetry\.value\.systemPosition\.[xyz]$/;
  assert.ok(position.test(path) || sighting.test(path), "Unexpected difference " + path);
  differences++;
  const kind = path.split(".")[2];
  counts[kind] = (counts[kind] ?? 0) + 1;
  if (samples.length < 12) samples.push({path, before:l, after:r});
  if (typeof l !== "number" || typeof r !== "number") throw new Error("Unexpected difference " + path);
  maxAbsolute = Math.max(maxAbsolute,Math.abs(l - r));
}
diff(a.state,b.state,"checkpoint");
assert.equal(a.replay.orderDigest,b.replay.orderDigest);
assert.equal(a.replay.initialDigest,b.replay.initialDigest);
assert.ok(maxAbsolute < 1e-9);
console.log(JSON.stringify({orders:a.replay.orderCount, sameOrders:a.replay.orderDigest===b.replay.orderDigest,
  sameStart:a.replay.initialDigest===b.replay.initialDigest, sameDigest:a.replay.finalDigest===b.replay.finalDigest,
  before:{wallMs:a.replay.runtimeMs, cpuMs:a.cpuMs}, after:{wallMs:b.replay.runtimeMs,cpuMs:b.cpuMs},
  differences, counts, maxAbsolute, samples},null,2));
