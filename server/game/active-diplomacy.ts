import type { DiplomacyProposal } from "../../src/data/Diplomacy";
import type { GameAction } from "./actions";
import { strategyOf } from "./active-policy";
import type { PlannerObservation } from "./ai-observation";
import type { ActiveEpisode } from "./types";
import { countPlanetShipyards } from "../../src/data/Economy";
import { countStarbaseShipyards, type StarbaseShipQueueItem } from "../../src/data/Starbase";
import { ARMY_TYPE_DEFINITIONS, getArmyCurrentPower, getArmyHabitabilityMultiplier } from "../../src/data/Armies";
import { groundAssessment } from "./active-ground";
import { hasVisibleMilitaryThreat } from "./active-strategy";
import { isAiOwnedStarbase } from "./ai-candidates";

/** Include queue competition, not just the remaining time of an army buried
 * behind other work. Ninety days is one ordinary infantry training phase. */
function soonArmyPower(queue: StarbaseShipQueueItem[], slots: number): number {
  if (slots <= 0) return 0;
  const available = Array.from({ length: slots }, () => 0);
  let power = 0;
  for (const item of queue) {
    const slot = available.indexOf(Math.min(...available));
    available[slot] += Math.max(0, item.remainingDays);
    if (item.kind === "armyBuild" && available[slot] <= 90) power += ARMY_TYPE_DEFINITIONS[item.armyTypeId ?? "lightInfantry"].attackPower;
  }
  return power;
}

function promisingInvasion(observation: PlannerObservation, rival: number, episode: ActiveEpisode): boolean {
  const ground = groundAssessment(observation, false, episode.groundReports), owners = new Map(observation.snapshot.starOwnership);
  const targets = ground.targets.filter((target) => target.ownerId === rival && owners.get(target.starId) === observation.factionId);
  if (!targets.length) return false;
  const readyByStar = new Map<number, number>();
  for (const fleet of observation.fleets.fleets.filter((fleet) => fleet.ownerId === observation.factionId
    && owners.get(fleet.currentStarId) === observation.factionId && !fleet.retreatState && !fleet.hyperlanePosition && fleet.combatStatus === "idle")) {
    const power = ground.own.filter((army) => army.location.kind === "fleet" && army.location.fleetId === fleet.id)
      .reduce((sum, army) => sum + getArmyCurrentPower(army).attack, 0);
    readyByStar.set(fleet.currentStarId, (readyByStar.get(fleet.currentStarId) ?? 0) + power);
  }
  for (const base of observation.fleets.starbases.filter((base) => isAiOwnedStarbase(observation, base) && base.status === "online")) {
    readyByStar.set(base.starId, (readyByStar.get(base.starId) ?? 0) + soonArmyPower(base.shipQueue, countStarbaseShipyards(base.buildingSlots)));
  }
  for (const { planetState: planet } of observation.planets.planets.filter(({ planetState }) => planetState.ownerId === observation.factionId)) {
    readyByStar.set(planet.starId, (readyByStar.get(planet.starId) ?? 0) + soonArmyPower(planet.defense.shipQueue, countPlanetShipyards(planet)));
  }
  return targets.some((target) => [...readyByStar.values()].some((power) => power * getArmyHabitabilityMultiplier(target.habitability) >= target.requiredAttack)
    || observation.snapshot.groundBattles.some((battle) => battle.planetId === target.planetId && battle.attackerFactionId === observation.factionId
      && !battle.withdrawalDueYear && observation.snapshot.armies.filter((army) => battle.attackerArmyIds.includes(army.id)).reduce((sum, army) => sum + getArmyCurrentPower(army).attack, 0)
        >= observation.snapshot.armies.filter((army) => battle.defenderArmyIds.includes(army.id)).reduce((sum, army) => sum + getArmyCurrentPower(army).defense, 0) * 1.1));
}

