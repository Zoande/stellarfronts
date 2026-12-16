import { chooseReplacementYard, navalBudget, rankNavalOrders } from "./active-navy";
import { researchPriority } from "./active-policy";
import { chooseSettlement, settlementChoices, frontierScore } from "./active-expansion";
import { countPlanetShipyards, DISTRICT_COSTS, RESOURCE_KINDS, PLANET_DEFENSE_BUILDING_DEFINITIONS, getBuildingCost, getBuildingUpgradeCost, getPlanetBuildingKind, getPlanetBuildingLevel, getEffectivePlanetDistrictLimits, getQueuedDistrictCount } from "../../src/data/Economy";
import { ARMY_TYPE_DEFINITIONS } from "../../src/data/Armies";
import type { ResourceCounts } from "../../src/data/Economy";
import { calculateShipDesignStats } from "../../src/data/ShipDesigns";
import { OUTPOST_CONSTRUCTION_COST, STARBASE_BUILDING_DEFINITIONS, STARBASE_LEVEL_DEFINITIONS } from "../../src/data/Starbase";
import { TECHNOLOGY_BY_ID } from "../../src/data/Technology";
import { GAME_DAYS_PER_YEAR } from "../../src/game/GameTime";
import type { PlannerObservation } from "./ai-observation";
import { getAiCandidates, isAiOwnedStarbase } from "./ai-candidates";
import type { GameAction } from "./actions";
import { createCaretakerEpisode, decideCaretaker } from "./caretaker";
import type { CaretakerDecision } from "./caretaker";
import type { ActiveEpisode, PassiveEpisode } from "./types";
import { hasPeaceExpansionGoal } from "./active-strategy";
import { hasTradeLiquidity, marketCost } from "./active-trade";
import { economicRecoveryAction, improvesProduction, protectDevelopmentWorkforce, recordEconomicAcceptance } from "./active-economy";

export const PASSIVE_AFK_MS = 5 * 24 * 60 * 60 * 1000;
export const PASSIVE_MILITARY_UPKEEP_SHARE = 0.2;
export const PASSIVE_OUTPOST_DAYS = 90;
export const PASSIVE_COLONY_DAYS = 360;
const MILITARY_KINDS = new Set(["corvette", "destroyer", "cruiser", "battleship", "defensePlatform"]);

export function createPassiveEpisode(observation: PlannerObservation, accountId: number | null, lastActivityAt: number, realNow: number): PassiveEpisode {
  return { ...createCaretakerEpisode(observation, accountId ?? -1, lastActivityAt, realNow),
    source: accountId === null ? "unclaimed" : "afk", nextOutpostYear: observation.snapshot.clock.year,
    nextColonyYear: observation.snapshot.clock.year, nextDevelopmentYear: observation.snapshot.clock.year, nextShipYear: observation.snapshot.clock.year };
}

function economyOf(observation: PlannerObservation) {
  return observation.snapshot.factionEconomies.find((economy) => economy.factionId === observation.factionId);
}

export function aiActionCost(observation: PlannerObservation, action: GameAction): Partial<ResourceCounts> {
  if (action.type === "buildDistrict") return DISTRICT_COSTS[action.districtKind];
  if (action.type === "buildPlanetDefenseBuilding") return PLANET_DEFENSE_BUILDING_DEFINITIONS[action.buildingKind].levels[1].cost;
  if (action.type === "queueArmyRecruitment") return ARMY_TYPE_DEFINITIONS[action.armyTypeId].cost;
  if (action.type === "buildPlanetBuilding") return getBuildingCost(action.buildingKind);
  if (action.type === "buildStarbase") return OUTPOST_CONSTRUCTION_COST;
  if (action.type === "upgradeStarbase") {
    const base = observation.fleets.starbases.find(s => s.id === action.starbaseId && isAiOwnedStarbase(observation, s));
    return base && STARBASE_LEVEL_DEFINITIONS[base.level].upgrade?.cost || { energy: Infinity };
  }
  if (action.type === "buildStarbaseBuilding") return STARBASE_BUILDING_DEFINITIONS[action.buildingKind].cost;
  if (action.type === "buildStarbaseShip" || action.type === "buildPlanetShip") {
    const design = observation.fleets.shipDesigns.find((design) => design.id === action.designId && design.ownerId === observation.factionId);
    return design ? calculateShipDesignStats(design).cost : { energy: Infinity };
  }
  if (action.type === "upgradePlanetBuilding") {
    const planet = observation.planets.planets.find((entry) => entry.planetState.id === action.planetId)?.planetState;
    const slots = action.area === "urbanSubDistrict" ? planet?.urbanSubDistricts[action.subDistrictIndex ?? -1]?.buildings : planet?.buildings[action.area];
    const slot = slots?.[action.slotIndex];
    const kind = getPlanetBuildingKind(slot);
    return kind ? getBuildingUpgradeCost(kind, getPlanetBuildingLevel(slot)) : { energy: Infinity };
  }
  return {};
}

