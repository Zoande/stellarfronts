// Compare only the governing building. Hold population, traits, staffing policy,
// other buildings and country modifiers fixed on each eligible world.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createHeadlessGame } = await imp("server/game/headless-game");
const { planetForecast } = await imp("server/game/ai-forecast");
const { materialValue } = await imp("server/balance/settlements");
const { CAPITAL_TIER_DEFINITIONS: tiers, getCapitalUpgradePopulationThreshold: threshold, createPlanetBuildingState } = await imp("src/data/Economy");
const original = structuredClone(tiers);
const [label = "baseline", name = "capitals"] = process.argv.slice(2);
const root = fileURLToPath(new URL(".", import.meta.url));
const { source, reports } = JSON.parse(gunzipSync(readFileSync(resolve(root, label, "outcomes.json.gz"))));
const retained = [750,750,750,750], stepped = [1000,2000,3500,6000];
const variants = [
  { key: "original", housing: [0,0,0,0] },
  { key: "retained", housing: retained },
  { key: "stepped", housing: stepped },
  { key: "clerks", housing: stepped, replace: 250 },
  { key: "services", housing: stepped, replace: 350, entertainer: 100 },
  { key: "lean", housing: retained, replace: 300, entertainer: 100 },
  { key: "offices", housing: stepped, replace: 300, entertainer: 100, bonus: 0.04 },
  { key: "departments", housing: stepped, replace: 200, entertainer: 50, bonus: 0.025 },
  { key: "council", housing: stepped, replace: 100, bonus: 0.02 },
  { key: "central", housing: stepped, bonus: 0.02 },
  { key: "frugal", housing: stepped, savings: 0.6 },
  { key: "districts", housing: stepped, replace: 100, bonus: 0.02, savings: 0.5 },
  { key: "efficient", housing: stepped, bonus: 0.02, savings: 0.6 },
];
function apply({ housing, replace, entertainer, bonus, savings }) {
  for (let level = 2; level <= 5; level++) {
    const tier = tiers[level] = structuredClone(original[level]);
    tier.housing = housing[level - 2] * 1e6;
    if (level === 2 && replace) {
      tier.jobs.find(j => j.job === "ruler").amount -= replace * 1e6;
      tier.jobs.find(j => j.job === "entertainer").amount += (entertainer ?? 0) * 1e6;
      tier.jobs.push({ job: "clerk", amount: (replace - (entertainer ?? 0)) * 1e6 });
    }
    if (bonus) tier.modifiers.push({ id: "audit-organization", label: "Administration", source: "building:planetaryCapital:" + level,
      target: "jobOutput", operation: "multiply", value: bonus });
    if (savings && level === 2) for (const resource of ["goods", "energy"]) tier.modifiers.push({
      id: "audit-economy-" + resource, label: "Administration", source: "building:planetaryCapital:" + level,
      target: "jobUpkeep:ruler:" + resource, operation: "multiply", value: -savings });
  }
}
function metrics(summary) {
  return { value: materialValue(summary.net), net: summary.net, support: summary.populationGrowth.capacity,
    housing: summary.housing, growth: summary.populationGrowth.netPerWeek, stability: summary.stability,
    crime: summary.crime, unemployed: summary.unemployedPopulation, amenities: summary.amenities };
}
const rows = [];
for (const report of reports) {
  const [run, seed] = report.item.split("/");
  const input = readFileSync(resolve(root, "../../runs", run, "seed-" + seed, "checkpoint.v8.gz"));
  if (createHash("sha256").update(input).digest("hex") !== report.hash) throw Error("Unexpected save change.");
  Object.assign(tiers, structuredClone(original));
  const { checkpoint, experiment } = deserialize(gunzipSync(input));
  const game = createHeadlessGame({ checkpoint, laboratory: { profile: experiment.profile, resume: true, orderLimit: () => 0 } });
  for (const seat of report.seats) {
    const view = game.observe(seat.id);
    for (const world of seat.worlds) {
      const entry = view.planets.planets.find(e => e.planetState.id === world.id), p = entry.planetState;
      if (world.capital === 1 && p.population < threshold(2)) continue;
      // Recreate the old level-one colony to isolate each step. Homeworlds
      // start at level two, so their first row is a hypothetical comparator.
      const data = { item: report.item, id: p.id, capital: world.capital, population: p.population, habitability: p.habitability,
        firstAvailable: world.upgrades.some(u => u.kind === "planetaryCapital" && u.level === 1), variants: {} };
      for (const option of variants) {
        apply(option);
        const levels = [];
        for (let level = 1; level <= 5; level++) {
          if (level > 2 && p.population < threshold(level)) break;
          const city = p.buildings.city.slice();
          city[0] = createPlanetBuildingState("planetaryCapital", level);
          // Derive external modifiers using the *original* installed tier,
          // including any currently installed capital on this world.
          const base = { ...p, buildings: { ...p.buildings, city },
            economy: { ...p.economy, activeModifiers: p.economy.activeModifiers.filter(m => !m.source.startsWith("building:planetaryCapital:")) } };
          const result = planetForecast(view, { ...entry, planetState: base }).before;
          levels.push(metrics(result));
        }
        data.variants[option.key] = levels;
      }
      rows.push(data);
    }
  }
  console.log(report.item, rows.length);
}
const opening = [];
for (const seed of [7, 61, 83, 179, 353, 491, 521, 809]) {
  Object.assign(tiers, structuredClone(original));
  const game = createHeadlessGame({ worldSeed: seed, initialWorld: { starCount: 48, factionCount: 4 } });
  for (let id = 0; id < 4; id++) {
    const view = game.observe(id);
    const entry = view.planets.planets.find(e => e.planetState.ownerId === id && e.planetState.isHabited);
    const outcomes = {};
    for (const variant of variants) {
      apply(variant);
      outcomes[variant.key] = metrics(planetForecast(view, entry).before);
    }
    opening.push({ seed, id, outcomes });
  }
}
writeFileSync(resolve(root, name + ".json.gz"), gzipSync(JSON.stringify({ source, variants, rows, opening })));
