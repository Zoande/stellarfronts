import type { PlannerObservation } from "./ai-observation";
import type { AiCandidates } from "./ai-candidates";
import type { GameAction } from "./actions";
import type { ActiveEpisode } from "./types";
import type { ServerFleet } from "../../src/game/GameProtocol";

type Move = Extract<GameAction, { type: "moveFleet" | "moveShip" }>;

/** Record only the player's map and diplomatic permissions. No hidden
 * intermediate system, owner or server-side path is available on rejection. */
export function surveyApproaches(view: PlannerObservation) {
  const known = new Set(view.snapshot.knownStarIds);
  const access = new Set(view.diplomacy.countries.filter(c => c.theirBorderPolicy === "open" || c.atWar)
    .map(c => c.faction.id));
  const owners = new Map(view.snapshot.starOwnership);
  function open(id: number) {
    const owner = owners.get(id) ?? -1;
    return owner < 0 || owner === view.factionId || access.has(owner);
  }
  // An unrelated declaration or truce does not establish a new route.
  // Compute reachable approaches using only charted space, never relay
  // through an unknown signal. A source may be in an isolated pocket.
  const neighbors = new Map<number, number[]>();
  for (const [a, b] of view.snapshot.hyperlanes) {
    if (!neighbors.has(a)) neighbors.set(a, []);
    if (!neighbors.has(b)) neighbors.set(b, []);
    neighbors.get(a)!.push(b);
    neighbors.get(b)!.push(a);
  }
  const sources = [...owners].filter(([,owner]) => owner === view.factionId).map(([id]) => id);
  const reachable = new Set(sources);
  for (const fleet of view.fleets.fleets) if (fleet.ownerId === view.factionId && known.has(fleet.currentStarId)) {
    reachable.add(fleet.currentStarId);
  }
  for (const id of reachable) {
    for (const next of neighbors.get(id) ?? []) if (known.has(next) && open(next)) reachable.add(next);
  }
  return (id: number) => JSON.stringify([known.has(id), owners.get(id), open(id),
    (neighbors.get(id) ?? []).filter(next => reachable.has(next)).sort((a, b) => a - b)]);
}

/** Losing an approach does not justify another blind attempt. Remember
 * the contraction so the same approach can later count as reopened. */
function newApproach(previous: string, current: string) {
  if (previous === current) return false;
  try {
    const [knewTarget, , wasOpen, before] = JSON.parse(previous);
    const [known, , open, now] = JSON.parse(current);
    return open && (!wasOpen || known && !knewTarget || now.some((id: number) => !before.includes(id)));
  } catch {
    // Drop an unrecognized old fingerprint and rebuild it on next refusal.
    return true;
  }
}

export function reviewFrontiers(view: PlannerObservation, episode: ActiveEpisode) {
  const year = view.snapshot.clock.year;
  const rejected = episode.rejectedSurveyByStar;
  const approaches = rejected && Object.keys(rejected).length ? surveyApproaches(view) : undefined;
  for (const [id, until] of Object.entries(episode.scoutRetryYearByStar ?? {})) {
    const previous = rejected?.[id];
    const current = previous && approaches?.(Number(id));
    const changed = previous && current && newApproach(previous, current);
    if (previous && current && rejected && !changed) rejected[id] = current;
    if (until > year && !changed) continue;
    if (changed) delete episode.scoutFailuresByStar?.[id];
    delete rejected?.[id];
    delete episode.scoutRetryYearByStar![id];
  }
  for (const [id, until] of Object.entries(episode.outpostRetryYearByStar ?? {})) {
    const occupiedAt = episode.occupiedSiteYearByStar?.[id];
    if (until > year) {
      if (occupiedAt === undefined) continue;
      const owner = view.snapshot.intelligence.entities.find(e => e.kind === "system" && e.id === id)?.fields.ownerId;
      if (owner?.status !== "current" || owner.value !== -1 || owner.observedAtYear <= occupiedAt
        || view.fleets.starbases.some(s => s.starId === Number(id))) continue;
    }
    delete episode.occupiedSiteYearByStar?.[id];
    delete episode.outpostRetryYearByStar![id];
  }
}