/** Remember only our own borders, never the private global pre-war map. */
export function rememberWarBorders(observation: PlannerObservation, episode: ActiveEpisode) {
  const own = observation.snapshot.starOwnership.filter(([, owner]) => owner === observation.factionId).map(([starId]) => starId);
  const baselines = episode.warBaselineSystems ??= {};
  const year = observation.snapshot.clock.year;
  const previous = episode.observedWars ?? {};
  const current: Record<string, number> = {};
  for (const war of observation.diplomacy.wars.filter((entry) => !entry.endedAtYear && [entry.attackerFactionId, entry.defenderFactionId].includes(observation.factionId))) {
    const rival = war.attackerFactionId === observation.factionId ? war.defenderFactionId : war.attackerFactionId;
    current[war.id] = rival;
    const before = war.preWarOwnership.filter(([, owner]) => owner === observation.factionId).map(([id]) => id);
    baselines[war.id] ??= baselines[`pending:${rival}`] ?? (before.length ? before : own);
    delete baselines[`pending:${rival}`];
  }
  for (const [id, rival] of Object.entries(previous)) {
    if (current[id] !== undefined) continue;
    // The diplomacy panel only lists ongoing wars. Losing an entry means
    // peace was reached, including by accepting an offer between check-ins.
    delete baselines[id];
    (episode.truceUntilYear ??= {})[rival] = year + 20;
  }
  episode.observedWars = current;
  for (const [id, until] of Object.entries(episode.truceUntilYear ?? {})) {
    if (until <= year) delete episode.truceUntilYear![id];
  }
}

export function peaceAssessment(observation: PlannerObservation, episode: ActiveEpisode, rival: number, solvent: boolean, hasNavy: boolean) {
  const war = observation.diplomacy.wars.find((entry) => !entry.endedAtYear && [entry.attackerFactionId, entry.defenderFactionId].includes(rival)
    && [entry.attackerFactionId, entry.defenderFactionId].includes(observation.factionId));
  const owners = new Map(observation.snapshot.starOwnership);
  const baseline = war ? episode.warBaselineSystems?.[war.id] ?? [] : [];
  const gains = observation.snapshot.starOwnership.filter(([id, owner]) => owner === observation.factionId && !baseline.includes(id)).length;
  const losses = baseline.filter((id) => owners.get(id) !== observation.factionId).length;
  const strandedColony = observation.planets.planets.some(({ planetState }) => planetState.ownerId === observation.factionId
    && planetState.isHabited && owners.get(planetState.starId) !== observation.factionId);
  const power = (owner: number) => observation.fleets.ships.filter((ship) => ship.ownerId === owner && ["corvette", "destroyer", "cruiser", "battleship", "defensePlatform"].includes(ship.shipKind))
    .reduce((sum, ship) => sum + ship.hull + ship.armor + ship.shield, 0);
  const exhausted = !solvent || !hasNavy || power(rival) > power(observation.factionId) * 1.25;
  const prolonged = !!war && observation.snapshot.clock.year - war.startedAtYear >= 3;
  const deferForInvasion = !!war && !exhausted && losses === 0 && !strandedColony && !hasVisibleMilitaryThreat(observation) && promisingInvasion(observation, rival, episode);
  return { gains, losses, exhausted, prolonged, deferForInvasion,
    acceptStatusQuo: !!war && !deferForInvasion && !strandedColony && (gains >= losses || exhausted),
    acceptWhitePeace: !!war && !deferForInvasion && (gains <= losses || exhausted),
    proposeStatusQuo: !!war && !deferForInvasion && !strandedColony && (gains > 0 && gains >= losses || exhausted) };
}

function marketCapacity(view: PlannerObservation, episode: ActiveEpisode) {
  const links = view.diplomacy.countries.filter((country) => !country.isSelf && country.activeTreatyCount > 0).length;
  return (strategyOf(episode) === "diplomacy" ? 2 : 1) - links;
}

function freeMigrationAllowed(view: PlannerObservation): boolean {
  return view.society.legalOptions.migration.some((option) => option.id === "free" && option.allowed);
}

/** Opt in only through a signed pact and the same rights UI as a player.
 * Respect explicit restrictions and never change policy for an absent user. */
