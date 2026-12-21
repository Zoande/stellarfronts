import type { ServerFleet } from "../../src/game/GameProtocol";
import { BASE_FLEET_COMMAND, getShipCommandCost } from "../../src/game/tacticalFormation";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";

export const MAX_ASSAULT_FLEETS = 3;

/** First fit, strongest first. Use the visible roster as deliveries may not
 * have received a fresh command summary yet. Never add to an oversized fleet. */
export function assembleNavy(view: PlannerObservation, ready: ServerFleet[]): Extract<GameAction, { type: "mergeFleets" }>[] {
  const members = new Map(view.fleets.ships.filter(s => s.ownerId === view.factionId).map(s => [s.id, s]));
  const groups: { target: ServerFleet; room: number; sources: string[] }[] = [];
  for (const fleet of ready) {
    if (fleet.ownerId !== view.factionId || fleet.stationaryStarbaseId || fleet.stationaryPlanetId || !fleet.shipIds.length) continue;
    let used = 0;
    for (const id of fleet.shipIds) {
      const ship = members.get(id);
      if (!ship || !["corvette", "destroyer", "cruiser", "battleship"].includes(ship.shipKind)) {
        used = Infinity;
        break;
      }
      used += getShipCommandCost(ship.shipKind);
    }
    const capacity = fleet.commandCapacity || BASE_FLEET_COMMAND;
    if (used >= capacity) continue;
    // Keep an assigned commander's fleet as an anchor. Absorbing it into
    // someone else's command would release that commander.
    const group = capacity <= BASE_FLEET_COMMAND
      && groups.find(g => g.target.currentStarId === fleet.currentStarId && g.room >= used);
    if (group) {
      group.sources.push(fleet.id);
      group.room -= used;
    } else groups.push({ target: fleet, room: capacity - used, sources: [] });
  }
  return groups.filter(g => g.sources.length > 0).map(g => ({
    type: "mergeFleets", targetFleetId: g.target.id, sourceFleetIds: g.sources,
  }));
}

/** Send the smallest sufficient force from one rally point. Every order
 * consumes an ordinary command slot, so a short visit can postpone an attack. */
export function assaultOrders(
  ready: ServerFleet[], strength: (fleet: ServerFleet) => number,
  movement: GameAction[], targets: { starId: number; requiredPower: number }[], remaining: number,
): Extract<GameAction, { type: "attackSystem" }>[] {
  const slots = Math.min(remaining, MAX_ASSAULT_FLEETS);
  if (!ready.length || slots < 1 || !targets.length) return [];
  const routes = new Map<string, Set<number>>();
  for (const action of movement) {
    if (action.type !== "moveFleet" || !action.fleetId) continue;
    if (!routes.has(action.fleetId)) routes.set(action.fleetId, new Set());
    routes.get(action.fleetId)!.add(action.targetStarId);
  }
  for (const target of targets) {
    const orders: Extract<GameAction, { type: "attackSystem" }>[] = [];
    let power = 0;
    for (const fleet of ready) {
      if (fleet.currentStarId !== ready[0].currentStarId || !routes.get(fleet.id)?.has(target.starId)) continue;
      orders.push({ type: "attackSystem", fleetId: fleet.id, targetStarId: target.starId });
      power += strength(fleet);
      if (power >= target.requiredPower) return orders;
      if (orders.length >= slots) break;
    }
  }
  return [];
}
