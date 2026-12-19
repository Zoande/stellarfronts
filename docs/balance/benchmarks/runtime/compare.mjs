import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";

// Use complete, independent runs. Failed timings and policy experiments
// remain in the archive and can be compared explicitly.
const rows = process.argv.slice(2).map(label => {
  const file = name => readFileSync(new URL(label + "/" + name, import.meta.url));
  const summary = JSON.parse(file("summary.json"));
  const { ticks, orders } = JSON.parse(gunzipSync(file("trace.json.gz")));
  const quiet = ticks.filter(t => t.attempts === 0);
  return { label, summary, orders, quiet };
});
if (!rows.length) throw Error("Use reference [candidate...]");
for (const { label, summary, orders, quiet } of rows) {
  const { initial, final, orderDigest, seed, days, ticks, stars, seats } = summary;
  for (const [k,v] of Object.entries({ initial, final, orderDigest, seed, days, ticks, stars, seats })) {
    assert.equal(v, rows[0].summary[k], label + " " + k);
  }
  assert.deepEqual(orders, rows[0].orders);
  const { cpuMs, medianMs, p99Ms, worstMs, over100 } = summary;
  console.log({ label, cpuMs, medianMs, p99Ms, worstMs, over100,
    quietTicks: quiet.length, quietOver100: quiet.filter(t => t.cpu > 100).length,
    improvement: 1 - cpuMs / rows[0].summary.cpuMs });
}
