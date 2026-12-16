import { invasionObserver, type InvasionHistory } from "./invasions";
import { seatStrategy, type StrategyChoice, type Strategy } from "../game/active-policy";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";
import { serialize, deserialize } from "node:v8";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { RESOURCE_KINDS } from "../../src/data/Economy";
import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import { campaignSample } from "../game/active-lab";
import { measureSettlements, type SettlementHistory } from "./settlements";
import { createHeadlessGame, stateDigest, type GameCheckpoint } from "../game/headless-game";
import type { GameState } from "../game/types";
import { decisionAt, nextStep, seatActivity, GAME_DAYS_PER_REAL_DAY, REAL_DAY_MS,
  type Activity, type Profile, type SeatActivity } from "./schedule";

export interface Experiment {
  seed: number;
  stars: number;
  countries: number;
  activity: Activity;
  strategy?: StrategyChoice;
  strategyRotation?: number;
  rotation: number;
  profile: Profile;
  wars: boolean;
  gameDays: number;
  sampleGameDays: number;
  checkpointGameDays: number;
}
export interface RunRequest {
  experiment: Experiment;
  source: string;
  directory: string;
  resume?: boolean;
}
export const EPOCH_MS = 1_700_000_000_000;
const FORMAT = 1;

export function atomicWrite(file: string, value: string | Buffer) {
  writeFileSync(file + ".part", value);
  renameSync(file + ".part", file);
}
export function json(value: unknown) { return JSON.stringify(value, null, 2) + "\n"; }

function initializeStats(activities: SeatActivity[], strategies: Strategy[]) {
  return {
    steps: 0, accepted: 0, rejected: 0, systemsChanged: 0, previousOwners: [] as number[],
    previousWarState: "", priorReportIds: [] as string[],
    settlements: {} as SettlementHistory,
    invasions: {} as InvasionHistory,
    intervals: {} as Record<string, { steps: number; days: number; ms: number }>,
    seats: activities.map((activity, id) => ({
      id, activity, strategy: strategies[id], decisions: 0, visits: 0, accepted: 0, rejected: 0,
      migration: { internal: 0, arrivals: 0, departures: 0, fromCrowded: 0 },
      orders: {} as Record<string, number>, rejections: {} as Record<string, number>,
      unlocked: {} as Record<string, number>, depletedDays: {} as Record<string, number>,
      famineDays: 0, shortageDays: 0, firstOutpost: null as number | null,
      firstColony: null as number | null, firstHull: {} as Record<string, number>,
    })),
  };
}
type Stats = ReturnType<typeof initializeStats>;

export function sampleState(state: Readonly<GameState>, stats: Stats, day: number) {
  const sample = campaignSample(state, stats.seats.map((s) => s.id), day);
  return {
    ...sample, realDays: day / GAME_DAYS_PER_REAL_DAY,
    factions: sample.factions.map((entry) => {
      const planets = state.planetStates.filter((p) => p.ownerId === entry.id && p.isHabited);
      const ships = state.ships.filter((s) => s.ownerId === entry.id);
      const seat = stats.seats[entry.id];
      const technology = state.factionTechnologies.find((t) => t.factionId === entry.id)!;
      return {
        ...entry, activity: seat.activity, strategy: seat.strategy, visits: seat.visits, decisions: seat.decisions,
        accepted: seat.accepted, rejected: seat.rejected, famineDays: seat.famineDays,
        depletedDays: seat.depletedDays, shortageDays: seat.shortageDays,
        migration: seat.migration,
        tech: technology.activeTechId ?? null, unlocked: technology.completedTechIds,
        completedOutposts: state.starbases.filter((b) => b.ownerId === entry.id && b.status === "online").length,
        shipKinds: Object.fromEntries([...new Set(ships.map((s) => s.shipKind))].map((kind) =>
          [kind, ships.filter((s) => s.shipKind === kind).length])),
        worlds: planets.map((p) => ({
          id: p.id, population: p.population, stability: p.economy.stability, housing: p.economy.housing,
          habitability: p.habitability, net: p.economy.net, crime: p.economy.crime,
          employed: p.economy.employedPopulation, unemployed: p.economy.unemployedPopulation,
          capacity: p.economy.populationGrowth.capacity, species: p.speciesPopulations,
          jobs: p.economy.jobCapacity, netGrowth: p.economy.populationGrowth.netPerWeek,
          districts: p.builtDistricts, buildings: p.buildings, urban: p.urbanSubDistricts,
        })),
      };
    }),
  };
}
export type BalanceSample = ReturnType<typeof sampleState>;