/** Elective growth retains construction funds and six months of recurring deficits. */
export function affordableWithReserve(observation: PlannerObservation, action: GameAction, tradeBacked = false): boolean {
  const economy = economyOf(observation);
  if (!economy) return false;
  const cost = aiActionCost(observation, action);
  const reserve = aiResourceReserve(observation, action, tradeBacked);
  return RESOURCE_KINDS.every((resource) => economy.stockpiles[resource] - (cost[resource] ?? 0) >= reserve[resource]);
}

/** Shared by execution planning and project funding, including all outstanding
 * ship construction installments rather than only their five-percent deposit. */
export function aiResourceReserve(observation: PlannerObservation, action?: GameAction, tradeBacked = false): ResourceCounts {
  const economy = economyOf(observation)!;
  const cost = action ? aiActionCost(observation, action) : {};
  const importBacked = tradeBacked && hasTradeLiquidity(observation, {}, cost);
  const floors: Partial<ResourceCounts> = { energy: 500, minerals: 550, food: 100, goods: 100, alloys: 200 };
  const pendingCosts = Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, 0])) as ResourceCounts;
  for (const item of [
    ...observation.fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base)).flatMap((base) => base.shipQueue),
    ...observation.planets.planets.filter((entry) => entry.planetState.ownerId === observation.factionId).flatMap((entry) => entry.planetState.defense.shipQueue),
  ]) for (const resource of RESOURCE_KINDS) pendingCosts[resource] += item.remainingDays
    * (item.resourceUpkeepPerDay?.[resource] ?? (resource === "alloys" ? item.alloyUpkeepPerDay : 0));
  return Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, pendingCosts[resource]
    + Math.max(floors[resource] ?? 0, -economy.monthlyDelta[resource] * (importBacked && resource !== "energy" ? 2 : 6))])) as ResourceCounts;
}

function healthy(observation: PlannerObservation, active = false): boolean {
  const economy = economyOf(observation);
  return !!economy && (["energy", "minerals", "food", "goods", "alloys"] as const).every((resource) =>
    economy.stockpiles[resource] > 0 && (economy.monthlyDelta[resource] >= 0
      || economy.stockpiles[resource] >= -economy.monthlyDelta[resource] * 6 || active && hasTradeLiquidity(observation)))
    && !observation.planets.planets.some((entry) => entry.planetState.ownerId === observation.factionId
      && entry.planetState.economy.populationDecline.active && entry.planetState.economy.populationDecline.cause === "famine");
}

function researchAction(observation: PlannerObservation, candidates: ReturnType<typeof getAiCandidates>): GameAction | undefined {
  const technology = observation.snapshot.technologies.find((entry) => entry.factionId === observation.factionId);
  if (technology?.technologies.some((entry) => entry.id === technology.activeTechId && !entry.completed)) return;
  const economy = economyOf(observation);
  const categories = economy && economy.monthlyDelta.food < 0 ? ["agriculture", "energy", "industry", "logistics", "computing", "society", "military"]
    : ["industry", "energy", "agriculture", "logistics", "computing", "society", "military"];
  return [...candidates.research].sort((a, b) => {
    if (a.type !== "setActiveTechnology" || b.type !== "setActiveTechnology") return 0;
    const aa = TECHNOLOGY_BY_ID[a.techId]; const bb = TECHNOLOGY_BY_ID[b.techId];
    return aa.tier - bb.tier || categories.indexOf(aa.category) - categories.indexOf(bb.category) || aa.cost - bb.cost || a.techId.localeCompare(b.techId);
  })[0];
}

