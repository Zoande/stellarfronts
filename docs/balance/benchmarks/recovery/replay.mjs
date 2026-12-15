// node --import tsx docs/balance/benchmarks/recovery/replay.mjs | gzip -n > recovery.json.gz
import { execFileSync } from "node:child_process";
import { readRecovery, EPOCH_MS } from "../../../../server/balance/experiment.ts";
import { createHeadlessGame } from "../../../../server/game/headless-game.ts";
import { decisionAt, nextStep, REAL_DAY_MS } from "../../../../server/balance/schedule.ts";

// Isolate the economy in country 1 of the synthetic day-14 failure. End the
// unrelated war and give all other countries zero orders. Keep their jobs,
// ships, growth and commerce. Never add resources or bypass the rules for
// the recovering player. Results are a stress test, not a regular campaign.
const input = "docs/balance/runs/m8-receipts/seed-53/checkpoint.v8.gz";
const { checkpoint, digest } = readRecovery(input);
const id = 1;
const initial = checkpoint.state;
for (const war of initial.diplomacy.wars) war.endedAtYear ??= initial.clock.year;
initial.aiSettings.allowWarDeclarations = false;
const samples = [], orders = [];
const profile = "sweep", activity = "regular";
const start = checkpoint.nowMs;
const game = createHeadlessGame({ checkpoint, stepMs: REAL_DAY_MS, laboratory: {
  resume: true, profile, orderLimit: (country, ms) => country === id ? decisionAt(activity, ms - EPOCH_MS)?.commands ?? 0 : 0,
}, onAiAction: ({ factionId, action, outcome }) => {
  if (factionId !== id) throw new Error("Uncontrolled player in fixture.");
  orders.push({ day: (game.now() - start) / REAL_DAY_MS, action, ok: outcome.ok });
} });
const s = game.diagnosticState();
const startDigest = game.digest();
function sample() {
  const econ = s.factionEconomies.find(c => c.factionId === id);
  const worlds = s.planetStates.filter(p => p.ownerId === id && p.isHabited);
  samples.push(structuredClone({ day: (game.now() - start) / REAL_DAY_MS,
    stock: econ.stockpiles, net: econ.monthlyDelta, ships: s.ships.filter(m => m.ownerId === id).length,
    emptyFleets: s.fleets.filter(f => f.ownerId === id && !f.shipIds.length).length,
    population: worlds.reduce((n, p) => n + p.population, 0), stability: worlds.map(p => p.economy.stability),
    famine: worlds.filter(p => p.economy.populationDecline.active).length,
    situations: Object.fromEntries(s.situations.filter(r => r.factionId === id).map(r => [r.subject, r.progress])),
    events: s.events.filter(e => e.factionId === id).map(e => e.defId),
    modifiers: s.factionModifiers.filter(m => m.factionId === id).map(m => m.id) }));
}
sample();
let next = 0.1;
while (game.now() - start < 14 * REAL_DAY_MS) {
  const cursor = game.now() - EPOCH_MS;
  const end = (Math.floor(cursor / REAL_DAY_MS) + 1) * REAL_DAY_MS;
  game.step(nextStep(s, profile, cursor, end, [activity]).ms);
  if ((game.now() - start) / REAL_DAY_MS >= next - 1e-8) { sample(); next += 0.1; }
}
console.log(JSON.stringify({ source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  input, digest, startDigest, finalDigest: game.digest(), profile, activity, samples, orders }));