interface Recovery {
  format: number;
  sourceHash: string;
  experiment: Experiment;
  checkpoint: GameCheckpoint;
  stats: Stats;
  journalBytes: number;
  nextSample: number;
  nextCheckpoint: number;
  runtimeMs: number;
  digest: string;
}

/** Durable recovery uses V8's structured clone format. This preserves undefined
 * keys and object identity. Only load your own local, same-version lab output. */
export function readRecovery(file: string): Recovery {
  const record = deserialize(gunzipSync(readFileSync(file))) as Recovery;
  if (record.format !== FORMAT || record.digest !== stateDigest(record.checkpoint.state)) {
    throw new Error("Unrecognized or damaged laboratory checkpoint.");
  }
  return record;
}

function sourceHash(source: string) { return source.split("+source:").at(-1)!; }

export function runExperiment(request: RunRequest, onCheckpoint?: (day: number) => void) {
  const { directory, experiment: ex, source } = request;
  const recoveryPath = path.join(directory, "checkpoint.v8.gz");
  const journal = path.join(directory, "trajectory.jsonl.gz");
  const started = performance.now();
  mkdirSync(directory, { recursive: true });
  const restored = request.resume && existsSync(recoveryPath) ? readRecovery(recoveryPath) : null;
  if (restored) {
    if (restored.sourceHash !== sourceHash(source) || source === "unavailable"
      || JSON.stringify(restored.experiment) !== JSON.stringify(ex)) throw new Error("Source or experiment differs from the saved checkpoint.");
    const size = statSync(journal).size;
    if (size < restored.journalBytes) throw new Error("The trajectory is shorter than its checkpoint.");
    // A kill between journal append and atomic checkpoint publication may
    // leave an uncommitted tail. Only discard that tail on explicit resume.
    if (size > restored.journalBytes) truncateSync(journal, restored.journalBytes);
  } else {
    if (existsSync(recoveryPath) || existsSync(journal)) throw new Error("Experiment output exists. Use a new directory or --resume.");
  }
  const elapsed = () => (restored?.runtimeMs ?? 0) + performance.now() - started;
  const initial = restored?.checkpoint ?? createHeadlessGame({
    worldSeed: ex.seed, simulationSeed: (ex.seed ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: ex.stars, factionCount: ex.countries }, epochMs: EPOCH_MS,
  }).exportCheckpoint();
  if (initial.state.factions.length !== ex.countries || !initial.state.factions.every((f, index) => f.id === index)) {
    throw new Error("Generator did not create the requested country seats.");
  }
  if (!restored) initial.state.aiSettings = { allowWarDeclarations: ex.wars };
  const activities = initial.state.factions.map((f) => seatActivity(ex.activity, f.id, ex.rotation));
  const distinct = [...new Set(activities)];
  const strategies = activities.map((_, id) => seatStrategy(id, ex.strategy, ex.strategyRotation));
  const stats = restored?.stats ?? initializeStats(activities, strategies);
  const endMs = ex.gameDays * REAL_MS_PER_GAME_DAY;
  let nextSample = restored?.nextSample ?? ex.sampleGameDays;
  let nextCheckpoint = restored?.nextCheckpoint ?? ex.checkpointGameDays;
  let day = (initial.nowMs - EPOCH_MS) / REAL_MS_PER_GAME_DAY;
  let pending: string[] = [];
  function record(type: string, data: unknown) { pending.push(JSON.stringify({ day, type, data })); }
  const game = createHeadlessGame({
    checkpoint: initial, stepMs: REAL_DAY_MS, enableActiveAi: true, activeFactionIds: stats.seats.map(({ id }) => id),
    laboratory: {
      profile: ex.profile, resume: !!restored, strategies,
      onGroundBattle: invasionObserver(stats.invasions, () => day, (event) => record("invasion", event)),
      onMigration: (from, to, people, crowded) => {
        const source = stats.seats[from].migration;
        if (from === to) source.internal += people;
        else {
          source.departures += people;
          stats.seats[to].migration.arrivals += people;
        }
        if (crowded) source.fromCrowded += people;
      },
      orderLimit: (id, nowMs) => {
        const window = decisionAt(activities[id], nowMs - EPOCH_MS);
        if (!window) return 0;
        stats.seats[id].decisions++;
        if (window.visit) stats.seats[id].visits++;
        return window.commands;
      },
    },
    onAiAction: ({ factionId, action, outcome }) => {
      const seat = stats.seats[factionId];
      const status = outcome.ok ? "accepted" : "rejected";
      seat[status]++;
      stats[status]++;
      const bucket = outcome.ok ? seat.orders : seat.rejections;
      const key = outcome.ok ? action.type : action.type + ": " + outcome.message;
      bucket[key] = (bucket[key] ?? 0) + 1;
      record("order", { factionId, action, ok: outcome.ok, message: outcome.message });
    },
  });
  const state = game.diagnosticState();
  if (restored && restored.digest !== game.digest()) throw new Error("Restoring a checkpoint changed its contents.");

  function measure(delta: number) {
    measureSettlements(stats.settlements, state.planetStates, day, delta);
    const hungry = new Set(state.planetStates.filter((p) => p.isHabited && p.economy.populationDecline.active
      && p.economy.populationDecline.cause === "famine").map((p) => p.ownerId));
    for (const economy of state.factionEconomies) {
      const seat = stats.seats[economy.factionId];
      let shortage = false;
      for (const resource of RESOURCE_KINDS) {
        const amount = economy.stockpiles[resource];
        const flow = economy.monthlyDelta[resource];
        if (!Number.isFinite(amount) || !Number.isFinite(flow) || amount < -1e-6) {
          throw new Error(`Invalid ${resource} for country ${seat.id} on game day ${day}.`);
        }
        if (amount <= 1e-6 && flow < -1e-6) {
          seat.depletedDays[resource] = (seat.depletedDays[resource] ?? 0) + delta;
          shortage = true;
        }
      }
      if (hungry.has(seat.id)) seat.famineDays += delta;
      if (shortage) seat.shortageDays += delta;
      if (seat.firstColony === null && state.planetStates.filter((p) => p.isHabited && p.ownerId === seat.id).length > 1) seat.firstColony = day;
      if (seat.firstOutpost === null && state.starOwnership.filter((owner) => owner === seat.id).length > 1) seat.firstOutpost = day;
    }
    for (const research of state.factionTechnologies) {
      const seat = stats.seats[research.factionId];
      for (const id of research.completedTechIds) if (seat.unlocked[id] === undefined) {
        seat.unlocked[id] = day;
        record("technology", { factionId: seat.id, id });
      }
    }
    for (const ship of state.ships) {
      const seat = stats.seats[ship.ownerId];
      if (seat && seat.firstHull[ship.shipKind] === undefined) seat.firstHull[ship.shipKind] = day;
    }
    if (stats.previousOwners.length) for (const [star, owner] of state.starOwnership.entries()) {
      if (owner === stats.previousOwners[star]) continue;
      record("ownership", { star, from: stats.previousOwners[star], to: owner });
      stats.systemsChanged++;
    }
    stats.previousOwners = [...state.starOwnership];
    const wars = JSON.stringify(state.diplomacy.wars.map((w) => [w.id, w.attackerFactionId, w.defenderFactionId, w.endedAtYear]));
    if (wars !== stats.previousWarState) { record("wars", state.diplomacy.wars); stats.previousWarState = wars; }
    const previous = new Set(stats.priorReportIds);
    for (const report of state.combatReports) if (!previous.has(report.id)) record("battle", report);
    stats.priorReportIds = state.combatReports.map((report) => report.id);
  }

  function publish() {
    const lines = pending.join("\n") + "\n";
    const checkpoint = game.exportCheckpoint();
    const recovery: Recovery = {
      format: FORMAT, sourceHash: sourceHash(source), experiment: ex, checkpoint, stats, nextSample, nextCheckpoint,
      journalBytes: 0, runtimeMs: elapsed(), digest: game.digest(),
    };
    const member = gzipSync(lines);
    if (!existsSync(recoveryPath)) {
      // Preserve an initial image even if a long campaign fails on the first step.
      atomicWrite(journal, member);
    } else appendFileSync(journal, member);
    recovery.journalBytes = statSync(journal).size;
    atomicWrite(recoveryPath, gzipSync(serialize(recovery), { level: 2 }));
    pending = [];
    atomicWrite(path.join(directory, "progress.json"), json({
      day, realDays: day / GAME_DAYS_PER_REAL_DAY, runtimeMs: elapsed(), accepted: stats.accepted,
      rejected: stats.rejected, digest: recovery.digest, steps: stats.steps, journalBytes: recovery.journalBytes,
    }));
    onCheckpoint?.(day);
  }

  if (!restored) {
    record("map", { stars: state.stars.map(({ id, name, x, z }) => ({ id, name, x, z })), hyperlanes: state.hyperlanes,
      factions: state.factions.map(({ id, name, homeStarId }) => ({ id, name, homeStarId })) });
    measure(0);
    record("sample", sampleState(state, stats, 0));
    game.advanceRealTime(0);
    publish();
  }
  // Recording frequency must never create a simulation step. Checkpoints
  // and samples attach to the first naturally reached interval at/after due.
  while (game.now() - EPOCH_MS < endMs) {
    const cursor = game.now() - EPOCH_MS;
    const stop = Math.min(endMs, (Math.floor(cursor / REAL_DAY_MS) + 1) * REAL_DAY_MS);
    const { ms, reason } = nextStep(state, ex.profile, cursor, stop, distinct);
    if (!Number.isSafeInteger(ms) || ms < 1) throw new Error("Invalid schedule interval.");
    day = (cursor + ms) / REAL_MS_PER_GAME_DAY;
    const before = performance.now();
    game.step(ms);
    const interval = stats.intervals[reason] ??= { steps: 0, days: 0, ms: 0 };
    interval.steps++;
    interval.ms += performance.now() - before;
    interval.days += ms / REAL_MS_PER_GAME_DAY;
    stats.steps++;
    measure(ms / REAL_MS_PER_GAME_DAY);
    const isRealDay = (cursor + ms) % REAL_DAY_MS === 0;
    const last = cursor + ms === endMs;
    if (day >= nextSample || isRealDay || last) {
      record("sample", sampleState(state, stats, day));
      while (nextSample <= day) nextSample += ex.sampleGameDays;
    }
    if (day >= nextCheckpoint || last) {
      while (nextCheckpoint <= day) nextCheckpoint += ex.checkpointGameDays;
      publish();
    }
  }
  const { previousOwners, previousWarState, priorReportIds, ...metrics } = stats;
  const activeWars = state.diplomacy.wars.filter((w) => w.endedAtYear == null).length;
  const summary = {
    warCounts: { started: state.diplomacy.wars.length, ended: state.diplomacy.wars.length - activeWars, active: activeWars },
    format: FORMAT, source, node: process.version, experiment: ex, actualStars: state.stars.length,
    day, realDays: day / GAME_DAYS_PER_REAL_DAY, runtimeMs: elapsed(), digest: game.digest(),
    gameplayDigest: createHash("sha256").update(JSON.stringify({ ...state, intelligenceByFaction: {} })).digest("hex"),
    ...metrics, final: sampleState(state, stats, day),
  };
  atomicWrite(path.join(directory, "summary.json"), json(summary));
  return summary;
}
export type RunSummary = ReturnType<typeof runExperiment>;