export function migrationRightsOrder(view: PlannerObservation, episode: ActiveEpisode): GameAction | undefined {
  if (episode.source === "afk" || !freeMigrationAllowed(view)) return;
  const partners = view.diplomacy.countries.filter((country) => country.migrationPactActive && !country.atWar);
  if (!partners.length) return;
  const self = view.diplomacy.countries.find((country) => country.isSelf);
  for (const party of [self, ...partners]) {
    const speciesId = party?.faction.foundingSpeciesId;
    if (!speciesId || view.society.rights?.rightsBySpeciesId[speciesId]?.migration !== "internalOnly") continue;
    return { type: "setSpeciesRights", speciesId, rights: { migration: "free" } };
  }
}

function migrationOpportunity(view: PlannerObservation) {
  if (!freeMigrationAllowed(view)) return false;
  const own = view.planets.planets.filter(({ planetState: p }) => p.isHabited && p.ownerId === view.factionId);
  if (!own.length || own.some(({ planetState: p }) => p.economy.populationDecline.active)) return false;
  return own.some(({ planetState: p }) => p.economy.unemployedPopulation > 250_000_000 ||
    p.economy.populationGrowth.capacity - p.population > 1e9 && p.economy.migration.monthlyIntakeCapacity > 0);
}

/** Market access is reciprocal. Reject duplicate, long, replacement or
 * wartime commitments. Never initiate new agreements for an absent player. */
export function acceptsTreaty(view: PlannerObservation, episode: ActiveEpisode, proposal: DiplomacyProposal): boolean {
  const partner = view.diplomacy.countries.find((country) => country.faction.id === proposal.fromFactionId);
  if (!partner || partner.atWar || partner.activeTreatyCount || proposal.replacesTreatyId ||
    proposal.kind !== "treaty" || proposal.durationYears > 20 || !proposal.articleIds.length ||
    episode.source === "afk" || marketCapacity(view, episode) <= 0) return false;
  if (proposal.articleIds.includes("migrationPact") && !migrationOpportunity(view)) return false;
  return proposal.articleIds.includes("tradePrivilege") &&
    (strategyOf(episode) !== "security" || !hasVisibleMilitaryThreat(view));
}

export function commercialOffer(view: PlannerObservation, episode: ActiveEpisode): GameAction | undefined {
  const { snapshot, factionId, diplomacy } = view;
  const strategy = strategyOf(episode);
  if (episode.source === "afk" || strategy === "security" || marketCapacity(view, episode) <= 0 ||
    snapshot.clock.year < episode.nextDiplomacyYear || diplomacy.countries.some((country) => country.atWar) ||
    diplomacy.proposals.some((proposal) => proposal.status === "pending" && proposal.kind === "treaty")) return;
  const economy = snapshot.factionEconomies.find((row) => row.factionId === factionId);
  if (!economy || !view.planets.planets.some(({ planetState: p }) => p.isHabited && p.ownerId === factionId)) return;
  const importNeed = (["food", "minerals", "goods", "alloys"] as const)
    .some((key) => economy.monthlyDelta[key] < -1 && economy.stockpiles[key] < -economy.monthlyDelta[key] * 60);
  const migration = migrationOpportunity(view) && (strategy === "frontier" || strategy === "diplomacy");
  if (strategy !== "diplomacy" && !importNeed && !migration) return;
  // Public identity alone gives no indication of a trading connection.
  const ownership = new Map(snapshot.starOwnership);
  const neighbors = new Set(snapshot.hyperlanes.map(([a, b]) =>
    ownership.get(a) === factionId ? ownership.get(b) : ownership.get(b) === factionId ? ownership.get(a) : undefined));
  const options = diplomacy.countries.filter((country) => !country.isSelf && !country.activeTreatyCount &&
    !country.pendingProposalCount && (episode.offerAfterYear?.[country.faction.id] ?? 0) <= snapshot.clock.year &&
    snapshot.starOwnership.some(([, owner]) => owner === country.faction.id));
  const closest = options.sort((a, b) => Number(neighbors.has(b.faction.id)) - Number(neighbors.has(a.faction.id))
    || a.faction.id - b.faction.id)[0];
  if (!closest) return;
  return { type: "proposeTreaty", targetFactionId: closest.faction.id, durationYears: 10,
    articleIds: migration && neighbors.has(closest.faction.id) ? ["tradePrivilege", "migrationPact"] : ["tradePrivilege"] };
}
