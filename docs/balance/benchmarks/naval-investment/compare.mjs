/** Compare accepted orders, deployed forces and observed changes of owner.
 * Usage: node compare.mjs m9-cautious m9-assault m9-fortified
 * Handles historical runs that did not have explicit invasion accounting. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const classes = ["corvette", "destroyer", "cruiser", "battleship"];
const median = values => {
  const sorted = values.slice().sort((a,b) => a - b);
  return (sorted[Math.floor((values.length-1)/2)] + sorted[Math.floor(values.length/2)]) / 2;
};
const total = a => a.reduce((n, k) => n + k, 0);
function compare(name) {
  const root = new URL("../../runs/" + name + "/", import.meta.url);
  const read = file => readFileSync(new URL(file, root));
  const manifest = JSON.parse(read("batch.json"));
  const seats = [], transfers = [], groundCampaigns = [];
  for (const ex of manifest.experiments) {
    const dir = "seed-" + ex.seed + "/";
    const result = JSON.parse(read(dir + "summary.json"));
    assert.deepEqual(result.experiment, ex);
    if (result.invasions) {
      const attempts = Object.values(result.invasions);
      const groups = Map.groupBy(attempts, a => a.attacker + "/" + a.planet);
      const outcomes = group => Object.fromEntries([...Map.groupBy(group, a => a.outcome ?? "ongoing")].map(([k,g]) => [k,g.length]));
      groundCampaigns.push({ seed: ex.seed, attempts: attempts.length, outcomes: outcomes(attempts),
        planets: new Set(attempts.map(a => a.planet)).size,
        expeditions: [...groups.values()].map(g => ({
          attacker: g[0].attacker, planet: g[0].planet, attempts: g.length, outcomes: outcomes(g),
          firstDay: Math.min(...g.map(a => a.start)) / 3600, lastDay: Math.max(...g.map(a => a.start)) / 3600,
          firstUnits: g[0].attackingUnits, largest: Math.max(...g.map(a => a.attackingUnits)),
          reinforcements: total(g.map(a => a.reinforcements)),
        })) });
    }
    const orders = [], lost = new Map(), previous = new Map(), former = new Map();
    const counts = ex.countries;
    const history = Array.from({length: counts}, () => []);
    const lines = gunzipSync(read(dir + "trajectory.jsonl.gz")).toString().trim().split("\n");
    for (const line of lines) {
      const { data, type, day } = JSON.parse(line);
      if (type === "order" && data.ok) orders.push(data);
      if (type === "battle") for (const id of data.shipsLost) lost.set(id, data.ownerId);
      if (type !== "sample") continue;
      for (const f of data.factions) {
        const mobile = classes.map(k => f.shipKinds[k] ?? 0);
        history[f.id].push({day, mobile});
        for (const world of f.worlds) {
          const prior = previous.get(world.id);
          if (prior !== undefined && prior !== f.id) {
            const owners = former.get(world.id) ?? new Set();
            transfers.push({seed:ex.seed, day, id:world.id, from:prior, to:f.id, recapture:owners.has(f.id)});
            owners.add(prior);
            former.set(world.id, owners);
          }
          previous.set(world.id, f.id);
        }
      }
    }
    assert.equal(result.accepted, orders.length);
    for (const f of result.final.factions) {
      const actions = orders.filter(d => d.factionId === f.id).map(d => d.action);
      const ships = actions.filter(a => a.type === "buildPlanetShip" || a.type === "buildStarbaseShip");
      const ordered = classes.map(k => ships.filter(a => a.shipKind === k).length);
      const count = t => actions.filter(a => a.type === t).length;
      const h = history[f.id];
      const drops = h.slice(1).map((v,i) => total(v.mobile.map((n,j) => Math.max(0, h[i].mobile[j] - n))));
      const current = h.at(-1).mobile;
      seats.push({seed:ex.seed, id:f.id, strategy:f.strategy, wars:count("declareWar"),
        orders:actions.length, upgrades:count("upgradeStarbase"), stationJobs:count("buildStarbaseBuilding"),
        platforms:ships.filter(a => a.shipKind === "defensePlatform").length,
        ordered, mobileOrders:total(ordered), peak:Math.max(...h.map(v => total(v.mobile))),
        sampledDrops:total(drops), reportedLossesAllKinds:[...lost.values()].filter(id => id === f.id).length,
        final:current, mobile:total(current), durability:f.militaryPower, queues:f.queues,
        colonies:f.colonies, alloys:f.stockpiles.alloys, minerals:f.stockpiles.minerals });
    }
  }
  const metrics = ["wars","orders","upgrades","stationJobs","platforms","mobileOrders","peak","sampledDrops",
    "reportedLossesAllKinds","mobile","durability","colonies","alloys","minerals"];
  const aggregate = key => Object.fromEntries(metrics.map(k => [k,key(seats.map(s => s[k]))]));
  return {name, source:manifest.source, classes, totals:aggregate(total), medians:aggregate(median),
    ordered:classes.map((_,i) => total(seats.map(s => s.ordered[i]))),
    final:classes.map((_,i) => total(seats.map(s => s.final[i]))), seats, transfers, groundCampaigns};
}
console.log(JSON.stringify(process.argv.slice(2).map(compare),null,2));
