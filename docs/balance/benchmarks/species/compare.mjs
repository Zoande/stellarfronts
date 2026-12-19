import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const directory = new URL(process.argv[2] + "/", import.meta.url);
const { source, fields, designs, defaults, results } = JSON.parse(gunzipSync(readFileSync(new URL("worlds.json.gz", directory))));
const key = ids => ids.slice().sort().join("/");
const buildIndex = new Map(designs.map((d,i) => [key(d.traitIds), i]));
const mean = a => a.reduce((x,y) => x+y, 0) / a.length;
const use = ["habitability", "stability", "crime", "capacity", "growth", "output", "net", "research"];
const take = (rows, index) => {
  const result = {};
  for (const name of use) {
    const column = fields.indexOf(name);
    const base = mean(rows.map(w => w.values[0][column]));
    const observed = mean(rows.map(w => w.values[index][column]));
    const relative = ["capacity","growth","output","research"].includes(name);
    result[name + (relative ? "Pct" : "")] = relative
      ? base ? 100 * (observed-base) / Math.abs(base) : null : observed - base;
  }
  return result;
};
const phases = Object.fromEntries(Map.groupBy(results, r => r.phase));
const stats = ids => {
  const index = buildIndex.get(key(ids));
  if (index == null) throw Error("Illegal or unknown build " + ids.join(", "));
  return { ...designs[index], all: take(results,index), ...Object.fromEntries(Object.entries(phases).map(([k,v]) => [k,take(v,index)])) };
};
const presets = defaults.map(s => ({ name: s.name, ...stats(s.traitIds) }));
const singles = designs.filter(d => d.traitIds.length === 1).map(d => stats(d.traitIds));
const options = process.argv.slice(3).map(ids => stats(ids.split(",")));
const leaders = {};
for (const field of ["net","growthPct","outputPct","researchPct"]) {
  const list = designs.map((d,i) => ({...d, value: take(results,i)[field]}));
  leaders[field] = list.toSorted((a,b) => b.value - a.value).slice(0, 5);
}
const report = { source, planets: results.length, designs: designs.length, presets, singles, options, leaders };
writeFileSync(new URL("comparison.json",directory), JSON.stringify(report,null,2)+"\n");
console.log("build | unspent | mean change in opening material net | growth, material output, research (%) | mature material net change");
for (const t of [...presets,...singles,...options]) {
  console.log(t.traitIds.join("+"),t.remaining,...[t.opening.net, t.all.growthPct,t.all.outputPct,t.all.researchPct,t.major.net].map(n => n?.toFixed(1)));
}
for (const [k,v] of Object.entries(leaders)) console.log(k,v[0].traitIds.join("+"),v[0].value.toFixed(2));
