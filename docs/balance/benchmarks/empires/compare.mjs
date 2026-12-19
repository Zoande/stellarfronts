// node --import tsx docs/balance/benchmarks/empires/compare.mjs <label> batch[/seed] ...
// Read completed sample boundaries, including runs still in progress.
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { metrics, spread } from "../../../../server/balance/analysis.ts";
import { materialValue } from "../../../../server/balance/settlements.ts";

const [label, ...inputs] = process.argv.slice(2);
if (!inputs.length) throw Error("Supply a label and run names");
const rows = new Map([[21, []], [45, []]]);
const sources = {};
const identities = new Set();
for (const input of inputs) {
  const [name, seed] = input.split("/");
  const dir = new URL("../../runs/" + name + "/", import.meta.url);
  const { source, experiments } = JSON.parse(readFileSync(new URL("batch.json", dir)));
  sources[name] = source;
  const chosen = experiments.filter(x => !seed || seed === String(x.seed));
  assert.ok(chosen.length);
  for (const trial of chosen) {
    const stream = createReadStream(new URL("seed-" + trial.seed + "/trajectory.jsonl.gz", dir));
    const lines = createInterface({ input: stream.pipe(createGunzip()), crlfDelay: Infinity });
    const found = new Set();
    for await (const line of lines) {
      const { type, data } = JSON.parse(line);
      if (type !== "sample" || !rows.has(data.realDays)) continue;
      assert.equal(data.day, data.realDays * 3600);
      found.add(data.realDays);
      for (const f of data.factions) {
        const key = [name, trial.seed, f.id, data.realDays].join("/");
        assert.ok(!identities.has(key), "Duplicate " + key);
        identities.add(key);
        const metricsAtDay = metrics(f, data.day);
        const mobile = ["corvette", "destroyer", "cruiser", "battleship"];
        const hulls = Object.fromEntries([...mobile, "defensePlatform"].map(k => [k, f.shipKinds[k] ?? 0]));
        rows.get(data.realDays).push({
          name, seed: trial.seed, id: f.id, activity: f.activity, strategy: f.strategy, wars: trial.wars,
          stars: data.owners.length, profile: trial.profile, countries: trial.countries,
          numbers: {
            ...metricsAtDay, ...hulls, technologyPct: (f.technologies - 6) / 41 * 100,
            alloysProduced: f.production.alloys, alloyStocks: f.stockpiles.alloys,
            production: materialValue(f.production), net: materialValue(f.income), stock: materialValue(f.stockpiles),
            armyAttack: f.armyAttack, systemShare: f.systems / data.owners.length,
            crowded: f.worlds.filter(w => w.population > w.capacity).length,
            capacityBillions: f.worlds.reduce((sum,w) => sum + w.capacity, 0) / 1e9,
            uncolonized: Number(f.colonies === 0),
          },
        });
      }
    }
    assert.equal(found.size, rows.size, "Missing sample in " + input);
  }
}

function summary(seats) {
  const keys = Object.keys(seats[0].numbers);
  const ranges = Object.fromEntries(keys.map(k => [k, spread(seats.map(s => s.numbers[k]))]));
  // Find one actual seat closest to the middle of the distribution on the
  // five requested axes. Avoid a fictitious empire that has every median.
  const axes = ["systems", "billions", "production", "tech", "durability"];
  const distance = s => axes.reduce((v,k) => {
    const { p10, median, p90 } = ranges[k];
    return v + Math.abs(s.numbers[k] - median) / Math.max(1, p90 - p10);
  }, 0);
  const index = seat => [seat.name, seat.seed, seat.id].join("/");
  const leader = k => index(seats.reduce((a,b) => a.numbers[k] >= b.numbers[k] ? a : b));
  return {
    count: seats.length, representative: index(seats.reduce((a,b) => distance(a) <= distance(b) ? a : b)),
    largestNavyByDurability: leader("durability"), largestEconomy: leader("production"), largestTerritory: leader("systems"),
    ranges,
  };
}
const report = { sources, days: {} };
for (const [day, seats] of rows) {
  const groups = Map.groupBy(seats, s => s.activity);
  const combined = summary(seats);
  const bySchedule = Object.fromEntries([...groups].map(([key, group]) => [key, summary(group)]));
  report.days[day] = { combined, bySchedule, seats };
  const selected = ["systems","colonies","billions","production","alloysProduced","technologyPct","navy","durability","battleship"];
  console.log(day, seats.length, selected.map(k => {
    const { median, max } = combined.ranges[k];
    return k + "=" + Math.round(median) + "/" + Math.round(max);
  }).join(" "));
}
writeFileSync(new URL(label + ".json", import.meta.url), JSON.stringify(report, null, 2)+"\n");
