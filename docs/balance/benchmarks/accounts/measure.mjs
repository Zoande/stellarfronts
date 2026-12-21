// Synthetic accounts and issued human actions. The strategic controller has
// no access to the wallet. Run from the repository root with node --import tsx.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHeadlessGame } from "../../../../server/game/headless-game.ts";
import { getAiCandidates } from "../../../../server/game/ai-candidates.ts";
import { ACHIEVEMENTS, WEEKLY_QUESTS, TRIDAY_QUESTS, getActiveQuestIds } from "../../../../server/game/progression.ts";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../../../../src/game/GameTime.ts";
import { getConstructionDarkMatterCost, DARK_MATTER_FLEET_SPEED_MULTIPLIER } from "../../../../src/game/DarkMatter.ts";

const label = process.argv[2];
assert.match(label, /^[a-z0-9-]+$/);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const rewards = (pool) => pool.reduce((sum, item) => sum + item.darkMatterReward, 0);
const windows = (pool) => pool.map((_, n) => rewards(pool.filter((q) => getActiveQuestIds(pool, n).includes(q.id))));
const patch = git("diff", "HEAD", "--", "server", "src");
const results = {
  source: git("rev-parse", "HEAD"), ...(patch && { patch: patch + "\n" }), node: process.version,
  multiplier: DARK_MATTER_FLEET_SPEED_MULTIPLIER, rewards: { oneTime: rewards(ACHIEVEMENTS),
    weekly: windows(WEEKLY_QUESTS), threeDay: windows(TRIDAY_QUESTS) }, travel: [], rushed: [],
};
const account = 17;
const wallet = (balance) => ({ owners: { 0: account }, balances: { [account]: balance } });
const balanceOf = (game) => game.exportCheckpoint().accounts.balances[account];
const minutes = (days) => days * REAL_MS_PER_GAME_DAY / 60000;
const check = (result) => assert.equal(result.ok, true, result.message);

for (const seed of [149, 173, 181, 193, 229, 233, 239, 251]) {
  const game = createHeadlessGame({ worldSeed: seed, simulationSeed: seed, initialWorld: { starCount: 48, factionCount: 4 },
    accounts: wallet(1000), stepMs: 86400000 });
  const view = game.observe(0), candidates = getAiCandidates(view);
  const ship = view.fleets.ships.find((s) => s.ownerId === 0 && s.shipKind === "corvette");
  const start = view.fleets.fleets.find((f) => f.id === ship.fleetId).currentStarId;
  const choices = candidates.movement.filter((action) => action.fleetId === ship.fleetId);
  const trip = choices.find((a) => view.snapshot.hyperlanes.some(([u, v]) =>
    u === start && v === a.targetStarId || v === start && u === a.targetStarId));
  assert.ok(trip, "missing a visible adjacent system on seed " + seed);
  const actor = game.createHumanActor(account, 0);
  check(game.act(actor, trip));
  const moving = game.exportCheckpoint();
  const initial = moving.state.fleets.find((f) => f.id === ship.fleetId);
  const origin = moving.state.clock.year;
  const originDays = (plan) => (plan.endsAtYear - origin) * GAME_DAYS_PER_YEAR;
  const ordinary = originDays(initial.movementPlan);
  for (const budget of [0, 1, 5, 15, 1000]) {
    const trial = createHeadlessGame({ checkpoint: { ...moving, accounts: wallet(budget) }, stepMs: 86400000 });
    const captain = trial.createHumanActor(account, 0);
    const current = () => trial.diagnosticState().fleets.find((f) => f.id === ship.fleetId);
    const action = { type: "setFleetDarkMatterBoost", fleetId: ship.fleetId, enabled: true };
    const outcome = trial.act(captain, action);
    assert.equal(outcome.ok, budget > 0, outcome.message);
    const projected = originDays(current().movementPlan);
    // Cross the last affordable billing boundary or reach the destination.
    trial.step(Math.ceil((Math.min(projected, budget) + 0.001) * REAL_MS_PER_GAME_DAY));
    const actual = current().movementPlan ? originDays(current().movementPlan) : projected;
    const spent = budget - balanceOf(trial);
    trial.step(Math.ceil((actual + 0.01) * REAL_MS_PER_GAME_DAY));
    assert.equal(current().currentStarId, trip.targetStarId);
    assert.equal(current().darkMatterBoostActive, false);
    assert.equal(budget - balanceOf(trial), spent, "idle days must not be billed");
    results.travel.push({ seed, budget, spent, start, end: trip.targetStarId, ordinary, actual, minutesSaved: minutes(ordinary - actual) });
  }
  const project = candidates.economy.find((order) => order.type === "buildDistrict");
  assert.ok(project);
  check(game.act(actor, project));
  const planet = () => game.diagnosticState().planetStates.find((p) => p.id === project.planetId);
  const item = planet().constructionQueue[0], price = getConstructionDarkMatterCost(item.remainingDays);
  const before = planet().builtDistricts[project.districtKind];
  const stock = () => game.diagnosticState().factionEconomies.find((e) => e.factionId === 0).stockpiles;
  const paid = structuredClone(stock());
  check(game.act(actor, { type: "skipPlanetConstruction", planetId: project.planetId, queueItemId: item.id }));
  assert.equal(planet().builtDistricts[project.districtKind], before + 1);
  assert.equal(1000 - balanceOf(game), price);
  assert.deepEqual(stock(), paid);
  results.rushed.push({ seed, kind: item.label, cost: item.cost, price, minutesSaved: minutes(item.remainingDays) });
}
writeFileSync(new URL(label + ".json.gz", import.meta.url), gzipSync(JSON.stringify(results)), { flag: "wx" });
console.log(results.rewards, results.travel.slice(0, 5), results.rushed[0]);
