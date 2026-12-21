import { getUnlockedPlanetShipyardSlots, hasQueuedDefenseBuildingTarget, PLANET_DEFENSE_BUILDING_DEFINITIONS, countPlanetShipyards, BUILDING_DEFINITIONS, BUILDING_KINDS, DISTRICT_COSTS, RESOURCE_KINDS, getEffectivePlanetDistrictLimits, getQueuedDistrictCount, getBuildingCost, isBuildingCompatible, hasQueuedBuildingTarget, getPlanetBuildingKind, getPlanetBuildingLevel, getBuildingUpgradeTargetLevel, getBuildingUpgradeCost, meetsCapitalUpgradePopulation, isPlanetBuildingEnabled } from "../../src/data/Economy";
import type { BuildingSlotArea, PlanetState, ResourceCounts, DistrictKind } from "../../src/data/Economy";
import { getRequiredTechIdsForPlanetDefenseBuilding, getRequiredTechIdsForBuilding, getRequiredTechIdsForBuildingLevel, getRequiredTechIdsForShipHull, getRequiredTechIdsForShipModule, getRequiredTechIdsForShipSection, getRequiredTechIdsForStarbaseBuilding } from "../../src/data/Technology";
import { STARBASE_LEVEL_DEFINITIONS, OUTPOST_CONSTRUCTION_COST, countStarbaseShipyards, getStarbaseShipConstructionCostMultiplier, STARBASE_BUILDING_DEFINITIONS } from "../../src/data/Starbase";
import { calculateShipDesignStats } from "../../src/data/ShipDesigns";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";
import type { ServerFleet } from "../../src/game/GameProtocol";
import { blocksHyperlaneTravel } from "../../src/game/FleetMovement";

export function strandedFleets(observation: PlannerObservation): Set<string> {
  const ids = new Set<string>();
  for (const ship of observation.fleets.ships) {
    if (ship.ownerId === observation.factionId && blocksHyperlaneTravel(ship)) ids.add(ship.fleetId);
  }
  return ids;
}

/** Completed travel normally ends in orbit, which can accept ordinary orders. */
export function isAiFleetAvailable(fleet: Pick<ServerFleet, "phase"> & Partial<Pick<ServerFleet, "movementPlan" | "hyperlanePosition" | "targetStarId">>): boolean {
  return fleet.phase === "idle" || fleet.phase === "orbiting" || fleet.phase === "orbitingPlanet"
    // Tactical combat movement can leave this phase behind after contact ends;
    // it has no transit plan or destination and accepts normal player orders.
    || fleet.phase === "movingSystem" && "movementPlan" in fleet && !fleet.movementPlan && !fleet.hyperlanePosition && fleet.targetStarId == null;
}

/** Completed orbit/tactical orders may retain their label. Actual transit and
 * construction/merge/retreat commitments, rather than that label, are busy. */
export function isAiFleetReady(fleet: ServerFleet): boolean {
  return isAiFleetAvailable(fleet) && !fleet.movementPlan && !fleet.mergeTargetFleetId && !fleet.retreatState && !fleet.repairOrder
    && !["build", "colonize", "merge", "retreat"].includes(fleet.orderType ?? "");
}

// Shared by the affordability, repair and strategy passes of one decision.
// The runtime deep freezes the detached player view. Editable forecasts
// and fixtures must continue to reflect changes made between calls.
type Entities = PlannerObservation["snapshot"]["intelligence"]["entities"];
const baseOwners = new WeakMap<Entities, Map<string, unknown>>();

/** Actual owned bases have current owner intelligence. Remembered ownership
 * after losing sensors is useful enemy intel, but cannot authorize purchases. */
export function isAiOwnedStarbase(observation: PlannerObservation, base: { id: string; ownerId: number }): boolean {
  if (base.ownerId !== observation.factionId) return false;
  const { entities } = observation.snapshot.intelligence;
  if (!Object.isFrozen(entities)) {
    const owner = entities.find((entity) => entity.kind === "starbase" && entity.id === base.id)?.fields.ownerId;
    return owner?.status === "current" && owner.value === observation.factionId;
  }
  let owners = baseOwners.get(entities);
  if (!owners) {
    owners = new Map<string, unknown>();
    for (const entity of entities) {
      if (entity.kind === "starbase" && entity.fields.ownerId?.status === "current") {
        owners.set(entity.id, entity.fields.ownerId.value);
      }
    }
    baseOwners.set(entities, owners);
  }
  return owners.get(base.id) === observation.factionId;
}

export interface AiCandidates {
  economy: GameAction[];
  research: GameAction[];
  repairs: GameAction[];
  movement: GameAction[];
  expansion: GameAction[];
  colonization: GameAction[];
  ships: GameAction[];
  infrastructure: GameAction[];
}

