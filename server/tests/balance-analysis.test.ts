import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { explorer } from "../balance/explorer";
import { spread, readBatch, cohort, pairedContrast } from "../balance/analysis";
import { runExperiment, type Experiment } from "../balance/experiment";

test("the descriptive bands interpolate and reject missing data", () => {
  assert.deepEqual(spread([10, 0]), { min: 0, p10: 1, median: 5, p90: 9, max: 10 });
  assert.equal(spread([20, 1, 4]).median, 4);
  assert.throws(() => spread([]));
  assert.throws(() => spread([1, NaN]));
});

test("analysis rejects missing seeds, pairs identical starts and retains non-completion", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "stellarfronts-analysis-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const experiment: Experiment = { seed: 56, profile: "sweep", activity: "mixed", rotation: 0, wars: false,
    stars: 9, countries: 3, gameDays: 3, sampleGameDays: 2, checkpointGameDays: 3 };
  const manifest = { format: 1, experiments: [experiment], source: "fixture" };
  const batch = path.join(dir, "batch.json");
  writeFileSync(batch, JSON.stringify(manifest));
  assert.throws(() => readBatch(dir));
  runExperiment({ experiment, directory: path.join(dir, "seed-56"), source: "fixture" });
  const a = readBatch(dir, "a");
  const b = readBatch(dir, "b");
  const group = cohort(a);
  assert.equal(group.timeSeries.at(-1)?.byActivity.length, 3);
  assert.deepEqual(group.firstColony, { reached: 0, of: 3, realDaysAmongReaching: null });
  assert.equal(group.timeSeries[0].countries, 3);
  assert.deepEqual(a[0].summary.warCounts, { started: 0, ended: 0, active: 0 });
  const historical = structuredClone(a);
  assert.equal(group.invasions?.started, 0);
  Reflect.deleteProperty(historical[0].summary, "invasions");
  assert.equal(cohort(historical).invasions, null);
  assert.equal(group.settlements?.founded, 0);
  Reflect.deleteProperty(historical[0].summary, "settlements");
  assert.equal(cohort(historical).settlements, null);
  historical[0].warStarts.push(0, 1, 1);
  const end = cohort(historical).timeSeries.at(-1)!;
  assert.deepEqual([end.warsStarted, end.warsEnded, end.activeWars], [3, 3, 0]);
  const contrast = pairedContrast(a, b)!;
  assert.equal(contrast.pairedSeeds, 1);
  assert.equal(contrast.divergence[0].identical, true);
  assert.equal(contrast.timeSeries.at(-1)?.delta.shortagePct.max, 0);
  b[0].samples.at(-1)!.factions[0].systems += 1;
  assert.equal(pairedContrast(a, b)!.timeSeries.at(-1)?.delta.systems.max, 1);
  b[0].map.factions[0].name = "</script><img src=x>$&";
  const page = explorer(b);
  assert.ok(!page.includes("</script><img"));
  const payload = JSON.parse(page.match(/id="payload">([^<]+)<\/script>/)![1]);
  assert.equal(payload[0].map.factions[0].name, b[0].map.factions[0].name);
  b[0].mapHash = "changed";
  assert.equal(pairedContrast(a, b), null);
  writeFileSync(batch, JSON.stringify({ ...manifest, experiments: [experiment, { ...experiment, seed: 5 }] }));
  assert.throws(() => readBatch(dir));
});
