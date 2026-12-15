import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COMPLETED_TECH_IDS, TECHNOLOGY_BY_ID, TECHNOLOGY_DEFINITIONS, getRequiredTechIdsForShipHull, type TechId } from "../../src/data/Technology";
import { PLAYER_DESIGNABLE_SHIP_KINDS } from "../../src/data/Starbase";
import { createDefaultShipDesign, normalizeShipDesign } from "../../src/data/ShipDesigns";
import { getAiCandidates } from "../game/ai-candidates";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode } from "../game/active";
import { chooseReplacementYard, navalBudget, rankNavalOrders } from "../game/active-navy";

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

test("the first ship of each class can be ordered with only the hull and its prerequisites", () => {
  const { view } = shipyard();
  for (const kind of PLAYER_DESIGNABLE_SHIP_KINDS) {
    const completed = new Set(DEFAULT_COMPLETED_TECH_IDS);
    function unlock(id: TechId) {
      if (completed.has(id)) return;
      completed.add(id);
      TECHNOLOGY_BY_ID[id].prerequisites.forEach(unlock);
    }
    getRequiredTechIdsForShipHull(kind).forEach(unlock);
    view.snapshot.technologies.find((row) => row.factionId === 0)!.completedTechIds = [...completed];
    assert.ok(getAiCandidates(view, true).ships.some((action) => "shipKind" in action && action.shipKind === kind), kind);
  }
});

test("saved escorts retain advanced components and still require their research", () => {
  const { view } = shipyard();
  const design = createDefaultShipDesign(0, "destroyer");
  design.weaponModuleIds = ["weapon_railgun_medium", "weapon_point_defense_medium", "weapon_phase_laser_small"];
  const saved = normalizeShipDesign(design, 0, 2100);
  assert.deepEqual(saved.weaponModuleIds, design.weaponModuleIds);
  view.fleets.shipDesigns = [saved];
  const completed = view.snapshot.technologies.find((row) => row.factionId === 0)!.completedTechIds;
  completed.push("destroyer_hulls");
  assert.equal(getAiCandidates(view).ships.length, 0);
  completed.push("kinetic_accelerators", "point_defense_networks", "phase_lens_arrays");
  assert.ok(getAiCandidates(view).ships.length > 0);
});

test("rebuild beside a colony unless known enemy borders put the site at risk", () => {
  const { view, base } = shipyard();
  const other = { ...base, id: "inland", starId: base.starId + 1 };
  view.fleets.starbases.push(other);
  const foe = view.diplomacy.countries.find((c) => c.faction.id !== 0)!;
  const neighbor = base.starId + 2;
  view.snapshot.starOwnership = [[base.starId, 0], [other.starId, 0], [neighbor, foe.faction.id]];
  view.snapshot.hyperlanes = [[base.starId, neighbor]];
  view.fleets.fleets = [];
  const yard = (id: string) => ({ type: "buildStarbaseBuilding", starbaseId: id, slotIndex: 1, buildingKind: "shipyard" } as const);
  const options = [yard(other.id), yard(base.id)];
  assert.deepEqual(chooseReplacementYard(view, options), yard(base.id));
  foe.atWar = true;
  assert.deepEqual(chooseReplacementYard(view, options), yard(other.id));
  const remote = { ...base, id: "remote", starId: neighbor + 1 };
  view.fleets.starbases.push(remote);
  view.snapshot.hyperlanes = [[base.starId, other.starId], [remote.starId, neighbor]];
  view.snapshot.starOwnership = [[base.starId, 0], [other.starId, 0], [remote.starId, 0], [neighbor, 0]];
  assert.deepEqual(chooseReplacementYard(view, [yard(remote.id), yard(other.id)]), yard(other.id));
  assert.equal(chooseReplacementYard(view, []), undefined);
});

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
