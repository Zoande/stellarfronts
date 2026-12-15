import { getLegalSpeciesRightsOptions } from "../../src/data/Species";
import type { GameSnapshot, FleetManagerDetailPayload, PlanetManagerDetailPayload, MarketDetailPayload, SocietyDetailPayload, DiplomacyDetailPayload } from "../../src/game/GameProtocol";
import type { RuntimeContext } from "./types";
import { createSnapshot, createVisibleClock, createVisibleFactionEconomies, createVisibleGroundForces, createHabitedPlanetSystemIds, toOwnershipEntries } from "./snapshot";
import { visibleSpeciesAndRights, createDetailPayload, createDiplomacyDetailPayload, createPlanetManagerEntries, getVisibleFullFleets, getVisibleFullShips, getVisibleFullStarbases } from "./detail-payloads";
import { getFleetLeaderEffects, getGovernmentFleetEffects, getSpeciesLawSelections } from "./state-queries";
import { MARKET_FEE_RATE, MARKET_RESOURCE_KINDS } from "../../src/data/Market";
import type { IntelEntityKind, IntelEntityView } from "../../src/data/Intelligence";
import { marketQuoteBatch } from "./economy-market";
import { getVisibleTechnologyViews } from "./research";
import { getAllIntelEntityViews, getKnownLanePairs, getKnownStarIds, getKnownSystemOwner, withIntelViewAssembly } from "./intelligence";

export interface AiObservation {
  readonly factionId: number;
  readonly snapshot: GameSnapshot;
  readonly planets: PlanetManagerDetailPayload;
  readonly fleets: FleetManagerDetailPayload;
  readonly market: MarketDetailPayload;
  readonly society: SocietyDetailPayload;
  readonly diplomacy: DiplomacyDetailPayload;
  /** Owner accounting, derived from the country's government and fleet leaders. */
  readonly fleetUpkeepMultipliers: Readonly<Record<string, number>>;
  readonly newShipUpkeepMultiplier: number;
}

export function freezeObservation<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeObservation(child);
    Object.freeze(value);
  }
  return value;
}

/** Uses exactly the faction views and detail access available to a human client. */
export function createAiObservation(ctx: RuntimeContext, factionId: number, options: { disableViewCache?: boolean; fullMetadata?: boolean } = {}): AiObservation {
  return freezeObservation(options.disableViewCache ? structuredClone(buildAiObservation(ctx, factionId, options.fullMetadata ?? false))
    : withIntelViewAssembly(ctx.state, () => buildAiObservation(ctx, factionId, options.fullMetadata ?? false), !options.fullMetadata));
}

function buildAiObservation(ctx: RuntimeContext, factionId: number, fullMetadata: boolean): AiObservation {
  if (!ctx.state.factions.some((f) => f.id === factionId)) throw new Error("Country not found.");
  const perspective = { mode: "faction" as const, factionId };
  function detail<T>(scope: "planetManager" | "fleetManager" | "market" | "society" | "diplomacy"): T {
    const result = createDetailPayload(ctx, perspective, scope, null, { skipRevision: true });
    if ("error" in result) throw new Error(result.error);
    return result.payload as T;
  }
  const fleets = detail<FleetManagerDetailPayload>("fleetManager");
  const result: AiObservation = {
    factionId, snapshot: createSnapshot(ctx, perspective, fullMetadata ? undefined : PLANNER_KINDS), ...upkeep(ctx, factionId, fleets.fleets),
    planets: detail<PlanetManagerDetailPayload>("planetManager"), fleets,
    market: detail<MarketDetailPayload>("market"), society: detail<SocietyDetailPayload>("society"),
    diplomacy: detail<DiplomacyDetailPayload>("diplomacy"),
  };
  if (!fullMetadata) {
    // The materialized player views contain gameplay values. Keep only the
    // freshness metadata controllers use; omit expensive UI field tooltips.
    result.snapshot.intelligence.entities = result.snapshot.intelligence.entities.map(compactMetadata);
    delete result.snapshot.intelligence.sensorDebug;
  }
  return result;
}

/** A subset of the same faction-facing fields. Keep the controller boundary
 * explicit so new dependencies cannot silently fall back to world state. */
export interface PlannerObservation extends Pick<AiObservation, "factionId" | "diplomacy" | "fleetUpkeepMultipliers" | "newShipUpkeepMultiplier"> {
  readonly planets: Pick<PlanetManagerDetailPayload, "planets">;
  readonly fleets: Pick<FleetManagerDetailPayload, "fleets" | "ships" | "starbases" | "shipDesigns" | "combatReports">;
  readonly snapshot: Pick<GameSnapshot, "clock" | "factionEconomies" | "starOwnership" | "knownStarIds"
    | "hyperlanes" | "habitedPlanetSystemIds" | "technologies" | "armies" | "groundBattles" | "situations"
    | "leaders" | "governments">
    & { intelligence: Pick<GameSnapshot["intelligence"], "entities"> };
  readonly society: Pick<SocietyDetailPayload, "species" | "rights" | "legalOptions">;
  readonly market: {
    marketFee: number;
    resources: Array<Pick<MarketDetailPayload["resources"][number], "resourceId" | "buyPrice" | "sellPrice" | "ownedAmount" | "monthlyProduction" | "monthlyUpkeep" | "tradeBalance">>;
  };
}

