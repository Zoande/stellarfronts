import { assembleNavy, assaultOrders, MAX_ASSAULT_FLEETS } from "./active-fleets";
import { reviewFrontiers, scoutRoute, surveyApproaches } from "./active-scouting";
import { filterRefusedRoutes, rememberRefusal } from "./active-routes";
import { stationProject } from "./active-stations";
import { councilOrder } from "./active-council";
import { prepareNavalDesign } from "./active-designs";
import { seatStrategy } from "./active-policy";
import { planDevelopment, financeDevelopment, recordDevelopment } from "./active-development";
import { rememberWarBorders, peaceAssessment, acceptsTreaty, commercialOffer, migrationRightsOrder } from "./active-diplomacy";
import { GAME_DAYS_PER_YEAR } from "../../src/game/GameTime";
import type { ServerFleet } from "../../src/game/GameProtocol";
import { getPlanetBuildingKind, getUnlockedPlanetDefenseSlots } from "../../src/data/Economy";
import { getRequiredTechIdsForPlanetDefenseBuilding } from "../../src/data/Technology";
import { activeArmyRecruitment, activeGroundOrders, groundAssessment, rememberGroundDefenses } from "./active-ground";
import { ARMY_TOTAL_CREW_DEMAND, getArmyCurrentPower, getArmyHabitabilityMultiplier } from "../../src/data/Armies";
import type { PlannerObservation } from "./ai-observation";
import { getAiCandidates, isAiFleetReady, isAiOwnedStarbase, strandedFleets } from "./ai-candidates";
import type { GameAction } from "./actions";
import type { CaretakerDecision } from "./caretaker";
import { affordableWithReserve, createPassiveEpisode, decidePassive, recordPassiveAcceptance } from "./passive";
import type { ActiveEpisode } from "./types";
import { combatStrength, localWarOpportunities } from "./active-strategy";
import { hasTradeLiquidity } from "./active-trade";
import { activeRecoveryAction, protectDevelopmentWorkforce } from "./active-economy";
import { activeAllocationAction, infrastructureProject, fundActiveProject, projectPlanningView } from "./active-investment";

export const ACTIVE_AFK_MS = 7 * 24 * 60 * 60 * 1000;
const MILITARY = new Set(["corvette", "destroyer", "cruiser", "battleship", "defensePlatform"]);

export function createActiveEpisode(observation: PlannerObservation, accountId: number | null, lastActivityAt: number, realNow: number): ActiveEpisode {
  return { ...createPassiveEpisode(observation, accountId, lastActivityAt, realNow),
    strategy: accountId === null ? seatStrategy(observation.factionId) : "balanced",
    nextWarYear: observation.snapshot.clock.year, nextDiplomacyYear: observation.snapshot.clock.year,
    nextArmyYear: observation.snapshot.clock.year, exploredStarIds: [] };
}

