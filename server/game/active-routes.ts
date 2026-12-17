import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import type { GameAction } from "./actions";
import type { AiCandidates } from "./ai-candidates";
import type { PlannerObservation } from "./ai-observation";
import type { ActiveEpisode } from "./types";

const DAYS_PER_REAL_DAY = 86400000 / REAL_MS_PER_GAME_DAY;

/** A closed route says nothing about which intervening system has changed
 * hands. Remember the failed journey, never a guess at a hidden border. */
export function rememberRefusal(view: PlannerObservation, episode: ActiveEpisode, action: GameAction) {
  if (action.type !== "moveFleet" && action.type !== "attackSystem" &&
      action.type !== "colonizePlanet" && action.type !== "buildStarbase") return false;
  const from = view.fleets.fleets.find(f => f.ownerId === view.factionId && f.id === action.fleetId)?.currentStarId;
  const to = action.type === "colonizePlanet"
    ? view.planets.planets.find(p => p.planetState.id === action.planetId)?.starId : action.targetStarId;
  if (from === undefined || to === undefined || from === to) return false;
  const year = view.snapshot.clock.year;
  const records = episode.routeRefusals ??= [];
  const old = records.find(r => r.from === from && r.to === to);
  if (!old) records.push({ from, to, attempts: 1, year });
  else if (old.year < year) {
    old.attempts = Math.min(3, old.attempts + 1);
    old.year = year;
  }
  return true;
}

/** A player can infer that ships connected by *currently verified* open
 * lanes share an exit. Old sightings or missing ownership can justify a
 * first attempt but cannot establish connectivity or propagate a refusal. */
function verifiedRegions(view: PlannerObservation) {
  const known = new Set(view.snapshot.knownStarIds);
  const permitted = new Set(view.diplomacy.countries.filter(c => c.atWar || c.theirBorderPolicy === "open")
    .map(c => c.faction.id));
  const neighbors = new Map<number, number[]>();
  for (const entity of view.snapshot.intelligence.entities) {
    if (entity.kind !== "system") continue;
    const id = Number(entity.id);
    const owner = entity.fields.ownerId;
    if (!known.has(id) || owner?.status !== "current" || typeof owner.value !== "number") continue;
    if (owner.value < 0 || owner.value === view.factionId || permitted.has(owner.value)) neighbors.set(id, []);
  }
  for (const [a, b] of view.snapshot.hyperlanes) {
    if (!neighbors.has(a) || !neighbors.has(b)) continue;
    neighbors.get(a)!.push(b);
    neighbors.get(b)!.push(a);
  }
  const regions = new Map<number, number>();
  for (const id of neighbors.keys()) {
    if (regions.has(id)) continue;
    const queue = [id];
    regions.set(id, id);
    for (let i = 0; i < queue.length; ++i) {
      for (const next of neighbors.get(queue[i])!) {
        if (regions.has(next)) continue;
        regions.set(next, id);
        queue.push(next);
      }
    }
  }
  return regions;
}

/** Apply before ranking targets so a free ship can take a different job,
 * or a different ship can reach the same planet from its own side. */
export function filterRefusedRoutes(view: PlannerObservation, episode: ActiveEpisode, candidates: AiCandidates) {
  if (!episode.routeRefusals?.length) return;
  const regions = verifiedRegions(view);
  const region = (star: number) => regions.get(star) ?? star;
  const now = view.snapshot.clock.year;
  const blocked = new Map<number, Set<number>>();
  function block(from: number, to: number) {
    if (!blocked.has(from)) blocked.set(from, new Set());
    blocked.get(from)!.add(to);
  }
  episode.routeRefusals = episode.routeRefusals.filter(r => {
    const from = region(r.from), to = region(r.to);
    const age = (now - r.year) * GAME_DAYS_PER_YEAR;
    // Reopen immediately on a confirmed connection, e.g. after a sensor
    // update, opening borders or a declaration of war. Forget old incidents.
    if (from === to || age >= 10 * DAYS_PER_REAL_DAY) return false;
    // Retry after six hours, one day, then every three days at normal speed.
    if (age + 1e-6 < DAYS_PER_REAL_DAY * (r.attempts === 1 ? 0.25 : r.attempts === 2 ? 1 : 3)) {
      block(from, to);
      if (regions.has(r.from) && regions.has(r.to)) block(to, from);
    }
    return true;
  });
  if (!blocked.size) return;
  const sources = new Map(view.fleets.fleets.filter(f => f.ownerId === view.factionId).map(f => [f.id, region(f.currentStarId)]));
  const planets = new Map(view.planets.planets.map(p => [p.planetState.id, p.starId]));
  const available = (action: GameAction) => {
    if (action.type !== "moveFleet" && action.type !== "colonizePlanet" && action.type !== "buildStarbase") return true;
    const from = action.fleetId && sources.get(action.fleetId);
    const to = action.type === "colonizePlanet" ? planets.get(action.planetId) : action.targetStarId;
    return typeof from !== "number" || to === undefined || !blocked.get(from)?.has(region(to));
  };
  candidates.movement = candidates.movement.filter(available);
  candidates.colonization = candidates.colonization.filter(available);
  candidates.expansion = candidates.expansion.filter(available);
}
