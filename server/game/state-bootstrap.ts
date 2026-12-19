import { refreshIntelligence } from "./intelligence";
import { createDeterministicState, normalizeDeterministicState, recoverRuntimeIdCounter } from "./determinism";
// =============================================================================
// Game state birth & rehydration — extracted from server/index.ts
//
// createInitialState builds a fresh galaxy; loadState reads persisted JSON and
// migrates/normalizes it. Only a genuinely missing file creates a fresh state;
// unreadable, malformed, or incompatible saves fail closed and are preserved.
// Both take RuntimeContext for game config (seed, statePath) and dirty-flagging;
// they delegate all shaping to the already-extracted normalizer modules.
// =============================================================================

import { readFile } from "node:fs/promises";
import { GALAXY_MAP } from "../../src/data/GalaxyMap";
import {
  generateStarMap,
  buildPlanetStatesFromStars,
  applyPlanetStatesToStars,
  ensureHabitedHomePlanets,
  normalizeCelestialObjectDetails,
  normalizePlanetStates,
} from "../../src/data/StarMap";
import { buildHyperlanePairs, buildHyperlaneAdjacency } from "../../src/data/Hyperlanes";
import { getSystemStarbasePosition } from "../../src/data/SystemCoordinates";
import { buildFactions, buildHomeSystemOwnership } from "../../src/data/Factions";
import {
  connectNebulaeWithHyperlanes,
  generateNebulae,
  stampNebulaIds,
} from "../../src/data/Nebula";
import {
  STARBASE_LEVEL_DEFINITIONS,
  PLAYER_DESIGNABLE_SHIP_KINDS,
  calculateStarbaseEconomy,
  createEmptyStarbaseSlots,
} from "../../src/data/Starbase";
import type { StarbaseLevel } from "../../src/data/Starbase";
import { calculateShipDesignStats, createDefaultShipDesign } from "../../src/data/ShipDesigns";
import { createInitialFactionEconomyState, createPlanetBuildingState } from "../../src/data/Economy";
import { normalizeFactionTechState } from "../../src/data/Technology";
import { createInitialGovernmentStates, normalizeGovernmentStatesForFactions } from "../../src/data/Government";
import { createDefaultSpeciesRightsState } from "../../src/data/Species";
import { createInitialDiplomacyState, normalizeDiplomacyState } from "../../src/data/Diplomacy";
import { createInitialMarketState, normalizeMarketState } from "../../src/data/Market";
import { createInitialLeaders, getLeaderArchetypesByFaction, normalizeLeadersForFactions } from "../../src/data/Leaders";
import { ARMY_TOTAL_CREW_DEMAND, normalizeArmyUnit, normalizeGroundBattle } from "../../src/data/Armies";
import {
  GAME_START_YEAR,
  gameYearToMonthIndex,
  gameYearToHourIndex,
  gameYearToWeekIndex,
} from "../../src/game/GameTime";
import type { ServerShip, ServerStarbase } from "../../src/game/GameProtocol";
import { VERSION_MANIFEST } from "../versionManifest";
import {
  DEFAULT_TICK_SIZE_DAYS,
  DEFAULT_TICK_SPEED_SECONDS,
} from "./constants";
import { computeSpeedMultiplier, normalizeClock } from "./clock";
import { GameStateLoadError, migrateGameStateEnvelope } from "./state-migrations";
import { getLeaderDayIndex } from "./state-queries";
import { resolveShipDesign } from "./ship-designs";
import { createFleet, createShipFromDesign } from "./fleet-factory";
import {
  normalizeSpeciesForFactions,
  normalizeSpeciesRightsForFactions,
  assignFoundingSpeciesToOwnedPops,
  normalizeFactionTechnologies,
  normalizeFactionEconomies,
  normalizeShipDesignsForFactions,
  normalizeStarbase,
  normalizeShip,
  normalizeFleet,
  createLegacyFleetFromShip,
  syncFleetMembership,
  syncSystemOwnershipFromStarbases,
} from "./state-normalization";
import { ensureInitialMarketPriceSnapshots, recalculatePlanetEconomies, refreshFactionEconomyDeltas } from "./economy-market";
import { refreshDiscovery } from "./visibility";
import type { GameFleet, GameShip, GameState, RuntimeContext } from "./types";

const SF_VERSION_ID = VERSION_MANIFEST.versionId;