export function decideActive(observation: PlannerObservation, episode: ActiveEpisode, allowWarDeclarations = false, allowPeace = true, orderLimit = Infinity): CaretakerDecision[] {
  const { factionId, snapshot, fleets, diplomacy } = observation;
  // Estimate once per observed fleet. Keep the order of addition in the
  // visible ship list, including partially identified foreign fleets.
  const powers = new Map<ServerFleet, number>();
  function strength(fleet: ServerFleet) {
    const known = powers.get(fleet);
    if (known !== undefined) return known;
    const ids = new Set(fleet.shipIds);
    let power = 0;
    for (const ship of fleets.ships) if (ids.has(ship.id) && MILITARY.has(ship.shipKind)) {
      power += combatStrength(ship.shipKind, Math.max(0, ship.hull) + Math.max(0, ship.armor) + Math.max(0, ship.shield));
    }
    powers.set(fleet, power);
    return power;
  }
  const year = snapshot.clock.year;
  const owners = new Map(snapshot.starOwnership);
  reviewFrontiers(observation, episode);
  rememberGroundDefenses(observation, episode);
  const candidates = getAiCandidates(observation, true);
  filterRefusedRoutes(observation, episode, candidates);
  // The same route may be proposed by a scout, a reinforcement, a repair
  // order or a ground convoy. Honor short-lived failures across those roles
  // without guessing which system, if any, has a closed border.
  if (episode.blockedScoutTargets) candidates.movement = candidates.movement.filter((action) =>
    action.type !== "moveFleet" || (episode.blockedScoutTargets?.[`${action.fleetId}:${action.targetStarId}`] ?? 0) <= year);
  const opportunities = localWarOpportunities(observation);
  let decisions = decidePassive(observation, episode, true, candidates, false);
  const economy = snapshot.factionEconomies.find((entry) => entry.factionId === factionId);
  const growth = planDevelopment(observation, episode);
  const low = !!economy && (["food", "energy", "minerals", "goods", "alloys"] as const).some((r) =>
    economy.monthlyDelta[r] < 0 && economy.stockpiles[r] < Math.max(100, -economy.monthlyDelta[r] * 24));
  const emergency = low && !growth?.action ? activeRecoveryAction(observation, episode, candidates) : undefined;
  const recovery = growth?.urgent && growth.action ? growth.action
    : emergency && emergency.type !== "marketTrade" ? protectDevelopmentWorkforce(observation, emergency) ?? emergency
    : low ? financeDevelopment(observation) ?? emergency : undefined;
  const spending = new Set(["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding",
    "buildPlanetDefenseBuilding", "buildStarbase", "upgradeStarbase", "buildStarbaseBuilding", "buildStarbaseShip", "buildPlanetShip", "colonizePlanet"]);
  const spend = (action: GameAction) => [...decisions.filter((d) => !spending.has(d.action.type)), { action }];
  if (recovery) decisions = spend(recovery);
  // A pending procurement order must not lose funding to discretionary ships.
  else if (growth?.urgent) decisions = decisions.filter((d) => !spending.has(d.action.type));
  const solvent = !!economy && (["energy", "minerals", "food", "goods", "alloys"] as const).every((resource) =>
    economy.stockpiles[resource] > Math.max(100, -economy.monthlyDelta[resource] * 6) || hasTradeLiquidity(observation));
  const ownedPlanets = observation.planets.planets.filter((entry) => entry.planetState.ownerId === factionId && entry.planetState.isHabited);
  const hasBuilding = (kind: string) => ownedPlanets.some(({ planetState: planet }) =>
    [...Object.values(planet.buildings).flat(), ...planet.urbanSubDistricts.flatMap((sub) => sub.buildings)].some((slot) => getPlanetBuildingKind(slot) === kind)
    || planet.constructionQueue.some((item) => item.buildingKind === kind));
  const hasTraining = ownedPlanets.some(({ planetState: planet }) => planet.defense.defenseSlots.some((slot) => slot?.kind === "barracks" && slot.enabled !== false)
    || planet.constructionQueue.some((item) => item.defenseBuildingKind === "barracks"));
  const armyGoal = groundAssessment(observation, allowWarDeclarations, episode.groundReports);
  const needsArmyCrew = armyGoal.requiredAttack > (armyGoal.mobileAttack + armyGoal.pendingAttack)
    * getArmyHabitabilityMultiplier(armyGoal.targets[0]?.habitability ?? 40);
  const technologies = snapshot.technologies.find((row) => row.factionId === factionId)?.completedTechIds;
  const navalReserve = technologies?.includes("battleship_hulls") ? 200_000 : technologies?.includes("cruiser_hulls") ? 100_000 : 50_000;
  const needsCrewTraining = !!economy && economy.crewStockpile < navalReserve
    + (diplomacy.countries.some((country) => country.atWar) || needsArmyCrew ? ARMY_TOTAL_CREW_DEMAND : 0);
  // Bootstrap the inputs that new empires lack. Without labs and trained crew,
  // selecting research and constructing a shipyard never leads to progress.
  if (!recovery && solvent && year >= episode.nextDevelopmentYear && !decisions.some(({ action }) => action.type === "marketTrade")) {
    let prerequisite: GameAction | undefined;
    const desired = !hasBuilding("researchLabs") ? "researchLabs" : needsCrewTraining && !hasTraining && !hasBuilding("fortress") ? "fortress" : null;
    if (desired) prerequisite = getAiCandidates(projectPlanningView(observation)).economy.find((action) => action.type === "buildPlanetBuilding" && action.buildingKind === desired
      && ownedPlanets.find((entry) => entry.planetState.id === action.planetId)!.planetState.constructionQueue.length < 2);
    if (!desired && needsCrewTraining && !hasTraining) {
      const completed = snapshot.technologies.find((entry) => entry.factionId === factionId)?.completedTechIds ?? [];
      if (getRequiredTechIdsForPlanetDefenseBuilding("barracks").some((id) => completed.includes(id))) {
        for (const { planetState: planet } of ownedPlanets) {
          const slotIndex = planet.defense.defenseSlots.findIndex((slot, index) => !slot && index < getUnlockedPlanetDefenseSlots(planet)
            && !planet.constructionQueue.some((item) => item.defenseSection === "defense" && item.slotIndex === index));
          const action: GameAction = { type: "buildPlanetDefenseBuilding", planetId: planet.id, section: "defense", slotIndex, buildingKind: "barracks" };
          if (slotIndex >= 0 && planet.constructionQueue.length < 2) { prerequisite = action; break; }
        }
      }
    }
    if (prerequisite) {
      const action = affordableWithReserve(observation, prerequisite, true) ? protectDevelopmentWorkforce(observation, prerequisite) ?? prerequisite : fundActiveProject(observation, prerequisite, episode.outpostRetryYearByStar);
      if (action) decisions = spend(action);
    }
  }
  const expense = decisions.find(({ action }) => spending.has(action.type))?.action;
  const militaryExpense = expense && (expense.type === "buildStarbaseShip" || expense.type === "buildPlanetShip") && MILITARY.has(expense.shipKind);
  if (!recovery && solvent && (!expense || militaryExpense) && year >= episode.nextDevelopmentYear) {
    if (growth?.action) decisions = spend(growth.action);
    else if (!growth?.urgent) {
      const project = infrastructureProject(observation, episode);
      // The ordinary ship decision carries the reinforcement receipt.
      if (project && JSON.stringify(project) !== JSON.stringify(expense)) {
        const action = fundActiveProject(observation, project, episode.outpostRetryYearByStar);
        if (action) decisions = spend(action);
      }
    }
  }
  if (!recovery && !growth && solvent && !decisions.some(({ action }) => action.type === "setPlanetJobLock")) {
    const allocation = activeAllocationAction(observation, episode);
    if (allocation) decisions.push({ action: allocation });
  }
  const occupied = new Set(decisions.flatMap(({ action }) =>
    "fleetId" in action && typeof action.fleetId === "string" ? [action.fleetId]
    : action.type === "mergeFleets" ? [action.targetFleetId, ...action.sourceFleetIds]
    : action.type === "repairFleet" ? [action.constructionFleetId, action.targetFleetId] : []));
  // Avoid merging the healthy reserve into an immobilized command, or
  // assigning a survey beyond the edge of the known route graph to it.
  const stranded = strandedFleets(observation);
  for (const id of stranded) occupied.add(id);
  const idle = fleets.fleets.filter((fleet) => fleet.ownerId === factionId && isAiFleetReady(fleet)
    && fleet.combatStatus === "idle" && !fleet.retreatState && !fleet.stationaryStarbaseId && !fleet.stationaryPlanetId && !fleet.repairOrder && !occupied.has(fleet.id));
  const military = idle.filter((fleet) => strength(fleet) > 0).sort((a, b) => strength(b) - strength(a) || a.id.localeCompare(b.id));
  const hasNavy = fleets.fleets.some((fleet) => fleet.ownerId === factionId && !stranded.has(fleet.id) && !fleet.stationaryStarbaseId
    && !fleet.stationaryPlanetId && strength(fleet) > 0);
  const wars = diplomacy.countries.filter((country) => country.atWar);
  rememberWarBorders(observation, episode);

  // Diplomacy always remains available with the war tag disabled. Never accept a
  // peace that gives away our assets or a treaty replacement without evaluating it.
  const incoming = diplomacy.proposals.find((proposal) => proposal.toFactionId === factionId && proposal.status === "pending");
  if (incoming) {
    const assessment = peaceAssessment(observation, episode, incoming.fromFactionId, solvent, hasNavy);
    const accept = incoming.kind === "peace" ? allowPeace && !!incoming.peaceTerms
      && (incoming.peaceTerms.mode === "statusQuo" ? assessment.acceptStatusQuo : assessment.acceptWhitePeace)
      && !incoming.peaceTerms.transfers.length && !incoming.peaceTerms.enforcedArticleIds.length
      : acceptsTreaty(observation, episode, incoming);
    decisions.push({ action: { type: "respondDiplomacyProposal", proposalId: incoming.id, response: accept ? "accept" : "decline" } });
  } else if (allowPeace && year >= episode.nextDiplomacyYear) {
    const longWar = diplomacy.wars.find((war) => !war.endedAtYear && (war.attackerFactionId === factionId || war.defenderFactionId === factionId)
      && (year - war.startedAtYear >= 3 || !solvent || !hasNavy));
    if (longWar) {
      const targetFactionId = longWar.attackerFactionId === factionId ? longWar.defenderFactionId : longWar.attackerFactionId;
      const assessment = peaceAssessment(observation, episode, targetFactionId, solvent, hasNavy);
      if (!assessment.deferForInvasion && !diplomacy.proposals.some((proposal) => proposal.status === "pending" && proposal.kind === "peace"
        && [proposal.fromFactionId, proposal.toFactionId].includes(targetFactionId)
        && [proposal.fromFactionId, proposal.toFactionId].includes(factionId))) decisions.push({ action: { type: "proposePeace", targetFactionId,
        terms: { mode: assessment.proposeStatusQuo ? "statusQuo" : "whitePeace", transfers: [], enforcedArticleIds: [], enforcedDurationYears: 1 } } });
    }
  }

  // Assemble co-located fleets before risking an offensive. Existing orders and
  // caretaker defense/repair decisions take priority.
  const groups = [...new Set(military.map((fleet) => fleet.currentStarId))].map((starId) => ({ starId,
    fleets: military.filter((fleet) => fleet.currentStarId === starId),
    power: military.filter((fleet) => fleet.currentStarId === starId).reduce((sum, fleet) => sum + strength(fleet), 0) }));
  // Select the strongest local group, rather than an arbitrary equal-strength
  // scouting hull. Closed borders may strand that scout indefinitely.
  groups.sort((a, b) => b.power - a.power || Number(owners.get(b.starId) === factionId) - Number(owners.get(a.starId) === factionId) || a.starId - b.starId);
  const main = groups[0]?.fleets[0];
  for (const action of assembleNavy(observation, military)) {
    decisions.push({ action });
    occupied.add(action.targetFleetId);
    for (const source of action.sourceFleetIds) occupied.add(source);
  }
  // A navy used for early scouting must not strand later reinforcements at its
  // shipyard. Regroup through observed legal routes; emergency defense and
  // repairs above retain priority. A lone early corvette can still explore.
  if (main && !occupied.has(main.id) && (military.length > 1 || wars.length
    || fleets.ships.some((ship) => ship.ownerId === factionId && ship.shipKind === "scienceShip"))) {
    const rally = owners.get(main.currentStarId) === factionId || wars.some((country) => country.faction.id === owners.get(main.currentStarId)) ? main.currentStarId
      : fleets.starbases.find((base) => isAiOwnedStarbase(observation, base) && base.status === "online"
        && candidates.movement.some((action) => action.type === "moveFleet" && action.fleetId === main.id && action.targetStarId === base.starId))?.starId
        ?? groups.find((group) => owners.get(group.starId) === factionId)?.starId;
    if (rally !== undefined) for (const fleet of military.filter((fleet) => !occupied.has(fleet.id) && fleet.currentStarId !== rally)) {
      const move = candidates.movement.find((action) => action.type === "moveFleet" && action.fleetId === fleet.id && action.targetStarId === rally);
      if (move) { decisions.push({ action: move }); occupied.add(fleet.id); }
    }
  }
  const currentEntities = new Set(snapshot.intelligence.entities.filter((entity) => entity.fields.existence?.status === "current"
    && entity.fields.existence.value === true && entity.fields.currentStarId?.status === "current").map((entity) => entity.id));
  const wartimeTargets = opportunities.filter(o => o.reason !== "unknown-defenses"
    && wars.some(country => country.faction.id === o.targetFactionId));
  for (const group of groups) {
    const ready = group.fleets.filter(fleet => !occupied.has(fleet.id));
    if (!ready.length || !wars.length) continue;
    const enemiesHere = fleets.fleets.filter((enemy) => enemy.currentStarId === group.starId && currentEntities.has(enemy.id)
      && wars.some((country) => country.faction.id === enemy.ownerId));
    const enemyPower = enemiesHere.reduce((sum, enemy) => sum + strength(enemy), 0);
    if (enemyPower > group.power * 1.5) {
      for (const fleet of ready) {
        const home = candidates.movement.find((action) => action.type === "moveFleet" && action.fleetId === fleet.id && owners.get(action.targetStarId) === factionId
          && (episode.blockedScoutTargets?.[`retreat:${fleet.id}:${action.targetStarId}`] ?? 0) <= year);
        if (home?.type === "moveFleet") {
          decisions.push({ action: { type: "retreatFleetTo", fleetId: fleet.id, targetStarId: home.targetStarId } });
          occupied.add(fleet.id);
        }
      }
      continue;
    }
    if (!solvent) continue;
    // Routine construction can wait until the next decision in a visit.
    // Keep responses, repairs, urgent recovery and retreats ahead of attacks.
    const elective = !recovery && !growth?.urgent
      ? decisions.filter(d => spending.has(d.action.type) || d.action.type === "setActiveTechnology") : [];
    const orders = assaultOrders(ready, strength, candidates.movement, wartimeTargets, orderLimit - decisions.length + elective.length);
    if (orders.length) {
      decisions = [...decisions.filter(d => !elective.includes(d)), ...orders.map(action => ({ action })), ...elective];
      for (const action of orders) occupied.add(action.fleetId);
    }
  }

  decisions.push(...activeGroundOrders(observation, candidates, occupied, allowWarDeclarations, episode.blockedScoutTargets, episode.groundReports).map((action) => ({ action })));
  if (!recovery && solvent) {
    const recruitment = activeArmyRecruitment(observation, episode, allowWarDeclarations);
    const spending = new Set(["marketTrade", "buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding", "buildPlanetDefenseBuilding", "buildStarbase", "upgradeStarbase", "buildStarbaseBuilding", "buildStarbaseShip", "buildPlanetShip"]);
    // Give troops a separate, slower cadence and share shipyards with the navy.
    // Urgent economy recovery and development still retain their spending turn.
    const expense = decisions.find(({ action }) => spending.has(action.type));
    const navalExpense = expense && (expense.action.type === "buildStarbaseShip" || expense.action.type === "buildPlanetShip") && MILITARY.has(expense.action.shipKind);
    if (recruitment && (!expense || navalExpense)) decisions = [...decisions.filter((decision) => decision !== expense), { action: recruitment }];
  }

  if (!recovery && !growth?.urgent && solvent && !decisions.some(d => d.action.type === "queueArmyRecruitment")) {
    const order = decisions.find(d => spending.has(d.action.type))?.action;
    if (!order || (order.type === "buildStarbaseShip" || order.type === "buildPlanetShip") && MILITARY.has(order.shipKind)) {
      const project = stationProject(observation, episode);
      if (project) decisions = spend(project);
    }
  }

  if (!incoming && !recovery && allowWarDeclarations && !wars.length && solvent && main && !occupied.has(main.id) && year >= episode.nextWarYear) {
    const ground = groundAssessment(observation, true, episode.groundReports);
    const groundReady = (starId: number) => {
      const planets = ground.targets.filter((target) => target.starId === starId);
      return planets.length > 0 && fleets.fleets.some((fleet) => fleet.ownerId === factionId && isAiFleetReady(fleet)
        && fleet.combatStatus === "idle" && !occupied.has(fleet.id) && owners.get(fleet.currentStarId) === factionId
        && fleet.shipIds.length > 0 && fleet.shipIds.every((id) => fleets.ships.some((ship) => ship.id === id && ship.shipKind === "armyShip"))
        && snapshot.hyperlanes.some(([a, b]) => {
          const staging = a === starId ? b : b === starId ? a : -1;
          return owners.get(staging) === factionId && (fleet.currentStarId === staging
            || candidates.movement.some((action) => action.type === "moveFleet" && action.fleetId === fleet.id && action.targetStarId === staging));
        }) && planets.every((planet) => ground.own.filter((army) => army.location.kind === "fleet" && army.location.fleetId === fleet.id)
          .reduce((sum, army) => sum + getArmyCurrentPower(army).attack, 0) * getArmyHabitabilityMultiplier(planet.habitability) >= planet.requiredAttack));
    };
    const assembled = groups[0].fleets.filter(fleet => !occupied.has(fleet.id))
      .slice(0, Math.min(MAX_ASSAULT_FLEETS, orderLimit)).reduce((sum, fleet) => sum + strength(fleet), 0);
    const target = opportunities.find((opportunity) => (opportunity.reason === "border-outpost" || opportunity.reason === "fortified-system"
        || opportunity.reason === "requires-invasion" && groundReady(opportunity.starId))
      && (episode.truceUntilYear?.[opportunity.targetFactionId] ?? 0) <= year
      && !diplomacy.proposals.some((proposal) => proposal.status === "pending" && proposal.toFactionId === opportunity.targetFactionId)
      && assembled >= opportunity.requiredPower
      && snapshot.hyperlanes.some(([a, b]) => {
        const staging = a === opportunity.starId ? b : b === opportunity.starId ? a : -1;
        return owners.get(staging) === factionId && (main.currentStarId === staging
          || candidates.movement.some((action) => action.type === "moveFleet" && action.fleetId === main.id && action.targetStarId === staging));
      }));
    if (target) {
      (episode.warBaselineSystems ??= {})[`pending:${target.targetFactionId}`] = snapshot.starOwnership.filter(([, owner]) => owner === factionId).map(([id]) => id);
      decisions.push({ action: { type: "declareWar", targetFactionId: target.targetFactionId } });
      occupied.add(main.id);
    }
  }

  if (!incoming && !decisions.some(({ action }) => action.type === "declareWar")) {
    const offer = migrationRightsOrder(observation, episode) ?? commercialOffer(observation, episode);
    if (offer) decisions.push({ action: offer });
  }

  for (const [key, until] of Object.entries(episode.blockedScoutTargets ?? {})) if (until <= year) delete episode.blockedScoutTargets![key];
  const scienceExists = fleets.ships.some((ship) => ship.ownerId === factionId && ship.shipKind === "scienceShip");
  for (const scout of idle.filter((fleet) => !occupied.has(fleet.id) && (fleet.shipIds.some((id) => fleets.ships.some((ship) => ship.id === id && ship.shipKind === "scienceShip"))
    || !scienceExists && !wars.length && fleet.id === main?.id))) {
    if (!episode.exploredStarIds.includes(scout.currentStarId)) episode.exploredStarIds.push(scout.currentStarId);
    const action = scoutRoute(observation, episode, scout, candidates);
    if (action) decisions.push({ action });
  }
  if (!recovery && decisions.length < orderLimit) {
    const appointment = councilOrder(observation, episode, occupied);
    if (appointment) decisions.push({ action: appointment });
  }
  if (!recovery && solvent && decisions.length < orderLimit) {
    const design = prepareNavalDesign(observation, episode);
    if (design) decisions.push({ action: design });
  }
  return decisions;
}

