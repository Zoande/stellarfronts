import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
const load = file => JSON.parse(gunzipSync(readFileSync(new URL(file, import.meta.url))));
const [label = "baseline", study = "services"] = process.argv.slice(2);
const audit = load(label + "/outcomes.json.gz");
const { rows, opening, variants } = load(study + ".json.gz");
const inputs = new Map(audit.reports.flatMap(report => report.seats.flatMap(s => s.worlds.map(w => [report.item + "/" + w.id, w]))));
const eligible = rows.filter(row => row.firstAvailable);
for (const row of eligible) {
  const world = inputs.get(row.item + "/" + row.id);
  const upgrade = world.upgrades.find(a => a.kind === "planetaryCapital" && a.level === 1);
  const [before, after] = row.variants.original;
  if (Math.abs(upgrade.output - (after.value - before.value)) > 1e-6 || after.support !== upgrade.after.support)
    throw new Error("Baseline forecast from the original rules disagrees with the loaded game.");
}
const median = values => {
  const sorted = values.toSorted((a,b) => a-b), left = Math.floor((sorted.length-1)/2), right = Math.floor(sorted.length/2);
  return sorted.length ? Math.round((sorted[left]+sorted[right])*50)/100 : null;
};
function compare(pairs) {
  const changes = key => pairs.map(([before,after]) => after[key] - before[key]);
  return { count: pairs.length, positive: changes("value").filter(n => n>0).length,
    reducedSupport: changes("support").filter(n => n<0).length, output: median(changes("value")),
    stability: median(changes("stability")), housingMillions: median(changes("housing").map(n => n / 1e6)),
    supportMillions: median(changes("support").map(n => n / 1e6)) };
}
console.log(JSON.stringify({ audit: audit.source, worlds: inputs.size, results: variants.map(({key}) => ({
  key, first: compare(eligible.map(row => row.variants[key].slice(0,2))),
  second: compare(rows.filter(row => row.variants[key].length > 2).map(row => row.variants[key].slice(1,3))),
  starting: compare(opening.map(row => [row.outcomes.original,row.outcomes[key]])),
  existing: compare(rows.filter(row => row.capital === 2).map(row => [row.variants.original[1],row.variants[key][1]])),
})) }, null, 2));