// === EXTRACTED BODY BELOW (ctx threaded as first parameter) ===
export function createInitialState(ctx: RuntimeContext): GameState {
  const cfg = { ...GALAXY_MAP, seed: ctx.game.seed, ...(ctx.services?.initialWorld ? { starCount: ctx.services.initialWorld.starCount } : {}) };
  const stars = generateStarMap(
    cfg.width,
    cfg.height,
    cfg.starCount,
    cfg.seed,
    cfg.minStarSpacing,
    cfg.shape,
  );
  const baseLanes = buildHyperlanePairs(stars, cfg.width, cfg.height, cfg.shape, cfg.seed);
  const factions = buildFactions(stars, cfg, ctx.services?.initialWorld?.factionCount, baseLanes);
  const species = normalizeSpeciesForFactions(factions, []);
  ensureHabitedHomePlanets(stars, factions.map((faction) => faction.homeStarId));
  const homeStarIds = factions.map((faction) => faction.homeStarId);
  const nebulae = generateNebulae(stars, cfg.seed, { avoidStarIds: homeStarIds });
  stampNebulaIds(stars, nebulae);
  // Generate lanes, then weld each nebula's members into one connected region so
  // fleets can traverse the whole cloud (matched on the client in GalaxyScene).
  const hyperlanes = connectNebulaeWithHyperlanes(
    baseLanes,
    nebulae,
    stars,
  );
  const adjacency = buildHyperlaneAdjacency(hyperlanes, stars.length);
  const planetStates = buildPlanetStatesFromStars(stars, homeStarIds);
  const starOwnership = buildHomeSystemOwnership(stars, factions);
  for (const faction of factions) {
    const homePlanet = planetStates.find((planetState) => (
      planetState.starId === faction.homeStarId && planetState.isHabited
    ));
    if (homePlanet) {
      homePlanet.ownerId = faction.id;
      // New spacefaring empires need recurring research from their first day.
      // Apply only at world creation; restored player layouts remain authoritative.
      homePlanet.buildings.city[3] = createPlanetBuildingState("researchLabs");
    }
  }
  applyPlanetStatesToStars(stars, planetStates);
  const starbaseCombat = STARBASE_LEVEL_DEFINITIONS.starbase.combat;
  const starbases = factions.map<ServerStarbase>((faction) => ({
    id: `starbase-${faction.id}`,
    ownerId: faction.id,
    starId: faction.homeStarId,
    systemPosition: getSystemStarbasePosition(),
    status: "online",
    buildProgress: 1,
    shield: starbaseCombat.maxShield,
    maxShield: starbaseCombat.maxShield,
    armor: starbaseCombat.maxArmor,
    maxArmor: starbaseCombat.maxArmor,
    hull: starbaseCombat.maxHull,
    maxHull: starbaseCombat.maxHull,
    lastShieldDamageAtYear: null,
    level: "starbase",
    economy: calculateStarbaseEconomy("starbase", createEmptyStarbaseSlots()),
    buildingSlots: createEmptyStarbaseSlots(),
    constructionQueue: [],
    shipQueue: [],
  }));
  const shipDesigns = factions.flatMap((faction) => (
    PLAYER_DESIGNABLE_SHIP_KINDS.map((shipKind) => createDefaultShipDesign(faction.id, shipKind, GAME_START_YEAR))
  ));
  const ships: GameShip[] = [];
  const fleets = factions.flatMap<GameFleet>((faction) => {
    const combatFleetId = `fleet-${faction.id}-1`;
    const corvetteDesign = resolveShipDesign(shipDesigns, faction.id, "corvette");
    const corvette = createShipFromDesign(ctx, faction.id, combatFleetId, corvetteDesign, `ship-${faction.id}-1`);
    ships.push(corvette);
    const combatFleet = createFleet(ctx, faction.id, faction.homeStarId, [corvette.id], combatFleetId);
    combatFleet.phaseStartedAtYear = GAME_START_YEAR;
    combatFleet.speed = corvette.speed;

    const constructionFleetId = `fleet-${faction.id}-construction-1`;
    const constructionDesign = resolveShipDesign(shipDesigns, faction.id, "constructionShip");
    const constructionShip = createShipFromDesign(ctx, 
      faction.id,
      constructionFleetId,
      constructionDesign,
      `ship-${faction.id}-construction-1`,
    );
    ships.push(constructionShip);
    const constructionFleet = createFleet(ctx, faction.id, faction.homeStarId, [constructionShip.id], constructionFleetId);
    constructionFleet.phaseStartedAtYear = GAME_START_YEAR;
    constructionFleet.speed = constructionShip.speed;
    constructionFleet.combatSettings.engagementRule = "avoid";

    return [combatFleet, constructionFleet];
  });

  const now = ctx.services?.now?.() ?? 0;
  const startMonth = gameYearToMonthIndex(GAME_START_YEAR);
  const startHour = gameYearToHourIndex(GAME_START_YEAR);
  const startPopulationWeek = gameYearToWeekIndex(GAME_START_YEAR);
  const startLeaderDay = getLeaderDayIndex(GAME_START_YEAR);
  const created: GameState = {
    schemaVersion: 30,
    determinism: ctx.state?.determinism ?? createDeterministicState(ctx.services?.simulationSeed ?? ctx.game.seed),
    stars,
    nebulae,
    planetStates,
    factionEconomies: factions.map((faction) => createInitialFactionEconomyState(faction.id, startMonth)),
    factionTechnologies: factions.map((faction) => normalizeFactionTechState(faction.id, undefined)),
    governments: createInitialGovernmentStates(factions.map((faction) => faction.id)),
    species,
    speciesRights: factions.map((faction) => createDefaultSpeciesRightsState(faction.id, species.map((entry) => entry.id))),
    diplomacy: createInitialDiplomacyState(factions.map((faction) => faction.id)),
    // Only new galaxies opt in. Untagged legacy saves retain their old peace policy.
    aiSettings: { allowWarDeclarations: true },
    market: createInitialMarketState(factions.map((faction) => faction.id), startHour, GAME_START_YEAR),
    leaders: createInitialLeaders(
      factions.map((faction) => faction.id),
      startLeaderDay,
      GAME_START_YEAR,
      getLeaderArchetypesByFaction(factions, species),
    ),
    situations: [],
    events: [],
    factionModifiers: [],
    hyperlanes,
    adjacency,
    factions,
    starOwnership,
    starbases,
    shipDesigns,
    armies: [],
    groundBattles: [],
    ships,
    fleets,
    recentCombatContacts: [],
    combatProjectiles: [],
    combatReports: [],
    intelligenceByFaction: {},
    startingIntelligenceSeeded: false,
    clock: {
      year: GAME_START_YEAR,
      tickSizeDays: DEFAULT_TICK_SIZE_DAYS,
      tickSpeedSeconds: DEFAULT_TICK_SPEED_SECONDS,
      paused: false,
      speedMultiplier: computeSpeedMultiplier(DEFAULT_TICK_SIZE_DAYS, DEFAULT_TICK_SPEED_SECONDS, false),
      syncedAtMs: now,
      lastUpdatedAt: now,
      lastProcessedPopulationWeek: startPopulationWeek,
      lastProcessedPopulationMonth: startMonth,
      lastProcessedLeaderDay: startLeaderDay,
    },
  };
  syncSystemOwnershipFromStarbases(created);
  assignFoundingSpeciesToOwnedPops(created);
  created.speciesRights = normalizeSpeciesRightsForFactions(created);
  recalculatePlanetEconomies(created);
  refreshFactionEconomyDeltas(created);
  ensureInitialMarketPriceSnapshots(created);

  refreshDiscovery(created);
  return created;
}

