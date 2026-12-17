import { createGameCore } from "../game-runtime";
import { createHeadlessGame, createMemoryAuth, type GameCheckpoint } from "../game/headless-game";
import { createFleet, createShipFromDesign } from "../game/fleet-factory";
import { resolveShipDesign } from "../game/ship-designs";
import { simulateHeadlessCombat } from "../game/combat-simulator";
import { navalTemplate } from "../game/active-designs";
import { calculateShipDesignStats, createDefaultShipDesign, normalizeShipDesign } from "../../src/data/ShipDesigns";
import { OUTPOST_CONSTRUCTION_COST, STARBASE_LEVEL_DEFINITIONS as bases, STARBASE_LEVEL_ORDER,
  calculateStarbaseEconomy, type StarbaseLevel } from "../../src/data/Starbase";
import { getSystemStarbaseOrbitPosition, getSystemStarbasePosition } from "../../src/data/SystemCoordinates";
import { BASE_FLEET_COMMAND, getShipCommandCost } from "../../src/game/tacticalFormation";
import { materialValue } from "./settlements";

export const mobileHulls = ["corvette", "destroyer", "cruiser", "battleship"] as const;
export type MobileHull = typeof mobileHulls[number];
export type TrialHull = MobileHull | "defensePlatform";
export interface BattleSetup {
  attack: MobileHull;
  ships: number;
  station?: StarbaseLevel;
  guard: TrialHull;
  guards: number;
  /** Distance from station centre. Negative means approach from the far side. */
  entry: number;
  /** Split each force into groups within its unled command limit. */
  wings?: boolean;
}

export type BattleModel = "stock" | "Patrol" | "Guard";

export function battleDesign(kind: TrialHull, model: BattleModel = "stock", owner = 0) {
  if (model === "stock") return createDefaultShipDesign(owner, kind);
  const command = navalTemplate(kind, model);
  const design = normalizeShipDesign(command, owner);
  // A new incompatible slot must not silently turn a model into a stock ship.
  for (const field of ["weaponModuleIds", "defenseModuleIds", "utilityModuleIds"] as const) {
    if (JSON.stringify(design[field]) !== JSON.stringify(command[field])) throw new Error("Invalid " + model + " " + kind + " " + field);
  }
  return design;
}

export function hullValue(kind: TrialHull, model: BattleModel = "stock") {
  const design = battleDesign(kind, model);
  const { cost, upkeep, crewDemand, buildDays, combat } = calculateShipDesignStats(design);
  return { cost, value: materialValue(cost), upkeep, crewDemand, buildDays,
    durability: combat.maxHull + combat.maxArmor + combat.maxShield };
}
export function stationValue(level: StarbaseLevel) {
  let cost = materialValue(OUTPOST_CONSTRUCTION_COST);
  for (const tier of STARBASE_LEVEL_ORDER) {
    if (level === tier) return cost;
    cost += materialValue(bases[tier].upgrade!.cost);
  }
  throw new Error("Unknown station tier");
}

