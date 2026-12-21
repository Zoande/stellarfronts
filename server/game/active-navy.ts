import { getPlanetDefensePlatformCapacity } from "../../src/data/Economy";
import { STARBASE_LEVEL_DEFINITIONS } from "../../src/data/Starbase";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";
import { strategyOf, type Strategy } from "./active-policy";
import type { ActiveEpisode } from "./types";
import { modelPriority } from "./active-designs";

type ShipOrder = Extract<GameAction, { type: "buildStarbaseShip" | "buildPlanetShip" }>;
const HULLS = ["corvette", "destroyer", "cruiser", "battleship"] as const;
const BUDGET: Record<Strategy, number> = {
  balanced: 0.36, frontier: 0.33, industry: 0.38, science: 0.3, security: 0.44, diplomacy: 0.31,
};

export function navalBudget(view: PlannerObservation, episode: ActiveEpisode) {
  return BUDGET[strategyOf(episode)] + (view.diplomacy.countries.some((country) => country.atWar) ? 0.06 : 0);
}

/** Rate replacement yards using the owner's known network. Prefer the
 * cheaper station on an otherwise equal site, and protect the last yard
 * from a repeat capture on a contested border. */
export function chooseReplacementYard(view: PlannerObservation, affordable: GameAction[]): GameAction | undefined {
  const { snapshot, fleets, planets, factionId } = view;
  const enemies = new Set(view.diplomacy.countries.filter((c) => c.atWar).map((c) => c.faction.id));
  const owners = new Map(snapshot.starOwnership);
  const settled = new Set(planets.planets.filter((p) => p.planetState.ownerId === factionId &&
    p.planetState.isHabited).map((p) => p.starId));
  // An old map color can outlive a capture. Give support credit only for
  // routes to stations that still confirm ownership.
  const confirmed = new Set(snapshot.intelligence.entities.filter((e) => e.kind === "starbase"
    && e.fields.ownerId?.status === "current" && e.fields.ownerId.value === factionId).map((e) => e.id));
  const support = new Set(fleets.starbases.filter((b) => confirmed.has(b.id) && b.status === "online").map((b) => b.starId));
  const friendlyExits = new Map<number, number>();
  const contested = new Set<number>();
  for (const [a, b] of snapshot.hyperlanes) {
    if (enemies.has(owners.get(a) ?? -1)) contested.add(b);
    if (enemies.has(owners.get(b) ?? -1)) contested.add(a);
    if (support.has(a)) friendlyExits.set(b, (friendlyExits.get(b) ?? 0) + 1);
    if (support.has(b)) friendlyExits.set(a, (friendlyExits.get(a) ?? 0) + 1);
  }
  const danger = new Set(fleets.fleets.filter((f) => enemies.has(f.ownerId)).map((f) => f.currentStarId));
  let choice: GameAction | undefined, best = -Infinity;
  for (const action of affordable) {
    const star = action.type === "buildStarbaseBuilding" && action.buildingKind === "shipyard"
      ? fleets.starbases.find((b) => b.id === action.starbaseId)?.starId
      : action.type === "buildPlanetDefenseBuilding" && action.buildingKind === "orbitalShipyard"
        ? planets.planets.find((p) => p.planetState.id === action.planetId)?.starId : undefined;
    if (star === undefined) continue;
    const score = (settled.has(star) ? 4 : 0) + (action.type === "buildStarbaseBuilding" ? 1 : 0) + (friendlyExits.get(star) ?? 0)
      - (contested.has(star) ? 8 : 0) - (enemies.has(owners.get(star) ?? -1) || danger.has(star) ? 16 : 0);
    if (score > best) { best = score; choice = action; }
  }
  return choice;
}

/** Yard capacity and priority use the same local build queues and stationary
 * fleets as the human controls. No enemy production or hidden borders. */
