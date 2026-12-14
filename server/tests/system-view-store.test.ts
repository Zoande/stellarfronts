import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPlanetStatesFromStars, generateStarMap } from "../../src/data/StarMap";
import {
  DEFAULT_ORBIT_EPOCH_MS,
  getPlanetSystemPosition,
  getSystemOrbitLayout,
  SYSTEM_FLEET_Y,
} from "../../src/data/SystemCoordinates";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import type { ServerCombatProjectile, ServerFleet, ServerShip, SystemDetailPayload } from "../../src/game/GameProtocol";
import { SystemViewStore } from "../../src/scenes/system/SystemViewStore";

function createStars() {
  return generateStarMap(220, 220, 18, 12015, 8, {
    innerRadiusFraction: 0.08,
    outerRadiusFraction: 0.92,
    spiralArms: 3,
    spiralTightness: 1.35,
    armSpread: 0.42,
  });
}

function createFleet(id: string, overrides: Partial<ServerFleet> = {}): ServerFleet {
  return {
    id,
    ownerId: 1,
    shipIds: [],
    currentStarId: 0,
    phase: "idle",
    systemPosition: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
    ...overrides,
  } as ServerFleet;
}

function createPayload(fleets: ServerFleet[]): SystemDetailPayload {
  const stars = createStars();
  return {
    star: stars[0],
    planetStates: buildPlanetStatesFromStars(stars).filter((planetState) => planetState.starId === 0),
    fleets,
    ships: fleets.flatMap((fleet) => fleet.shipIds.map((shipId) => ({
      id: shipId,
      ownerId: fleet.ownerId,
      fleetId: fleet.id,
      shipKind: "corvette",
    } as ServerShip))),
    starbases: [],
    recentCombatContacts: [],
    hyperlaneExits: [],
    factions: [],
    shipDesigns: [],
    technology: null,
    starOwnerId: null,
  };
}

test("SystemViewStore interpolates fleet movement segments", () => {
  const fleet = createFleet("fleet-a", {
    movementPlan: {
      destinationStarId: 0,
      startedAtYear: 2100,
      endsAtYear: 2101,
      totalDays: GAME_DAYS_PER_YEAR,
      segments: [{
        kind: "system",
        fromStarId: 0,
        toStarId: 0,
        startYear: 2100,
        endYear: 2101,
        from: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
        to: { x: 10, y: SYSTEM_FLEET_Y, z: 20 },
      }],
    },
  });
  const store = new SystemViewStore(createPayload([fleet]), 2100.5);

  assert.deepEqual(store.getFleetSystemPosition(fleet), { x: 5, y: SYSTEM_FLEET_Y, z: 10 });
});

test("the render clock cannot pull a fleet across the system during hyperlane transit", () => {
  const local = { x: 2, y: SYSTEM_FLEET_Y, z: 8 };
  const exit = { x: 52, y: SYSTEM_FLEET_Y, z: 0 };
  const entry = { ...exit, x: -52 };
  const target = { x: 10, y: SYSTEM_FLEET_Y, z: 20 };
  const fleet = createFleet("fleet-a", {
    systemPosition: local,
    movementPlan: {
      destinationStarId: 1, startedAtYear: 2101, endsAtYear: 2104, totalDays: 3 * GAME_DAYS_PER_YEAR,
      segments: [
        { kind: "system", fromStarId: 0, toStarId: 0, startYear: 2101, endYear: 2102, from: local, to: exit },
        { kind: "hyperlane", fromStarId: 0, toStarId: 1, startYear: 2102, endYear: 2103, from: exit, to: entry },
        { kind: "system", fromStarId: 1, toStarId: 1, startYear: 2103, endYear: 2104, from: entry, to: target },
      ],
    },
  });
  const store = new SystemViewStore(createPayload([fleet]));
  assert.deepEqual(store.getFleetSystemPosition(fleet, 2100.999), local);
  for (const year of [2102, 2102.5, 2103.1, 2104.1]) {
    assert.deepEqual(store.getFleetSystemPosition(fleet, year), exit);
  }
  const arrived = { ...fleet, currentStarId: 1, systemPosition: entry };
  const destination = createPayload([arrived]);
  destination.star = createStars()[1];
  store.applyPayload(destination);
  for (const year of [2101.99, 2102, 2102.999]) {
    assert.deepEqual(store.getFleetSystemPosition(arrived, year), entry);
  }
  assert.deepEqual(store.getFleetSystemPosition(arrived, 2103.5), { x: -21, y: SYSTEM_FLEET_Y, z: 10 });
  assert.deepEqual(store.getFleetSystemPosition(arrived, 2104.1), target);
});

