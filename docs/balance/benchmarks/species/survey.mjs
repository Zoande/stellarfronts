// Run with node --import tsx from the checkout whose species rules to test.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { deserialize } from "node:v8";
import assert from "node:assert/strict";

const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { getActiveModifiers, calculatePlanetEconomy, getEffectiveSpeciesHabitability } = await imp("src/data/Economy");
const { validateSpeciesTraits, SPECIES_TRAITS, SPECIES_TRAIT_MAX_COUNT, createDefaultSpeciesForFaction } = await imp("src/data/Species");
const { createHeadlessGame } = await imp("server/game/headless-game");
const { materialValue } = await imp("server/balance/settlements");
const { sourceArchive } = await imp("server/game/active-lab");
const [label, input = "m8-offices/379"] = process.argv.slice(2);
if (!label) throw Error("Supply output label and optional batch/seed");
const [batch, seed] = input.split("/");
const path = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(path);
const source = sourceArchive(path);
assert.notEqual(source, "unavailable");
const saved = readFileSync(new URL("../../runs/" + batch + "/seed-" + seed + "/checkpoint.v8.gz", import.meta.url));
const { checkpoint, experiment } = deserialize(gunzipSync(saved));
const initial = createHeadlessGame({ worldSeed: 293, simulationSeed: 293, initialWorld: { factionCount: 6, starCount: 80 } });
const later = createHeadlessGame({ checkpoint, laboratory: { profile: experiment.profile, resume: true, orderLimit: () => 0 } });
function planets(game) {
  return game.diagnosticState().factions.flatMap(({ id }) => {
    const view = game.observe(id);
    return view.planets.planets.flatMap(entry => {
      const world = entry.planetState;
      if (!world.isHabited || world.ownerId !== id || world.speciesPopulations.length !== 1) return [];
      const speciesId = world.speciesPopulations[0].speciesId;
      const species = view.society.species.find(s => s.id === speciesId);
      if (!species) throw Error("Missing population species");
      const local = new Set(getActiveModifiers(world).map(m => m.id));
      const external = world.economy.activeModifiers.filter(m => !local.has(m.id));
      const limits = entry.planet.objectDetails.districtLimits;
      return [{ id: world.id, world, species, external, limits, rights: view.society.rights?.rightsBySpeciesId }];
    });
  });
}
const mature = planets(later).sort((a,b) => a.world.habitability - b.world.habitability || a.id.localeCompare(b.id));
const subset = worlds => {
  assert.ok(worlds.length);
  const n = Math.min(5, worlds.length);
  return Array.from({length: n}, (_,i) => worlds[Math.round(i * (worlds.length-1) / Math.max(1,n-1))]);
};
const samples = { opening: planets(initial), small: subset(mature.filter(p => p.world.population < 2e9)),
  established: subset(mature.filter(p => p.world.population >= 2e9 && p.world.population < 10e9)),
  major: subset(mature.filter(p => p.world.population >= 10e9)) };
const designs = [];
function enumerate(traitIds, start) {
  const result = validateSpeciesTraits(traitIds);
  if (result.valid) designs.push({ traitIds, remaining: result.remainingPoints });
  if (traitIds.length < SPECIES_TRAIT_MAX_COUNT) {
    for (let i = start; i < SPECIES_TRAITS.length; i++) enumerate([...traitIds, SPECIES_TRAITS[i].id], i+1);
  }
}
enumerate([], 0);
const defaults = Array.from({ length: 5 }, (_,i) => createDefaultSpeciesForFaction(i, "Preset " + i));
console.log("Testing", designs.length, "legal builds on", Object.fromEntries(Object.entries(samples).map(([k,v]) => [k,v.length])));
const fields = ["habitability", "stability", "crime", "capacity", "growth", "output", "net", "research", "food", "minerals", "energy", "goods", "alloys"];
const results = [];
for (const [phase, worlds] of Object.entries(samples)) {
  for (const { id, world, species, external, limits, rights } of worlds) {
    const values = designs.map(({traitIds}) => {
      const context = { species: [{ ...species, traitIds }], rightsBySpeciesId: rights };
      const economy = calculatePlanetEconomy(world, limits, external, context);
      const { net, production, populationGrowth } = economy;
      const row = [getEffectiveSpeciesHabitability(world, species.id, context), economy.stability, economy.crime,
        populationGrowth.capacity, populationGrowth.netPerWeek, materialValue(production), materialValue(net), net.research,
        net.food, net.minerals, net.energy, net.goods, net.alloys];
      assert.ok(row.every(Number.isFinite));
      return row;
    });
    results.push({ phase, id, population: world.population, owner: world.ownerId, values });
  }
}
writeFileSync(resolve(path, "worlds.json.gz"), gzipSync(JSON.stringify({ source, input, fields, designs, defaults, results })));
console.log(results.length * designs.length, "planet evaluations");