function fundFamineConstruction(observation: PlannerObservation, candidates: ReturnType<typeof getAiCandidates>): GameAction | undefined {
  const economy = economyOf(observation);
  const cost = DISTRICT_COSTS.agriculture;
  const owned = observation.planets.planets.filter((entry) => entry.planetState.ownerId === observation.factionId && entry.planetState.isHabited);
  if (!economy || !owned.some((entry) => entry.planetState.economy.populationDecline.active
    && entry.planetState.economy.populationDecline.cause === "famine")
    || owned.some((entry) => getQueuedDistrictCount(entry.planetState, "agriculture") > 0)
    || !owned.some((entry) => entry.planetState.builtDistricts.agriculture < getEffectivePlanetDistrictLimits(entry.planet.objectDetails.districtLimits, entry.planetState.features).agriculture)) return;
  if (economy.stockpiles.food >= cost.food) return economy.stockpiles.energy >= cost.energy + 150
    ? candidates.economy.find((action) => action.type === "buildDistrict" && action.districtKind === "agriculture") : undefined;
  if (RESOURCE_KINDS.some((resource) => resource !== "food" && resource !== "energy" && economy.stockpiles[resource] < cost[resource])) return;
  const buy = candidates.economy.find((action) => action.type === "marketTrade" && action.tradeType === "buy" && action.resourceId === "food");
  const quote = observation.market.resources.find((quote) => quote.resourceId === "food");
  if (!buy || !quote) return;
  // Reserve the district's food plus time for the next decision. A general
  // stockpile target must not trap the controller buying tiny rations forever.
  const amount = Math.ceil(cost.food + Math.max(25, -economy.monthlyDelta.food / 30 + 5) - economy.stockpiles.food);
  if (economy.stockpiles.energy < cost.energy + marketCost(observation, "food", amount) + 150) return;
  return { type: "marketTrade", resourceId: "food", tradeType: "buy", amount };
}

