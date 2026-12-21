import { seatStrategy } from "./game/active-policy";
/** Replay a short interval on a populated synthetic fixture for profiling and
 * equivalence checks. Never resume the source batch, even on the same revision. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { serialize } from "node:v8";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { REAL_MS_PER_GAME_DAY } from "../src/game/GameTime";
import { EPOCH_MS, json, readRecovery } from "./balance/experiment";
import { decisionAt, nextStep, REAL_DAY_MS, seatActivity } from "./balance/schedule";
import { createHeadlessGame } from "./game/headless-game";
import { sourceArchive } from "./game/active-lab";

const { values } = parseArgs({ options: {
  input: { type: "string" }, out: { type: "string" }, "game-days": { type: "string", default: "3600" },
} });
const days = Number(values["game-days"]);
if (!values.input || !values.out || !Number.isSafeInteger(days) || days < 1) {
  throw new Error("Specify --input trusted-seed-directory --out new-directory [--game-days 3600]");
}
const fixture = readRecovery(path.join(values.input, "checkpoint.v8.gz"));
const { experiment: ex, checkpoint } = fixture;
if (Object.keys(checkpoint.accounts.owners).length || Object.keys(checkpoint.accounts.balances).length) {
  throw new Error("Only synthetic AI checkpoints can be replayed.");
}
mkdirSync(path.dirname(values.out), { recursive: true });
mkdirSync(values.out);
const source = sourceArchive(values.out);
const activities = checkpoint.state.factions.map((f) => seatActivity(ex.activity, f.id, ex.rotation));
const distinct = [...new Set(activities)];
const orders: unknown[] = [];
const game = createHeadlessGame({
  checkpoint, stepMs: REAL_DAY_MS, enableActiveAi: true,
  laboratory: { profile: ex.profile, resume: true,
    strategies: activities.map((_, id) => seatStrategy(id, ex.strategy, ex.strategyRotation)),
    orderLimit: (id, nowMs) =>
    decisionAt(activities[id], nowMs - EPOCH_MS)?.commands ?? 0 },
  onAiAction: ({ factionId, action, outcome }) => orders.push([game.now(), factionId, action, outcome.ok]),
});
if (fixture.digest !== game.digest()) throw new Error("Fixture was mutated by loading.");
const state = game.diagnosticState();
const startMs = game.now() - EPOCH_MS;
const stopMs = startMs + days * REAL_MS_PER_GAME_DAY;
const steps: Array<[number, string, number]> = [];
const counts = () => ({ countries: state.factions.length, stars: state.stars.length, ships: state.ships.length,
  fleets: state.fleets.length, planets: state.planetStates.filter((p) => p.isHabited).length });
const initial = counts();
const cpuStart = process.cpuUsage();
const begin = performance.now();
while (game.now() - EPOCH_MS < stopMs) {
  const cursor = game.now() - EPOCH_MS;
  const stop = Math.min(stopMs, (Math.floor(cursor / REAL_DAY_MS) + 1) * REAL_DAY_MS);
  const { ms, reason } = nextStep(state, ex.profile, cursor, stop, distinct);
  if (!Number.isSafeInteger(ms) || ms < 1) throw new Error("Invalid interval.");
  const start = performance.now();
  game.step(ms);
  steps.push([ms, reason, performance.now() - start]);
}
const runtimeMs = performance.now() - begin;
const cpu = process.cpuUsage(cpuStart);
const result = {
  cpuMs: (cpu.user + cpu.system) / 1000,
  source, runtime: process.version, sourceHash: fixture.sourceHash, seed: ex.seed, profile: ex.profile, activity: ex.activity,
  startDay: startMs / REAL_MS_PER_GAME_DAY, days, initial, final: counts(), orderCount: orders.length,
  orderDigest: createHash("sha256").update(JSON.stringify(orders)).digest("hex"),
  initialDigest: fixture.digest, finalDigest: game.digest(), runtimeMs, steps,
};
writeFileSync(path.join(values.out, "orders.json.gz"), gzipSync(JSON.stringify(orders)));
writeFileSync(path.join(values.out, "final.v8.gz"), gzipSync(serialize(game.exportCheckpoint())));
writeFileSync(path.join(values.out, "replay.json"), json(result));
console.log(JSON.stringify({ ...result, steps: steps.length }));
