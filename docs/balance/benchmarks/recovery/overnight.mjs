// node --import tsx docs/balance/benchmarks/recovery/overnight.mjs | gzip -n > overnight.json.gz
// Simulate missed declarations. Only the test country places orders,
// beginning at its next morning visit. The other country keeps producing.
import { execFileSync } from "node:child_process";
import { EPOCH_MS } from "../../../../server/balance/experiment.ts";
import { createHeadlessGame, createMemoryAuth } from "../../../../server/game/headless-game.ts";
import { createGameCore } from "../../../../server/game-runtime.ts";
import { fireSituationThresholds } from "../../../../server/game/leaders-events.ts";
import { decisionAt, nextStep, REAL_DAY_MS } from "../../../../server/balance/schedule.ts";
import { SHORTAGE_SITUATION_ID, situationInstanceId } from "../../../../src/data/Situations.ts";

const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const profile = "monthly";
const hour = REAL_DAY_MS / 24;
function stress(seed, loss, activity) {
  const checkpoint = createHeadlessGame({ worldSeed: seed, simulationSeed: (seed ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: 15, factionCount: 2 }, epochMs: EPOCH_MS }).exportCheckpoint();
  const { state } = checkpoint;
  const { context } = createGameCore(checkpoint.game, createMemoryAuth(), { initialState: state, now: () => checkpoint.nowMs });
  state.aiSettings = { allowWarDeclarations: false };
  const home = state.planetStates.find(p => p.ownerId === 0 && p.isHabited);
  for (const kind of loss) {
    home.builtDistricts[kind] = 0;
    home.buildings[kind].fill(null);
  }
  const economy = state.factionEconomies.find(e => e.factionId === 0);
  for (const key of Object.keys(economy.stockpiles)) economy.stockpiles[key] = 0;
  for (const subject of ["food", "minerals", "goods", "energy"]) {
    const row = { defId: SHORTAGE_SITUATION_ID, subject, progress: subject === "food" ? 100 : 75, lastThreshold: 0,
      factionId: 0, id: situationInstanceId(SHORTAGE_SITUATION_ID, 0, subject), startedAtYear: state.clock.year };
    state.situations.push(row);
    fireSituationThresholds(context, row, row.progress - 1);
  }
  // Keep the original three-case comparison synchronized at 22:12.
  // For new three-visit cases start just after the 21:00 final visit.
  const offset = (holdout && activity === "three" ? 14.2 : 15.2) * hour;
  const samples = [], orders = [];
  const game = createHeadlessGame({ checkpoint, stepMs: REAL_DAY_MS, enableActiveAi: true, activeFactionIds: [0],
    laboratory: { profile, orderLimit: (id, ms) => id === 0 ? decisionAt(activity, ms - EPOCH_MS + offset)?.commands ?? 0 : 0 },
    onAiAction: ({ factionId, action, outcome }) => {
      if (factionId !== 0) throw new Error("Unexpected order");
      orders.push({ hour: (game.now() - EPOCH_MS) / hour, action, ok: outcome.ok });
    } });
  const s = game.diagnosticState(), input = game.digest();
  function sample() {
    const econ = s.factionEconomies.find(e => e.factionId === 0);
    const worlds = s.planetStates.filter(p => p.ownerId === 0 && p.isHabited);
    samples.push(structuredClone({ hour: (game.now() - EPOCH_MS) / hour, stock: econ.stockpiles, net: econ.monthlyDelta,
      ships: s.ships.filter(m => m.ownerId === 0).map(m => m.shipKind),
      population: worlds.reduce((n, p) => n + p.population, 0), stability: worlds.map(p => p.economy.stability),
      famine: worlds.filter(p => p.economy.populationDecline.active).length,
      problems: s.situations.filter(r => r.factionId === 0 && r.defId === SHORTAGE_SITUATION_ID).map(r => [r.subject,r.progress]),
      events: s.events.filter(e => e.factionId === 0).map(e => e.defId),
      districts: worlds.find(p => p.id === home.id)?.builtDistricts }));
  }
  sample();
  for (let h = 1; h <= 72; h++) {
    while (game.now() - EPOCH_MS < h * hour) {
      const cursor = game.now() - EPOCH_MS + offset;
      game.step(nextStep(s, profile, cursor, h * hour + offset, [activity]).ms);
    }
    sample();
  }
  if (!orders.length || orders[0].hour < 24 - offset / hour - 1e-6) throw new Error("Invalid schedule");
  return { seed, loss, activity, input, output: game.digest(), samples, orders };
}
const cases = [], holdout = process.argv.includes("--holdout");
const schedules = holdout
  ? [[629, "regular"], [638, "three"], [655, "regular"], [731, "three"], [782, "regular"], [791, "three"]]
  : [[152, "regular"], [184, "three"], [279, "regular"]];
for (const [seed, activity] of schedules) {
  for (const loss of [[], ["agriculture"], ["agriculture", "mining"], ["agriculture", "mining", "generator"]]) {
    cases.push(stress(seed, loss, activity));
  }
}
console.log(JSON.stringify({ source, profile, holdout, cases }));