/** Advisory candidates, computed only from detached observations and public catalogs. */
export function getAiCandidates(observation: PlannerObservation, includePlatforms = false): AiCandidates {
  const { factionId, snapshot, fleets, planets } = observation;
  const result: AiCandidates = { economy: [], research: [], repairs: [], movement: [], expansion: [], colonization: [], ships: [], infrastructure: [] };
  const economy = snapshot.factionEconomies.find((e) => e.factionId === factionId);
  const tech = snapshot.technologies.find((t) => t.factionId === factionId);
  const completed = new Set(tech?.completedTechIds ?? []);
  const unlocked = (ids: string[]) => ids.length === 0 || ids.some((id) => completed.has(id));
  const affordable = (cost: Partial<ResourceCounts>) => !!economy && RESOURCE_KINDS.every((r) => economy.stockpiles[r] >= (cost[r] ?? 0));
  const shipDesigns = fleets.shipDesigns.filter((design) => design.ownerId === factionId && design.status === "active"
    && design.shipKind !== "armyShip" && (includePlatforms || design.shipKind !== "defensePlatform") && unlocked(getRequiredTechIdsForShipHull(design.shipKind))
    && [...design.weaponSectionModuleIds, ...design.defenseSectionModuleIds].every((id) => unlocked(getRequiredTechIdsForShipSection(id)))
    && [...design.weaponModuleIds, ...design.defenseModuleIds, ...design.utilityModuleIds].every((id) => unlocked(getRequiredTechIdsForShipModule(id))));
  for (const base of fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base) && base.status === "online")) {
    if (unlocked(getRequiredTechIdsForStarbaseBuilding("shipyard")) && affordable(STARBASE_BUILDING_DEFINITIONS.shipyard.cost)) {
      const slotIndex = base.buildingSlots.findIndex((slot, index) => index < STARBASE_LEVEL_DEFINITIONS[base.level].buildingSlots && !slot && !base.constructionQueue.some((item) => item.kind === "building" && item.slotIndex === index));
      if (slotIndex >= 0) result.infrastructure.push({ type: "buildStarbaseBuilding", starbaseId: base.id, slotIndex, buildingKind: "shipyard" });
    }
    if (countStarbaseShipyards(base.buildingSlots) <= 0) continue;
    for (const design of shipDesigns) {
      const stats = calculateShipDesignStats(design);
      if (economy && economy.crewStockpile >= stats.crewDemand && affordable(Object.fromEntries(RESOURCE_KINDS.map((r) => [r, stats.cost[r] * getStarbaseShipConstructionCostMultiplier(base.buildingSlots) * 0.05])))) {
        result.ships.push({ type: "buildStarbaseShip", starbaseId: base.id, shipKind: design.shipKind, designId: design.id });
      }
    }
  }
  for (const status of tech?.technologies ?? []) {
    if (status.available && !status.completed && !status.active) result.research.push({ type: "setActiveTechnology", techId: status.id });
  }
  function buildingCandidates(planet: PlanetState, area: BuildingSlotArea, slots: PlanetState["buildings"]["city"], subDistrictIndex?: number) {
    const subDistrict = subDistrictIndex === undefined ? undefined : planet.urbanSubDistricts[subDistrictIndex];
    slots.forEach((slot, slotIndex) => {
      if (hasQueuedBuildingTarget(planet, area, slotIndex, subDistrictIndex)) return;
      const kind = getPlanetBuildingKind(slot);
      if (!kind) {
        for (const buildingKind of BUILDING_KINDS) {
          if (BUILDING_DEFINITIONS[buildingKind].autoPlaced || !isBuildingCompatible(buildingKind, area, subDistrict?.kind) ||
            !unlocked(getRequiredTechIdsForBuilding(buildingKind)) || !affordable(getBuildingCost(buildingKind))) continue;
          result.economy.push({ type: "buildPlanetBuilding", planetId: planet.id, area, slotIndex, subDistrictIndex, buildingKind });
        }
      } else {
        const targetLevel = getBuildingUpgradeTargetLevel(slot);
        if (targetLevel && meetsCapitalUpgradePopulation(kind, targetLevel, planet.population) && unlocked(getRequiredTechIdsForBuildingLevel(kind, targetLevel)) && affordable(getBuildingUpgradeCost(kind, getPlanetBuildingLevel(slot)))) {
          result.economy.push({ type: "upgradePlanetBuilding", planetId: planet.id, area, slotIndex, subDistrictIndex });
        }
        result.economy.push({ type: "setPlanetBuildingEnabled", planetId: planet.id, area, slotIndex, subDistrictIndex, enabled: !isPlanetBuildingEnabled(slot) });
      }
    });
  }
  for (const entry of planets.planets) {
    const planet = entry.planetState;
    if (planet.ownerId !== factionId || !planet.isHabited) continue;
    if (unlocked(getRequiredTechIdsForPlanetDefenseBuilding("orbitalShipyard"))
      && affordable(PLANET_DEFENSE_BUILDING_DEFINITIONS.orbitalShipyard.levels[1].cost)) {
      const room = getUnlockedPlanetShipyardSlots(planet);
      const slotIndex = planet.defense.shipyardSlots.findIndex((slot, i) =>
        i < room && !slot && !hasQueuedDefenseBuildingTarget(planet, "shipyard", i));
      if (slotIndex >= 0) result.infrastructure.push({ type: "buildPlanetDefenseBuilding", planetId: planet.id,
        section: "shipyard", slotIndex, buildingKind: "orbitalShipyard" });
    }
    if (countPlanetShipyards(planet) > 0) {
      for (const design of shipDesigns) {
        const stats = calculateShipDesignStats(design);
        if (economy && economy.crewStockpile >= stats.crewDemand && affordable(Object.fromEntries(RESOURCE_KINDS.map((r) => [r, stats.cost[r] * 0.05])))) result.ships.push({ type: "buildPlanetShip", planetId: planet.id, shipKind: design.shipKind, designId: design.id });
      }
    }
    const limits = getEffectivePlanetDistrictLimits(entry.planet.objectDetails.districtLimits, planet.features);
    for (const districtKind of ["agriculture", "generator", "mining", "city"] as DistrictKind[]) {
      if (planet.builtDistricts[districtKind] + getQueuedDistrictCount(planet, districtKind) < limits[districtKind] && affordable(DISTRICT_COSTS[districtKind])) {
        result.economy.push({ type: "buildDistrict", planetId: planet.id, districtKind });
      }
      buildingCandidates(planet, districtKind, planet.buildings[districtKind]);
    }
    planet.urbanSubDistricts.forEach((sub, index) => buildingCandidates(planet, "urbanSubDistrict", sub.buildings, index));
  }
  for (const quote of observation.market.resources) {
    if (economy && economy.stockpiles.energy >= quote.buyPrice) result.economy.push({ type: "marketTrade", resourceId: quote.resourceId, tradeType: "buy", amount: 1 });
    if (quote.ownedAmount >= 1) result.economy.push({ type: "marketTrade", resourceId: quote.resourceId, tradeType: "sell", amount: 1 });
  }
  const ownedFleets = fleets.fleets.filter((f) => f.ownerId === factionId && !f.retreatState && !f.stationaryStarbaseId && !f.stationaryPlanetId && isAiFleetAvailable(f));
  const shipsById = new Map(fleets.ships.map((s) => [s.id, s]));
  const owners = new Map(snapshot.starOwnership);
  const known = new Set(snapshot.knownStarIds ?? []);
  const adjacency = new Map<number, number[]>();
  for (const [a, b] of snapshot.hyperlanes) {
    adjacency.set(a, [...adjacency.get(a) ?? [], b]); adjacency.set(b, [...adjacency.get(b) ?? [], a]);
  }
  for (const fleet of ownedFleets) {
    const members = fleet.shipIds.map((id) => shipsById.get(id));
    const construction = members.some((s) => s?.shipKind === "constructionShip");
    const colonizer = members.some((s) => s?.shipKind === "colonizationShip");
    const destinations = new Set<number>([fleet.currentStarId]);
    // Keep local work and repair targets available even with no working drive.
    const queue = members.some(blocksHyperlaneTravel) ? [] : [fleet.currentStarId];
    for (let i = 0; i < queue.length; i++) {
      for (const target of adjacency.get(queue[i]) ?? []) {
        if (!known.has(target) || destinations.has(target)) continue;
        const owner = owners.get(target) ?? -1;
        const country = observation.diplomacy.countries.find((c) => c.faction.id === owner);
        if (owner >= 0 && owner !== factionId && country?.theirBorderPolicy !== "open" && !country?.atWar) continue;
        destinations.add(target); queue.push(target);
      }
    }
    for (const targetStarId of Array.from(destinations).sort((a, b) => a - b)) {
      if (targetStarId !== fleet.currentStarId) result.movement.push({ type: "moveFleet", fleetId: fleet.id, targetStarId });
      if (construction && affordable(OUTPOST_CONSTRUCTION_COST) && (owners.get(targetStarId) ?? -1) < 0 && !fleets.starbases.some((s) => s.starId === targetStarId)) {
        result.expansion.push({ type: "buildStarbase", fleetId: fleet.id, targetStarId });
      }
    }
    if (colonizer) {
      for (const entry of planets.planets) {
        if (!entry.planetState.isHabited && entry.colonizationEligibility?.eligible && destinations.has(entry.starId)) result.colonization.push({ type: "colonizePlanet", fleetId: fleet.id, planetId: entry.planetState.id });
      }
    }
    if (construction) {
      for (const target of ownedFleets) {
        if (target.id === fleet.id || target.currentStarId !== fleet.currentStarId) continue;
        if (target.shipIds.some((id) => { const s = shipsById.get(id); return !!s && (s.hull < s.maxHull || s.armor < s.maxArmor || s.shield < s.maxShield || s.subsystemState?.engineDisabled || (s.subsystemState?.disabledWeaponKeys.length ?? 0) > 0); })) {
          result.repairs.push({ type: "repairFleet", constructionFleetId: fleet.id, targetFleetId: target.id });
        }
      }
    }
  }
  return result;
}
