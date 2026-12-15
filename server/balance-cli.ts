import { STRATEGIES } from "./game/active-policy";
import { fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { sourceArchive } from "./game/active-lab";
import { ACTIVITIES, GAME_DAYS_PER_REAL_DAY, PROFILES } from "./balance/schedule";
import { atomicWrite, json, runExperiment, type Experiment, type RunRequest, type RunSummary } from "./balance/experiment";

function integer(name: string, value: string, min = 1, max = 0xffffffff) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`Invalid ${name}. Use an integer between ${min} and ${max}.`);
  }
  return number;
}
function member<T extends string>(choices: readonly T[], value: string): T {
  if (!choices.includes(value as T)) throw new Error(`Expected one of ${choices.join(", ")}.`);
  return value as T;
}

function parse() {
  const { values } = parseArgs({ options: {
    out: { type: "string" }, seeds: { type: "string", default: "42" }, workers: { type: "string", default: "1" },
    stars: { type: "string", default: "80" }, countries: { type: "string", default: "6" },
    profile: { type: "string", default: "sweep" }, activity: { type: "string", default: "regular" },
    strategy: { type: "string", default: "mixed" }, "strategy-rotation": { type: "string", default: "0" },
    wars: { type: "string", default: "true" }, rotation: { type: "string", default: "0" },
    "real-days": { type: "string" }, "game-days": { type: "string" },
    "sample-game-days": { type: "string", default: "360" }, "checkpoint-game-days": { type: "string", default: "3600" },
    resume: { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) {
    console.log("npm run balance:run -- --out DIR --real-days 14 --seeds 11,12 --workers 2 [--game-days N instead of --real-days N]");
    console.log("Profiles", PROFILES.join(", "), " | Activities", ACTIVITIES.join(", "));
    console.log("--strategy mixed or", STRATEGIES.join(", "), " | --strategy-rotation 0");
    console.log("Other options --stars 80 --countries 6 --wars true --rotation 0 --sample-game-days 360 --checkpoint-game-days 3600 --resume");
    process.exit(0);
  }
  if (!values.out || (values["real-days"] === undefined) === (values["game-days"] === undefined)) {
    throw new Error("Specify --out and either --real-days or --game-days. See --help.");
  }
  const gameDays = values["real-days"] === undefined ? integer("--game-days", values["game-days"]!)
    : integer("--real-days", values["real-days"], 1, 1000) * GAME_DAYS_PER_REAL_DAY;
  const seeds = values.seeds.split(",").map((value) => integer("seed", value, 0));
  if (new Set(seeds).size !== seeds.length) throw new Error("Duplicate seeds would overwrite a campaign.");
  const stars = integer("--stars", values.stars, 2);
  const experiments: Experiment[] = seeds.map((seed) => ({
    seed, stars, countries: integer("--countries", values.countries, 2, stars), gameDays,
    profile: member(PROFILES, values.profile), activity: member(ACTIVITIES, values.activity),
    strategy: member(["mixed", ...STRATEGIES] as const, values.strategy),
    strategyRotation: integer("--strategy-rotation", values["strategy-rotation"], 0),
    wars: member(["true", "false"], values.wars) === "true", rotation: integer("--rotation", values.rotation, 0),
    sampleGameDays: integer("--sample-game-days", values["sample-game-days"]),
    checkpointGameDays: integer("--checkpoint-game-days", values["checkpoint-game-days"]),
  }));
  return {
    output: path.resolve(values.out), experiments, resume: values.resume ?? false,
    workers: Math.min(seeds.length, integer("--workers", values.workers, 1, 64)),
  };
}

function brief(summary: RunSummary) {
  const { experiment, runtimeMs, steps, accepted, rejected, actualStars, digest, warCounts } = summary;
  return { seed: experiment.seed, runtimeMs, steps, actualStars, accepted, rejected, warCounts, digest };
}
function execute(request: RunRequest) {
  const result = runExperiment(request);
  console.log(`Seed ${result.experiment.seed}: ${result.day} game days in ${(result.runtimeMs / 1000).toFixed(2)}s, ${result.steps} steps, ${result.accepted} accepted, ${result.rejected} rejected. Wars: ${result.warCounts.started} started, ${result.warCounts.ended} ended, ${result.warCounts.active} active.`);
  return brief(result);
}
async function batch() {
  const { output, experiments, resume, workers } = parse();
  mkdirSync(output, { recursive: true });
  const metadata = path.join(output, "batch.json");
  if (resume !== existsSync(metadata)) throw new Error(resume ? "No batch to resume." : "Batch exists. Choose another --out or use --resume.");
  // A resume must not overwrite the original provenance, including patches.
  const sourceDirectory = resume ? path.join(output, "resume-source") : output;
  mkdirSync(sourceDirectory, { recursive: true });
  const source = sourceArchive(sourceDirectory);
  if (source === "unavailable") throw new Error("Cannot identify the experiment source. Run from the repository root.");
  if (resume) {
    const saved = JSON.parse(readFileSync(metadata, "utf8"));
    if (JSON.stringify(saved.experiments) !== JSON.stringify(experiments) || saved.source.split("+source:").at(-1) !== source.split("+source:").at(-1)
      || saved.node !== process.version) throw new Error("Resume needs the same code, Node version, seeds and settings.");
  } else writeFileSync(metadata, json({ format: 1, source, node: process.version, workers, experiments }), { flag: "wx" });
  const started = performance.now();
  const results: ReturnType<typeof brief>[] = [];
  const failures: string[] = [];
  let cursor = 0;
  async function worker() {
    while (cursor < experiments.length) {
      const experiment = experiments[cursor++];
      const directory = path.join(output, "seed-" + experiment.seed);
      const request = { experiment, source, directory, resume };
      try {
        if (resume && existsSync(path.join(directory, "summary.json"))) {
          results.push(brief(JSON.parse(readFileSync(path.join(directory, "summary.json"), "utf8"))));
        } else if (workers === 1) results.push(execute(request));
        else {
          await new Promise<void>((resolve, reject) => {
            const child = fork(fileURLToPath(import.meta.url), ["--worker"], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
            child.once("error", reject);
            child.once("exit", (code) => code === 0 ? resolve() : reject(new Error("Worker exit " + code)));
            child.send(request);
          });
          results.push(brief(JSON.parse(readFileSync(path.join(directory, "summary.json"), "utf8"))));
        }
      } catch (error) {
        const message = `Seed ${experiment.seed}: ${error instanceof Error ? error.stack : String(error)}`;
        console.error(message);
        failures.push(message);
      }
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  atomicWrite(path.join(output, "results.json"), json({ runtimeMs: performance.now() - started,
    workers, results: results.sort((a, b) => a.seed - b.seed), failures }));
  if (failures.length) process.exitCode = 1;
}

if (process.argv[2] === "--worker" && process.send) {
  process.once("message", (request: RunRequest) => {
    try { execute(request); }
    finally { process.disconnect?.(); }
  });
} else await batch();
