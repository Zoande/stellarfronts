import { GOVERNMENT_POSITION_DEFINITIONS, getGovernmentLawOption, type GovernmentLawId } from "../../src/data/Government";
import { getLeaderTraitDefinition, type LeaderAssignment, type LeaderState } from "../../src/data/Leaders";
import { getShipCommandCost } from "../../src/game/tacticalFormation";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";
import { strategyOf } from "./active-policy";
import type { ActiveEpisode } from "./types";

/** Choose standing policy only on an unclaimed seat. Wait for the ordinary
 * unlock, and leave migration, rights and existing appointments intact. */
function policy(view: PlannerObservation, episode: ActiveEpisode): GameAction | undefined {
  const govt = view.snapshot.governments.find(g => g.factionId === view.factionId);
  const research = view.snapshot.technologies.find(t => t.factionId === view.factionId);
  if (!govt || !research) return;
  const strategy = strategyOf(episode);
  const change = (lawId: GovernmentLawId, optionId: string): GameAction | undefined => {
    const option = getGovernmentLawOption(lawId, optionId);
    if (!option || govt.selectedLawOptionIds[lawId] === optionId ||
      (option.requiresTechId && !research.completedTechIds.includes(option.requiresTechId))) return;
    return { type: "setGovernmentLaw", lawId, optionId };
  };
  if (research.technologies.some(t => !t.completed)) {
    const charter = change("researchCharter", strategy === "diplomacy" ? "openScience"
      : strategy === "security" ? "classifiedResearch" : "directedInnovation");
    if (charter) return charter;
  }
  if (strategy === "frontier" || strategy === "industry") return change("militaryDoctrine", "rapidResponse");
  if (strategy === "security") return change("militaryDoctrine", "fortressDoctrine");
}

/** At most one spare order per visit. Never dismiss a leader, take an AFK
 * player's decisions or give a command to a fleet about to be absorbed. */
export function councilOrder(view: PlannerObservation, episode: ActiveEpisode, busy: ReadonlySet<string>): GameAction | undefined {
  const { factionId, snapshot } = view;
  if (episode.source !== "unclaimed" || snapshot.clock.year < (episode.nextCouncilYear ?? 0)) return;
  const worlds = view.planets.planets.map(p => p.planetState).filter(p => p.isHabited && p.ownerId === factionId)
    .sort((a, b) => b.population - a.population || a.id.localeCompare(b.id));
  if (!worlds.length) return;
  const law = policy(view, episode);
  if (law) return law;
  const roster = snapshot.leaders.filter(l => l.factionId === factionId && l.status !== "dead");
  const occupied = new Set(roster.flatMap(l => l.assignment ? [l.assignment.kind + ":" + l.assignment.targetId] : []));
  const candidates = roster.filter(l => !l.assignment);
  let best = 0, order: GameAction | undefined;
  const consider = (leader: LeaderState, assignment: LeaderAssignment, benefit: number) => {
    if (benefit <= 0 || occupied.has(assignment.kind + ":" + assignment.targetId)) return;
    const value = benefit * (1 + 0.05 * (leader.level - 1)) + (leader.status === "recruited" ? 0.5 : 0);
    if (value <= best) return;
    order = { type: "assignLeader", leaderId: leader.id, assignment };
    best = value;
  };

  const ships = new Map(view.fleets.ships.filter(s => s.ownerId === factionId && s.hull > 0 &&
    ["corvette", "destroyer", "cruiser", "battleship"].includes(s.shipKind)).map(s => [s.id, getShipCommandCost(s.shipKind)]));
  const commands = view.fleets.fleets.filter(f => f.ownerId === factionId && !f.stationaryStarbaseId && !f.stationaryPlanetId
    && f.combatStatus === "idle" && f.phase !== "missingInAction" && !f.retreatState)
    .map(f => ({ id: f.id, size: f.shipIds.reduce((sum, id) => sum + (ships.get(id) ?? 0), 0) }))
    .filter(g => g.size >= 6).sort((a, b) => b.size - a.size || a.id.localeCompare(b.id)).slice(0, 3);

  for (const leader of candidates) {
    const traits = leader.traits.map(getLeaderTraitDefinition);
    // A cabinet specialist affects every world or the entire navy. Wait for
    // the right expertise instead of filling permanent seats indiscriminately.
    for (const position of GOVERNMENT_POSITION_DEFINITIONS) {
      if (leader.class !== position.requiredClass) continue;
      if (traits.some(t => t.governmentEffects?.some(e => e.positionId === position.id || e.positionId === "any"))) {
        consider(leader, { kind: "government", targetId: position.id }, 12);
      }
    }
    if (leader.class === "civilian") {
      const positive = traits.filter(t => t.planetEffects?.some(e => e.value > 0)).length;
      const penalty = traits.filter(t => t.planetEffects?.every(e => e.value < 0)).length;
      for (const [rank, planet] of worlds.slice(0, 3).entries()) {
        consider(leader, { kind: "planet", targetId: planet.id }, (positive - penalty) * (5 - rank));
      }
    } else {
      const benefits = traits.filter(t => t.fleetEffects).length;
      for (const group of commands) if (!busy.has(group.id)) {
        consider(leader, { kind: "fleet", targetId: group.id }, benefits * Math.min(7, group.size / 3));
      }
    }
  }
  return order;
}
