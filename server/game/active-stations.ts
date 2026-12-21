import { RESOURCE_KINDS } from "../../src/data/Economy";
import { STARBASE_BUILDING_DEFINITIONS, STARBASE_LEVEL_DEFINITIONS } from "../../src/data/Starbase";
import { getRequiredTechIdsForStarbaseBuilding } from "../../src/data/Technology";
import { getShipCommandCost } from "../../src/game/tacticalFormation";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";
import type { ActiveEpisode } from "./types";
import { isAiOwnedStarbase } from "./ai-candidates";
import { strategyOf } from "./active-policy";
import { aiActionCost, aiResourceReserve } from "./passive";

type Project = Extract<GameAction, { type: "upgradeStarbase" | "buildStarbaseBuilding" }>;

/** Select a small number of developed or exposed systems. A second shipyard
 * allows rebuilding after a lost capital and local platform construction. */
export function stationProject(view: PlannerObservation, episode: ActiveEpisode): Project | undefined {
  const { snapshot, fleets, factionId } = view;
  if (episode.source !== "unclaimed" || snapshot.clock.year < (episode.nextStationYear ?? 0)) return;
  const economy = snapshot.factionEconomies.find(e => e.factionId === factionId);
  const techs = new Set(snapshot.technologies.find(t => t.factionId === factionId)?.completedTechIds);
  if (!economy) return;
  const mobile = fleets.ships.reduce((sum, ship) => ship.ownerId === factionId && ship.hull > 0 &&
    ["corvette", "destroyer", "cruiser", "battleship"].includes(ship.shipKind) ? sum + getShipCommandCost(ship.shipKind) : sum, 0);
  if (mobile < 8) return;
  const stations = fleets.starbases.filter(s => isAiOwnedStarbase(view, s) && s.status === "online");
  if (!stations.some(s => s.buildingSlots.includes("shipyard")) || stations.some(s => s.constructionQueue.length)) return;
  const security = strategyOf(episode) === "security";
  const owners = new Map(snapshot.starOwnership);
  const residents = new Map<number, number>();
  for (const { starId, planetState } of view.planets.planets) {
    if (planetState.isHabited && planetState.ownerId === factionId) residents.set(starId, (residents.get(starId) ?? 0) + planetState.population);
  }
  const priorities = stations.map(base => {
    const other = snapshot.hyperlanes.flatMap(([a, b]) => a === base.starId ? [b] : b === base.starId ? [a] : []);
    const internal = other.filter(id => owners.get(id) === factionId).length;
    const border = other.some(id => (owners.get(id) ?? -1) >= 0 && owners.get(id) !== factionId);
    const population = residents.get(base.starId) ?? 0;
    const value = Math.min(5, population / 2e9) + (border ? 4 : 0) + Math.min(3, internal)
      + (base.buildingSlots.includes("shipyard") ? 2 : 0);
    return { base, value, border, population, internal };
  }).filter(p => p.population >= 1e9 || p.border && p.internal >= 2)
    .sort((a, b) => b.value - a.value || a.base.id.localeCompare(b.base.id))
    .slice(0, Math.min(security ? 4 : 3, 1 + Math.floor(mobile / 12)));

  const reserve = aiResourceReserve(view);
  const projects: { order: Project; rank: number }[] = [];
  for (const { base, value, border, population } of priorities) {
    const tier = STARBASE_LEVEL_DEFINITIONS[base.level];
    const offer = (order: Project, priority: number) => {
      const cost = aiActionCost(view, order);
      const upkeep = order.type === "upgradeStarbase" ? STARBASE_LEVEL_DEFINITIONS[tier.upgrade!.targetLevel].upkeep
        : STARBASE_BUILDING_DEFINITIONS[order.buildingKind].upkeep;
      // Reserve all outstanding installments plus nine hours of projected
      // draw. Do not depend on the market or spend the last mobile reserves.
      const funded = RESOURCE_KINDS.every(r => {
        const change = upkeep[r] - (order.type === "upgradeStarbase" ? tier.upkeep[r] : 0);
        const required = reserve[r] + Math.max(0, change - economy.monthlyDelta[r]) * 45;
        return economy.stockpiles[r] - (cost[r] ?? 0) >= required;
      });
      if (funded) projects.push({ order, rank: priority + value });
    };
    const slotIndex = base.buildingSlots.findIndex((b, i) => !b && i < tier.buildingSlots);
    const yard = base.buildingSlots.includes("shipyard");
    const build = (buildingKind: "shipyard" | "logisticsDepot", priority: number) => {
      const required = getRequiredTechIdsForStarbaseBuilding(buildingKind);
      if (slotIndex < 0 || required.length && !required.some(id => techs.has(id))) return;
      offer({ type: "buildStarbaseBuilding", buildingKind, slotIndex, starbaseId: base.id }, priority);
    };
    if (!yard && (border || population >= 2e9)) build("shipyard", 10);
    if (yard && mobile >= 24 && !base.buildingSlots.includes("logisticsDepot")) build("logisticsDepot", 3);
    const develop = base.level === "outpost" && (border || population >= 2e9)
      || base.level === "starbase" && mobile >= 30 && (border || population >= 5e9)
      || base.level === "starhold" && mobile >= 90 && population >= 5e9 && (border || security);
    if (tier.upgrade && develop) offer({ type: "upgradeStarbase", starbaseId: base.id }, border ? 8 : 2);
  }
  return projects.sort((a, b) => b.rank - a.rank)[0]?.order;
}
