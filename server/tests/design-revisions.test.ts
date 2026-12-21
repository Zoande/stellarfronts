import assert from "node:assert/strict";
import test from "node:test";
import { calculateShipDesignStats, type ShipDesign } from "../../src/data/ShipDesigns";
import type { SaveShipDesignCommand } from "../../src/game/GameProtocol";
import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import { createHeadlessGame } from "../game/headless-game";
import { calculateShipUpgradePlan } from "../game/fleet-factory";

function fixture() {
  const game = createHeadlessGame({ worldSeed: 19, simulationSeed: 71,
    initialWorld: { starCount: 12, factionCount: 2 }, stepMs: REAL_MS_PER_GAME_DAY,
    accounts: { owners: { 0: 17 }, balances: {} } });
  const s = game.diagnosticState();
  const yard = s.starbases.find((b) => b.ownerId === 0)!;
  yard.buildingSlots[0] = "shipyard";
  s.factionEconomies[0].crewStockpile = 1e6;
  s.factionEconomies[0].stockpiles.alloys = 1e5;
  const ship = s.ships.find((v) => v.ownerId === 0 && v.shipKind === "corvette")!;
  const original = s.shipDesigns.find((d) => d.id === ship.designId)!;
  const actor = game.createHumanActor(17, 0);
  return { game, s, actor, ship, original, yard };
}

function edit(d: ShipDesign, overrides: Partial<SaveShipDesignCommand> = {}): SaveShipDesignCommand {
  return { type: "saveShipDesign", designId: d.id, name: "Revised", shipKind: d.shipKind,
    weaponSectionModuleIds: d.weaponSectionModuleIds, defenseSectionModuleIds: d.defenseSectionModuleIds,
    weaponModuleIds: d.weaponModuleIds, defenseModuleIds: d.defenseModuleIds.map(() => "defense_armor_plating"),
    utilityModuleIds: d.utilityModuleIds, ...overrides };
}

test("editing a deployed design preserves damage, cooldowns and equipment until a paid refit completes", () => {
  const { game, s, actor, ship, original, yard } = fixture();
  const count = s.shipDesigns.length;
  ship.shield = 2;
  ship.weaponCooldowns = { laser: 20 };
  const before = structuredClone(ship);
  assert.equal(game.act(actor, edit(original)).ok, true);
  const revision = s.shipDesigns.find((d) => d.id === ship.targetDesignId)!;
  assert.equal(s.shipDesigns.length, count + 1);
  assert.equal(revision.status, "active");
  assert.equal(original.status, "decommissioned");
  assert.deepEqual(ship, { ...before, targetDesignId: revision.id });
  assert.equal(game.act(actor, edit(original)).ok, false);
  assert.equal(game.act(actor, { type: "buildStarbaseShip", starbaseId: yard.id,
    shipKind: original.shipKind, designId: original.id }).ok, false);
  const stock = s.factionEconomies[0].stockpiles.alloys;
  assert.equal(game.act(actor, { type: "upgradeShip", shipId: ship.id, starbaseId: yard.id }).ok, true);
  assert.ok(s.factionEconomies[0].stockpiles.alloys < stock);
  const paid = structuredClone(s.starbases.find((b) => b.id === yard.id)!.shipQueue);
  assert.equal(paid[0].targetDesignId, revision.id);
  assert.equal(ship.designId, original.id);
  assert.equal(game.act(actor, edit(revision, { name: "Third", defenseModuleIds: original.defenseModuleIds })).ok, true);
  assert.deepEqual(s.starbases.find((b) => b.id === yard.id)!.shipQueue, paid);
  const loaded = createHeadlessGame({ checkpoint: game.exportCheckpoint(), stepMs: REAL_MS_PER_GAME_DAY });
  const refitted = () => loaded.diagnosticState().ships.find((v) => v.id === ship.id)!;
  assert.equal(refitted().designId, original.id);
  loaded.step((paid[0].totalDays + 5) * REAL_MS_PER_GAME_DAY);
  assert.equal(refitted().designId, revision.id);
  assert.equal(refitted().maxArmor, calculateShipDesignStats(revision).combat.maxArmor);
});

