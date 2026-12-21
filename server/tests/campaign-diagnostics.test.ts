import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHeadlessGame, createMemoryAuth, stateDigest } from "../game/headless-game";
import { createGameCore } from "../game-runtime";
import { createAiObservation } from "../game/ai-observation";
import { refreshIntelligence, getIntelEntityView, getAllIntelEntityViews } from "../game/intelligence";
import { LEADER_POOL_DAYS, refreshLeaderPool } from "../../src/data/Leaders";
import { GAME_DAYS_PER_YEAR } from "../../src/game/GameTime";
import { campaignStep } from "../game/campaign-schedule";
import { prepareScenario } from "../game/simulation-scenarios";
import { createCampaignTelemetry } from "../game/campaign-telemetry";
import { runCampaign } from "../game/active-lab";

test("resumed campaign statistics exclude inherited wars, combat reports and losses", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "stellarfronts-segment-"));
  try {
    const saved = prepareScenario("combat-repair", { initialWorld: { starCount: 8, factionCount: 2 } });
    saved.state.fleets = []; saved.state.ships = [];
    saved.state.combatReports = [{ id: "historical", ownerId: 0, starId: 0, startedAtYear: 2099, endedAtYear: 2099.1,
      participantFleetIds: [], shipsLost: ["historical-loss"], projectilesIntercepted: 0, strayHits: 0, subsystemCriticals: 0,
      capturedStarbaseIds: [], retreatedFleetIds: [], repairSpending: {} }];
    const checkpoint = path.join(directory, "checkpoint.json"), output = path.join(directory, "segment");
    writeFileSync(checkpoint, JSON.stringify(saved));
    const result = await runCampaign({ seed: 42, stars: 8, countries: 2, active: 1, days: 0.001, stepMs: 100,
      adaptive: false, allowWars: false, checkpoint, output });
    assert.equal(result.initialWars, 1);
    assert.equal(result.initialCombatReports, 1);
    assert.equal(result.warsStarted, 0);
    assert.equal(result.warsEnded, 0);
    assert.equal(result.combatReports, 0);
    assert.equal(result.shipsLost, 0);
    assert.ok(!readFileSync(path.join(output, "events.jsonl"), "utf8").includes('"type":"combat"'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("shared sensor sets preserve every observed field and source; expired own leader leaves stay bounded", () => {
  const saved = createHeadlessGame({ worldSeed: 19, initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint();
  const fast = structuredClone(saved.state), reference = structuredClone(saved.state);
  refreshIntelligence(fast); refreshIntelligence(reference, false, { disableSharedSources: true });
  assert.equal(stateDigest(fast), stateDigest(reference));
  for (const faction of fast.factions) assert.deepEqual(getAllIntelEntityViews(fast, faction.id), getAllIntelEntityViews(reference, faction.id));
  const oldLeaderIds = fast.leaders.filter((leader) => leader.factionId === 0 && leader.status === "pool").map((leader) => leader.id);
  const recruited = fast.leaders.find((leader) => leader.factionId === 0 && leader.status === "recruited")!;
  const foreign = fast.intelligenceByFaction[0].entities["faction:1"];
  // A remembered foreign fact must not be pruned just because it is old.
  foreign.fields["leaders.id:old-foreign.name"] = { value: "Remembered", observedAtYear: fast.clock.year, sourceIds: ["historical-report"] };
  const fieldCounts = [];
  for (let cohort = 1; cohort <= 12; cohort++) {
    fast.clock.year += LEADER_POOL_DAYS / GAME_DAYS_PER_YEAR;
    fast.leaders = refreshLeaderPool(fast.leaders, [0, 1], fast.clock.year * GAME_DAYS_PER_YEAR, fast.clock.year);
    refreshIntelligence(fast);
    const ledger = fast.intelligenceByFaction[0].entities["faction:0"].fields;
    fieldCounts.push(Object.keys(ledger).filter((key) => key.startsWith("leaders.")).length);
    assert.ok(!Object.keys(ledger).some((key) => oldLeaderIds.some((id) => key.startsWith(`leaders.id:${id}.`))));
    assert.ok(Object.keys(ledger).some((key) => key.startsWith(`leaders.id:${recruited.id}.`)));
  }
  assert.ok(Math.max(...fieldCounts) - Math.min(...fieldCounts) < 20, "roster metadata does not grow by a whole pool every refresh");
  assert.ok(foreign.fields["leaders.id:old-foreign.name"]);
});

for (const warTag of [true, false]) test(`AI diagnostics leave the game unchanged with war declarations ${warTag ? "on" : "off"}`, () => {
  const saved = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint();
  if (!warTag) saved.state.aiSettings = { allowWarDeclarations: false };
  let turns = 0;
  const options = { checkpoint: saved, stepMs: 24000, enableActiveAi: true, enablePassiveAi: true, activeFactionIds: [0] };
  const plain = createHeadlessGame(options);
  const logged = createHeadlessGame({ ...options, onAiDecision: (record) => { turns++; assert.equal(record.warTag, warTag); } });
  for (let day = 0; day < 3; day++) { plain.step(); logged.step(); }
  assert.ok(turns >= 6);
  assert.equal(plain.digest(), logged.digest());
});

test("adaptive scheduling keeps hostile contact on production cadence and bounds travel", () => {
  const saved = prepareScenario("combat-repair", { initialWorld: { starCount: 8, factionCount: 2 } });
  assert.deepEqual(campaignStep(saved.state, 24000, 24000), { ms: 100, reason: "combat-production-cadence" });
  saved.state.diplomacy.wars = [];
  const fleet = saved.state.fleets[0];
  fleet.movementPlan = { destinationStarId: 2, startedAtYear: saved.state.clock.year, endsAtYear: saved.state.clock.year + 0.25 / 360, totalDays: 0.25,
    segments: [{ kind: "system", fromStarId: 0, toStarId: 2, startYear: saved.state.clock.year, endYear: saved.state.clock.year + 0.25 / 360, from: fleet.systemPosition, to: fleet.systemPosition }] };
  assert.equal(campaignStep(saved.state, 24000, 24000).ms, 6000);
});

test("planet manager hides rival worker locks in controlled systems and retains owned planets under occupation", () => {
  const saved = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint();
  const core = createGameCore(saved.game, createMemoryAuth(), { initialState: saved.state, now: () => saved.nowMs });
  const own = core.context.state.planetStates.find((planet) => planet.ownerId === 0)!;
  const home = own.starId;
  own.ownerId = 1;
  own.jobLocks = [{ job: "miner", allocations: [{ speciesId: own.speciesPopulations[0].speciesId, population: 123456 }] }];
  core.context.refreshDiscovery();
  const rival = createAiObservation(core.context, 0).planets.planets.find((entry) => entry.planetState.id === own.id)!;
  assert.notDeepEqual(rival.planetState.jobLocks, own.jobLocks);
  own.ownerId = 0;
  core.context.state.starOwnership[home] = 1;
  const base = core.context.state.starbases.find((entry) => entry.starId === home)!; base.ownerId = 1;
  core.context.refreshDiscovery();
  const occupied = createAiObservation(core.context, 0).planets.planets.find((entry) => entry.planetState.id === own.id)!;
  assert.ok(occupied);
  assert.deepEqual(occupied.planetState.jobLocks, own.jobLocks);
});

test("market telemetry retains distinct transactions with identical timestamps and avoids re-logging them", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "stellarfronts-telemetry-"));
  try {
    const game = createHeadlessGame({ initialWorld: { starCount: 6, factionCount: 2 } });
    const recorder = createCampaignTelemetry(directory, game.diagnosticState());
    for (let i = 0; i < 2; i++) assert.equal(game.act(game.createAiActor(0), { type: "marketTrade", tradeType: "buy", resourceId: "minerals", amount: 2 }).ok, true);
    recorder.step(game.diagnosticState(), 0, 0, 1, "test");
    recorder.step(game.diagnosticState(), 0, 0, 1, "test");
    const records = readFileSync(path.join(directory, "market.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(records.length, 2); assert.equal(records[0].timestamp, records[1].timestamp);
    assert.ok(records.every((entry) => entry.feePaid > 0 && entry.totalEnergyDelta < 0));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
