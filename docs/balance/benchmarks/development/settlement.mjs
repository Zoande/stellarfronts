// Use node --import tsx settlement.mjs <output> run [run...] from this directory.
// Compare peaceful runs. A transfer closes the founding country's account.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { materialValue } from "../../../../server/balance/settlements.ts";
import { getCapitalUpgradePopulationThreshold } from "../../../../src/data/Economy.ts";
const root = new URL("../../runs/", import.meta.url);
const [output, ...names] = process.argv.slice(2);
if (!names.length) throw Error("Supply output label and campaign names");
function median(values) {
  const sorted = values.slice().sort((a,b) => a-b), n = sorted.length;
  return n ? (sorted[Math.floor((n-1)/2)] + sorted[Math.floor(n/2)]) / 2 : null;
}
const sum = values => values.reduce((a,b) => a+b, 0);
const count = (values, f) => values.filter(f).length;
function settlements(worlds) {
  const ages = worlds.filter(w => w.history?.founded && w.history.lost == null);
  const mature = ages.filter(w => w.age >= 7);
  const accounts = rows => {
    const earned = w => w.history.output - w.history.ship - w.history.construction;
    return {
      count: rows.length, age: median(rows.map(w => w.age)),
      built: count(rows, w => w.history.construction > 0),
      firstSurplus: count(rows, w => w.history.firstSurplus != null),
      firstPayback: count(rows, w => w.history.firstPayback != null),
      positiveNow: count(rows, w => w.history.monthly > 0),
      repaidNow: count(rows, w => earned(w) >= 0),
      medianBalance: median(rows.map(earned)), totalBalance: sum(rows.map(earned)),
      monthlyOutput: sum(rows.map(w => w.history.monthly)), science: sum(rows.map(w => w.history.research)),
      population: sum(rows.map(w => w.population)),
    };
  };
  return { all: accounts(ages), mature: accounts(mature),
    bySuitability: [
      accounts(mature.filter(w => w.history.habitability < 50)),
      accounts(mature.filter(w => w.history.habitability >= 50 && w.history.habitability < 70)),
      accounts(mature.filter(w => w.history.habitability >= 70)),
    ] };
}
function compare(runs) {
  const factions = runs.flatMap(r => r.final.factions);
  const worlds = runs.flatMap(r => r.final.factions.flatMap(f => f.worlds.map(w => {
    const history = r.settlements[w.id];
    return { ...w, history, level: w.buildings.city.find(b => b?.kind === "planetaryCapital")?.level,
      age: (r.day - history?.founded) / 3600 };
  })));
  const buildings = worlds.flatMap(w => [...Object.values(w.buildings).flat(), ...w.urban.flatMap(u => u.buildings)]).filter(Boolean);
  const byCountry = f => median(factions.map(f));
  const levels = rows => [1,2,3,4,5].map(level => count(rows, w => w.level === level));
  return {
    samples: runs.map(r => [r.experiment.seed, r.realDays]), countries: factions.length,
    systemMedian: byCountry(f => f.systems), colonies: worlds.length, levels: levels(worlds),
    eligibleByPopulation: [2,3,4,5].map(tier => levels(worlds.filter(w => w.population >= getCapitalUpgradePopulationThreshold(tier)))),
    buildings: buildings.length, upgraded: count(buildings, b => b.level > 1),
    upgradeOrders: sum(runs.flatMap(r => r.seats.map(s => s.orders.upgradePlanetBuilding ?? 0))),
    income: byCountry(f => materialValue(f.income)), alloys: byCountry(f => f.income.alloys),
    population: byCountry(f => f.population), overCapacity: count(worlds, w => w.population > w.capacity),
    technology: byCountry(f => f.technologies), ships: byCountry(f => f.ships),
    power: byCountry(f => f.militaryPower), medianStability: median(worlds.map(w => w.stability)),
    shortageHours: sum(factions.map(f => f.shortageDays / 150)), famineHours: sum(factions.map(f => f.famineDays / 150)),
    shortageCountries: count(factions, f => f.shortageDays > 0), settlements: settlements(worlds),
  };
}
const data = names.map(name => {
  const dir = new URL(name + "/", root);
  const runs = readdirSync(dir).filter(id => id.startsWith("seed-")).map(id => JSON.parse(readFileSync(new URL(id + "/summary.json", dir))));
  if (!runs.length) throw Error("Missing campaigns " + name);
  const result = compare(runs);
  const { levels, eligibleByPopulation, upgraded, income, shortageHours, population, technology, power } = result;
  console.log(name, levels, "≥5B", eligibleByPopulation[0], upgraded, Math.round(income), shortageHours, Math.round(population/1e9), technology, power);
  return { name, ...result, individual: runs.map(r => compare([r])) };
});
writeFileSync(new URL(output + ".json", import.meta.url), JSON.stringify(data, null, 2)+"\n");