export function recordActiveAcceptance(episode: ActiveEpisode, action: GameAction, year: number): void {
  recordPassiveAcceptance(episode, action, year);
  if (action.type === "moveFleet") {
    delete episode.scoutFailuresByStar?.[action.targetStarId];
    delete episode.scoutRetryYearByStar?.[action.targetStarId];
    delete episode.rejectedSurveyByStar?.[action.targetStarId];
  }
  if (action.type === "setActiveTechnology") episode.chosenTechId = action.techId;
  if (action.type === "assignLeader" || action.type === "setGovernmentLaw") episode.nextCouncilYear = year + 150 / GAME_DAYS_PER_YEAR;
  recordDevelopment(episode, action, year, true);
  if ((action.type === "buildStarbaseShip" || action.type === "buildPlanetShip") && MILITARY.has(action.shipKind)) episode.militaryOrdersSinceOutpost = (episode.militaryOrdersSinceOutpost ?? 0) + 1;
  if (action.type === "buildStarbase") episode.militaryOrdersSinceOutpost = 0;
  if (action.type === "buildStarbase") episode.nextOutpostYear = year + 7 / GAME_DAYS_PER_YEAR;
  if (action.type === "colonizePlanet") episode.nextColonyYear = year + 30 / GAME_DAYS_PER_YEAR;
  if (["buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding", "buildPlanetDefenseBuilding", "buildStarbaseBuilding"].includes(action.type)) episode.nextDevelopmentYear = year + 7 / GAME_DAYS_PER_YEAR;
  if (["buildDistrict", "buildPlanetBuilding", "upgradePlanetBuilding"].includes(action.type)) episode.nextInvestmentYear = year + 90 / GAME_DAYS_PER_YEAR;
  if (action.type === "upgradeStarbase" || action.type === "buildStarbaseBuilding") episode.nextStationYear = year + 2;
  if (action.type === "queueArmyRecruitment") episode.nextArmyYear = year + 14 / GAME_DAYS_PER_YEAR;
  // Let a player-sized visit use the second queue slot after a fresh
  // observation. shipAction accounts for both orders before spending.
  if (["buildStarbaseShip", "buildPlanetShip"].includes(action.type)) episode.nextShipYear = year + 1 / GAME_DAYS_PER_YEAR;
  if (action.type === "declareWar" || action.type === "proposePeace" || action.type === "respondDiplomacyProposal") episode.nextWarYear = year + 5;
  if (action.type === "proposeTreaty") {
    (episode.offerAfterYear ??= {})[action.targetFactionId] = year + 50;
    episode.nextDiplomacyYear = year + 2;
  }
  if (action.type === "proposePeace" || action.type === "respondDiplomacyProposal") episode.nextDiplomacyYear = year + 2;
}