function developmentAction(observation: PlannerObservation, candidates: ReturnType<typeof getAiCandidates>, active = false): GameAction | undefined {
  const economy = economyOf(observation);
  if (!economy) return;
  {
    const housing = candidates.economy.find((action) => {
      if (action.type !== "buildDistrict" || action.districtKind !== "city" || !affordableWithReserve(observation, action, active)) return false;
      const planet = observation.planets.planets.find((entry) => entry.planetState.id === action.planetId)?.planetState;
      return !!planet && planet.population >= planet.economy.housing * 0.95 && planet.constructionQueue.length < 2
        && !planet.constructionQueue.some((item) => item.districtKind === "city");
    });
    if (housing) return housing;
  }
  const resources = [...(["food", "energy", "minerals", "goods", "alloys"] as const)].sort((a, b) =>
    (economy.monthlyDelta[a] < 0 ? economy.stockpiles[a] / -economy.monthlyDelta[a] : 100 + economy.monthlyDelta[a])
    - (economy.monthlyDelta[b] < 0 ? economy.stockpiles[b] / -economy.monthlyDelta[b] : 100 + economy.monthlyDelta[b]));
  for (const resource of resources) {
    const kind = resource === "food" ? "agriculture" : resource === "energy" ? "generator" : resource === "minerals" ? "mining" : null;
    const buildingKind = resource === "food" ? "foodProcessingPlant" : resource === "energy" ? "energyGrid"
      : resource === "minerals" ? "mineralPurificationPlant" : resource === "goods" ? "civilianFabricators" : "alloyFoundries";
    // A deliberate pause must not be bypassed by constructing another copy.
    // Recovery evaluates whether the existing capacity can safely restart.
    const pausedCapacity = observation.planets.planets.some(({ planetState: planet }) => planet.ownerId === observation.factionId
      && [...Object.values(planet.buildings).flat(), ...planet.urbanSubDistricts.flatMap((sub) => sub.buildings)]
        .some((slot) => slot && typeof slot !== "string" && slot.enabled === false && getPlanetBuildingKind(slot) === buildingKind));
    const needsProduction = economy.monthlyDelta[resource] < 0 || economy.stockpiles[resource] < ({ food: 500, energy: 1000, minerals: 2000, goods: 300, alloys: 500 }[resource]);
    if (!needsProduction) continue;
    const candidate = candidates.economy.find((action) => {
      if (!(action.type === "buildDistrict" && action.districtKind === kind || action.type === "buildPlanetBuilding" && action.buildingKind === buildingKind
        || action.type === "upgradePlanetBuilding")) return false;
      if (pausedCapacity && (action.type === "buildPlanetBuilding" || action.type === "upgradePlanetBuilding")) return false;
      const planet = observation.planets.planets.find((entry) => entry.planetState.id === action.planetId)?.planetState;
      if (!planet || planet.constructionQueue.length >= 2 || !affordableWithReserve(observation, action, active)) return false;
      if (action.type === "upgradePlanetBuilding") {
        const slots = action.area === "urbanSubDistrict" ? planet.urbanSubDistricts[action.subDistrictIndex ?? -1]?.buildings : planet.buildings[action.area];
        if (getPlanetBuildingKind(slots?.[action.slotIndex]) !== buildingKind) return false;
      }
      if (planet.constructionQueue.some((item) => item.districtKind === kind && kind !== null || item.buildingKind === buildingKind)) return false;
      if (!improvesProduction(observation, action, resource)) return false;
      return economy.monthlyDelta[resource] < 0 || planet.economy.unemployedPopulation >= 250_000_000;
    });
    if (candidate) return candidate;
  }
  return candidates.economy.find((action) => {
    if (action.type !== "buildDistrict" || action.districtKind !== "city" || !affordableWithReserve(observation, action, active)) return false;
    const planet = observation.planets.planets.find((entry) => entry.planetState.id === action.planetId)?.planetState;
    return !!planet && planet.constructionQueue.length < 2 && planet.population > planet.economy.housing * 0.9
      && !planet.constructionQueue.some((item) => item.districtKind === "city");
  });
}

/** Includes player queues and accepted receipts whose intelligence has not caught up. */
function pendingShips(observation: PlannerObservation, episode: PassiveEpisode) {
  const queue = new Map<string, { shipKind: string; designId: string | null }>();
  for (const item of [
    ...observation.fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base)).flatMap((base) => base.shipQueue),
    ...observation.planets.planets.filter((entry) => entry.planetState.ownerId === observation.factionId).flatMap((entry) => entry.planetState.defense.shipQueue),
  ]) if (item.kind === "build") queue.set(item.id, { shipKind: item.shipKind, designId: item.designId ?? null });
  for (const [id, item] of Object.entries(episode.queuedShips)) queue.set(id, item);
  const observed = new Set(observation.fleets.ships.map((ship) => ship.id));
  for (const [id, item] of Object.entries(episode.reinforcements)) if (!observed.has(id)) queue.set(`completed:${id}`, item);
  return [...queue.values()];
}