test("a yard finishes the ordered loadout even after its only template is replaced and reloaded", () => {
  const { game, s, actor, yard, ship, original } = fixture();
  const separate = edit(original, { designId: undefined, name: "Build only" });
  assert.equal(game.act(actor, separate).ok, true);
  const template = s.shipDesigns.find((d) => d.name === separate.name)!;
  assert.equal(game.act(actor, { type: "buildStarbaseShip", shipKind: template.shipKind,
    starbaseId: yard.id, designId: template.id }).ok, true);
  assert.equal(game.act(actor, edit(template, { defenseModuleIds: original.defenseModuleIds })).ok, true);
  assert.equal(template.status, "decommissioned");
  const loaded = createHeadlessGame({ checkpoint: game.exportCheckpoint(), stepMs: REAL_MS_PER_GAME_DAY });
  loaded.step(60 * REAL_MS_PER_GAME_DAY);
  const completed = loaded.diagnosticState().ships.find((v) => v.ownerId === 0 && v.shipKind === "corvette" && v.id !== ship.id)!;
  assert.equal(completed.designId, template.id);
  assert.equal(completed.maxArmor, calculateShipDesignStats(template).combat.maxArmor);
});

test("renaming a design cannot reset cooldowns or change hulls", () => {
  const { game, s, actor, ship, original } = fixture();
  ship.weaponCooldowns = { laser: 20 };
  const count = s.shipDesigns.length;
  assert.equal(game.act(actor, edit(original, { defenseModuleIds: original.defenseModuleIds })).ok, true);
  assert.equal(s.shipDesigns.length, count);
  assert.equal(original.name, "Revised");
  assert.deepEqual(ship.weaponCooldowns, { laser: 20 });
  assert.equal(game.act(actor, edit(original, { shipKind: "constructionShip" })).ok, false);
  assert.equal(original.shipKind, "corvette");
});

test("decommissioning a target cannot reprice or redirect an already-paid upgrade", () => {
  const { game, s, actor, ship, original, yard } = fixture();
  assert.ok(game.act(actor, edit(original, { designId: undefined })).ok);
  const revision = s.shipDesigns.find((d) => d.name === "Revised")!;
  assert.ok(game.act(actor, { type: "upgradeShip", shipId: ship.id, starbaseId: yard.id, targetDesignId: revision.id }).ok);
  const paid = structuredClone(s.starbases.find((b) => b.id === yard.id)!.shipQueue);
  assert.ok(game.act(actor, { type: "decommissionShipDesign", designId: revision.id }).ok);
  assert.deepEqual(s.starbases.find((b) => b.id === yard.id)!.shipQueue, paid);
  game.step((paid[0].totalDays + 5) * REAL_MS_PER_GAME_DAY);
  assert.equal(s.ships.find((v) => v.id === ship.id)!.designId, revision.id);
});

test("a platform's discounted price and yard bonus are billed once across deposit and installments", () => {
  const { game, s, actor, yard } = fixture();
  const design = s.shipDesigns.find(d => d.ownerId === 0 && d.shipKind === "defensePlatform")!;
  yard.buildingSlots[1] = "logisticsDepot";
  assert.ok(game.act(actor, { type: "buildStarbaseShip", starbaseId: yard.id, shipKind: design.shipKind, designId: design.id }).ok);
  const item = s.starbases.find(b => b.id === yard.id)!.shipQueue[0];
  const stats = calculateShipDesignStats(design);
  for (const kind of ["energy", "minerals", "goods", "alloys"] as const) {
    const cost = stats.cost[kind] * 0.95;
    assert.ok(Math.abs(item.cost[kind] - cost) < 1e-8);
    assert.ok(Math.abs(item.upfrontCost[kind] - cost * 0.05) < 1e-8);
    assert.ok(Math.abs(item.upfrontCost[kind] + item.totalDays * item.resourceUpkeepPerDay[kind] - cost) < 1e-8);
  }
});

test("a disabled platform must pay for both reactivation and replacement equipment", () => {
  const { game, s, actor, yard } = fixture();
  const platform = s.shipDesigns.find((d) => d.ownerId === 0 && d.shipKind === "defensePlatform")!;
  assert.ok(game.act(actor, { type: "buildStarbaseShip", starbaseId: yard.id, shipKind: platform.shipKind,
    designId: platform.id }).ok);
  const stats = calculateShipDesignStats(platform);
  game.step((stats.buildDays + 5) * REAL_MS_PER_GAME_DAY);
  const ship = s.ships.find((v) => v.ownerId === 0 && v.shipKind === "defensePlatform")!;
  ship.disabled = true;
  assert.ok(game.act(actor, edit(platform)).ok);
  const target = s.shipDesigns.find((d) => d.id === ship.targetDesignId)!;
  const refit = calculateShipUpgradePlan(platform, target);
  assert.ok(game.act(actor, { type: "upgradeShip", shipId: ship.id, starbaseId: yard.id, targetDesignId: target.id }).ok);
  const item = s.starbases.find((b) => b.id === yard.id)!.shipQueue[0];
  assert.equal(item.totalDays, Math.ceil(stats.buildDays * 0.25) + refit.totalDays);
  assert.equal(item.cost.alloys, stats.cost.alloys * 0.15 + refit.cost.alloys);
});