// Keep generation, unlocked design templates, government and contacts identical
// across seeds. Isolate a single engagement. No passive repairs, reinforcements,
// leaders, dark matter, diplomacy decisions or occupation of settled worlds.
export function battleTemplate(attacker: BattleModel = "stock", defender: BattleModel = "stock"): GameCheckpoint {
  const saved = createHeadlessGame({ worldSeed: 11, simulationSeed: 43, epochMs: 1_700_000_000_000,
    initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const s = saved.state;
  for (const owner of [0, 1]) {
    const model = owner === 0 ? attacker : defender;
    if (model === "stock") continue;
    for (const kind of [...mobileHulls, "defensePlatform" as const]) {
      const current = resolveShipDesign(s.shipDesigns, owner, kind);
      Object.assign(current, battleDesign(kind, model, owner), { id: current.id });
    }
  }
  s.fleets = []; s.ships = []; s.armies = []; s.groundBattles = [];
  s.leaders = []; s.planetStates = []; s.nebulae = [];
  s.intelligenceByFaction = {}; s.startingIntelligenceSeeded = false;
  s.starbases = [s.starbases[0]];
  s.starOwnership.fill(-1);
  for (const star of s.stars) { delete star.nebulaId; star.system.planets = []; }
  s.governments[1] = { ...structuredClone(s.governments[0]), factionId: 1 };
  s.factionTechnologies[1] = { ...structuredClone(s.factionTechnologies[0]), factionId: 1 };
  s.diplomacy.wars.push({ id: "station-trial", attackerFactionId: 0, defenderFactionId: 1,
    startedAtYear: s.clock.year, endedAtYear: null, preWarOwnership: [] });
  return saved;
}

export function battleContext(template: GameCheckpoint, setup: BattleSetup) {
  const { attack, ships, station, guard, guards, entry } = setup;
  if (!Number.isSafeInteger(ships) || ships < 1 || !Number.isSafeInteger(guards) || guards < 0 ||
    (!station && !guards) || !Number.isFinite(entry)) throw new Error("Invalid battle setup");
  if (guard === "defensePlatform" && guards && (!station || guards > bases[station].defensePlatformCapacity)) {
    throw new Error("Invalid platform deployment");
  }
  const state = structuredClone(template.state);
  const { context: ctx } = createGameCore(template.game, createMemoryAuth(), { initialState: state, now: () => template.nowMs });
  const center = getSystemStarbasePosition();
  const starId = 1;
  if (station) {
    const level = bases[station], { maxShield, maxArmor, maxHull } = level.combat;
    const slots = Array(level.buildingSlots).fill(null);
    state.starbases[0] = { ...state.starbases[0], ownerId: 1, starId, level: station, status: "online",
      buildingSlots: slots, systemPosition: center, economy: calculateStarbaseEconomy(station, slots),
      shield: maxShield, maxShield, armor: maxArmor, maxArmor, hull: maxHull, maxHull };
    state.starOwnership[starId] = 1;
  } else state.starbases = [];
  for (const owner of [0, 1]) {
    const kind = owner ? guard : attack, count = owner ? guards : ships;
    if (!count) continue;
    const design = resolveShipDesign(state.shipDesigns, owner, kind);
    const command = getShipCommandCost(kind);
    const capacity = setup.wings && command > 0 ? Math.floor(BASE_FLEET_COMMAND / command) : count;
    const groups = Math.ceil(count / capacity);
    for (let group = 0; group < groups; group++) {
      const id = "trial-" + owner + (group ? "." + group : "");
      const size = Math.min(capacity, count - group * capacity);
      const roster = Array.from({ length: size }, () => createShipFromDesign(ctx, owner, id, design));
      state.ships.push(...roster);
      const fleet = createFleet(ctx, owner, starId, roster.map((s) => s.id), id);
      // Line abreast, centred on the same route as the single stack.
      const offset = (group - (groups - 1) / 2) * 7;
      const origin = owner ? getSystemStarbaseOrbitPosition(center) : { ...center, x: center.x + entry };
      fleet.systemPosition = { ...origin, z: origin.z + offset };
      fleet.combatSettings.engagementRule = "engageSystem";
      fleet.combatSettings.retreatPreset = "fightOn";
      if (kind === "defensePlatform") fleet.stationaryStarbaseId = state.starbases[0].id;
      state.fleets.push(fleet);
    }
  }
  ctx.syncFleetMembership();
  ctx.refreshDiscovery();
  return ctx;
}

export function runBattle(template: GameCheckpoint, setup: BattleSetup, seed: number, laboratory = true) {
  const ctx = battleContext(template, setup);
  const result = simulateHeadlessCombat(ctx, { seed, stepHours: 12, maxHours: 24 * 75, laboratory, starId: 1 });
  const s = ctx.state;
  const station = s.starbases[0];
  const winner = result.survivingOwners.length === 1 ? result.survivingOwners[0] : null;
  return { seed, winner, captured: station?.ownerId === 0,
    attackers: s.ships.filter((m) => m.fleetId.startsWith("trial-0")).length,
    guards: s.ships.filter((m) => m.fleetId.startsWith("trial-1") && m.ownerId === 1).length,
    hull: station?.hull ?? null, hours: result.elapsedHours, resolved: result.projectilesResolved,
    stream: s.determinism?.streams.combat };
}
