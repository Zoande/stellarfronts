import { invasionTotals } from "./invasions";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { Experiment, BalanceSample, RunSummary } from "./experiment";
import { GAME_DAYS_PER_REAL_DAY } from "./schedule";

export interface GalaxyMap {
  stars: Array<{ id: number; x: number; z: number; name: string }>;
  hyperlanes: Array<[number, number]>;
  factions: Array<{ id: number; name: string; homeStarId: number }>;
}
export interface RecordedOrder {
  day: number;
  factionId: number;
  action: { type: string; [key: string]: unknown };
  ok: boolean;
  message?: string;
}
export interface RecordedRun {
  label: string;
  map: GalaxyMap;
  mapHash: string;
  summary: RunSummary;
  samples: BalanceSample[];
  orders: RecordedOrder[];
  battles: number;
  warStarts: number[];
}

function readSeed(directory: string, label: string, experiment: Experiment): RecordedRun {
  const summary: RunSummary = JSON.parse(readFileSync(path.join(directory, "summary.json"), "utf8"));
  if (summary.format !== 1 || summary.day !== experiment.gameDays
    || JSON.stringify(summary.experiment) !== JSON.stringify(experiment)) throw new Error("Incomplete or mismatched summary in " + directory);
  const samples: BalanceSample[] = [];
  const orders: RecordedOrder[] = [];
  const wars = new Map<string, number>();
  let battles = 0;
  let map: GalaxyMap | undefined;
  const rows = gunzipSync(readFileSync(path.join(directory, "trajectory.jsonl.gz"))).toString("utf8").trim().split("\n");
  for (const row of rows) {
    const { day, type, data } = JSON.parse(row);
    if (type === "sample") samples.push(data);
    if (type === "order") orders.push({ day, ...data });
    if (type === "battle") battles++;
    if (type === "map") map = data;
    if (type === "wars") for (const war of data) if (!wars.has(war.id)) wars.set(war.id, day);
  }
  if (!map || map.stars.length !== summary.actualStars || samples[0]?.day !== 0 || samples.at(-1)?.day !== summary.day
    || orders.length !== summary.accepted + summary.rejected || samples.some((s, i) => s.factions.length !== experiment.countries
      || (i > 0 && s.day <= samples[i - 1].day))) throw new Error("Incomplete trajectory in " + directory);
  const mapHash = createHash("sha256").update(JSON.stringify([map.stars.map((s) => [s.id, s.x, s.z]),
    map.hyperlanes, map.factions.map((f) => [f.id, f.homeStarId])])).digest("hex");
  return { label, map, mapHash, summary, samples, orders, battles, warStarts: [...wars.values()] };
}

/** Read the declared seeds, never a successful subset selected by directory glob. */
export function readBatch(directory: string, label = path.basename(directory)) {
  const manifest: { format: number; experiments: Experiment[]; source: string } =
    JSON.parse(readFileSync(path.join(directory, "batch.json"), "utf8"));
  if (manifest.format !== 1 || !manifest.experiments.length) throw new Error("Unknown or empty batch.");
  const seeds = new Set<number>();
  return manifest.experiments.map((experiment) => {
    if (seeds.has(experiment.seed)) throw new Error("Duplicate seed in " + directory);
    seeds.add(experiment.seed);
    const run = readSeed(path.join(directory, "seed-" + experiment.seed), label, experiment);
    if (manifest.source.split("+source:").at(-1) !== run.summary.source.split("+source:").at(-1)) {
      throw new Error("Run and batch source differ in " + directory);
    }
    return run;
  });
}

/** Linearly interpolated empirical quantiles, including very small samples.
 * These describe seats. Countries sharing a galaxy are not independent trials. */
export function spread(values: number[]) {
  if (values.length === 0 || !values.every(Number.isFinite)) throw new Error("Expected a non-empty, finite sample.");
  const sorted = [...values].sort((a, b) => a - b);
  function percentile(p: number) {
    const index = p * (sorted.length - 1);
    const lower = Math.floor(index);
    return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
  }
  return { min: sorted[0], p10: percentile(0.1), median: percentile(0.5), p90: percentile(0.9), max: sorted.at(-1)! };
}