test("SystemViewStore lets active movement override destination orbit targets", () => {
  const fleet = createFleet("fleet-a", {
    orbitTarget: {
      kind: "starbase",
      starId: 0,
      starbaseId: "starbase-a",
      position: { x: 80, y: SYSTEM_FLEET_Y, z: 80 },
    },
    movementPlan: {
      destinationStarId: 0,
      destinationOrbitTarget: {
        kind: "starbase",
        starId: 0,
        starbaseId: "starbase-a",
        position: { x: 80, y: SYSTEM_FLEET_Y, z: 80 },
      },
      startedAtYear: 2100,
      endsAtYear: 2101,
      totalDays: GAME_DAYS_PER_YEAR,
      segments: [{
        kind: "system",
        fromStarId: 0,
        toStarId: 0,
        startYear: 2100,
        endYear: 2101,
        from: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
        to: { x: 10, y: SYSTEM_FLEET_Y, z: 20 },
      }],
    },
  });
  const store = new SystemViewStore(createPayload([fleet]), 2100.5);

  assert.deepEqual(store.getFleetSystemPosition(fleet), { x: 5, y: SYSTEM_FLEET_Y, z: 10 });
});

test("SystemViewStore resolves planet orbit positions", () => {
  const payload = createPayload([]);
  const planet = payload.star.system.planets[0];
  assert.ok(planet, "test system should contain a planet");
  const fleet = createFleet("fleet-a", {
    orbitTargetPlanetId: planet.id,
    orbitOffset: { x: 1, y: SYSTEM_FLEET_Y, z: 2 },
  });
  payload.fleets = [fleet];
  const year = 2102.25;
  const store = new SystemViewStore(payload, year);
  const nowMs = DEFAULT_ORBIT_EPOCH_MS + ((year - GAME_START_YEAR) * GAME_DAYS_PER_YEAR * REAL_MS_PER_GAME_DAY);
  const planetPosition = getPlanetSystemPosition(planet, 0, nowMs, getSystemOrbitLayout(payload.star.type));

  assert.deepEqual(store.getFleetSystemPosition(fleet), {
    x: planetPosition.x + 1,
    y: SYSTEM_FLEET_Y,
    z: planetPosition.z + 2,
  });
});

test("SystemViewStore prunes deleted selected fleets", () => {
  const fleetA = createFleet("fleet-a");
  const fleetB = createFleet("fleet-b");
  const store = new SystemViewStore(createPayload([fleetA, fleetB]));
  store.setSelectedFleetIds(["fleet-a", "fleet-b"]);
  store.applyPayload(createPayload([fleetB]));

  assert.deepEqual(store.getSelectedFleetIds(), ["fleet-b"]);
});

