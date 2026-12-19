// Run from the revision under test. No seat list, laboratory policy,
// initialWorld override or war tag. Use the same AI flags as createGameRuntime.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createHeadlessGame } = await imp("server/game/headless-game");
const { sourceArchive } = await imp("server/game/active-lab");
const [label, rawSeed = "42", rawDays = "3"] = process.argv.slice(2);
const seed = Number(rawSeed), days = Number(rawDays);
if (!label || !Number.isInteger(days) || days < 1) throw Error("Use label [seed] [game-days]");
const out = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(out);
const source = sourceArchive(out);
if (source === "unavailable") throw Error("Source missing");
const orders = [], ticks = [];
let tick = 0;
const game = createHeadlessGame({ worldSeed: seed, simulationSeed: seed, enablePassiveAi: true, enableActiveAi: true,
  onAiAction: ({ mode, factionId, action, outcome }) => orders.push({ tick, mode, factionId, action, ok: outcome.ok }) });
const state = game.diagnosticState(), initial = game.digest();
for (tick = 1; tick <= days * 240; tick++) {
  const count = orders.length, start = performance.now(), cpu = process.cpuUsage();
  game.step();
  const elapsed = process.cpuUsage(cpu);
  ticks.push({ tick, ms: performance.now() - start, cpu: (elapsed.user + elapsed.system) / 1000, attempts: orders.length - count });
}
const costs = ticks.map(t => t.cpu).sort((a,b) => a-b);
const summary = { source, node: process.version, seed, days, stars: state.stars.length, seats: state.factions.length,
  active: Object.keys(state.activeEpisodes ?? {}).length, passive: Object.keys(state.passiveEpisodes ?? {}).length,
  aiWars: state.aiSettings?.allowWarDeclarations === true, ticks: ticks.length, orders: orders.length,
  refused: orders.filter(o => !o.ok).length, initial, final: game.digest(),
  orderDigest: createHash("sha256").update(JSON.stringify(orders)).digest("hex"),
  cpuMs: costs.reduce((a,b) => a+b, 0), medianMs: costs[Math.floor(costs.length / 2)],
  p99Ms: costs[Math.floor(costs.length * .99)], worstMs: costs.at(-1), over100: costs.filter(n => n>100).length };
writeFileSync(resolve(out, "trace.json.gz"), gzipSync(JSON.stringify({orders, ticks})));
writeFileSync(resolve(out, "summary.json"), JSON.stringify(summary, null, 2)+"\n");
console.log(JSON.stringify(summary));