function shipAction(observation: PlannerObservation, episode: PassiveEpisode, candidates: ReturnType<typeof getAiCandidates>, active = false): CaretakerDecision | undefined {
  const pending = pendingShips(observation, episode);
  if (pending.length >= 2) return;
  const ownShips = observation.fleets.ships.filter((ship) => ship.ownerId === observation.factionId && ship.hull > 0);
  const owners = new Map(observation.snapshot.starOwnership);
  const knownColony = active ? settlementChoices(observation).length > 0 : observation.planets.planets.some((entry) => !entry.planetState.isHabited && entry.colonizationEligibility?.eligible && owners.get(entry.starId) === observation.factionId);
  const supportKind = !ownShips.some((ship) => ship.shipKind === "constructionShip") && !pending.some((ship) => ship.shipKind === "constructionShip") ? "constructionShip"
    : knownColony && !ownShips.some((ship) => ship.shipKind === "colonizationShip") && !pending.some((ship) => ship.shipKind === "colonizationShip") ? "colonizationShip"
    : active && !ownShips.some((ship) => ship.shipKind === "scienceShip") && !pending.some((ship) => ship.shipKind === "scienceShip") ? "scienceShip" : null;
  // Allow the first escort while saving. A builder can spend several
  // visits repairing ships or waiting for a viable approach. Preserve the
  // complete outpost cost on later orders without freezing a rich navy.
  const saveForOutpost = active && !supportKind && ((episode as ActiveEpisode).militaryOrdersSinceOutpost ?? 0) >= 1
    && hasPeaceExpansionGoal(observation, (episode as ActiveEpisode).outpostRetryYearByStar);
  const recurring = { energy: 0, alloys: 0 };
  const military = { energy: 0, alloys: 0 };
  for (const entry of observation.planets.planets.filter((entry) => entry.planetState.ownerId === observation.factionId && entry.planetState.isHabited)) {
    recurring.energy += entry.planetState.economy.production.energy; recurring.alloys += entry.planetState.economy.production.alloys;
  }
  for (const base of observation.fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base) && base.status === "online")) {
    recurring.energy += base.economy.production.energy; recurring.alloys += base.economy.production.alloys;
  }
  const inventory = [...ownShips, ...pending].filter((ship) => MILITARY_KINDS.has(ship.shipKind));
  const statsByDesign = new Map<string, ReturnType<typeof calculateShipDesignStats>>();
  for (const ship of inventory) {
    const design = observation.fleets.shipDesigns.find((design) => design.id === ship.designId && design.ownerId === observation.factionId);
    if (!design) return; // Unknown upkeep never licenses additional spending.
    const stats = statsByDesign.get(design.id) ?? calculateShipDesignStats(design);
    statsByDesign.set(design.id, stats);
    const upkeep = stats.upkeep;
    const multiplier = "fleetId" in ship ? observation.fleetUpkeepMultipliers[ship.fleetId] ?? observation.newShipUpkeepMultiplier : observation.newShipUpkeepMultiplier;
    military.energy += upkeep.energy * multiplier; military.alloys += upkeep.alloys * multiplier;
  }
  const budget = active ? navalBudget(observation, episode as ActiveEpisode) : PASSIVE_MILITARY_UPKEEP_SHARE;
  const secondMilitary = active && !supportKind && pending.length === 1;
  const committed = secondMilitary && observation.fleets.shipDesigns.find((d) =>
    d.ownerId === observation.factionId && d.id === pending[0].designId);
  if (secondMilitary && !committed) return;
  const futureUpkeep = committed && calculateShipDesignStats(committed).upkeep;
  const choices = active && !supportKind
    ? rankNavalOrders(observation, episode as ActiveEpisode, candidates.ships, inventory) : candidates.ships;
  for (const action of choices) {
    if (action.type !== "buildStarbaseShip" && action.type !== "buildPlanetShip" || !affordableWithReserve(observation, action, active)) continue;
    if (supportKind ? action.shipKind !== supportKind : !MILITARY_KINDS.has(action.shipKind)) continue;
    const design = observation.fleets.shipDesigns.find((design) => design.id === action.designId)!;
    const stats = calculateShipDesignStats(design);
    const upkeepMultiplier = Math.max(observation.newShipUpkeepMultiplier, ...Object.values(observation.fleetUpkeepMultipliers));
    const economy = economyOf(observation)!;
    const extra = Object.fromEntries(RESOURCE_KINDS.map((resource) => [resource, stats.upkeep[resource] * upkeepMultiplier])) as ResourceCounts;
    if (futureUpkeep || saveForOutpost) {
      // The first order is still under construction, so its future upkeep
      // isn't in monthlyDelta yet. Keep construction funds and an entire
      // night (nine hours = 45 months) of net draw before adding another.
      const reserved = aiResourceReserve(observation, action, true);
      if (RESOURCE_KINDS.some((r) => {
        const overnight = futureUpkeep ? Math.max(0, futureUpkeep[r] * upkeepMultiplier + extra[r] - economy.monthlyDelta[r]) * 45 : 0;
        const outpost = saveForOutpost ? OUTPOST_CONSTRUCTION_COST[r] : 0;
        return economy.stockpiles[r] - stats.cost[r] - reserved[r] < overnight + outpost;
      })) continue;
    }
    if (RESOURCE_KINDS.some((resource) => stats.upkeep[resource] > 0 && (economy.monthlyDelta[resource] - extra[resource] < 0
      || economy.stockpiles[resource] - stats.cost[resource] < extra[resource] * 6))
      && !(active && hasTradeLiquidity(observation, extra, stats.cost))) continue;
    if (!supportKind && (["energy", "alloys"] as const).some((resource) => military[resource] + stats.upkeep[resource] * upkeepMultiplier > recurring[resource] * budget)) continue;
    // A platform stays at its yard. It must not be assigned to a mobile
    // reinforcement group or count as a pending support vessel after completion.
    if (action.shipKind === "defensePlatform") return { action };
    const target = !supportKind && observation.fleets.fleets.find((fleet) => fleet.ownerId === observation.factionId
      && !fleet.stationaryStarbaseId && !fleet.stationaryPlanetId && fleet.shipIds.some((id) => ownShips.some((ship) => ship.id === id && MILITARY_KINDS.has(ship.shipKind))));
    const fleetId = target ? target.id : `passive-${observation.factionId}-${supportKind ?? "reserve"}`;
    if (!episode.fleets.some((fleet) => fleet.fleetId === fleetId)) episode.fleets.push({ fleetId, ships: [] });
    return { action, replacementForFleetId: fleetId };
  }
}

