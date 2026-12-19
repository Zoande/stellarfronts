// Run from the revision under test. No seat list, laboratory policy,
// initialWorld override or war tag. Use the same AI flags as createGameRuntime.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createHeadlessGame } = await imp("server/game/headless-game");
const { sourceArchive } = await imp("server/game/active-lab");
const [label, rawSeed = "42", rawDays = "3", input] = process.argv.slice(2);
const seed = Number(rawSeed), days = Number(rawDays);
if (!label || !Number.isInteger(days*240) || days <= 0) throw Error("Use label [seed] [game-days] [fixture]");
const out = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(out);
const source = sourceArchive(out);
if (source === "unavailable") throw Error("Source missing");
const orders = [], ticks = [];
let tick = 0;
const fixture = input && deserialize(gunzipSync(readFileSync(new URL(input + "/checkpoint.v8.gz", import.meta.url))));
if (fixture && fixture.experiment.seed !== seed) throw Error("Unexpected seed");
if (fixture) delete fixture.checkpoint.activeFactionIds;
const game = createHeadlessGame({ worldSeed: seed, simulationSeed: seed, enablePassiveAi: true, enableActiveAi: true,
  checkpoint: fixture?.checkpoint,
  onAiAction: ({ mode, factionId, action, outcome }) => orders.push({ tick, mode, factionId, action, ok: outcome.ok }) });
const state = game.diagnosticState(), initial = game.digest();
const start = { year: state.clock.year, ships: state.ships.length, fleets: state.fleets.length,
  colonies: state.planetStates.filter(p => p.isHabited).length };
for (tick = 1; tick <= days * 240; tick++) {
  const count = orders.length, start = performance.now(), cpu = process.cpuUsage();
  game.step();
  const elapsed = process.cpuUsage(cpu);
  ticks.push({ tick, ms: performance.now() - start, cpu: (elapsed.user + elapsed.system) / 1000, attempts: orders.length - count });
}
const costs = ticks.map(t => t.cpu).sort((a,b) => a-b);
const summary = { source, node: process.version, seed, days, stars: state.stars.length, seats: state.factions.length,
  input, start, fixtureDigest: fixture?.digest,
  active: Object.keys(state.activeEpisodes ?? {}).length, passive: Object.keys(state.passiveEpisodes ?? {}).length,
  aiWars: state.aiSettings?.allowWarDeclarations === true, ticks: ticks.length, orders: orders.length,
  refused: orders.filter(o => !o.ok).length, initial, final: game.digest(),
  orderDigest: createHash("sha256").update(JSON.stringify(orders)).digest("hex"),
  cpuMs: costs.reduce((a,b) => a+b, 0), medianMs: costs[Math.floor(costs.length / 2)],
  p99Ms: costs[Math.floor(costs.length * .99)], worstMs: costs.at(-1), over100: costs.filter(n => n>100).length };
writeFileSync(resolve(out, "trace.json.gz"), gzipSync(JSON.stringify({orders, ticks})));
writeFileSync(resolve(out, "summary.json"), JSON.stringify(summary, null, 2)+"\n");
console.log(JSON.stringify(summary));
