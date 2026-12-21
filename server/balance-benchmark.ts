/** Repeatable component benchmarks. Wall times are diagnostic, never used in planning. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { createGameCore } from "./game-runtime";
import { createHeadlessGame, createMemoryAuth, stateDigest, type GameCheckpoint } from "./game/headless-game";
import { createAiObservation, createPlannerObservation } from "./game/ai-observation";
import { createActiveEpisode, decideActive } from "./game/active";
import { processEconomyHours } from "./game/economy-tick";
import { refreshIntelligence } from "./game/intelligence";
import { processContinuousFleetCombat } from "./game/fleet-combat";

const { values } = parseArgs({ options: {
  out: { type: "string" }, rounds: { type: "string", default: "6" }, checkpoint: { type: "string" },
  stars: { type: "string", default: "500" }, countries: { type: "string", default: "15" },
} });
const repetitions = Number(values.rounds);
if (!Number.isSafeInteger(repetitions) || repetitions < 1) throw new Error("Specify a positive --rounds count.");
const output = path.resolve(values.out ?? `.cache/benchmarks/components-${Date.now()}.json`);
mkdirSync(path.dirname(output), { recursive: true });
const checkpoint: GameCheckpoint = values.checkpoint ? JSON.parse(readFileSync(values.checkpoint, "utf8"))
  : createHeadlessGame({ worldSeed: 42, simulationSeed: 42, initialWorld: {
    starCount: Number(values.stars), factionCount: Number(values.countries),
  } }).exportCheckpoint();
const startDigest = stateDigest(checkpoint.state);
const { context: ctx } = createGameCore(checkpoint.game, createMemoryAuth(checkpoint.accounts), {
  initialState: checkpoint.state, now: () => checkpoint.nowMs,
});
const state = ctx.state;
const rows: Array<{ name: string; medianMs: number; samplesMs: number[] }> = [];
function bench(name: string, operation: () => void) {
  operation();
  const samplesMs: number[] = [];
  for (let i = 0; i < repetitions; i++) {
    const start = performance.now();
    operation();
    samplesMs.push(Number((performance.now() - start).toFixed(3)));
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const medianMs = (sorted[Math.floor(repetitions / 2)] + sorted[Math.floor((repetitions - 1) / 2)]) / 2;
  rows.push({ name, medianMs, samplesMs });
  console.log(name, medianMs.toFixed(2), "ms");
}
// These measurements deliberately isolate work. No orders are applied and
// the clock is frozen except for a synthetic economy cursor in the last case.
bench("intel projected", () => refreshIntelligence(state, true));
bench("intel remembered", () => refreshIntelligence(state));
const observe = () => state.factions.map(({ id }) => createAiObservation(ctx, id));
bench("observe all", observe);
bench("planner observations", () => state.factions.map(({ id }) => createPlannerObservation(ctx, id)));
const views = observe();
bench("plan all", () => {
  for (const view of views) decideActive(view, createActiveEpisode(view, null, 0, 0), true);
});
bench("economy refresh", () => { ctx.recalculatePlanetEconomies(); ctx.refreshFactionEconomyDeltas(); });
bench("combat day", () => { processContinuousFleetCombat(ctx, 24, 1); });
let cursor = state.factionEconomies[0].lastProcessedHour!;
bench("economy day", () => { processEconomyHours(ctx, cursor += 24); });
const measurement = {
  source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  dirty: !!execFileSync("git", ["status", "--porcelain", "--", "server", "src"], { encoding: "utf8" }).trim(),
  runtime: process.version, seed: checkpoint.game.seed, startDigest, finalDigest: stateDigest(state),
  input: values.checkpoint ? path.basename(values.checkpoint) : "fresh",
  stars: state.stars.length, countries: state.factions.length, planets: state.planetStates.length,
  settled: state.planetStates.filter((p) => p.isHabited).length, fleets: state.fleets.length,
  rows,
};
writeFileSync(output, JSON.stringify(measurement, null, 2) + "\n", { flag: "wx" });
console.log(output);