/** Passive controllers only receive the same detached country information as players. */
export function decidePassive(observation: PlannerObservation, episode: PassiveEpisode, active = false, candidates = getAiCandidates(observation), manageDevelopment = true): CaretakerDecision[] {
  const year = observation.snapshot.clock.year;
  let decisions = decideCaretaker(observation, episode, candidates, !active).filter(({ action }) =>
    action.type !== "buildStarbase" && action.type !== "buildStarbaseShip" && action.type !== "buildPlanetShip"
    && (manageDevelopment || !["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding"].includes(action.type)));
  if (!active) {
    const recovery = economicRecoveryAction(observation, episode, candidates);
    if (recovery) {
      const action = protectDevelopmentWorkforce(observation, recovery) ?? recovery;
      const research = researchAction(observation, candidates);
      return [...decisions.filter(({ action }) => !["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding", "buildStarbaseBuilding", "buildPlanetDefenseBuilding", "colonizePlanet"].includes(action.type)),
        ...(research ? [{ action: research }] : []), { action }];
    }
  }
  const famineFunding = manageDevelopment && fundFamineConstruction(observation, candidates);
  if (famineFunding) decisions = [...decisions.filter(({ action }) => !["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding"].includes(action.type)), { action: famineFunding }];
  const research = active ? researchPriority(observation, episode as ActiveEpisode) : researchAction(observation, candidates);
  if (research) decisions.push({ action: research });
  const hasEconomyAction = decisions.some(({ action }) => ["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding"].includes(action.type));
  if (manageDevelopment && !hasEconomyAction && year + 1e-9 >= episode.nextDevelopmentYear) {
    const development = developmentAction(observation, candidates, active);
    if (development) decisions.push({ action: !active ? protectDevelopmentWorkforce(observation, development) ?? development : development });
  }
  const atWar = observation.diplomacy.countries.some((country) => country.atWar);
  if (!healthy(observation, active) || hasEconomyAction) return decisions;
  // One elective expense per decision keeps all reserve checks on a current view.
  if (decisions.some(({ action }) => action.type === "buildDistrict" || action.type === "buildPlanetBuilding" || action.type === "upgradePlanetBuilding")) return decisions;
  const chooseOutpost = () => {
    const owners = new Map(observation.snapshot.starOwnership);
    const busy = new Set(decisions.flatMap(({ action }) => action.type === "repairFleet" ? [action.constructionFleetId] : action.type === "moveFleet" ? [action.fleetId] : []));
    const frontier = candidates.expansion.filter((action): action is Extract<GameAction, { type: "buildStarbase" }> => action.type === "buildStarbase" && !!action.fleetId && !busy.has(action.fleetId)
      && (!active || ((episode as ActiveEpisode).outpostRetryYearByStar?.[action.targetStarId] ?? 0) <= year)
      && !episode.repairOrders?.[action.fleetId] && affordableWithReserve(observation, action, active)
      && observation.snapshot.hyperlanes.some(([a, b]) => a === action.targetStarId && owners.get(b) === observation.factionId || b === action.targetStarId && owners.get(a) === observation.factionId)
      && !observation.fleets.fleets.some((fleet) => fleet.ownerId === observation.factionId && fleet.orderType === "build" && fleet.targetStarId === action.targetStarId));
    if (active) frontier.sort((a, b) => frontierScore(observation, b.targetStarId) - frontierScore(observation, a.targetStarId));
    return frontier[0];
  };
  if (active && !atWar && candidates.colonization.length && year + 1e-9 >= episode.nextColonyYear) {
    const busy = new Set(decisions.flatMap(({ action }) => "fleetId" in action && action.fleetId ? [action.fleetId] : []));
    const colony = chooseSettlement(observation, candidates.colonization, busy);
    if (colony) return [...decisions, { action: colony }];
  }
  if (active && hasPeaceExpansionGoal(observation, (episode as ActiveEpisode).outpostRetryYearByStar) && year + 1e-9 >= episode.nextOutpostYear) {
    const outpost = chooseOutpost();
    if (outpost) return [...decisions, { action: outpost }];
  }
  if (year + 1e-9 >= episode.nextShipYear) {
    const ship = shipAction(observation, episode, candidates, active);
    if (ship) return [...decisions, ship];
    const bases = observation.fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base));
    const worlds = observation.planets.planets.filter((entry) => entry.planetState.ownerId === observation.factionId);
    const hasYard = candidates.ships.length > 0 || bases.some((base) => base.status === "online" && base.buildingSlots.includes("shipyard"))
      || worlds.some((entry) => countPlanetShipyards(entry.planetState) > 0);
    const queuedYard = bases.some((base) => base.constructionQueue.some((item) => item.buildingKind === "shipyard"))
      || worlds.some((entry) => entry.planetState.constructionQueue.some((item) => item.defenseBuildingKind === "orbitalShipyard"));
    const yard = !hasYard && !queuedYard && chooseReplacementYard(observation,
      candidates.infrastructure.filter((action) => affordableWithReserve(observation, action, active)));
    if (yard) return [...decisions, { action: yard }];
  }
  if (atWar) return decisions;
  const owners = new Map(observation.snapshot.starOwnership);
  if (!active && year + 1e-9 >= episode.nextColonyYear) {
    const colony = candidates.colonization.find((action) => action.type === "colonizePlanet"
      && owners.get(observation.planets.planets.find((entry) => entry.planetState.id === action.planetId)?.starId ?? -1) === observation.factionId);
    if (colony) return [...decisions, { action: colony }];
  }
  if (year + 1e-9 >= episode.nextOutpostYear) {
    const outpost = chooseOutpost();
    if (outpost) decisions.push({ action: outpost });
  }
  return decisions;
}

/** Only accepted commands consume policy cooldowns. */
export function recordPassiveAcceptance(episode: PassiveEpisode, action: GameAction, year: number): void {
  recordEconomicAcceptance(episode, action, year);
  if (action.type === "buildStarbase") episode.nextOutpostYear = year + PASSIVE_OUTPOST_DAYS / GAME_DAYS_PER_YEAR;
  if (action.type === "colonizePlanet") episode.nextColonyYear = year + PASSIVE_COLONY_DAYS / GAME_DAYS_PER_YEAR;
  if (action.type === "buildDistrict" || action.type === "buildPlanetBuilding" || action.type === "upgradePlanetBuilding" || action.type === "buildStarbaseBuilding") episode.nextDevelopmentYear = year + 30 / GAME_DAYS_PER_YEAR;
  if (action.type === "buildStarbaseShip" || action.type === "buildPlanetShip" || action.type === "buildStarbaseBuilding") episode.nextShipYear = year + 30 / GAME_DAYS_PER_YEAR;
}
