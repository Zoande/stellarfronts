import assert from "node:assert/strict";
import test from "node:test";
import { TECHNOLOGY_DEFINITIONS } from "../../src/data/Technology";
import { getAiCandidates } from "../game/ai-candidates";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode } from "../game/active";
import { navalBudget, rankNavalOrders } from "../game/active-navy";

function shipyard() {
  const view = structuredClone(createHeadlessGame({ worldSeed: 39, initialWorld: { starCount: 9, factionCount: 2 } }).observe(0));
  const episode = createActiveEpisode(view, null, 0, 0);
  const base = view.fleets.starbases.find((row) => row.ownerId === 0)!;
  base.buildingSlots[1] = "shipyard";
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === 0)!;
  economy.crewStockpile = 1_000_000;
  for (const resource of ["energy", "food", "minerals", "goods", "alloys"] as const) economy.stockpiles[resource] = 50_000;
  view.snapshot.starOwnership = [[base.starId, 0]];
  return { view, base, episode };
}

test("active defense protects developed systems without double counting a queued platform", () => {
  const { view, base, episode } = shipyard();
  const escorts = [{ shipKind: "corvette" }, { shipKind: "corvette" }];
  const rank = () => rankNavalOrders(view, episode, getAiCandidates(view, true).ships, escorts);
  assert.ok(!getAiCandidates(view).ships.some((action) => "shipKind" in action && action.shipKind === "defensePlatform"));
  assert.equal(rank()[0]?.shipKind, "defensePlatform");
  base.shipQueue.push({ kind: "build", shipKind: "defensePlatform" } as typeof base.shipQueue[number]);
  assert.ok(!rank().some((action) => action.shipKind === "defensePlatform"));
  assert.equal(rank()[0]?.shipKind, "corvette");
  base.shipQueue.length = 0;
  view.fleets.fleets.push({ ...view.fleets.fleets.find((f) => f.ownerId === 0)!, id: "local", stationaryStarbaseId: base.id });
  assert.ok(!rank().some((action) => action.shipKind === "defensePlatform"));
});

test("procurement actually uses larger hulls, replaces a lost fleet and adapts recurring budgets", () => {
  const { view, episode } = shipyard();
  view.snapshot.technologies.find((row) => row.factionId === 0)!.completedTechIds = TECHNOLOGY_DEFINITIONS.map((tech) => tech.id);
  const candidates = getAiCandidates(view, true).ships;
  const inventory: { shipKind: string }[] = [];
  for (let i = 0; i < 26; i++) {
    const order = rankNavalOrders(view, episode, candidates, inventory)[0];
    assert.ok(order);
    inventory.push({ shipKind: order.shipKind });
  }
  assert.equal(inventory[0].shipKind, "corvette");
  assert.deepEqual(new Set(inventory.map((ship) => ship.shipKind)), new Set(["corvette", "destroyer", "cruiser", "battleship"]));
  assert.ok(navalBudget(view, { ...episode, strategy: "security" }) > navalBudget(view, { ...episode, strategy: "science" }));
});
