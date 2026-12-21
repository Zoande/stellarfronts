import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { readRecovery, runExperiment, type Experiment } from "../balance/experiment";

const experiment: Experiment = { seed: 39, stars: 9, countries: 2, activity: "regular", rotation: 0,
  profile: "sweep", wars: true, gameDays: 180, sampleGameDays: 30, checkpointGameDays: 60 };

test("interruption, partial journal write and continuation reproduce a complete seeded trajectory", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "stellarfronts-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const request = { experiment, directory: path.join(dir, "resume"), source: "revision+source:fixture" };
  const clean = { ...request, directory: path.join(dir, "clean") };
  const reference = runExperiment(clean);
  assert.throws(() => runExperiment(request, (day) => { if (day > 0) throw new Error("interrupted"); }), /interrupted/);
  const saved = readRecovery(path.join(request.directory, "checkpoint.v8.gz"));
  assert.ok(saved.checkpoint.state.clock.year > 2100);
  assert.throws(() => runExperiment(request), /output exists/);
  assert.throws(() => runExperiment({ ...request, resume: true, source: "other+source:changed" }), /differs/);
  const journal = (dir: string) => path.join(dir, "trajectory.jsonl.gz");
  appendFileSync(journal(request.directory), "a partial write");
  const actual = runExperiment({ ...request, resume: true });
  assert.equal(actual.digest, reference.digest);
  assert.deepEqual(actual.settlements, reference.settlements);
  assert.deepEqual(actual.seats, reference.seats);
  assert.deepEqual(gunzipSync(readFileSync(journal(clean.directory))), gunzipSync(readFileSync(journal(request.directory))));
  assert.equal(actual.accepted + actual.rejected, actual.seats.reduce((n, s) => n + s.accepted + s.rejected, 0));
  const lessLogging = runExperiment({ ...clean, directory: path.join(dir, "sparse"), experiment: {
    ...experiment, sampleGameDays: 100, checkpointGameDays: 120,
  } });
  assert.equal(lessLogging.digest, reference.digest, "logging is observational");
});