/** Rank the observed frontier by the number of uncharted exits and distance.
 * A failed attempt can mean any intermediate hop was closed. Do not treat it
 * as intelligence about who owns a system. Try other paths for a while. */
export function scoutRoute(
  view: PlannerObservation,
  episode: ActiveEpisode,
  fleet: ServerFleet,
  candidates: AiCandidates,
): Move | undefined {
  const { snapshot, factionId } = view;
  const year = snapshot.clock.year;
  const known = new Set(snapshot.knownStarIds);
  const owners = new Map(snapshot.starOwnership);
  const explored = new Set(episode.exploredStarIds);
  const hostile = new Set(view.diplomacy.countries.filter((country) => country.atWar).map((country) => country.faction.id));
  const permitted = new Set(view.diplomacy.countries.filter(c => !c.atWar && c.theirBorderPolicy === "open")
    .map(c => c.faction.id));
  const danger = new Set(view.fleets.fleets.filter((other) => hostile.has(other.ownerId)).map((other) => other.currentStarId));
  const moves = new Map<number, Move>();
  for (const action of candidates.movement) {
    if (action.type !== "moveFleet" || action.fleetId !== fleet.id) continue;
    const id = action.targetStarId;
    if (danger.has(id) || hostile.has(owners.get(id) ?? -1)
      || (episode.blockedScoutTargets?.[`${fleet.id}:${id}`] ?? 0) > year
      || (episode.scoutRetryYearByStar?.[id] ?? 0) > year) continue;
    moves.set(id, action);
  }
  // As in the player map, a visible lane can end in an unknown signal.
  // Reserve these exploratory moves for science ships. Do not query hidden
  // owners, infer undisclosed edges or use uncharted destinations as relays.
  const survey = view.fleets.ships.some((ship) => ship.ownerId === factionId &&
    ship.shipKind === "scienceShip" && fleet.shipIds.includes(ship.id) && ship.hull > 0);
  const adjacent = new Map<number, number[]>();
  for (const [a, b] of snapshot.hyperlanes) {
    if (!adjacent.has(a)) adjacent.set(a, []);
    if (!adjacent.has(b)) adjacent.set(b, []);
    adjacent.get(a)!.push(b);
    adjacent.get(b)!.push(a);
  }
  const queue = [fleet.currentStarId];
  const distance = new Map([[fleet.currentStarId, 0]]);
  let best: Move | undefined;
  let bestScore = -Infinity;
  for (let i = 0; i < queue.length; ++i) {
    const here = queue[i];
    const jumps = distance.get(here)!;
    const neighbors = adjacent.get(here) ?? [];
    for (const next of neighbors) {
      const owner = owners.get(next) ?? -1;
      if (survey && !known.has(next) && !explored.has(next) && !danger.has(next)
        && (owner < 0 || owner === factionId || permitted.has(owner))
        && (episode.scoutRetryYearByStar?.[next] ?? 0) <= year
        && (episode.blockedScoutTargets?.[`${fleet.id}:${next}`] ?? 0) <= year) {
        const score = 7 - 3 * (jumps + 1);
        if (score > bestScore || score === bestScore && best && next < best.targetStarId) {
          best = { type: "moveFleet", fleetId: fleet.id, targetStarId: next };
          bestScore = score;
        }
        continue;
      }
      if (!moves.has(next) || distance.has(next)) continue;
      distance.set(next, jumps + 1);
      queue.push(next);
    }
    if (explored.has(here) || !moves.has(here)) continue;
    const exits = neighbors.filter((id) => !known.has(id)).length;
    const frontier = neighbors.filter((id) => !explored.has(id) && (owners.get(id) ?? -1) < 0).length;
    const score = 5 * Math.min(exits, 2) + Math.min(frontier, 3) - 3 * jumps
      + (owners.get(here) === factionId ? 0 : 1);
    if (score > bestScore || score === bestScore && best && here < best.targetStarId) {
      best = moves.get(here);
      bestScore = score;
    }
  }
  return best;
}
