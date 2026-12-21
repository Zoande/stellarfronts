// node docs/balance/benchmarks/visits/compare.mjs m10-casual m10-checkins m10-weekend
import { createReadStream, readFileSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";

const DAYS_PER_HOUR = 150; // game days in one real hour at standard speed
const DAY = DAYS_PER_HOUR * 24;
const rounded = value => Math.round(value * 1000) / 1000;
const sum = numbers => numbers.reduce((a, b) => a + b, 0);
function median(numbers) {
  const values = numbers.toSorted((a, b) => a - b);
  return rounded((values[Math.floor(values.length / 2)] + values[Math.ceil(values.length / 2) - 1]) / 2);
}

function measureGap(samples, id, firstDay, length) {
  // First observation after 22:00 local. The returning player may already have
  // spent supplies at the end of the gap. Depletion uses the integrated counters.
  const before = samples.find(s => s.day > (firstDay - 9 / 24) * DAY);
  const end = samples.find(s => s.day === (firstDay + length) * DAY);
  if (!before || !end || before.day >= end.day) throw Error("The gap needs finer sampling.");
  const a = before.data.factions[id], b = end.data.factions[id];
  const hours = rounded((b.shortageDays - a.shortageDays) / DAYS_PER_HOUR);
  const depleted = Object.entries(b.depletedDays).flatMap(([kind, days]) => {
    const duration = days - (a.depletedDays[kind] ?? 0);
    if (duration <= 0) return [];
    return [{ kind, hours: rounded(duration / DAYS_PER_HOUR), initialStock: rounded(a.stockpiles[kind]),
      initialMonthlyNet: rounded(a.income[kind]), minimumMonthlyNet: rounded(Math.min(...samples
        .filter(s => s.day >= before.day && s.day < end.day).map(s => s.data.factions[id].income[kind]))) }];
  });
  return { firstDay, scheduledHours: 9 + length * 24, sampledHours: rounded((end.day - before.day) / DAYS_PER_HOUR),
    shortageHours: hours, famineHours: rounded((b.famineDays - a.famineDays) / DAYS_PER_HOUR), depleted };
}

async function measure(dir) {
  const { experiment: ex, source } = JSON.parse(readFileSync(dir + "/summary.json"));
  const lines = createInterface({ input: createReadStream(dir + "/trajectory.jsonl.gz").pipe(createGunzip()), crlfDelay: Infinity });
  const samples = [], trades = new Map();
  for await (const line of lines) {
    const row = JSON.parse(line);
    if (row.type === "sample") samples.push(row);
    if (row.type === "order" && row.data.ok && row.data.action.type === "marketTrade")
      trades.set(row.data.factionId, (trades.get(row.data.factionId) ?? 0) + 1);
  }
  if (samples.at(-1)?.day !== ex.gameDays) throw Error("Incomplete campaign");
  return samples.at(-1).data.factions.map(f => {
    const gaps = [];
    if (f.activity === "absent") for (let week = 0; week < ex.gameDays / DAY; week += 14) {
      for (const [d, days] of [[6, 1], [12, 2]]) if ((week + d + days) * DAY <= ex.gameDays)
        gaps.push(measureGap(samples, f.id, week + d, days));
    }
    const warships = sum(["corvette", "destroyer", "cruiser", "battleship"].map(k => f.shipKinds[k] ?? 0));
    return { seed: ex.seed, source: source.split("+")[0], id: f.id, strategy: f.strategy, activity: f.activity,
      days: ex.gameDays / DAY, visits: f.visits, accepted: f.accepted, rejected: f.rejected,
      trades: trades.get(f.id) ?? 0, colonies: f.colonies, systems: f.systems, warships,
      populationBillions: rounded(f.population / 1e9), technologies: f.technologies,
      shortageHours: rounded(f.shortageDays / DAYS_PER_HOUR), famineHours: rounded(f.famineDays / DAYS_PER_HOUR), gaps };
  });
}
const results = [];
for (const name of process.argv.slice(2)) {
  const path = "docs/balance/runs/" + name;
  const rows = [];
  for (const d of readdirSync(path).filter(n => n.startsWith("seed-")).sort()) rows.push(...await measure(path + "/" + d));
  if (!rows.length) throw Error("Empty campaign");
  const gaps = rows.flatMap(r => r.gaps);
  const metrics = ["systems", "colonies", "populationBillions", "warships", "technologies", "visits", "accepted", "rejected", "trades"];
  results.push({ name, seats: rows.length, retained: rows.filter(r => r.colonies > 0).length,
    shortageSeats: rows.filter(r => r.shortageHours > 0).length, shortageHours: rounded(sum(rows.map(r => r.shortageHours))),
    famineHours: rounded(sum(rows.map(r => r.famineHours))),
    gaps: gaps.length, shortageGaps: gaps.filter(g => g.shortageHours > 0).length,
    shortageDuringGaps: rounded(sum(gaps.map(g => g.shortageHours))),
    medians: Object.fromEntries(metrics.map(m => [m, median(rows.map(r => r[m]))])), rows });
}
console.log(JSON.stringify(results, null, 2));
