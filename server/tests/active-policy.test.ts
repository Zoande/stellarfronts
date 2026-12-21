import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance } from "../game/active";
import { researchPriority, seatStrategy, STRATEGIES } from "../game/active-policy";
import { TECHNOLOGY_BY_ID } from "../../src/data/Technology";

function opening() {
  const view = structuredClone(createHeadlessGame({ worldSeed: 39, initialWorld: { starCount: 9, factionCount: 2 } }).observe(0));
  const science = view.snapshot.technologies.find((row) => row.factionId === 0)!;
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === 0)!;
  for (const resource of ["energy", "food", "minerals", "goods", "alloys"] as const) economy.stockpiles[resource] = 50_000;
  science.activeTechId = undefined;
  return { view, science, economy, episode: createActiveEpisode(view, null, 0, 0) };
}

test("strategies rotate across every seat and start on distinct achievable paths", () => {
  const { view, episode, science } = opening();
  const first = new Set<string>();
  for (const strategy of STRATEGIES) {
    episode.strategy = strategy;
    const action = researchPriority(view, episode);
    assert.ok(action?.type === "setActiveTechnology");
    assert.ok(science.technologies.some((t) => t.id === action.techId && t.available && !t.completed));
    first.add(action.techId);
    assert.equal(seatStrategy(77, strategy, 3), strategy);
  }
  assert.equal(first.size, STRATEGIES.length);
  assert.deepEqual(new Set(STRATEGIES.map((_, rotation) => seatStrategy(41, "mixed", rotation))), new Set(STRATEGIES));
});

test("shortage and war can change the next goal without churning accepted research or AFK orders", () => {
  const { view, episode, science, economy } = opening();
  episode.strategy = "industry";
  economy.monthlyDelta.food = -50;
  economy.stockpiles.food = 2;
  const food = researchPriority(view, episode);
  assert.deepEqual(food, { type: "setActiveTechnology", techId: "field_biochemistry" });
  economy.monthlyDelta.food = 10;
  science.activeTechId = "field_biochemistry";
  recordActiveAcceptance(episode, food!, view.snapshot.clock.year);
  assert.equal(researchPriority(view, episode), undefined);
  const afk = createActiveEpisode(view, 105, 0, 0);
  assert.equal(researchPriority(view, afk), undefined);
  delete episode.chosenTechId;
  science.technologies.find((s) => s.id === "field_biochemistry")!.progress.activeProgress = TECHNOLOGY_BY_ID.field_biochemistry.cost / 2;
  assert.equal(researchPriority(view, episode), undefined);
  science.activeTechId = undefined;
  view.diplomacy.countries.push({ atWar: true } as typeof view.diplomacy.countries[number]);
  assert.deepEqual(researchPriority(view, episode), { type: "setActiveTechnology", techId: "heavy_corvette_frames" });
});

test("a science ship can survey one marked exit without crossing a second unknown system", async () => {
  const { scoutRoute } = await import("../game/active-scouting");
  const { getAiCandidates } = await import("../game/ai-candidates");
  const { view, episode } = opening();
  const ship = view.fleets.ships.find((s) => s.ownerId === 0)!;
  const fleet = view.fleets.fleets.find((f) => f.id === ship.fleetId)!;
  const start = fleet.currentStarId;
  view.snapshot.knownStarIds = [start];
  view.snapshot.hyperlanes = [[start, 100], [100, 101]];
  episode.exploredStarIds = [start];
  const route = () => scoutRoute(view, episode, fleet, getAiCandidates(view));
  ship.shipKind = "scienceShip";
  assert.equal(route()?.targetStarId, 100);
  episode.scoutRetryYearByStar = { 100: view.snapshot.clock.year + 1 };
  assert.equal(route(), undefined);
  episode.scoutRetryYearByStar = {};
  ship.shipKind = "corvette";
  assert.equal(route(), undefined);
});
