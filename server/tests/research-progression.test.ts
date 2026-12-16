import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_COMPLETED_TECH_IDS, TECHNOLOGY_BY_ID, TECHNOLOGY_DEFINITIONS, getPassiveProgressCap,
  researchRatePerHour, effectiveLabResearch, BASELINE_RESEARCH_PER_HOUR,
} from "../../src/data/Technology";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { restoreState } from "../game/state-bootstrap";
import { applyTechnologyResearchForFaction, getFactionResearchPerHour, isShipDesignUnlockedForFaction } from "../game/research";

const initialWorld = { starCount: 8, factionCount: 2 };
function freshContext() {
  const now = () => 1_700_000_000_000;
  return createGameCore({
    id: "research", name: "Research test", seed: 42, countryCapacity: 2, createdAt: now(),
    versionId: "dev", status: "active", schemaVersion: 30, protocolVersion: 12,
  }, createMemoryAuth(), { now, realNow: now, simulationSeed: 42, initialWorld }).context;
}

test("fresh, saved, resumed and headless empires share the same starting technologies", () => {
  const ctx = freshContext();
  const expected = structuredClone(ctx.state.factionTechnologies);
  for (const tech of expected) assert.deepEqual(tech.completedTechIds, DEFAULT_COMPLETED_TECH_IDS);
  const loaded = restoreState(ctx, JSON.parse(JSON.stringify(ctx.state)));
  assert.deepEqual(loaded.factionTechnologies, expected);
  const lab = createHeadlessGame({ initialWorld, worldSeed: 42 });
  assert.deepEqual(lab.diagnosticState().factionTechnologies, expected);
  const resumed = createHeadlessGame({ checkpoint: lab.exportCheckpoint() });
  assert.deepEqual(resumed.diagnosticState().factionTechnologies, expected);
  for (const kind of ["corvette", "destroyer", "cruiser", "battleship"]) {
    const template = ctx.state.shipDesigns.find((d) => d.ownerId === 0 && d.shipKind === kind)!;
    assert.equal(isShipDesignUnlockedForFaction(ctx, 0, template), kind === "corvette");
  }
});

test("saved research is authoritative even when templates or captured buildings imply other techs", () => {
  const ctx = freshContext();
  const tech = ctx.state.factionTechnologies[0];
  const id = "field_biochemistry";
  tech.activeTechId = id;
  tech.progressByTechId[id] = { activeProgress: 119, passiveProgress: 1, totalProgress: 120, completed: false };
  tech.completedTechIds.push("battleship_hulls");
  const home = ctx.state.planetStates.find((p) => p.ownerId === 0 && p.isHabited)!;
  home.buildings.city[2] = { kind: "researchLabs", level: 4, enabled: true };
  const loaded = restoreState(ctx, structuredClone(ctx.state));
  const result = loaded.factionTechnologies[0];
  assert.deepEqual(result.completedTechIds, tech.completedTechIds);
  assert.deepEqual(result.progressByTechId[id], tech.progressByTechId[id]);
  assert.equal(result.activeTechId, id);
  // A missing legacy record can recover an installed upgrade, never an unused template.
  loaded.factionTechnologies = loaded.factionTechnologies.filter((t) => t.factionId !== 0);
  const repaired = restoreState(ctx, structuredClone(loaded)).factionTechnologies[0];
  assert.ok(repaired.completedTechIds.includes("research_megacampuses"));
  assert.ok(!repaired.completedTechIds.includes("battleship_hulls"));
});

test("a passive contribution on the final active hour cannot leave the project stuck", () => {
  const ctx = freshContext();
  const tech = ctx.state.factionTechnologies[0];
  const hour = () => applyTechnologyResearchForFaction(ctx, 0, 1, getFactionResearchPerHour(ctx, 0));
  hour();
  const id = tech.activeTechId!;
  const progress = tech.progressByTechId[id];
  assert.ok(progress.passiveProgress > 0);
  progress.totalProgress = TECHNOLOGY_BY_ID[id].cost - progress.activeProgress - progress.passiveProgress / 2;
  progress.activeProgress = progress.totalProgress - progress.passiveProgress;
  hour();
  assert.ok(tech.completedTechIds.includes(id));
  assert.equal(tech.progressByTechId[id].totalProgress, TECHNOLOGY_BY_ID[id].cost);
  assert.notEqual(tech.activeTechId, id);
});

