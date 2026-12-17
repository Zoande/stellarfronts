// From the repo root, node --import tsx docs/balance/benchmarks/fittings/compare.mjs screen
// Captures the exact compared modules, costs, entry geometry, RNG and survivors.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { battleTemplate, mobileHulls, runBattle } from "../../../../server/balance/battles.ts";
import { materialValue } from "../../../../server/balance/settlements.ts";
import { createDefaultShipDesign, calculateShipDesignStats, getShipDesignLayout, normalizeShipDesign } from "../../../../src/data/ShipDesigns.ts";
import { getRequiredTechIdsForShipModule } from "../../../../src/data/Technology.ts";

const label = process.argv[2];
const start = Number(process.argv[3] ?? 501), samples = Number(process.argv[4] ?? 8);
const models = process.argv.includes("--models");
const defenses = process.argv.includes("--defenses");
const early = process.argv.includes("--early");
const pairwise = process.argv.includes("--pairs") || models || defenses || early;
const { navalTemplate } = models ? await import("../../../../server/game/active-designs.ts") : {};
assert.match(label, /^[a-z0-9-]+$/);
assert.ok(Number.isInteger(start) && start > 0 && Number.isInteger(samples) && samples > 0);
const target = process.env.FITTINGS_OUT ? resolve(process.env.FITTINGS_OUT, label + ".json.gz") : new URL(label + ".json.gz", import.meta.url);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const patch = git("diff", "HEAD", "--", "server", "src");
const results = { source: git("rev-parse", "HEAD"), ...(patch && {patch: patch + "\n"}), node: process.version, start, samples,
  ...(pairwise && { pairwise }), ...(models && { models }), ...(defenses && { defenses }), ...(early && { early }), trials: [] };
if (existsSync(target)) {
  const saved = JSON.parse(gunzipSync(readFileSync(target)));
  assert.deepEqual({ ...saved, trials: [] }, results);
  results.trials = saved.trials;
}
const checkpoint = () => writeFileSync(target, gzipSync(JSON.stringify(results)));
const families = {
  stock: [],
  picket: ["point_defense"],
  mixed: ["railgun", "phase_laser", "point_defense"],
  rail: ["railgun"],
  phase: ["phase_laser"],
  missiles: ["torpedo"],
  gauss: ["gauss"],
  fusion: ["fusion_plasma"],
  plasma: ["plasma_projector"],
};
function designFor(kind, family) {
  const design = createDefaultShipDesign(0, kind);
  const [fit, tank] = family.split("/");
  if (tank) design.defenseModuleIds.fill("defense_" + tank);
  if (family === "Patrol" || family === "Guard") {
    const command = navalTemplate(kind, family);
    const normalized = normalizeShipDesign(command, 0);
    assert.deepEqual(normalized.weaponModuleIds, command.weaponModuleIds);
    assert.deepEqual(normalized.defenseModuleIds, command.defenseModuleIds);
    return normalized;
  }
  const preferred = families[fit];
  if (preferred.length) {
    design.weaponModuleIds = getShipDesignLayout(design).weaponSlots.map(({size}, i) => {
      const name = preferred[i % preferred.length];
      if (size === "small") {
        if (name === "point_defense") return "weapon_point_defense";
        if (name === "torpedo") return "weapon_swarmer_missile_small";
        if (name === "fusion_plasma" || name === "plasma_projector") return "weapon_phase_laser_small";
      }
      return "weapon_" + name + "_" + size;
    });
  }
  // Skip whole families with equipment incompatible with this hull.
  if (normalizeShipDesign(design, 0).weaponModuleIds.some((id, i) => id !== design.weaponModuleIds[i])) return;
  assert.deepEqual(normalizeShipDesign(design, 0).defenseModuleIds, design.defenseModuleIds);
  return design;
}

const pairs = early ? ["composite_armor", "phase_shield"].flatMap((tank) =>
  [["plasma", "phase"], ["plasma", "rail"], ["fusion", "plasma"]].map((pair) => pair.map((id) => id + "/" + tank)))
  : defenses ? ["composite_armor", "phase_shield", "reactive_hull"].flatMap((tank) =>
  [["fusion", "phase"], ["fusion", "gauss"], ["phase", "gauss"]].map((pair) => pair.map((id) => id + "/" + tank))) : models ? [
  ["Patrol", "stock"], ["Patrol", "missiles"], ["Patrol", "rail"],
  ["Guard", "Patrol"], ["Guard", "phase"], ["Guard", "gauss"], ["Guard", "missiles"],
] : [
  ["picket", "stock"], ["picket", "phase"], ["picket", "gauss"], ["picket", "mixed"],
  ["picket", "missiles"], ["mixed", "phase"], ["mixed", "gauss"], ["mixed", "missiles"],
  ["fusion", "phase"], ["rail", "missiles"], ["phase", "gauss"],
];
for (const kind of mobileHulls) for (const [family, opponent] of pairwise ? pairs : Object.keys(families).filter((id) => id !== "plasma").map((id) => [id, "stock"])) {
  const design = designFor(kind, family);
  const rival = designFor(kind, opponent);
  if (!design || !rival || results.trials.some((g) => g.kind === kind && g.family === family && (g.opponent ?? "stock") === opponent)) continue;
  const template = battleTemplate();
  const stats = calculateShipDesignStats(design);
  const group = { kind, family, design, tech: [...new Set([...design.weaponModuleIds, ...design.defenseModuleIds].flatMap(getRequiredTechIdsForShipModule))],
    ...(pairwise && { opponent, rival, rivalValue: materialValue(calculateShipDesignStats(rival).cost) }),
    value: materialValue(stats.cost), upkeep: materialValue(stats.upkeep), days: stats.buildDays, battles: [] };
  // The same hull on each side controls for raw durability. The first screen
  // always opposes a stock defender. Paired comparisons also swap sides.
  for (let i = 0; i < samples; i++) {
    const setup = { attack: kind, guard: kind, ships: 1, guards: 1, entry: [38, -38, 62, -62][i % 4] };
    for (const side of pairwise ? [0, 1] : [0]) {
      for (const owner of [0, 1]) {
        const d = template.state.shipDesigns.find((d) => d.ownerId === owner && d.shipKind === kind);
        Object.assign(d, side === owner ? design : rival, { id: d.id, ownerId: owner });
      }
      group.battles.push({ setup, ...(pairwise && { side }), ...runBattle(template, setup, start + i) });
    }
  }
  results.trials.push(group);
  checkpoint();
  const wins = group.battles.filter((b) => b.winner === (b.side ?? 0)).length;
  const draws = group.battles.filter((b) => b.winner === null).length;
  console.log(kind, family, opponent, Math.round(group.value), wins, group.battles.length - wins - draws, draws);
}