const PLANNER_KINDS = new Set<IntelEntityKind>(["fleet", "ship", "starbase", "planet", "system"]);
function compactMetadata(entity: IntelEntityView): IntelEntityView {
  const keys = entity.kind === "planet" ? ["existence", "ownerId", "starId", "isHabited", "type", "features", "habitability", "buildings", "urbanSubDistricts"]
    : entity.kind === "starbase" ? ["existence", "ownerId", "hull"]
    : entity.kind === "ship" ? ["existence", "ownerId", "telemetry"]
    : ["existence", "ownerId", "currentStarId"];
  const fields: IntelEntityView["fields"] = {};
  for (const key of keys) if (entity.fields[key]) fields[key] = entity.fields[key];
  return { ...entity, fields };
}

function upkeep(ctx: RuntimeContext, factionId: number, fleets: FleetManagerDetailPayload["fleets"]) {
  const fleetUpkeepMultipliers: Record<string, number> = {};
  const newShipUpkeepMultiplier = getGovernmentFleetEffects(ctx.state, factionId).upkeepMultiplier;
  for (const fleet of fleets) {
    if (fleet.ownerId === factionId) fleetUpkeepMultipliers[fleet.id] = newShipUpkeepMultiplier * getFleetLeaderEffects(ctx.state, fleet.id).upkeepMultiplier;
  }
  return { fleetUpkeepMultipliers, newShipUpkeepMultiplier };
}

/** Avoid building UI histories, star geometry, tooltips and duplicate detail
 * panels on every decision. The forensic hook still gets the complete view. */
export function createPlannerObservation(ctx: RuntimeContext, factionId: number): PlannerObservation {
  const { state } = ctx;
  if (!state.factions.some((f) => f.id === factionId)) throw new Error("Country not found.");
  const perspective = { mode: "faction" as const, factionId };
  return freezeObservation(withIntelViewAssembly(ctx.state, () => {
    const fleets = getVisibleFullFleets(ctx, perspective);
    const quoteFor = marketQuoteBatch(state);
    return {
      factionId,
      ...upkeep(ctx, factionId, fleets),
      snapshot: {
        clock: createVisibleClock(ctx),
        factionEconomies: createVisibleFactionEconomies(ctx, perspective),
        leaders: state.leaders.filter((leader) => leader.factionId === factionId && leader.status !== "dead"),
        governments: state.governments.filter((government) => government.factionId === factionId),
        situations: state.situations.filter((s) => s.factionId === factionId),
        starOwnership: toOwnershipEntries(state.stars.map((star) => getKnownSystemOwner(state, factionId, star.id))),
        hyperlanes: getKnownLanePairs(state, factionId),
        knownStarIds: Array.from(getKnownStarIds(state, factionId)).sort((a, b) => a - b),
        habitedPlanetSystemIds: createHabitedPlanetSystemIds(ctx, perspective),
        technologies: getVisibleTechnologyViews(ctx, perspective),
        intelligence: { entities: getAllIntelEntityViews(state, factionId, PLANNER_KINDS).map(compactMetadata) },
        ...createVisibleGroundForces(ctx, perspective),
      },
      planets: { planets: createPlanetManagerEntries(ctx, perspective) },
      fleets: {
        fleets,
        ships: getVisibleFullShips(ctx, perspective, fleets),
        starbases: getVisibleFullStarbases(ctx, perspective),
        shipDesigns: state.shipDesigns.filter((design) => design.ownerId === factionId),
        combatReports: state.combatReports.filter((report) => report.ownerId === factionId),
      },
      society: {
        ...visibleSpeciesAndRights(ctx, factionId),
        legalOptions: getLegalSpeciesRightsOptions(getSpeciesLawSelections(state, factionId)),
      },
      market: {
        marketFee: MARKET_FEE_RATE,
        resources: MARKET_RESOURCE_KINDS.map((resourceId) => {
          const { buyPrice, sellPrice, ownedAmount, pricing } = quoteFor(resourceId, factionId);
          const { monthlyProduction, monthlyUpkeep, tradeBalance } = pricing;
          return { resourceId, buyPrice, sellPrice, ownedAmount, monthlyProduction, monthlyUpkeep, tradeBalance };
        }),
      },
      diplomacy: createDiplomacyDetailPayload(ctx, perspective),
    };
  }, true));
}