test("a saved full but incomplete project completes once on active funding with the budget left for its successor", () => {
  const ctx = freshContext();
  const tech = ctx.state.factionTechnologies[0];
  const id = "field_biochemistry";
  tech.activeTechId = id;
  tech.progressByTechId[id] = { activeProgress: TECHNOLOGY_BY_ID[id].cost - 10, passiveProgress: 10,
    totalProgress: TECHNOLOGY_BY_ID[id].cost, completed: false };
  const saved = restoreState(ctx, structuredClone(ctx.state)).factionTechnologies[0];
  applyTechnologyResearchForFaction(ctx, 0, 1, 1);
  assert.equal(saved.completedTechIds.filter((x) => x === id).length, 1);
  assert.ok(saved.progressByTechId[saved.activeTechId!].activeProgress > 0);
});

test("lower opening costs keep prior active work, respect the passive cap and preserve completed projects", () => {
  const ctx = freshContext();
  const prior = structuredClone(ctx.state);
  const ledger = prior.factionTechnologies[0];
  ledger.progressByTechId.field_biochemistry = { activeProgress: 0, passiveProgress: 960, totalProgress: 960, completed: false };
  ledger.progressByTechId.industrial_tooling = { activeProgress: 820, passiveProgress: 250, totalProgress: 1070, completed: false };
  ledger.progressByTechId.grid_harmonics = { activeProgress: 1200, passiveProgress: 0, totalProgress: 1200, completed: true };
  const loaded = restoreState(ctx, prior).factionTechnologies[0];
  const cap = getPassiveProgressCap(TECHNOLOGY_BY_ID.field_biochemistry);
  assert.equal(loaded.progressByTechId.field_biochemistry.totalProgress, cap);
  assert.equal(loaded.progressByTechId.field_biochemistry.passiveProgress, cap);
  assert.equal(loaded.progressByTechId.field_biochemistry.completed, false);
  const active = loaded.progressByTechId.industrial_tooling;
  assert.equal(active.activeProgress, 820);
  assert.equal(active.totalProgress, TECHNOLOGY_BY_ID.industrial_tooling.cost);
  assert.equal(active.totalProgress, active.activeProgress + active.passiveProgress);
  assert.ok(loaded.completedTechIds.includes("grid_harmonics"));
  assert.equal(loaded.progressByTechId.grid_harmonics.totalProgress, TECHNOLOGY_BY_ID.grid_harmonics.cost);
});

test("researching the entire catalog respects passive caps and needs no manual rescue", () => {
  const ctx = freshContext();
  const tech = ctx.state.factionTechnologies[0];
  const n = TECHNOLOGY_DEFINITIONS.length;
  for (let i = 0; i < 2500 && tech.completedTechIds.length < n; i++) {
    applyTechnologyResearchForFaction(ctx, 0, 24, 10);
    for (const def of TECHNOLOGY_DEFINITIONS) {
      const progress = tech.progressByTechId[def.id];
      assert.ok(progress.passiveProgress <= getPassiveProgressCap(def) + 1e-6);
      if (progress.completed && def.cost > 0) assert.ok(progress.activeProgress > 0);
    }
  }
  assert.equal(new Set(tech.completedTechIds).size, n);
  assert.equal(tech.activeTechId, undefined);
});


test("labs always improve discovery with diminishing returns and bonuses on the final yield", () => {
  for (const raw of [0, -100, NaN]) assert.equal(researchRatePerHour(raw, 1), BASELINE_RESEARCH_PER_HOUR);
  const increments = Array.from({ length: 100 }, (_, i) => effectiveLabResearch(10 * (i + 1)) - effectiveLabResearch(10 * i));
  assert.ok(increments.every((v, i) => v > 0 && (i === 0 || increments[i - 1] > v)));
  assert.equal(researchRatePerHour(53, 1.25), 1.25 * researchRatePerHour(53, 1));
  assert.ok(researchRatePerHour(200, 1) > researchRatePerHour(35, 1));
  const game = createHeadlessGame({ worldSeed: 11, initialWorld });
  const panel = game.observe(0).snapshot.technologies.find((row) => row.factionId === 0)!;
  assert.equal(panel.monthlyLabOutput, game.diagnosticState().factionEconomies[0].monthlyDelta.research);
  assert.ok(Math.abs(panel.researchPerHour - panel.activeResearchPerHour - panel.passiveResearchPerHour) < 1e-10);
});