test("SystemViewStore exposes active combat projectiles from refreshed payloads", () => {
  const payload = createPayload([]);
  const projectile: ServerCombatProjectile = {
    id: "projectile-a",
    ownerId: 1,
    sourceActorId: "fleet-a",
    sourceActorKind: "fleet",
    sourceShipId: "ship-a",
    sourceMountKey: "torpedo-large",
    targetActorId: "fleet-b",
    targetActorKind: "fleet",
    targetShipId: "ship-b",
    starId: payload.star.id,
    attackClass: "torpedo",
    interceptableBy: ["pointDefense"],
    launchYear: 2100,
    impactYear: 2100.01,
    sourcePosition: { x: -2, y: SYSTEM_FLEET_Y, z: 0 },
    targetPosition: { x: 2, y: SYSTEM_FLEET_Y, z: 0 },
    damage: 44,
    shieldPenetration: 0.52,
    armorPenetration: 0.28,
    shieldDamageMultiplier: 1,
    armorDamageMultiplier: 1,
    hullDamageMultiplier: 1.1,
    lockedHit: true,
    accuracyMiss: false,
    dodged: false,
    guided: true,
    reacquired: false,
    hp: 9,
    maxHp: 9,
    evasion: 0.5,
    status: "inFlight",
  };
  payload.combatProjectiles = [projectile];
  const store = new SystemViewStore(payload, 2100);

  assert.deepEqual(store.getCombatProjectiles(), [projectile]);

  const refreshed = createPayload([]);
  refreshed.combatProjectiles = [];
  store.applyPayload(refreshed);
  assert.deepEqual(store.getCombatProjectiles(), []);
});

test("solar visuals, camera subjects and orbiting fleets use the same positions", async () => {
  const { SpatialIndex } = await import("../../src/engine/SpatialIndex");
  const { Solar } = await import("../../src/engine/Solar");
  const { FleetLayer } = await import("../../src/engine/FleetLayer");
  const { SystemAssetRegistry } = await import("../../src/engine/SystemAssetRegistry");
  const { Frame } = await import("../../src/engine/Frame");
  const { Vec3 } = await import("../../src/engine/math");
  const payload = createPayload([]);
  const planet = payload.star.system.planets[0];
  const fleet = createFleet("fleet-a", {
    orbitTargetPlanetId: planet.id,
    orbitOffset: { x: 2, y: SYSTEM_FLEET_Y, z: 1 },
    shipIds: ["corvette-a"],
  });
  const units = createPayload([fleet]);
  const year = 2103.521;
  const store = new SystemViewStore(units, year);
  const index = new SpatialIndex();
  const solar = new Solar(index);
  const assets = new SystemAssetRegistry();
  const layer = new FleetLayer(index, assets, store);
  const frame = new Frame();
  frame.begin(1 / 60, 1);
  solar.update(units.star, [], year);
  const center = store.getFleetSystemPosition(fleet);
  layer.update(frame, [{ id: fleet.id, position: center, tacticalRadius: 2 }]);
  const ship = index.get("ship", "corvette-a")!;
  const badge = index.get("fleet", fleet.id)!;
  assert.ok(badge.radius > ship.radius);
  assert.equal(layer.inspectionTarget(badge), ship);
  assert.equal(layer.inspectionTarget(ship), ship);
  const subject = index.subject(layer.inspectionTarget(badge));
  const world = index.get("planet", planet.id)!;
  assert.ok(Math.abs(ship.position.x - world.position.x - 2) < .001);
  assert.ok(Math.abs(ship.position.z - world.position.z - 1) < .001);
  frame.camera.target = Vec3.from(center);
  frame.camera.radius = 1.65;
  frame.camera.update(720, 480);
  assert.equal(index.pick(frame.camera, 360, 240)?.key, ship.key);
  solar.draw(frame, units.star, [], 1, false);
  layer.draw(frame, 1, new Set(), undefined, false);
  assert.ok(frame.shadowFocus);
  assert.ok(frame.instances.length > 4);
  frame.begin(1 / 60, 2);
  layer.draw(frame, 1, new Set([fleet.id]), ship.key, false);
  assert.ok(frame.instances.length > 4);
  assert.ok(frame.instances.every(i => !i.highlight), "the selection tint should fade for close inspection");
  frame.begin(1 / 60, 3);
  frame.camera.radius = 55;
  frame.camera.update(720, 480);
  layer.draw(frame, 1, new Set([fleet.id]), undefined, false);
  assert.ok(frame.instances.some(i => i.highlight > 0), "the tactical view should highlight the ship");
  const actual = layer.emitter(fleet.id, ship.id, "beam", 2)!;
  assert.ok(actual.subtract(ship.position).length() > .001);
  assert.ok(actual.subtract(ship.position).length() < ship.radius);
  index.clear();
  const duo = createFleet(fleet.id, { shipIds: [ship.id, "corvette-b"] });
  store.applyPayload(createPayload([duo]));
  layer.refresh();
  layer.update(frame, [{ id: fleet.id, position: center, tacticalRadius: 2 }]);
  const formation = index.get("fleet", fleet.id)!;
  assert.equal(layer.inspectionTarget(formation), formation);
  index.clear();
  store.applyPayload(createPayload([]));
  layer.refresh();
  layer.update(frame, []);
  assert.equal(subject.position(), null);
  assets.dispose();
});

