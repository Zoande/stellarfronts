import assert from "node:assert/strict";
import test from "node:test";
import { chooseSettlement, settlementChoices } from "../game/active-expansion";
import { createHeadlessGame } from "../game/headless-game";

const game = createHeadlessGame({ worldSeed: 41, initialWorld: { starCount: 48, factionCount: 4 } });
function fixture() {
  const view = structuredClone(game.observe(0));
  const home = view.planets.planets.find((p) => p.planetState.ownerId === 0 && p.planetState.isHabited)!;
  const site = (id: string, suitability: number) => ({
    ...structuredClone(home), planetState: { ...structuredClone(home.planetState), id, ownerId: null, isHabited: false },
    colonizationEligibility: { eligible: true, reason: "colonizable" as const, foundingSpeciesHabitability: suitability },
  });
  const a = site("near", 35), b = site("best", 85);
  view.planets.planets = [home, a, b];
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === view.factionId)!;
  for (const r of ["minerals", "food", "goods", "energy", "alloys"] as const) {
    economy.monthlyDelta[r] = 50;
    economy.stockpiles[r] = 5000;
  }
  return { view, economy, home, a, b };
}

test("colony destinations use the best available habitable site and a free ship", () => {
  const { view, b } = fixture();
  const candidates = ["near", "best"].map((id) => ({ type: "colonizePlanet" as const, fleetId: id, planetId: id }));
  assert.equal(chooseSettlement(view, candidates, new Set())?.planetId, "best");
  assert.equal(chooseSettlement(view, candidates, new Set(["best"]))?.planetId, "near");
  b.colonizationEligibility.eligible = false;
  assert.equal(chooseSettlement(view, candidates, new Set())?.planetId, "near");
  view.snapshot.starOwnership = [];
  assert.deepEqual(settlementChoices(view), []);
});

test("frontier absorption, food reserves and war constrain repeated settlement", () => {
  const { view, economy, home } = fixture();
  assert.ok(settlementChoices(view).length > 0);
  economy.stockpiles.food = 800;
  economy.monthlyDelta.food = -50;
  assert.equal(settlementChoices(view).length, 0);
  economy.monthlyDelta.food = 30;
  const young = structuredClone(home);
  young.planetState.id = "new";
  young.planetState.population = 0.5e9;
  young.planetState.economy.employedPopulation = 0.5e9;
  view.planets.planets.push(young);
  assert.equal(settlementChoices(view).length, 0);
  young.planetState.population = 2e9;
  assert.deepEqual(settlementChoices(view).map((s) => s.id), ["best"]);
  view.diplomacy.countries.find((c) => !c.isSelf)!.atWar = true;
  assert.equal(settlementChoices(view).length, 0);
});