/** A failed route is ordinary player-visible feedback, not a reveal of hidden
 * borders. Try other scouting destinations before revisiting the same failure. */
export function recordActiveRejection(episode: ActiveEpisode, action: GameAction, year: number, message: string, view?: PlannerObservation): void {
  recordDevelopment(episode, action, year, false);
  if (action.type === "declareWar") delete episode.warBaselineSystems?.[`pending:${action.targetFactionId}`];
  const remembered = view && message.includes("route") && rememberRefusal(view, episode, action);
  if ((action.type === "moveFleet" || action.type === "attackSystem") && message.includes("route")) {
    if (!remembered) (episode.blockedScoutTargets ??= {})[`${action.fleetId}:${action.targetStarId}`] = year + 90 / GAME_DAYS_PER_YEAR;
    // A player's next regular visit can be several game years away. Keep
    // longer scouting memory without delaying urgent relief or retreats.
    const previous = episode.scoutFailuresByStar?.[action.targetStarId] ?? 0;
    (episode.scoutFailuresByStar ??= {})[action.targetStarId] = Math.min(previous + 1, 4);
    // Give a transient closure a second chance next day. After two failed
    // attempts look for new evidence, with a monthly fallback for unseen changes.
    (episode.scoutRetryYearByStar ??= {})[action.targetStarId] = year + (previous ? 300 : 10);
    if (view) (episode.rejectedSurveyByStar ??= {})[action.targetStarId] = surveyApproaches(view)(action.targetStarId);
  }
  if (action.type === "buildStarbase" && (message.includes("already has a starbase") || message.includes("route"))) {
    // A rival may have settled behind the fog since our last survey. The
    // rejection tells us to stop reserving money, never who got there first.
    const occupied = message.includes("already has a starbase");
    (episode.outpostRetryYearByStar ??= {})[action.targetStarId] = year + (occupied ? 600 : 10);
    if (occupied) (episode.occupiedSiteYearByStar ??= {})[action.targetStarId] = year;
  }
  if (action.type === "retreatFleetTo" && message.includes("route")) (episode.blockedScoutTargets ??= {})[`retreat:${action.fleetId}:${action.targetStarId}`] = year + 90 / GAME_DAYS_PER_YEAR;
}