type Country = BalanceSample["factions"][number];
const percent = (n: number, d: number) => d > 0 ? 100 * n / d : 0;
export function metrics(f: Country, day: number) {
  const navy = ["corvette", "destroyer", "cruiser", "battleship"].reduce((n, kind) => n + (f.shipKinds[kind] ?? 0), 0);
  return {
    systems: f.systems, colonies: f.colonies, billions: f.population / 1e9, unemployedPct: percent(f.unemployed, f.population),
    tech: f.technologies, ships: f.ships, navy, durability: f.militaryPower, armies: f.mobileArmies, crew: f.crew,
    shortagePct: percent(f.shortageDays, day), faminePct: percent(f.famineDays, day),
    food: f.income.food, energy: f.income.energy, minerals: f.income.minerals, goods: f.income.goods,
    alloys: f.income.alloys, research: f.income.research, rejectedPct: percent(f.rejected, f.accepted + f.rejected),
    ordersPerVisit: f.visits ? (f.accepted + f.rejected) / f.visits : 0,
    imports: f.imports, exports: f.exports,
  };
}
export type Metrics = ReturnType<typeof metrics>;
type Measure = keyof Metrics;
export type Distribution = { [K in Measure]: ReturnType<typeof spread> };
function distribution(entries: Metrics[]) {
  return Object.fromEntries((Object.keys(entries[0]) as Measure[]).map((metric) =>
    [metric, spread(entries.map((entry) => entry[metric]))])) as Distribution;
}
function sampleAt(run: RecordedRun, day: number) {
  const sample = run.samples.find((s) => s.day === day);
  if (!sample) throw new Error(`Missing exact sample for ${run.label} at game day ${day}.`);
  return sample;
}
function horizons(last: number) {
  return [...new Set([0, 1, 3, 7, 14, 21, 30, 45, 60].map((n) => n * GAME_DAYS_PER_REAL_DAY)
    .filter((d) => d <= last).concat(last))];
}

export function cohort(runs: RecordedRun[]) {
  const first = runs[0];
  const { seed, ...settings } = first.summary.experiment;
  for (const run of runs) {
    const { seed: otherSeed, ...otherSettings } = run.summary.experiment;
    if (JSON.stringify(settings) !== JSON.stringify(otherSettings)) throw new Error("A cohort requires a single set of experiment settings.");
  }
  const timeSeries = horizons(settings.gameDays).map((day) => {
    const galaxies = runs.map((r) => sampleAt(r, day));
    const seats = galaxies.flatMap((s) => s.factions);
    const samples = seats.map((s) => metrics(s, day));
    const byStrategy = [...new Set(seats.map((s) => s.strategy).filter(Boolean))].map((strategy) => {
      const group = samples.filter((_, i) => seats[i].strategy === strategy);
      return { strategy, seats: group.length, stats: distribution(group) };
    });
    const byActivity = [...new Set(seats.map((s) => s.activity))].map((activity) => {
      const group = samples.filter((_, i) => seats[i].activity === activity);
      return { activity, seats: group.length, stats: distribution(group) };
    });
    const activeWars = galaxies.reduce((n, s) => n + s.wars.length, 0);
    const warsStarted = runs.reduce((n, r) => n + r.warStarts.filter((d) => d <= day).length, 0);
    return {
      realDays: day / GAME_DAYS_PER_REAL_DAY, gameDays: day, countries: seats.length,
      anyFamine: seats.filter((s) => s.famineDays > 0).length,
      inFamine: seats.filter((s) => s.famine).length,
      noNavy: samples.filter((s) => s.navy === 0).length,
      sovereign: seats.filter((s) => s.colonies > 0).length,
      activeWars, warsStarted, warsEnded: warsStarted - activeWars,
      claimedPct: spread(galaxies.map((s) => percent(s.owners.filter((id) => id >= 0).length, s.owners.length))),
      stats: distribution(samples), byStrategy, byActivity: byActivity.length > 1 ? byActivity : [],
    };
  });
  const seats = runs.flatMap((run) => run.summary.seats);
  function milestone(times: Array<number | null | undefined>) {
    const reached = times.filter((n): n is number => n !== null && n !== undefined);
    return { reached: reached.length, of: times.length, realDaysAmongReaching: reached.length
      ? spread(reached.map((t) => t / GAME_DAYS_PER_REAL_DAY)) : null };
  }
  const techIds = [...new Set(seats.flatMap((s) => Object.keys(s.unlocked)))].sort();
  const ships = [...new Set(seats.flatMap((s) => Object.keys(s.firstHull)))].sort();
  const rejected: Record<string, number> = {};
  for (const seat of seats) for (const [message, count] of Object.entries(seat.rejections)) rejected[message] = (rejected[message] ?? 0) + count;
  const colonies = runs.flatMap((run) => Object.values(run.summary.settlements ?? {})).filter((row) => row.founded > 0);
  function settlementBalance(key: "atThreeDays" | "atSevenDays", days: number) {
    const mature = colonies.filter((row) => row.founded + days * GAME_DAYS_PER_REAL_DAY <= settings.gameDays);
    const balances = mature.flatMap((row) => row[key] === undefined ? [] : [row[key]]);
    return { mature: mature.length, held: balances.length, positive: balances.filter((v) => v >= 0).length,
      materials: balances.length ? spread(balances) : null };
  }
  return {
    invasions: runs.every(run => run.summary.invasions) ? invasionTotals(runs.map(run => run.summary.invasions)) : null,
    settlements: runs.every((run) => run.summary.settlements) ? {
      founded: colonies.length, lost: colonies.filter((row) => row.lost !== undefined).length,
      firstSurplus: milestone(colonies.map((row) => row.firstSurplus === undefined ? null : row.firstSurplus - row.founded)),
      firstPayback: milestone(colonies.map((row) => row.firstPayback === undefined ? null : row.firstPayback - row.founded)),
      three: settlementBalance("atThreeDays", 3), seven: settlementBalance("atSevenDays", 7),
    } : null,
    label: first.label, source: first.summary.source, seeds: runs.map((r) => r.summary.experiment.seed), settings, timeSeries,
    totals: { accepted: runs.reduce((n, r) => n + r.summary.accepted, 0), rejected: runs.reduce((n, r) => n + r.summary.rejected, 0),
      reports: runs.reduce((n, r) => n + r.battles, 0) },
    rejected, firstOutpost: milestone(seats.map((s) => s.firstOutpost)), firstColony: milestone(seats.map((s) => s.firstColony)),
    technologies: Object.fromEntries(techIds.map((id) => [id, milestone(seats.map((s) => s.unlocked[id]))])),
    hulls: Object.fromEntries(ships.map((id) => [id, milestone(seats.map((s) => s.firstHull[id]))])),
  };
}

