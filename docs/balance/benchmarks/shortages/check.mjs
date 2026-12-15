// node --import tsx docs/balance/benchmarks/shortages/check.mjs
import { execFileSync } from "node:child_process";
import { createHeadlessGame } from "../../../../server/game/headless-game.ts";
import { SHORTAGE_PROGRESS_RISE_PER_DAY } from "../../../../server/game/constants.ts";
import { calculateFactionResourceFlow } from "../../../../server/game/economy-market.ts";
import { REAL_MS_PER_GAME_DAY } from "../../../../src/game/GameTime.ts";

// Keep generated economies intact, removing just the goods buffer. Simulate
// one normal 100 ms tick to isolate the initial rate before social penalties.
const records = [];
for (const seed of [100, 101, 109, 116, 121]) {
  const checkpoint = createHeadlessGame({ worldSeed: seed, simulationSeed: (seed ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: 80, factionCount: 6 }, epochMs: 1_700_000_000_000 }).exportCheckpoint();
  for (const e of checkpoint.state.factionEconomies) e.stockpiles.goods = 0;
  const sim = createHeadlessGame({ checkpoint });
  sim.step(100);
  const state = sim.diagnosticState();
  for (const f of state.factions) {
    const { production, consumption } = calculateFactionResourceFlow(state, f.id);
    const deficit = Math.max(0, consumption.goods - production.goods);
    const fraction = deficit / Math.max(1, consumption.goods);
    const progress = state.situations.find(s => s.factionId === f.id && s.subject === "goods")?.progress ?? 0;
    records.push({ seed, id: f.id, production: production.goods, consumption: consumption.goods, fraction,
      severity: progress / SHORTAGE_PROGRESS_RISE_PER_DAY * REAL_MS_PER_GAME_DAY / 100 });
  }
}
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
console.log(JSON.stringify({ source, records }, null, 2));