test("combat feedback uses the event clock, expires and deduplicates replayed contacts", async () => {
  const { SpatialIndex } = await import("../../src/engine/SpatialIndex");
  const { FleetLayer } = await import("../../src/engine/FleetLayer");
  const { BattleEffects } = await import("../../src/engine/BattleEffects");
  const { SystemAssetRegistry } = await import("../../src/engine/SystemAssetRegistry");
  const { Frame } = await import("../../src/engine/Frame");
  const layer = new FleetLayer(new SpatialIndex(), new SystemAssetRegistry(), new SystemViewStore(createPayload([])));
  const contact = {
    id: "c", year: 2100, sourceId: "a", sourceKind: "fleet", sourceOwnerId: 1,
    targetId: "b", targetKind: "fleet", targetOwnerId: 2, hit: true,
    weaponId: "phase", shieldDamage: 10, armorDamage: 0, hullDamage: 5, targetDestroyed: false,
    sourcePosition: { x: 2, y: 0, z: 1 }, targetPosition: { x: 0, y: 0, z: 0 },
  } as const;
  const frame = new Frame();
  frame.camera.radius = 12;
  frame.camera.update(800, 640);
  let impulses = 0;
  const events = new BattleEffects(layer, () => impulses++);
  events.sync([contact], [], 2100);
  for (let i = 0; i < 20; i++) {
    frame.begin(.1, i / 10);
    events.draw(frame, 2100, 1);
    if (i === 0) {
      assert.ok(frame.sprites.some(item => item.style === "shield"));
      assert.ok(frame.lines.length);
    }
    events.sync([contact], [], 2100);
  }
  assert.equal(impulses, 1);
  assert.equal(frame.lines.length + frame.sprites.length, 0);
});

test("only current celestial disks occlude system labels, independent of formation size",async()=>{
  const { SpatialIndex }=await import("../../src/engine/SpatialIndex");
  const { Camera }=await import("../../src/engine/Camera");
  const index=new SpatialIndex();
  const camera=new Camera();
  camera.radius=30;
  camera.update(960,540);
  const target=index.put("fleet","escort",camera.target,1);
  const middle=camera.eye.scale(.5);
  for(let i=0;i<500;i++)index.put("ship",i,middle,2);
  assert.equal(index.visible(camera,target),true);
  const planet=index.put("planet",1,middle,2);
  assert.equal(index.visible(camera,target),false);
  assert.equal(index.visible(camera,planet),true);
  index.put("planet",1,middle.add(camera.right.scale(8)),2);
  assert.equal(index.visible(camera,target),true);
  index.put("star",4,middle,2);
  assert.equal(index.visible(camera,target),false);
  index.clear();
  const fresh=index.put("fleet","escort",camera.target,1);
  assert.equal(index.visible(camera,fresh),true);
});