export function pairedContrast(reference: RecordedRun[], candidate: RecordedRun[]) {
  const pairs = reference.flatMap((a) => {
    const b = candidate.find((r) => a.summary.experiment.seed === r.summary.experiment.seed && a.mapHash === r.mapHash);
    return b ? [{ a, b }] : [];
  });
  if (!pairs.length) return null;
  const last = Math.min(pairs[0].a.summary.day, pairs[0].b.summary.day);
  const timeSeries = horizons(last).filter((day) =>
    pairs.every(({ a, b }) => [a, b].every((r) => r.samples.some((s) => s.day === day)))).map((day) => {
    const differences = pairs.flatMap(({ a, b }) => {
      const left = sampleAt(a, day);
      const right = sampleAt(b, day);
      return left.factions.map((country) => {
        const before = metrics(country, day);
        const after = metrics(right.factions.find((f) => f.id === country.id)!, day);
        return Object.fromEntries((Object.keys(before) as Measure[]).map((name) => [name, after[name] - before[name]])) as Metrics;
      });
    });
    return { realDays: day / GAME_DAYS_PER_REAL_DAY, countries: differences.length, delta: distribution(differences) };
  });
  const divergence = pairs.map(({ a, b }) => {
    const n = Math.min(a.orders.length, b.orders.length);
    let common = 0;
    for (; common < n; common++) {
      const left = a.orders[common];
      const right = b.orders[common];
      if (left.day !== right.day || left.factionId !== right.factionId || left.ok !== right.ok
        || JSON.stringify(left.action) !== JSON.stringify(right.action)) break;
    }
    return {
      seed: a.summary.experiment.seed, commonOrders: common, identical: common === a.orders.length && common === b.orders.length,
      firstDifference: [a.orders[common] ?? null, b.orders[common] ?? null],
    };
  });
  return { reference: reference[0].label, candidate: candidate[0].label, pairedSeeds: pairs.length, timeSeries, divergence };
}
