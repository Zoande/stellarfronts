import assert from "node:assert/strict";
import test from "node:test";
import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { processCombatProjectiles } from "../game/fleet-combat";
import { processConstructionRepairs, processShipRepairs, processShipShortageEffects, processStarbaseRepairs } from "../game/economy-tick";
import { getFleetShieldEndurance } from "../game/state-queries";
import { SHORTAGE_SITUATION_ID, situationInstanceId } from "../../src/data/Situations";

function fixture() {
  const saved = createHeadlessGame({ worldSeed: 42, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const { context: ctx } = createGameCore(saved.game, createMemoryAuth(), { initialState: saved.state });
  const { state } = ctx;
  const ship = state.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  const fleet = state.fleets.find(f => f.id === ship.fleetId)!;
  const base = state.starbases.find(b => b.ownerId === 0 && b.starId === fleet.currentStarId)!;
  const builderId = state.ships.find(s => s.ownerId === 0 && s.shipKind === "constructionShip")!.fleetId;
  const builder = state.fleets.find(f => f.id === builderId)!;
  const funds = state.factionEconomies.find(e => e.factionId === 0)!;
  base.maxShield = base.shield = ship.maxShield = ship.shield = 100;
  funds.stockpiles.energy = 5000;
  return { ctx, state, ship, fleet, base, builder, funds };
}

for (const kind of ["electric", "ionStorm"] as const) {
  test(kind + " stops all shield charges without blocking armor repairs", () => {
    const { ctx, state, fleet, ship, base, builder, funds } = fixture();
    state.nebulae = [{ id: 1, kind, starIds: [base.starId], centerX: 0, centerZ: 0, radiusWorld: 5 }];
    processShipShortageEffects(ctx);
    builder.repairOrder = { targetFleetId: fleet.id, stage: "shield", startedAtYear: state.clock.year, progressHours: 0 };
    const energy = funds.stockpiles.energy;
    for (let i = 0; i < 3; i++) {
      processStarbaseRepairs(ctx, 10);
      processShipRepairs(ctx, 10);
      processConstructionRepairs(ctx, 10);
      assert.equal(ship.shield, 0);
      assert.equal(state.starbases.find(b => b.id === base.id)!.shield, 0);
      assert.equal(funds.stockpiles.energy, energy);
    }
    assert.equal(builder.repairOrder, null);
    ship.armor = 0;
    ship.maxArmor = 100;
    fleet.orbitTarget = { kind: "starbase", starId: base.starId, position: fleet.systemPosition, starbaseId: base.id };
    processShipRepairs(ctx, 10);
    assert.ok(ship.armor > 0);
    state.nebulae = [];
    processStarbaseRepairs(ctx, 150);
    processShipRepairs(ctx, 150);
    assert.equal(ship.shield, ship.maxShield);
    assert.equal(state.starbases.find(b => b.id === base.id)!.shield, base.maxShield);
    assert.ok(funds.stockpiles.energy < energy);
  });
}

test("radiation acts on exposed armor first and is independent of step length", () => {
  const { ctx, state, ship, base, fleet } = fixture();
  state.nebulae = [{ id: 1, kind: "radiation", starIds: [base.starId], centerX: 0, centerZ: 0, radiusWorld: 5 }];
  ship.maxHull = ship.hull = ship.hp = 150;
  ship.maxArmor = ship.armor = 50;
  processShipShortageEffects(ctx, 3600);
  assert.equal(ship.armor, 50, "friendly station");
  base.ownerId = 1;
  for (let i = 0; i < 12; i++) processShipShortageEffects(ctx, 150);
  assert.ok(Math.abs(ship.armor) < 1e-8 && Math.abs(ship.hull - 150) < 1e-8);
  processShipShortageEffects(ctx, 1800);
  assert.ok(Math.abs(ship.hp - 100) < 1e-8);
  assert.equal(ship.hp, ship.hull);
  ship.hull = ship.hp = 150;
  ship.armor = 50;
  processShipShortageEffects(ctx, 3600);
  assert.equal(ship.hull, 100);
  processShipShortageEffects(ctx, 7200);
  assert.equal(ship.hp, 1, "radiation on its own cannot destroy a ship");
  ship.hull = ship.hp = 0.1;
  ship.armor = 5;
  processShipShortageEffects(ctx, 7200);
  assert.equal(ship.hp, 0.1, "never heal a damaged ship to the floor");
  fleet.phase = "missingInAction";
  ship.hull = 100;
  processShipShortageEffects(ctx, 1800);
  assert.equal(ship.hull, 100);
});

test("a field crew can finish work in a radiation cloud without a port", () => {
  const { ctx, state, ship, fleet, base, builder } = fixture();
  state.nebulae = [{ id: 1, kind: "radiation", starIds: [base.starId], centerX: 0, centerZ: 0, radiusWorld: 5 }];
  state.starbases = [];
  ship.hull = ship.hp = 1;
  ship.armor = 0;
  builder.repairOrder = { targetFleetId: fleet.id, stage: "hull", startedAtYear: state.clock.year, progressHours: 0 };
  for (let i = 0; i < 100 && builder.repairOrder; i++) {
    processConstructionRepairs(ctx, 150);
    if (builder.repairOrder) processShipShortageEffects(ctx, 150);
  }
  assert.equal(builder.repairOrder, null);
  assert.equal(ship.hull, ship.maxHull);
  assert.equal(ship.armor, ship.maxArmor);
  processShipShortageEffects(ctx, 150);
  assert.ok(ship.hull + ship.armor < ship.maxHull + ship.maxArmor);
});

test("an energy shortage limits ship, field and station charging equally", () => {
  const { ctx, state, fleet, ship, base, builder } = fixture();
  state.situations.push({
    id: situationInstanceId(SHORTAGE_SITUATION_ID, 0, "energy"), defId: SHORTAGE_SITUATION_ID,
    factionId: 0, subject: "energy", progress: 100, startedAtYear: state.clock.year, lastThreshold: 0,
  });
  ship.shield = base.shield = 0;
  processStarbaseRepairs(ctx, 150);
  processShipRepairs(ctx, 150);
  assert.equal(ship.shield, 25);
  assert.equal(state.starbases.find(b => b.id === base.id)!.shield, 25);
  ship.shield = 0;
  builder.repairOrder = { targetFleetId: fleet.id, stage: "shield", startedAtYear: state.clock.year, progressHours: 0 };
  processConstructionRepairs(ctx, 300);
  assert.equal(ship.shield, 25);
});

test("a fleet doctrine changes projectile damage without overcharging a ship", () => {
  const { ctx, state, ship, fleet, base } = fixture();
  state.diplomacy.wars.push({ id: "defense", attackerFactionId: 1, defenderFactionId: 0,
    startedAtYear: state.clock.year, preWarOwnership: [] });
  const govt = state.governments.find(g => g.factionId === 0)!;
  for (const doctrine of ["defensiveDoctrine", "fortressDoctrine"] as const) {
    govt.selectedLawOptionIds.militaryDoctrine = doctrine;
    const endurance = getFleetShieldEndurance(state, fleet);
    assert.ok(endurance >= (doctrine === "fortressDoctrine" ? 1.16 : 1.08));
    ship.shield = 100;
    processShipShortageEffects(ctx);
    assert.equal(ship.shield, 100);
    state.combatProjectiles.push({
      id: doctrine, ownerId: 1, sourceActorId: "attacker", sourceActorKind: "fleet", sourceMountKey: "test",
      targetActorId: fleet.id, targetActorKind: "fleet", targetShipId: ship.id, starId: base.starId,
      attackClass: "beam", interceptableBy: [], launchYear: state.clock.year, impactYear: state.clock.year,
      sourcePosition: { x: 20, y: 0, z: 0 }, targetPosition: fleet.systemPosition, damage: 50,
      shieldPenetration: 0, armorPenetration: 0, shieldDamageMultiplier: 1, armorDamageMultiplier: 1, hullDamageMultiplier: 1,
      lockedHit: true, accuracyMiss: false, dodged: false, guided: false, reacquired: false, hp: 1, maxHp: 1, evasion: 0, status: "inFlight",
    });
    processCombatProjectiles(ctx, new Map(state.ships.map(s => [s.id, s])));
    assert.ok(Math.abs(ship.shield - (100 - 50 / endurance)) < 1e-8);
  }
});