function platformPriority(view: PlannerObservation, action: ShipOrder, establishedNavy: boolean, security: boolean) {
  const { fleets, planets, factionId, snapshot } = view;
  const base = action.type === "buildStarbaseShip" ? fleets.starbases.find((b) => b.id === action.starbaseId) : undefined;
  const planet = action.type === "buildPlanetShip" ? planets.planets.find((p) => p.planetState.id === action.planetId)?.planetState : undefined;
  const star = base?.starId ?? planet?.starId;
  if (star === undefined) return 0;
  const built = fleets.fleets.filter((f) => f.ownerId === factionId &&
    (base ? f.stationaryStarbaseId === base.id : f.stationaryPlanetId === planet!.id))
    .reduce((n, fleet) => n + fleet.shipIds.length, 0);
  const queued = (base?.shipQueue ?? planet!.defense.shipQueue)
    .filter((item) => item.kind === "build" && item.shipKind === "defensePlatform").length;
  const capacity = base ? STARBASE_LEVEL_DEFINITIONS[base.level].defensePlatformCapacity : getPlanetDefensePlatformCapacity(planet!);
  if (built + queued >= capacity) return 0;

  const owners = new Map(snapshot.starOwnership);
  const border = snapshot.hyperlanes.some(([a, b]) => {
    const other = owners.get(a === star ? b : b === star ? a : -1) ?? -1;
    return other >= 0 && other !== factionId;
  });
  const residents = planets.planets.filter((p) => p.starId === star && p.planetState.ownerId === factionId)
    .reduce((total, p) => total + p.planetState.population, 0);
  if (!border && (residents < 5e9 || establishedNavy)) return 0;
  const goal = border && residents >= 1e9 ? (security ? 4 : 2) : border && security ? 2 : 1;
  if (built + queued >= goal) return 0;
  return 5 + (border ? 2 : 0) + (residents >= 5e9 ? 1 : 0) - built;
}

/** Prefer missing roles over the first design in the catalog. A lost mobile
 * fleet always takes priority. Pending builds count toward the intended mix. */
export function rankNavalOrders(
  view: PlannerObservation, episode: ActiveEpisode, candidates: GameAction[],
  inventory: { shipKind: string }[],
): ShipOrder[] {
  const orders = candidates.filter((action): action is ShipOrder =>
    action.type === "buildStarbaseShip" || action.type === "buildPlanetShip");
  const security = strategyOf(episode) === "security";
  const shares = security ? [3, 4, 3, 2] : [5, 4, 3, 1];
  const available = new Set(orders.map((order) => order.shipKind));
  const weights = HULLS.map((kind, i) => available.has(kind) ? shares[i] : 0);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const counts = HULLS.map((kind) => inventory.filter((ship) => ship.shipKind === kind).length);
  const mobile = counts.reduce((sum, n) => sum + n, 0);
  const scores = new Map<string, number>();
  for (const [i, kind] of HULLS.entries()) {
    if (!weights[i]) continue;
    // Keep an escort early. When starting from scratch, buy a quick replacement first.
    scores.set(kind, !mobile && kind === "corvette" ? 100 : (mobile + 1) * weights[i] / total - counts[i]);
  }
  const platforms = inventory.filter((ship) => ship.shipKind === "defensePlatform").length;
  const staticRoom = mobile >= 2 && platforms < Math.max(1, Math.floor(mobile / (security ? 3 : 6)));
  const models = new Map(episode.source === "unclaimed" ? view.fleets.shipDesigns
    .filter((d) => d.ownerId === view.factionId && d.status === "active").map((d) => [d.id, modelPriority(d)]) : []);
  const priority = (order: ShipOrder) => models.get(order.designId ?? "") ?? 0;
  return orders.map((action) => {
    if (action.shipKind !== "defensePlatform") return { action, score: scores.get(action.shipKind) };
    const priority = staticRoom && platformPriority(view, action, available.has("cruiser"), security);
    return { action, score: priority || undefined };
  }).filter((entry) => entry.score !== undefined)
    .sort((a, b) => b.score! - a.score! || priority(b.action) - priority(a.action)).map((entry) => entry.action);
}