export async function loadState(ctx: RuntimeContext): Promise<GameState> {
  let raw: string;
  try {
    raw = await readFile(ctx.statePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return createInitialState(ctx);
    }
    throw new GameStateLoadError(
      ctx.game.id,
      ctx.statePath,
      `Could not read save for game ${ctx.game.id}. The existing file was preserved.`,
      { cause: error },
    );
  }

  let decoded: unknown;
  try { decoded = JSON.parse(raw); }
  catch (error) { throw new GameStateLoadError(ctx.game.id, ctx.statePath, "Save could not be validated. The existing file was preserved.", { cause: error }); }
  return restoreState(ctx, decoded);
}

/** The same schema/migration/normalization path for disk saves and laboratory checkpoints. */
export function restoreState(ctx: RuntimeContext, decoded: unknown): GameState {
  try {
    const { state: parsed, originalSchema: onDiskSchema } = migrateGameStateEnvelope(decoded);
    const missingDeterminism = parsed.determinism === undefined;
    const legacyIds = missingDeterminism ? recoverRuntimeIdCounter(parsed) : 0;
    parsed.determinism = normalizeDeterministicState(parsed.determinism, ctx.services?.simulationSeed);
    parsed.determinism.idCounter = Math.max(parsed.determinism.idCounter, legacyIds);
    if (missingDeterminism) ctx.hasDirtyState = true;
    ctx.state = parsed;
    parsed.caretakerEpisodes = parsed.caretakerEpisodes && typeof parsed.caretakerEpisodes === "object" && !Array.isArray(parsed.caretakerEpisodes)
      ? parsed.caretakerEpisodes : {};
    if (parsed.passiveEpisodes !== undefined) parsed.passiveEpisodes = parsed.passiveEpisodes && typeof parsed.passiveEpisodes === "object" && !Array.isArray(parsed.passiveEpisodes)
      ? parsed.passiveEpisodes : {};
    if (parsed.activeEpisodes !== undefined) parsed.activeEpisodes = parsed.activeEpisodes && typeof parsed.activeEpisodes === "object" && !Array.isArray(parsed.activeEpisodes)
      ? parsed.activeEpisodes : {};
    for (const episode of Object.values(parsed.activeEpisodes ?? {})) {
      if (episode && typeof episode === "object" && !Number.isFinite(episode.nextArmyYear)) episode.nextArmyYear = Number.isFinite(parsed.clock?.year) ? parsed.clock.year : GAME_START_YEAR;
    }
    if (parsed.aiSettings !== undefined) parsed.aiSettings = { allowWarDeclarations: parsed.aiSettings?.allowWarDeclarations === true };
    parsed.armies = Array.isArray(parsed.armies)
      ? parsed.armies.map(normalizeArmyUnit).filter((army): army is NonNullable<typeof army> => army !== null)
      : [];
    parsed.groundBattles = Array.isArray(parsed.groundBattles)
      ? parsed.groundBattles.map(normalizeGroundBattle).filter((battle): battle is NonNullable<typeof battle> => battle !== null)
      : [];
    delete (parsed as GameState & { battles?: unknown }).battles;
    // Backfill nebulas for pre-nebula saves: regenerate deterministically from the
    // game seed and re-stamp each star's nebulaId, then let refreshDiscovery (run by
    // the caller) recompute visibility with nebula blocking applied.
    if (!Array.isArray(parsed.nebulae)) {
      parsed.nebulae = generateNebulae(parsed.stars, ctx.game.seed, {
        avoidStarIds: parsed.factions.map((faction) => faction.homeStarId),
      });
    }
    stampNebulaIds(parsed.stars, parsed.nebulae);
    // Weld nebula members together by hyperlane (matches createInitialState and the
    // client). Mutates the persisted lane set for existing saves, so flag dirty and
    // always rebuild adjacency from the resulting lanes.
    const connectedHyperlanes = connectNebulaeWithHyperlanes(parsed.hyperlanes, parsed.nebulae, parsed.stars);
    if (connectedHyperlanes.length !== parsed.hyperlanes.length) {
      parsed.hyperlanes = connectedHyperlanes;
      ctx.hasDirtyState = true;
    }
    parsed.adjacency = buildHyperlaneAdjacency(parsed.hyperlanes, parsed.stars.length);
    parsed.intelligenceByFaction = parsed.intelligenceByFaction ?? {};
    parsed.startingIntelligenceSeeded = parsed.startingIntelligenceSeeded === true;
    parsed.situations = Array.isArray(parsed.situations) ? parsed.situations : [];
    parsed.events = Array.isArray(parsed.events) ? parsed.events : [];
    parsed.factionModifiers = Array.isArray(parsed.factionModifiers) ? parsed.factionModifiers : [];
    parsed.recentCombatContacts = Array.isArray(parsed.recentCombatContacts) ? parsed.recentCombatContacts : [];
    parsed.combatProjectiles = Array.isArray(parsed.combatProjectiles) ? parsed.combatProjectiles : [];
    parsed.combatReports = Array.isArray(parsed.combatReports)
      ? parsed.combatReports.map((report) => ({
        ...report,
        retreatedFleetIds: Array.isArray(report.retreatedFleetIds) ? report.retreatedFleetIds : [],
        repairSpending: report.repairSpending && typeof report.repairSpending === "object" ? report.repairSpending : {},
      }))
      : [];
    parsed.shipDesigns = normalizeShipDesignsForFactions(parsed.factions, parsed.shipDesigns, parsed.clock?.year ?? GAME_START_YEAR);
    parsed.clock = normalizeClock(parsed.clock, ctx.services?.now?.() ?? 0);
    const factionsBeforeSpecies = JSON.stringify(parsed.factions ?? []);
    const rawSpecies = (parsed as GameState & { species?: unknown }).species;
    parsed.species = normalizeSpeciesForFactions(parsed.factions, rawSpecies);
    const speciesChanged = JSON.stringify(rawSpecies ?? []) !== JSON.stringify(parsed.species)
      || factionsBeforeSpecies !== JSON.stringify(parsed.factions ?? []);
    const normalizedMarket = normalizeMarketState(
      parsed.market,
      parsed.factions.map((faction) => faction.id),
      gameYearToHourIndex(parsed.clock.year),
      parsed.clock.year,
    );
    parsed.market = normalizedMarket.state;
    if (normalizedMarket.changed) ctx.hasDirtyState = true;
    const homeStarIds = new Set(parsed.factions.map((faction) => faction.homeStarId));
    let homeStarbaseChanged = false;
    parsed.starbases = (parsed.starbases ?? []).map((starbase) => {
      const normalized = normalizeStarbase(starbase);
      if (homeStarIds.has(normalized.starId) && normalized.level === "outpost") {
        homeStarbaseChanged = true;
        return {
          ...normalized,
          level: "starbase" as StarbaseLevel,
          economy: calculateStarbaseEconomy("starbase", normalized.buildingSlots),
        };
      }
      return normalized;
    });
    const rawShips = Array.isArray(parsed.ships) ? parsed.ships : [];
    const rawFleets = Array.isArray(parsed.fleets) ? parsed.fleets : [];
    if (rawFleets.length === 0 && rawShips.length > 0) {
      parsed.fleets = rawShips.map((ship) => createLegacyFleetFromShip(ctx, ship as Parameters<typeof createLegacyFleetFromShip>[1]));
      parsed.ships = rawShips.map((ship) => {
        const legacyFleetId = (ship as Partial<ServerShip>).fleetId || ship.id.replace(/^ship/, "fleet");
        return normalizeShip(ship, legacyFleetId, parsed.shipDesigns);
      });
      ctx.hasDirtyState = true;
    } else {
      parsed.fleets = rawFleets.map((fleet) => normalizeFleet(ctx, fleet));
      const fallbackFleetId = parsed.fleets[0]?.id ?? "fleet-0";
      parsed.ships = rawShips.map((ship) => normalizeShip(ship, ship.fleetId || fallbackFleetId, parsed.shipDesigns));
    }
    if (syncFleetMembership(ctx, parsed)) {
      ctx.hasDirtyState = true;
    }
    const rawFleetById = new Map(rawFleets.map((fleet) => [fleet.id, fleet]));
    for (const fleet of parsed.fleets) {
      if (rawFleetById.get(fleet.id)?.combatSettings?.engagementRule) continue;
      const members = fleet.shipIds.map((id) => parsed.ships.find((ship) => ship.id === id)).filter((ship): ship is NonNullable<typeof ship> => !!ship);
      if (members.length > 0 && members.every((ship) => ["scienceShip", "constructionShip", "colonizationShip", "armyShip"].includes(ship.shipKind))) {
        fleet.combatSettings.engagementRule = "avoid";
      }
    }
    const ownershipChanged = syncSystemOwnershipFromStarbases(parsed);
    const metadataChanged = normalizeCelestialObjectDetails(parsed.stars);
    const habitationChanged = ensureHabitedHomePlanets(
      parsed.stars,
      parsed.factions.map((faction) => faction.homeStarId),
    );
    const normalizedPlanetStates = normalizePlanetStates(
      parsed.stars,
      parsed.planetStates ?? [],
      parsed.factions.map((faction) => faction.homeStarId),
    );
    parsed.planetStates = normalizedPlanetStates.planetStates;
    const normalizeQueuedCrew = (
      ownerId: number,
      queue: import("../../src/data/Starbase").StarbaseShipQueueItem[],
    ): import("../../src/data/Starbase").StarbaseShipQueueItem[] => queue.map((item) => {
      const design = resolveShipDesign(parsed.shipDesigns, ownerId, item.shipKind, item.targetDesignId ?? item.designId, parsed.clock.year);
      const crewDemand = item.kind === "armyBuild"
        ? ARMY_TOTAL_CREW_DEMAND
        : Math.max(0, Math.floor(calculateShipDesignStats(design).crewDemand));
      const currentShip = item.kind === "upgrade" && item.shipId
        ? parsed.ships.find((ship) => ship.id === item.shipId)
        : null;
      const reservedCrew = item.kind === "upgrade"
        ? Math.max(0, crewDemand - Math.max(0, currentShip?.crewCapacity ?? 0))
        : crewDemand;
      return { ...item, crewDemand, reservedCrew };
    });
    parsed.starbases = parsed.starbases.map((starbase) => ({
      ...starbase,
      shipQueue: normalizeQueuedCrew(starbase.ownerId, starbase.shipQueue),
    }));
    parsed.planetStates = parsed.planetStates.map((planet) => ({
      ...planet,
      defense: {
        ...planet.defense,
        shipQueue: planet.ownerId === null
          ? []
          : normalizeQueuedCrew(planet.ownerId, planet.defense.shipQueue),
      },
    }));
    if (onDiskSchema < 26) {
      const currentMonth = gameYearToMonthIndex(parsed.clock.year);
      parsed.clock.lastProcessedPopulationMonth = currentMonth;
      parsed.planetStates = parsed.planetStates.map((planet) => ({
        ...planet,
        populationMigration: { monthIndex: currentMonth, inbound: 0, outbound: 0, intakeCapacity: 0 },
      }));
    }
    const normalizedGovernments = normalizeGovernmentStatesForFactions(
      parsed.factions.map((faction) => faction.id),
      parsed.governments,
    );
    const governmentsChanged = JSON.stringify(parsed.governments ?? []) !== JSON.stringify(normalizedGovernments);
    parsed.governments = normalizedGovernments;
    const rawSpeciesRights = (parsed as GameState & { speciesRights?: unknown }).speciesRights;
    parsed.speciesRights = normalizeSpeciesRightsForFactions(parsed, rawSpeciesRights);
    const speciesRightsChanged = JSON.stringify(rawSpeciesRights ?? []) !== JSON.stringify(parsed.speciesRights);
    const speciesPopulationChanged = assignFoundingSpeciesToOwnedPops(parsed);
    recalculatePlanetEconomies(parsed);
    const normalizedFactionEconomies = normalizeFactionEconomies(parsed);
    const factionEconomiesChanged = JSON.stringify(parsed.factionEconomies ?? []) !== JSON.stringify(normalizedFactionEconomies);
    parsed.factionEconomies = normalizedFactionEconomies;
    const normalizedFactionTechnologies = normalizeFactionTechnologies(parsed);
    const factionTechnologiesChanged = JSON.stringify(parsed.factionTechnologies ?? []) !== JSON.stringify(normalizedFactionTechnologies);
    parsed.factionTechnologies = normalizedFactionTechnologies;
    const normalizedDiplomacy = normalizeDiplomacyState(
      parsed.diplomacy,
      parsed.factions.map((faction) => faction.id),
    );
    parsed.diplomacy = normalizedDiplomacy.state;
    const normalizedLeaders = normalizeLeadersForFactions(
      parsed.factions.map((faction) => faction.id),
      parsed.leaders,
      getLeaderDayIndex(parsed.clock.year),
      parsed.clock.year,
      getLeaderArchetypesByFaction(parsed.factions, parsed.species),
    );
    const leadersChanged = JSON.stringify(parsed.leaders ?? []) !== JSON.stringify(normalizedLeaders);
    parsed.leaders = normalizedLeaders;
    recalculatePlanetEconomies(parsed);
    refreshFactionEconomyDeltas(parsed);
    if (ensureInitialMarketPriceSnapshots(parsed)) ctx.hasDirtyState = true;
    const planetStateApplied = applyPlanetStatesToStars(parsed.stars, parsed.planetStates);
    if (metadataChanged || habitationChanged || normalizedPlanetStates.changed || planetStateApplied || factionEconomiesChanged || factionTechnologiesChanged || governmentsChanged || speciesChanged || speciesRightsChanged || speciesPopulationChanged || normalizedDiplomacy.changed || leadersChanged || homeStarbaseChanged || ownershipChanged) {
      ctx.hasDirtyState = true;
    }
    refreshIntelligence(parsed, true);
    return parsed;
  } catch (error) {
    throw new GameStateLoadError(
      ctx.game.id,
      ctx.statePath,
      `Save for game ${ctx.game.id} could not be validated or migrated by version ${SF_VERSION_ID}. `
      + "The existing file was preserved.",
      { cause: error },
    );
  }
}
