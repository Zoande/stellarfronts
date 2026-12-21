// Run with node --import tsx from the root of the code under test.
// Check actual development choices against frozen, owner-visible colony inputs.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";

const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createHeadlessGame } = await imp("server/game/headless-game");
const { sourceArchive } = await imp("server/game/active-lab");
const { getAiCandidates } = await imp("server/game/ai-candidates");
const { aiActionCost, affordableWithReserve } = await imp("server/game/passive");
const { planetForecast } = await imp("server/game/ai-forecast");
const { projectPlanningView } = await imp("server/game/active-investment");
const { rankDevelopment } = await imp("server/game/active-development");
const { materialValue } = await imp("server/balance/settlements");
const { getBuildingUpgradeBuildDays, getPlanetBuildingKind, getPlanetBuildingLevel } = await imp("src/data/Economy");
const [name, ...cases] = process.argv.slice(2);
if (!name || !cases.length) throw Error("Expected label and run/seed pairs");
const root = fileURLToPath(new URL(".", import.meta.url));
const out = resolve(root, name);
mkdirSync(out);
const source = sourceArchive(out);
if (source === "unavailable") throw Error("The source must be archived");
const facts = f => ({ net: f.net, basket: materialValue(f.net), jobs: Object.values(f.jobCapacity).reduce((s,v) => s+v, 0),
  support: f.populationGrowth.capacity, housing: f.housing, growth: f.populationGrowth.netPerWeek,
  stability: f.stability, crime: f.crime, unemployed: f.unemployedPopulation, amenities: f.amenities });
const reports = [];
for (const item of cases) {
  const [run, seed] = item.split("/");
  const input = readFileSync(resolve(root, "../../runs", run, "seed-" + seed, "checkpoint.v8.gz"));
  const { checkpoint, experiment } = deserialize(gunzipSync(input));
  const sim = createHeadlessGame({ checkpoint, laboratory: { profile: experiment.profile, resume: true, orderLimit: () => 0 } });
  const seats = [];
  for (const { id } of checkpoint.state.factions) {
    const view = sim.observe(id);
    // Remove cash constraints for discovery only. Do not alter staffing or research.
    const candidates = getAiCandidates(projectPlanningView(view), true).economy.filter(a => a.type === "upgradePlanetBuilding");
    const episode = structuredClone(checkpoint.state.activeEpisodes[id]);
    episode.nextInvestmentYear = episode.nextDevelopmentYear = 0;
    const best = rankDevelopment(view, episode);
    const worlds = [];
    for (const entry of view.planets.planets.filter(e => e.planetState.ownerId === id && e.planetState.isHabited)) {
      const p = entry.planetState, now = planetForecast(view, entry);
      const upgrades = [];
      for (const action of candidates.filter(a => a.planetId === p.id)) {
        const slots = action.area === "urbanSubDistrict" ? p.urbanSubDistricts[action.subDistrictIndex].buildings : p.buildings[action.area];
        const slot = slots[action.slotIndex], kind = getPlanetBuildingKind(slot), level = getPlanetBuildingLevel(slot);
        const price = aiActionCost(view, action);
        const after = facts(now.after(action));
        const cost = materialValue(price), output = after.basket - materialValue(now.before.net);
        upgrades.push({ action, kind, level, price, cost, days: getBuildingUpgradeBuildDays(kind, level),
          affordable: affordableWithReserve(view, action), after, output,
          paybackRealDays: output > 0 ? cost / output / 120 : null });
      }
      worlds.push({ id: p.id, pop: p.population, habitability: p.habitability, features: p.features,
        capital: getPlanetBuildingLevel(p.buildings.city[0]), queued: p.constructionQueue.length,
        before: facts(now.before), upgrades });
    }
    seats.push({ id, choice: best?.project, worlds });
  }
  reports.push({ item, hash: createHash("sha256").update(input).digest("hex"), seats });
  console.log(item, seats.map(s => s.worlds.length), seats.map(s => s.choice?.type ?? "-"));
}
writeFileSync(resolve(out, "outcomes.json.gz"), gzipSync(JSON.stringify({ source, reports })));
