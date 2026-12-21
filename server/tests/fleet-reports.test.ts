import test from "node:test";
import assert from "node:assert/strict";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { captureStarbase, ensureFleetBattleSnapshot, processContinuousFleetCombat } from "../game/fleet-combat";
import { createFleet, createShipFromDesign } from "../game/fleet-factory";
import { resolveShipDesign } from "../game/ship-designs";
import { GAME_HOURS_PER_YEAR } from "../../src/game/GameTime";

function fixture() {
  const saved = createHeadlessGame({
    worldSeed: 11, simulationSeed: 43, initialWorld: { starCount: 12, factionCount: 2 },
  }).exportCheckpoint();
  return createGameCore(saved.game, createMemoryAuth(saved.accounts), { initialState: saved.state }).context;
}

test("a wipe reports losses to the owner once, before the fleet leaves the roster", () => {
  const ctx = fixture(), state = ctx.state;
  const fleet = state.fleets.find(f => f.ownerId === 0)!;
  const ships = new Map(state.ships.map(s => [s.id, s]));
  ensureFleetBattleSnapshot(ctx, fleet, ships);
  const lost = [...fleet.shipIds];
  for (const id of lost) ships.get(id)!.hull = 0;
  processContinuousFleetCombat(ctx, 0.1, 0.1 / 24);
  assert.ok(!state.fleets.some(f => f.id === fleet.id));
  assert.equal(state.combatReports.length, 1);
  assert.equal(state.combatReports[0].ownerId, fleet.ownerId);
  assert.deepEqual(state.combatReports[0].shipsLost, lost);
  assert.deepEqual(state.combatReports[0].participantFleetIds, [fleet.id]);
  state.clock.year += 72 / GAME_HOURS_PER_YEAR;
  processContinuousFleetCombat(ctx, 72, 3);
  assert.equal(state.combatReports.length, 1);
});

test("station fire can account for a destroyed transport even if the fleet never targeted an enemy", () => {
  const ctx = fixture(), s = ctx.state;
  const base = s.starbases.find(b => b.ownerId === 0)!;
  const ship = createShipFromDesign(ctx, 1, "visitor", resolveShipDesign(s.shipDesigns, 1, "scienceShip"));
  ship.shield = 0;
  ship.armor = 0;
  ship.hull = 1;
  s.ships = [ship];
  const fleet = createFleet(ctx, 1, base.starId, [ship.id], "visitor");
  fleet.systemPosition = { ...base.systemPosition, x: base.systemPosition.x + 14 };
  fleet.orbitTarget = null;
  fleet.combatStance = "passive";
  fleet.combatSettings = { ...fleet.combatSettings, engagementRule: "avoid", retreatPreset: "fightOn" };
  s.fleets = [fleet];
  s.diplomacy.wars.push({ id: "station", attackerFactionId: 1, defenderFactionId: 0,
    startedAtYear: s.clock.year, endedAtYear: null, preWarOwnership: [] });
  ctx.refreshDiscovery();
  for (let i = 0; i < 20 && s.ships.length; i++) {
    s.clock.year += 12 / GAME_HOURS_PER_YEAR;
    processContinuousFleetCombat(ctx, 12, 0.5);
  }
  assert.equal(s.ships.length, 0);
  assert.equal(s.combatReports.length, 1);
  assert.equal(s.combatReports[0].ownerId, 1);
  assert.deepEqual(s.combatReports[0].shipsLost, [ship.id]);
});

test("a captured platform's prior report stays with its previous owner and excludes hidden contacts", () => {
  const ctx = fixture(), s = ctx.state;
  const base = s.starbases.find(b => b.ownerId === 0)!;
  const ship = createShipFromDesign(ctx, 0, "stationed", resolveShipDesign(s.shipDesigns, 0, "defensePlatform"));
  const fleet = createFleet(ctx, 0, base.starId, [ship.id], "stationed");
  fleet.stationaryStarbaseId = base.id;
  s.fleets.push(fleet);
  s.ships.push(ship);
  const ships = new Map(s.ships.map(unit => [unit.id, unit]));
  ensureFleetBattleSnapshot(ctx, fleet, ships);
  const unknown = createFleet(ctx, 1, base.starId, ["unobserved"], "never-seen");
  unknown.phase = "jumpingHyperlane";
  unknown.hyperlanePosition = { fromStarId: base.starId, toStarId: (base.starId + 1) % s.stars.length, progress: 0.6 };
  s.fleets.push(unknown);
  ctx.refreshDiscovery();
  ensureFleetBattleSnapshot(ctx, unknown, ships);
  assert.ok(captureStarbase(ctx, base, 1));
  assert.equal(fleet.ownerId, 1);
  assert.equal(fleet.battleSnapshot, null);
  assert.equal(s.combatReports.length, 1);
  assert.equal(s.combatReports[0].ownerId, 0);
  assert.deepEqual(s.combatReports[0].participantFleetIds, [fleet.id]);
  assert.deepEqual(s.combatReports[0].shipsLost, []);
});
