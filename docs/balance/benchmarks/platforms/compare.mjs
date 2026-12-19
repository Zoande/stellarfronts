// Fixed forces. Reprice the same fights without changing timing or damage.
// Run once per desired list of suites, e.g. m9-holdout-opening m9-patrol-late.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const rounded = n => Number(n.toFixed(3));
const results = process.argv.slice(2).map(label => {
  const dir = new URL("../../battles/" + label + "/", import.meta.url);
  const read = filename => readFileSync(new URL(filename, dir));
  const meta = JSON.parse(read("settings.json"));
  const trials = JSON.parse(gunzipSync(read("trials.json.gz")));
  const expected = { opening: 76, line: 72, late: 78 }[meta.suite];
  if (!meta.wings || trials.length !== expected || !trials.every(t => t.rows.length === meta.samples)) throw Error("Incomplete or unmatched suite");
  const groups = Object.groupBy(trials, t => [t.station,t.guard,t.guards,t.attack].join("/"));
  const catalog = meta.defendingHulls ?? meta.hulls;
  const prices = [1, 0.9, 0.8, 0.7].map(scale => {
    const price = (k,n) => n * catalog[k].value * (k === "defensePlatform" ? scale : 1);
    const labor = (k,n) => n * catalog[k].crewDemand;
    const cases = Object.values(groups).filter(group => group[0].guards > 0).map(group => {
      const first = group[0], {station, guard, guards, attack} = first;
      const threshold = group.find(t => t.wins * 2 >= t.rows.length);
      const garrison = price(guard, guards), total = meta.stations[station] + garrison;
      const grid = group.map(t => [t.ships, t.wins, t.defends, t.draws]);
      return { station, guard, guards, attack, grid, garrison: rounded(garrison), total: rounded(total),
        crew: labor(guard, guards), yardDays: guards * catalog[guard].buildDays,
        ships: threshold?.ships ?? null, priceRatioAtHalfWins: threshold ? rounded(threshold.offense / total) : null };
    });
    return { scale, platformValue: rounded(price("defensePlatform",1)),
      pairToCorvettes: rounded(price("defensePlatform",2) / price("corvette",4)),
      pairToDestroyers: rounded(price("defensePlatform",2) / price("destroyer",2)), cases };
  });
  return { label, fights: meta.samples * trials.length, prices };
});
console.log(JSON.stringify(results));
