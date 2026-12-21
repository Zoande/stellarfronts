import {
  SENSOR_SUITE_DEFINITIONS,
  createEmptyFactionIntelligenceState,
  intelEntityKey,
  intelLaneKey,
} from "../../src/data/Intelligence";
import type {
  FactionIntelligenceState,
  IntelBundleId,
  IntelEntityKind,
  IntelEntityView,
  GalaxyIntelligenceView,
  IntelFieldId,
  IntelObservation,
  IntelValue,
  SensorSuiteId,
} from "../../src/data/Intelligence";
import {
  BUILDING_DEFINITIONS,
  PLANET_DEFENSE_BUILDING_DEFINITIONS,
  getActivePlanetDefenseBuildings,
} from "../../src/data/Economy";
import {
  TRADE_PRIVILEGE_ARTICLE_ID,
  getActiveTreatyPartnersForArticle,
} from "../../src/data/Diplomacy";
import { SHIP_MODULE_DEFINITIONS } from "../../src/data/ShipDesigns";
import { STARBASE_BUILDING_DEFINITIONS } from "../../src/data/Starbase";
import type { GalaxyPerspective } from "../../src/data/Factions";
import type { GameState } from "./types";
import { resolveShipDesign } from "./ship-designs";
import { getFleetSystemPosition, getPlanetSystemPositionAt } from "./system-positions";
import { RANGE_BAND_SYSTEM_DISTANCE } from "./combat";
import { getPlanetSystemOrbitRadius, getSystemOrbitLayout } from "../../src/data/SystemCoordinates";

interface TruthField {
  structured?: boolean;
  value: unknown;
  bundle: IntelBundleId;
}

interface TruthEntity {
  /** Root names before any sensor expands structured values. */
  rootIds?: string[];
  structuredRoots?: Array<[string, TruthField]>;
  fieldIndex?: Map<IntelBundleId, string[]>;
  id: string;
  kind: IntelEntityKind;
  starId: number | null;
  fields: Record<IntelFieldId, TruthField>;
}

interface SensorSource {
  id: string;
  factionId: number;
  starId: number;
  suites: SensorSuiteId[];
}

interface SourceSetCache {
  singletons: Map<string, Set<string>>;
  extensions: WeakMap<Set<string>, Map<string, Set<string>>>;
}
interface Disclosure {
  bundles: ReadonlySet<IntelBundleId>;
  sourceId: string;
  explicitFields: readonly IntelFieldId[];
}
interface FactionEvaluation {
  permissions?: SensorPermissions;
  rootsOnly?: boolean;
  disclosures?: Map<string, Disclosure[]>;
  reused?: Set<string>;
  sourceSetCache?: SourceSetCache;
  factionId: number;
  truth: Map<string, TruthEntity>;
  fieldSources: Map<string, Map<IntelFieldId, Set<string>>>;
  coveredStars: Set<number>;
  knownLanes: Set<string>;
  currentLanes: Set<string>;
  sourceBands: Array<{ sourceId: string; suiteId: SensorSuiteId; starId: number; distance: number }>;
  nebulaBlocks: Array<{ sourceId: string; fromStarId: number; toStarId: number }>;
}

const evaluationCache = new WeakMap<GameState, Map<number, FactionEvaluation>>();
// Only the loader can supply an old ledger with private war maps. New
// observations strip those maps in buildTruth. Check each loaded fields
// object before using it, including after a store replacement.
const screenedLedgers = new WeakSet<object>();
// An unchanged grant map keeps the same detached observations. Touching a
// dense list avoids thousands of string lookups on every 100 ms tick.
const timestampTargets = new WeakMap<Map<IntelFieldId, Set<string>>, {
  fields: Record<IntelFieldId, IntelObservation>;
  rows: IntelObservation[];
}>();
// A synchronous, read-only payload assembly asks for the same large entity
// many times. Reuse detached views only within that assembly, never across a
// command, refresh, faction observation, or simulation update.
const viewAssemblyCaches = new WeakMap<GameState, { views: Map<string, IntelEntityView | null>; lazyFields: boolean }>();
export function withIntelViewAssembly<T>(state: GameState, build: () => T, lazyFields = false): T {
  const previous = viewAssemblyCaches.get(state);
  viewAssemblyCaches.set(state, { views: new Map(), lazyFields });
  // Borrow values while synchronous readers assemble the graph, then detach
  // the complete result once. Nothing borrowed may escape this scope.
  try { return structuredClone(build()); }
  finally {
    if (previous) viewAssemblyCaches.set(state, previous);
    else viewAssemblyCaches.delete(state);
  }
}

const TRADE_BUNDLES = new Set<IntelBundleId>([
  "planetIdentity",
  "planetEnvironment",
  "planetDemographics",
  "planetCivilian",
]);

const OWN_AUTHORITY_BUNDLES = new Set<IntelBundleId>([
  "factionIdentity",
  "factionGovernment",
  "factionTechnology",
  "factionEconomy",
  "factionLeadership",
  "factionDiplomacy",
]);

const PUBLIC_BUNDLES = new Set<IntelBundleId>(["factionIdentity"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneIntelValue<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== "object") return value;
  return structuredClone(value);
}

function addField(
  fields: Record<IntelFieldId, TruthField>,
  fieldId: IntelFieldId,
  value: unknown,
  bundle: IntelBundleId,
): void {
  if (value === undefined) return;
  // Truth is a short-lived, synchronous projection. Keep references here and
  // clone only when persisting an observation or materializing a wire view.
  // This preserves every independently addressable field without cloning each
  // structured root again for all of its nested paths.
  fields[fieldId] = { value, bundle };
}

/** Store collections at their stable root and as individually addressable leaves. */
function addStructuredFields(fields: Record<IntelFieldId, TruthField>, prefix: string, value: unknown, bundle: IntelBundleId): void {
  if (value !== undefined) fields[prefix] = { value, bundle, structured: true };
}

/** Expand only bundles actually observed, rather than every unknown planet's economy. */
function expandEntityFields(entity: TruthEntity, bundles?: ReadonlySet<IntelBundleId>, explicitFields: readonly string[] = []): void {
  entity.structuredRoots ??= Object.entries(entity.fields).filter(([, field]) => field.structured);
  for (const [prefix, field] of entity.structuredRoots) {
    if (!field.structured || (bundles && !bundles.has(field.bundle) && !explicitFields.some((id) => id === prefix || id.startsWith(`${prefix}.`)))) continue;
    field.structured = false;
    entity.fieldIndex = undefined;
    expandStructuredValue(entity.fields, prefix, field.value, field.bundle);
  }
}

function expandStructuredValue(
  fields: Record<IntelFieldId, TruthField>,
  prefix: string,
  value: unknown,
  bundle: IntelBundleId,
): void {
  addField(fields, prefix, value, bundle);
  if (Array.isArray(value)) {
    addField(fields, `${prefix}.length`, value.length, bundle);
    value.forEach((entry, index) => {
      const stableSegment = isRecord(entry) && typeof entry.id === "string"
        ? `id:${encodeURIComponent(entry.id)}`
        : isRecord(entry) && typeof entry.speciesId === "string" && typeof entry.job === "string"
          ? `group:${encodeURIComponent(entry.speciesId)}:${encodeURIComponent(entry.job)}:${encodeURIComponent(String(entry.livingStandard ?? ""))}`
          : String(index);
      expandStructuredValue(fields, `${prefix}.${stableSegment}`, entry, bundle);
    });
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    expandStructuredValue(fields, `${prefix}.${key}`, entry, bundle);
  }
}

function buildingKind(value: unknown): string | null {
  if (typeof value === "string") return value;
  return isRecord(value) && typeof value.kind === "string" ? value.kind : null;
}

function buildingEnabled(value: unknown): boolean {
  return !isRecord(value) || value.enabled !== false;
}

function buildTruth(state: GameState): Map<string, TruthEntity> {
  const truth = new Map<string, TruthEntity>();
  const planetStatesByLocation = new Map(
    state.planetStates.map((planetState) => [`${planetState.starId}:${planetState.planetIndex}`, planetState]),
  );
  const fleetsById = new Map(state.fleets.map((fleet) => [fleet.id, fleet]));
  const governors = new Map<string, GameState["leaders"][number]>();
  for (const leader of state.leaders) {
    if (leader.status !== "dead" && leader.assignment?.kind === "planet" && !governors.has(leader.assignment.targetId)) {
      governors.set(leader.assignment.targetId, leader);
    }
  }
  const armiesByPlanet = new Map<string, number>();
  for (const army of state.armies) {
    if (army.location.kind !== "planet" || army.hp <= 0 || army.manpower <= 0) continue;
    const id = army.location.planetId;
    armiesByPlanet.set(id, (armiesByPlanet.get(id) ?? 0) + 1);
  }
  const put = (entity: TruthEntity): void => {
    truth.set(intelEntityKey(entity.kind, entity.id), entity);
  };

  for (const star of state.stars) {
    const planets = star.system?.planets ?? [];
    const starFields: Record<string, TruthField> = {};
    addField(starFields, "existence", true, "stellar");
    addField(starFields, "name", star.name, "stellar");
    addField(starFields, "type", star.type, "stellar");
    addField(starFields, "x", star.x, "stellar");
    addField(starFields, "z", star.z, "stellar");
    addField(starFields, "luminosity", star.luminosity, "stellar");
    addField(starFields, "color", star.color, "stellar");
    addField(starFields, "galaxyPulseAmplitude", star.galaxyPulseAmplitude, "stellar");
    addField(starFields, "galaxyPulseFrequency", star.galaxyPulseFrequency, "stellar");
    addField(starFields, "nebulaId", star.nebulaId, "stellar");
    addStructuredFields(starFields, "objectDetails", star.objectDetails, "stellar");
    put({ id: String(star.id), kind: "star", starId: star.id, fields: starFields });

    const systemFields: Record<string, TruthField> = {};
    addField(systemFields, "starId", star.id, "stellar");
    addField(systemFields, "ownerId", state.starOwnership[star.id] ?? -1, "starbaseIdentity");
    addField(systemFields, "planetCount", planets.length, "planetPhysical");
    put({ id: String(star.id), kind: "system", starId: star.id, fields: systemFields });

    planets.forEach((planet, index) => {
      const planetState = planetStatesByLocation.get(`${star.id}:${index}`);
      const id = planetState?.id ?? `${star.id}:${index}`;
      const fields: Record<string, TruthField> = {};
      addField(fields, "existence", true, "planetPhysical");
      addField(fields, "starId", star.id, "planetPhysical");
      addField(fields, "planetIndex", index, "planetPhysical");
      addField(fields, "orbitRadius", planet.orbitRadius, "planetPhysical");
      addField(fields, "systemOrbitRadius", getPlanetSystemOrbitRadius(planet, index, getSystemOrbitLayout(star.type)), "planetPhysical");
      addField(fields, "diameter", planet.diameter, "planetPhysical");
      addField(fields, "type", planet.type, "planetPhysical");
      addField(fields, "textureVariation", planet.textureVariation, "planetPhysical");
      addField(fields, "orbitSpeed", planet.orbitSpeed, "planetPhysical");
      addField(fields, "orbitPhaseAtEpoch", planet.orbitPhaseAtEpoch, "planetPhysical");
      addField(fields, "orbitEpochMs", planet.orbitEpochMs, "planetPhysical");
      addField(fields, "objectDetails.size", planet.objectDetails?.size ?? planet.diameter, "planetPhysical");
      addField(fields, "objectDetails.typeName", planet.objectDetails?.typeName ?? planet.type, "planetPhysical");
      addField(fields, "objectDetails.description", planet.objectDetails?.description ?? "", "planetPhysical");
      addField(fields, "name", planet.name, "planetIdentity");
      addField(fields, "isHabited", planetState?.isHabited ?? planet.isHabited ?? false, "planetIdentity");
      addField(fields, "ownerId", planetState?.ownerId ?? null, "planetIdentity");
      addField(fields, "habitability", planetState?.habitability ?? planet.objectDetails?.habitability ?? null, "planetEnvironment");
      addStructuredFields(fields, "features", planetState?.features ?? [], "planetEnvironment");
      addStructuredFields(fields, "modifiers", planetState?.modifiers ?? [], "planetEnvironment");
      addStructuredFields(fields, "districtLimits", planet.objectDetails?.districtLimits ?? {}, "planetEnvironment");
      addField(fields, "population", planetState?.population ?? 0, "planetDemographics");
      addStructuredFields(fields, "speciesPopulations", planetState?.speciesPopulations ?? [], "planetDemographics");
      if (planetState) {
        addStructuredFields(fields, "economy", planetState.economy, "planetCivilian");
        addStructuredFields(fields, "builtDistricts", planetState.builtDistricts, "planetCivilian");
        addStructuredFields(fields, "buildings", planetState.buildings, "planetCivilian");
        addStructuredFields(fields, "urbanSubDistricts", planetState.urbanSubDistricts, "planetCivilian");
        addStructuredFields(fields, "constructionQueue", planetState.constructionQueue, "planetCivilian");
        addStructuredFields(fields, "defense", planetState.defense, "planetDefense");
        addStructuredFields(fields, "governor", governors.get(planetState.id) ?? null, "planetCivilian");
      }
      addField(fields, "defenses.armies", planetState
        ? armiesByPlanet.get(planetState.id) ?? 0
        : 0, "planetDefense");
      addField(
        fields,
        "defenses.soldiers",
        planetState?.economy.popGroups
          .filter((group) => group.job === "soldier")
          .reduce((total, group) => total + group.population, 0) ?? 0,
        "planetDefense",
      );
      put({ id, kind: "planet", starId: star.id, fields });
    });
  }

  for (const starbase of state.starbases) {
    const fields: Record<string, TruthField> = {};
    addField(fields, "existence", true, "starbaseIdentity");
    addField(fields, "ownerId", starbase.ownerId, "starbaseIdentity");
    addField(fields, "starId", starbase.starId, "starbaseIdentity");
    addField(fields, "level", starbase.level, "starbaseIdentity");
    addStructuredFields(fields, "systemPosition", starbase.systemPosition, "starbaseIdentity");
    addField(fields, "status", starbase.status, "starbaseOperations");
    addField(fields, "buildProgress", starbase.buildProgress, "starbaseOperations");
    addStructuredFields(fields, "economy", starbase.economy, "starbaseOperations");
    addStructuredFields(fields, "buildingSlots", starbase.buildingSlots, "starbaseOperations");
    addStructuredFields(fields, "constructionQueue", starbase.constructionQueue, "starbaseOperations");
    addStructuredFields(fields, "shipQueue", starbase.shipQueue, "starbaseOperations");
    for (const field of ["shield", "maxShield", "armor", "maxArmor", "hull", "maxHull", "weaponCooldowns"] as const) {
      addStructuredFields(fields, field, starbase[field], "starbaseDefense");
    }
    put({ id: starbase.id, kind: "starbase", starId: starbase.starId, fields });
  }

  for (const fleet of state.fleets) {
    const fields: Record<string, TruthField> = {};
    addField(fields, "existence", fleet.combatStatus !== "destroyed", "fleetContact");
    addField(fields, "ownerId", fleet.ownerId, "fleetContact");
    addField(fields, "currentStarId", fleet.currentStarId, "fleetContact");
    addStructuredFields(fields, "hyperlanePosition", fleet.hyperlanePosition, "fleetContact");
    addField(fields, "formation", fleet.formation, "fleetClassification");
    addField(fields, "shipCount", fleet.shipIds.length, "fleetClassification");
    addField(fields, "stationaryStarbaseId", fleet.stationaryStarbaseId ?? null, "fleetClassification");
    addField(fields, "stationaryPlanetId", fleet.stationaryPlanetId ?? null, "fleetClassification");
    addStructuredFields(fields, "shipIds", fleet.shipIds, "fleetTelemetry");
    addStructuredFields(fields, "telemetry", fleet, "fleetTelemetry");
    put({ id: fleet.id, kind: "fleet", starId: fleet.hyperlanePosition ? null : fleet.currentStarId, fields });
  }

  for (const ship of state.ships) {
    const fleet = fleetsById.get(ship.fleetId);
    const fields: Record<string, TruthField> = {};
    addField(fields, "existence", ship.hull > 0, "fleetContact");
    addField(fields, "ownerId", ship.ownerId, "fleetContact");
    addField(fields, "fleetId", ship.fleetId, "fleetClassification");
    addField(fields, "shipKind", ship.shipKind, "fleetClassification");
    addStructuredFields(fields, "telemetry", ship, "fleetTelemetry");
    put({ id: ship.id, kind: "ship", starId: fleet?.hyperlanePosition ? null : fleet?.currentStarId ?? null, fields });
  }

  for (const faction of state.factions) {
    const fields: Record<string, TruthField> = {};
    addField(fields, "name", faction.name, "factionIdentity");
    addField(fields, "color", faction.color, "factionIdentity");
    addStructuredFields(fields, "flagDesign", faction.flagDesign ?? null, "factionIdentity");
    addField(fields, "homeStarId", faction.homeStarId, "factionIdentity");
    addStructuredFields(fields, "government", state.governments.find((entry) => entry.factionId === faction.id) ?? null, "factionGovernment");
    addStructuredFields(fields, "technology", state.factionTechnologies.find((entry) => entry.factionId === faction.id) ?? null, "factionTechnology");
    addStructuredFields(fields, "economy", state.factionEconomies.find((entry) => entry.factionId === faction.id) ?? null, "factionEconomy");
    addStructuredFields(fields, "marketOrders", state.market.autoTrades.filter((entry) => entry.playerId === faction.id), "factionEconomy");
    addStructuredFields(fields, "situations", state.situations.filter((entry) => entry.factionId === faction.id), "factionEconomy");
    addStructuredFields(fields, "events", state.events.filter((entry) => entry.factionId === faction.id), "factionEconomy");
    addStructuredFields(fields, "leaders", state.leaders.filter((entry) => entry.factionId === faction.id), "factionLeadership");
    addStructuredFields(fields, "diplomacy", {
      borders: state.diplomacy.borders.filter((entry) => entry.ownerFactionId === faction.id || entry.targetFactionId === faction.id),
      // This is server bookkeeping, not a report of every country's territory.
      wars: state.diplomacy.wars.filter((entry) => entry.attackerFactionId === faction.id || entry.defenderFactionId === faction.id).map((war) => ({ ...war, preWarOwnership: [] })),
      treaties: state.diplomacy.treaties.filter((entry) => entry.factionIds.includes(faction.id)),
      proposals: state.diplomacy.proposals.filter((entry) => entry.fromFactionId === faction.id || entry.toFactionId === faction.id),
      chatMessages: state.diplomacy.chatMessages.filter((entry) => entry.fromFactionId === faction.id || entry.toFactionId === faction.id),
    }, "factionDiplomacy");
    put({ id: String(faction.id), kind: "faction", starId: null, fields });
  }
  return truth;
}

function getShipSuites(state: GameState, ship: GameState["ships"][number] | undefined): SensorSuiteId[] {
  if (!ship || ship.hull <= 0) return [];
  const design = resolveShipDesign(state.shipDesigns, ship.ownerId, ship.shipKind, ship.designId, state.clock.year);
  const suites = new Set<SensorSuiteId>();
  for (const moduleId of design.utilityModuleIds) {
    for (const suiteId of SHIP_MODULE_DEFINITIONS[moduleId]?.sensorSuiteIds ?? []) suites.add(suiteId);
  }
  return Array.from(suites);
}

function collectSensorSources(state: GameState, shipsById: Map<string, GameState["ships"][number]>): SensorSource[] {
  const sources: SensorSource[] = [];
  for (const planet of state.planetStates) {
    if (planet.ownerId === null) continue;
    for (const slot of planet.buildings.city) {
      const kind = buildingKind(slot);
      if (!kind || !buildingEnabled(slot)) continue;
      const suites = BUILDING_DEFINITIONS[kind as keyof typeof BUILDING_DEFINITIONS]?.sensorSuiteIds ?? [];
      if (suites.length > 0) sources.push({ id: `planet:${planet.id}:${kind}`, factionId: planet.ownerId, starId: planet.starId, suites });
    }
    for (const building of getActivePlanetDefenseBuildings(planet)) {
      const suiteId = PLANET_DEFENSE_BUILDING_DEFINITIONS[building.kind].sensorSuiteIds?.[building.level];
      if (suiteId) {
        sources.push({
          id: `planet:${planet.id}:${building.kind}:${building.slotIndex}`,
          factionId: planet.ownerId,
          starId: planet.starId,
          suites: [suiteId],
        });
      }
    }
  }
  for (const starbase of state.starbases) {
    if (starbase.status !== "online") continue;
    const suites = new Set<SensorSuiteId>(["starbaseSensors"]);
    for (const kind of starbase.buildingSlots) {
      if (!kind) continue;
      for (const suiteId of STARBASE_BUILDING_DEFINITIONS[kind].sensorSuiteIds ?? []) suites.add(suiteId);
    }
    if (suites.size > 0) sources.push({ id: `starbase:${starbase.id}`, factionId: starbase.ownerId, starId: starbase.starId, suites: Array.from(suites) });
  }
  for (const fleet of state.fleets) {
    if (fleet.combatStatus === "destroyed" || fleet.retreatState?.status === "mia") continue;
    // Fleets in a lane self-report but deliberately scan no system.
    if (fleet.hyperlanePosition) continue;
    const suites = new Set<SensorSuiteId>();
    for (const shipId of fleet.shipIds) for (const suite of getShipSuites(state, shipsById.get(shipId))) suites.add(suite);
    if (suites.size > 0) sources.push({ id: `fleet:${fleet.id}`, factionId: fleet.ownerId, starId: fleet.currentStarId, suites: Array.from(suites) });
  }
  return sources;
}

const MILITARY_SENSOR_TARGET_KINDS = new Set([
  "corvette",
  "destroyer",
  "cruiser",
  "battleship",
  "defensePlatform",
  "armyShip",
]);

// A refresh is synchronous and read-only with respect to the world. Build these
// indexes once per refresh. Never retain them across commands or ticks.
function spatialIndex(state: GameState, truth: Map<string, TruthEntity>) {
  const shipsById = new Map(state.ships.map((ship) => [ship.id, ship]));
  const militaryFleets = new Set(state.fleets.filter((fleet) => fleet.shipIds.some((id) => {
    const ship = shipsById.get(id);
    return ship && ship.hull > 0 && MILITARY_SENSOR_TARGET_KINDS.has(ship.shipKind);
  })).map((fleet) => fleet.id));
  const truthByStar = new Map<number, TruthEntity[]>();
  const owned = new Map<number, TruthEntity[]>();
  const factions: TruthEntity[] = [];
  for (const entity of truth.values()) {
    if (entity.starId !== null) {
      const entries = truthByStar.get(entity.starId) ?? [];
      entries.push(entity);
      truthByStar.set(entity.starId, entries);
    }
    if (entity.kind === "faction") factions.push(entity);
    if (entity.kind !== "planet" && entity.kind !== "starbase" && entity.kind !== "fleet" && entity.kind !== "ship") continue;
    const owner = entity.fields.ownerId?.value;
    if (typeof owner !== "number") continue;
    const entries = owned.get(owner) ?? [];
    entries.push(entity);
    owned.set(owner, entries);
  }
  const sensorSources = collectSensorSources(state, shipsById);
  const lanes = new Map(state.hyperlanes.map((pair) => [intelLaneKey(...pair), pair]));
  return { truthByStar, owned, factions, militaryFleets, shipsById, sensorSources, lanes };
}

function computeCoverage(
  state: GameState,
  source: SensorSource,
  suiteId: SensorSuiteId,
  evaluation: FactionEvaluation,
): Map<number, number> {
  const suite = SENSOR_SUITE_DEFINITIONS[suiteId];
  const covered = new Map<number, number>([[source.starId, 0]]);
  const sourceNebulaId = state.stars[source.starId]?.nebulaId;
  if (sourceNebulaId !== undefined) return covered;
  const queue = [source.starId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const distance = covered.get(current) ?? 0;
    if (distance >= suite.maxRange) continue;
    for (const neighbor of state.adjacency[current] ?? []) {
      if (covered.has(neighbor)) continue;
      if (state.stars[neighbor]?.nebulaId !== undefined) {
        evaluation.nebulaBlocks.push({ sourceId: source.id, fromStarId: current, toStarId: neighbor });
        continue;
      }
      covered.set(neighbor, distance + 1);
      queue.push(neighbor);
    }
  }
  return covered;
}

function grantField(evaluation: FactionEvaluation, entityKey: string, fieldId: string, sourceId: string): void {
  let entityFields = evaluation.fieldSources.get(entityKey);
  if (!entityFields) {
    entityFields = new Map();
    evaluation.fieldSources.set(entityKey, entityFields);
  }
  const sources = entityFields.get(fieldId);
  if (sources?.has(sourceId)) return;
  const cache = evaluation.sourceSetCache;
  if (!cache) {
    const updated = sources ?? new Set<string>(); updated.add(sourceId); entityFields.set(fieldId, updated);
    return;
  }
  // Source sets are immutable within an evaluation. A bundle's thousands of
  // fields can share the same set; extensions replace instead of mutating it.
  if (!sources) {
    let singleton = cache.singletons.get(sourceId);
    if (!singleton) { singleton = new Set([sourceId]); cache.singletons.set(sourceId, singleton); }
    entityFields.set(fieldId, singleton);
  } else {
    let extensions = cache.extensions.get(sources);
    if (!extensions) { extensions = new Map(); cache.extensions.set(sources, extensions); }
    let extended = extensions.get(sourceId);
    if (!extended) { extended = new Set([...sources, sourceId]); extensions.set(sourceId, extended); }
    entityFields.set(fieldId, extended);
  }
}

function expandGrant(
  evaluation: FactionEvaluation,
  entity: TruthEntity,
  bundles: ReadonlySet<IntelBundleId>,
  sourceId: string,
  explicitFields: readonly IntelFieldId[] = [],
): void {
  if (!evaluation.rootsOnly) expandEntityFields(entity, bundles, explicitFields);
  const key = intelEntityKey(entity.kind, entity.id);
  if (!entity.fieldIndex) {
    entity.fieldIndex = new Map();
    for (const [fieldId, field] of Object.entries(entity.fields)) {
      const fields = entity.fieldIndex.get(field.bundle) ?? [];
      fields.push(fieldId); entity.fieldIndex.set(field.bundle, fields);
    }
  }
  for (const bundle of bundles) {
    for (const fieldId of entity.fieldIndex.get(bundle) ?? []) grantField(evaluation, key, fieldId, sourceId);
  }
  for (const fieldId of explicitFields) {
    if (entity.fields[fieldId]) grantField(evaluation, key, fieldId, sourceId);
  }
}

// Compare against the detached, last-seen values. References to live planets,
// fleets and leader rosters are unsafe because the game mutates them in place.
// Preserve property order (including undefined-valued keys) for exact replay.
function sameObservedValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if ((i in a) !== (i in b) || !sameObservedValue(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a), other = Object.keys(b);
  if (keys.length !== other.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== other[i] || !sameObservedValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

// When only scalar values change (e.g. fleet coordinates), permissions,
// indexed paths and source lists stay the same. Keep a detached copy of
// each changed root and update its observed leaves together. A structural
// change or a new array entry requires a fresh disclosure.
function updateObservedValues(
  entity: TruthEntity, grants: Map<IntelFieldId, Set<string>>,
  observed: Record<IntelFieldId, IntelObservation>,
): boolean {
  let pending: Array<[IntelObservation, unknown]> | undefined;
  for (const id of entity.rootIds!) {
    if (!grants.has(id)) continue;
    const value = entity.fields[id].value;
    const previous = observed[id];
    if (!previous) return false;
    if (sameObservedValue(value, previous.value)) continue;
    pending ??= [];
    if (!queueScalarUpdates(id, previous.value, cloneIntelValue(value), observed, grants, pending)) return false;
  }
  if (pending) for (const [field, value] of pending) field.value = value;
  return true;
}

function queueScalarUpdates(
  path: string, before: unknown, after: unknown, observed: Record<IntelFieldId, IntelObservation>,
  grants: Map<IntelFieldId, Set<string>>, pending: Array<[IntelObservation, unknown]>,
): boolean {
  if (before === undefined || after === undefined || Array.isArray(before) || Array.isArray(after)) return false;
  if (isRecord(before) || isRecord(after)) {
    if (!isRecord(before) || !isRecord(after)) return false;
    const keys = Object.keys(before), next = Object.keys(after);
    if (keys.length !== next.length) return false;
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      if (id !== next[i]) return false;
      if (sameObservedValue(before[id], after[id])) continue;
      if (!queueScalarUpdates(path + "." + id, before[id], after[id], observed, grants, pending)) return false;
    }
  }
  if (grants.has(path)) pending.push([observed[path], after]);
  return true;
}

function grantEntityBundles(
  evaluation: FactionEvaluation,
  entity: TruthEntity,
  bundles: ReadonlySet<IntelBundleId>,
  sourceId: string,
  explicitFields: readonly IntelFieldId[] = [],
): void {
  if (!evaluation.disclosures) return expandGrant(evaluation, entity, bundles, sourceId, explicitFields);
  // Preserve the order of the first actual disclosure, even with overlapping
  // sensor bands. A bundle without fields on this kind grants nothing.
  const roots = entity.rootIds ??= Object.keys(entity.fields);
  if (!roots.some((id) => bundles.has(entity.fields[id].bundle))
    && !explicitFields.some((id) => entity.fields[id] || id.includes("."))) return;
  const key = intelEntityKey(entity.kind, entity.id);
  const grants = evaluation.disclosures.get(key) ?? [];
  grants.push({ bundles, sourceId, explicitFields });
  evaluation.disclosures.set(key, grants);
}

// These keys describe sensor definitions, never which stars or objects
// a country sees. Intern them so comparing identical bands on hundreds of
// targets is a pointer check. Explicit fields are still checked separately.
const bandSets = new Map<string, ReadonlySet<IntelBundleId>>();
function sensorBundles(ids: IntelBundleId[]): ReadonlySet<IntelBundleId> {
  const key = ids.join(",");
  let bundles = bandSets.get(key);
  if (!bundles) {
    bundles = new Set(ids);
    bandSets.set(key, bundles);
  }
  return bundles;
}
const contactBundles = new Set<IntelBundleId>([
  "planetPhysical", "planetIdentity", "starbaseIdentity",
  "fleetContact", "fleetClassification", "fleetTelemetry",
]);
const silhouetteBundles = new Set<IntelBundleId>();
const silhouetteFields = ["existence", "starId", "planetIndex", "orbitRadius", "diameter"];
const stellarBundles = new Set<IntelBundleId>(["stellar"]);
const localBundles = new Set<IntelBundleId>(["stellar", "planetPhysical", "starbaseIdentity"]);

const reusableGrants = new WeakMap<Disclosure[], boolean>();
function sameGrants(a: Disclosure[], b: Disclosure[]): boolean {
  if (a === b) {
    let reusable = reusableGrants.get(a);
    if (reusable === undefined) {
      reusable = a.every(grant => grant.explicitFields.every(id => !id.includes(".")));
      reusableGrants.set(a, reusable);
    }
    return reusable;
  }
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const grant = a[i], other = b[i];
    if (grant.sourceId !== other.sourceId || grant.bundles.size !== other.bundles.size
      || grant.explicitFields.length !== other.explicitFields.length) return false;
    if (grant.bundles !== other.bundles) {
      for (const id of grant.bundles) if (!other.bundles.has(id)) return false;
    }
    for (let j = 0; j < grant.explicitFields.length; j++) {
      const id = grant.explicitFields[j];
      if (id !== other.explicitFields[j] || id.includes(".")) return false;
    }
  }
  return true;
}

function resolveDisclosures(state: GameState, evaluation: FactionEvaluation): void {
  if (!evaluation.disclosures) return;
  const previous = evaluationCache.get(state)?.get(evaluation.factionId);
  const store = getStore(state, evaluation.factionId);
  for (const [key, grants] of evaluation.disclosures) {
    const entity = evaluation.truth.get(key)!;
    const previousGrants = previous?.disclosures?.get(key);
    const previousFields = previous?.fieldSources.get(key);
    const observed = store.entities[key]?.fields;
    // Recompute coverage every time. A full record has indexed leaves, so
    // changed values can also change the set of fields. In root-only labs
    // the field map is independent of the contents of those roots. Reuse
    // permissions there and refresh each value separately when recording.
    if (previousFields && previousGrants && observed && sameGrants(grants, previousGrants)
      && (grants === previousGrants || sameObservedValue(entity.rootIds, previous?.truth.get(key)?.rootIds))
      && (evaluation.rootsOnly || updateObservedValues(entity, previousFields, observed))) {
      evaluation.fieldSources.set(key, previousFields);
      evaluation.reused!.add(key);
      continue;
    }
    for (const grant of grants) expandGrant(evaluation, entity, grant.bundles, grant.sourceId, grant.explicitFields);
  }
}

function visitVisualContacts(state: GameState, factionId: number, truth: Map<string, TruthEntity>,
  { shipsById, truthByStar }: ReturnType<typeof spatialIndex>, visit: (entity: TruthEntity, sourceId: string) => void): void {
  // Direct visual contact needs no sensor module. Only the nearby object is
  // revealed; sharing a system alone grants no sight or planetary private data.
  for (const fleet of state.fleets) {
    if (fleet.ownerId !== factionId || fleet.hyperlanePosition || fleet.phase === "missingInAction"
      || fleet.combatStatus === "destroyed" || !fleet.shipIds.some((id) => (shipsById.get(id)?.hull ?? 0) > 0)) continue;
    const position = getFleetSystemPosition(state, fleet);
    const sourceId = `visual-contact:${fleet.id}`;
    const reveal = (kind: IntelEntityKind, id: string | number, target: { x: number; z: number }) => {
      if (Math.hypot(position.x - target.x, position.z - target.z) > RANGE_BAND_SYSTEM_DISTANCE.pointBlank) return;
      const entity = truth.get(intelEntityKey(kind, id));
      if (entity) visit(entity, sourceId);
    };
    const star = state.stars[fleet.currentStarId];
    star?.system.planets.forEach((planet, index) => {
      const entity = (truthByStar.get(star.id) ?? []).find((entry) => entry.kind === "planet" && entry.fields.planetIndex?.value === index);
      if (entity) reveal("planet", entity.id, getPlanetSystemPositionAt(star, planet, index, state.clock.year));
    });
    for (const target of state.starbases) {
      if (target.starId === fleet.currentStarId) reveal("starbase", target.id, target.systemPosition);
    }
    for (const target of state.fleets) {
      if (target.currentStarId !== fleet.currentStarId || target.hyperlanePosition
        || target.phase === "missingInAction" || target.combatStatus === "destroyed") continue;
      const targetPosition = getFleetSystemPosition(state, target);
      if (Math.hypot(position.x - targetPosition.x, position.z - targetPosition.z) > RANGE_BAND_SYSTEM_DISTANCE.pointBlank) continue;
      const fleetEntity = truth.get(intelEntityKey("fleet", target.id));
      if (fleetEntity) visit(fleetEntity, sourceId);
      for (const shipId of target.shipIds) {
        const shipEntity = truth.get(intelEntityKey("ship", shipId));
        if (shipEntity) visit(shipEntity, sourceId);
      }
    }
  }
}

// In transit and during combat values can change every tick without
// changing which bundles are granted to which observers.
// Compare detached inputs, including their order, never hashes or live rows.
interface SensorPermissions {
  layout: readonly unknown[];
  contacts: string[];
  partners: number[];
}
function sensorLayout(state: GameState, truth: Map<string, TruthEntity>, index: ReturnType<typeof spatialIndex>): readonly unknown[] {
  const values: unknown[] = [state.stars.length, state.hyperlanes.length, index.sensorSources, truth.size];
  for (const star of state.stars) {
    const lanes = state.adjacency[star.id] ?? [];
    values.push(star.id, star.nebulaId, lanes.length, ...lanes);
  }
  for (const [a, b] of state.hyperlanes) values.push(a, b);
  for (const [key, entity] of truth) {
    const roots = entity.rootIds ??= Object.keys(entity.fields);
    values.push(key, entity.starId, entity.fields.ownerId?.value, entity.fields.shipKind?.value,
      entity.kind === "fleet" && index.militaryFleets.has(entity.id), roots.length);
    for (const id of roots) values.push(id, entity.fields[id].bundle);
  }
  const last = evaluationCache.get(state)?.values().next().value?.permissions?.layout;
  return last && sameObservedValue(last, values) ? last : values;
}

function createEvaluation(state: GameState, factionId: number, truth: Map<string, TruthEntity>, index: ReturnType<typeof spatialIndex>, shareSources: boolean, incremental: boolean, layout?: readonly unknown[]): FactionEvaluation {
  const partners = getActiveTreatyPartnersForArticle(state.diplomacy, factionId, TRADE_PRIVILEGE_ARTICLE_ID);
  const inputs: SensorPermissions | undefined = layout && { layout, contacts: [], partners };
  if (inputs) {
    // Planet orbits, moving fleets and direct visual sightings must be
    // resolved even if all long-distance coverage is unchanged.
    visitVisualContacts(state, factionId, truth, index, (entity, sourceId) =>
      inputs.contacts.push(intelEntityKey(entity.kind, entity.id), sourceId));
    const prior = evaluationCache.get(state)?.get(factionId);
    if (prior?.permissions?.layout === inputs.layout && sameObservedValue(prior.permissions.contacts, inputs.contacts)
      && sameObservedValue(prior.permissions.partners, partners)) {
      if (prior.rootsOnly) return { ...prior, truth, reused: new Set(prior.fieldSources.keys()) };
      // Grant inputs are identical but a collection can still change
      // shape. Check the full values before reusing indexed leaves.
      const current: FactionEvaluation = {
        ...prior, truth, reused: new Set(), fieldSources: new Map(),
        sourceSetCache: { singletons: new Map(), extensions: new WeakMap() },
      };
      resolveDisclosures(state, current);
      return current;
    }
  }
  const evaluation: FactionEvaluation = {
    rootsOnly: compactLaboratories.has(state),
    permissions: inputs,
    disclosures: incremental ? new Map() : undefined,
    reused: incremental ? new Set() : undefined,
    sourceSetCache: shareSources ? { singletons: new Map(), extensions: new WeakMap() } : undefined,
    factionId,
    truth,
    fieldSources: new Map(),
    coveredStars: new Set(),
    knownLanes: new Set(),
    currentLanes: new Set(),
    sourceBands: [],
    nebulaBlocks: [],
  };
  const { truthByStar, sensorSources } = index;
  for (const source of sensorSources.filter((candidate) => candidate.factionId === factionId)) {
    // A ship or station at the entrance can plot the local lane even when
    // nebula interference blocks every field at the other end. This is a
    // bearing, not a sensor contact or permission to relay through fog.
    for (const neighbor of state.adjacency[source.starId] ?? []) {
      if (state.stars[source.starId]?.nebulaId !== undefined || state.stars[neighbor]?.nebulaId !== undefined) {
        evaluation.currentLanes.add(intelLaneKey(source.starId, neighbor));
      }
    }
    for (const suiteId of new Set(source.suites)) {
      const coverage = computeCoverage(state, source, suiteId, evaluation);
      const suite = SENSOR_SUITE_DEFINITIONS[suiteId];
      const sourceId = `${source.id}:${suiteId}`;
      for (const [starId, distance] of coverage) {
        const band = suite.bands[distance];
        if (!band) continue;
        evaluation.coveredStars.add(starId);
        evaluation.sourceBands.push({ sourceId: source.id, suiteId, starId, distance });
        const bundles = sensorBundles(band.bundles);
        for (const entity of truthByStar.get(starId) ?? []) {
          if (band.fleetDetection === "militaryOnly") {
            if (entity.kind === "ship" && !MILITARY_SENSOR_TARGET_KINDS.has(String(entity.fields.shipKind?.value))) continue;
            if (entity.kind === "fleet" && !index.militaryFleets.has(entity.id)) continue;
          }
          grantEntityBundles(
            evaluation,
            entity,
            bundles,
            sourceId,
            band.fieldsByKind?.[entity.kind] ? [...(band.fields ?? []), ...band.fieldsByKind[entity.kind]!] : band.fields,
          );
        }
      }
      // Remote lanes require both endpoints in this same source's covered network.
      for (const [a, b] of state.hyperlanes) {
        if (!coverage.has(a) || !coverage.has(b)) continue;
        evaluation.currentLanes.add(intelLaneKey(a, b));
      }
    }
  }

  // Owned assets always report current information, including ships in transit
  // or without working sensors. This reveals no foreign assets or remote systems.
  for (const entity of index.owned.get(factionId) ?? []) {
    const sourceId = `owner:${entity.kind}:${entity.id}`;
    grantEntityBundles(evaluation, entity, new Set(Object.values(entity.fields).map((field) => field.bundle)), sourceId);
    if (entity.starId !== null && (entity.kind === "planet" || entity.kind === "starbase")) {
      evaluation.coveredStars.add(entity.starId);
      const star = truth.get(intelEntityKey("star", entity.starId));
      if (star) grantEntityBundles(evaluation, star, stellarBundles, sourceId);
      const system = truth.get(intelEntityKey("system", entity.starId));
      if (system) grantEntityBundles(evaluation, system, localBundles, sourceId);
    }
  }

  if (inputs) {
    for (let i = 0; i < inputs.contacts.length; i += 2) {
      grantEntityBundles(evaluation, truth.get(inputs.contacts[i])!, contactBundles, inputs.contacts[i + 1]);
    }
  } else visitVisualContacts(state, factionId, truth, index, (e, sourceId) => grantEntityBundles(evaluation, e, contactBundles, sourceId));

  // Public faction identity and the faction's central, non-spatial authority ledger.
  for (const entity of index.factions) {
    grantEntityBundles(evaluation, entity, PUBLIC_BUNDLES, "public-registry");
    if (Number(entity.id) === factionId) grantEntityBundles(evaluation, entity, OWN_AUTHORITY_BUNDLES, "internal-authority");
  }

  // Trade Privilege continuously shares civilian information from every partner-owned planet.
  for (const partnerId of partners) {
    for (const entity of index.owned.get(partnerId) ?? []) {
      if (entity.kind !== "planet") continue;
      grantEntityBundles(
        evaluation,
        entity,
        TRADE_BUNDLES,
        `trade-privilege:${partnerId}`,
        ["existence", "starId", "planetIndex"],
      );
      if (entity.starId !== null) {
        const star = truth.get(intelEntityKey("star", entity.starId));
        if (star) grantEntityBundles(evaluation, star, stellarBundles, `trade-privilege:${partnerId}`);
      }
    }
  }

  // Once a star type is catalogued, the system renderer receives only the
  // physical scaffolding needed for grey silhouettes: count, orbit and size.
  for (const star of state.stars) {
    const starKey = intelEntityKey("star", star.id);
    const hasType = evaluation.disclosures
      ? evaluation.disclosures.get(starKey)?.some((g) => g.bundles.has("stellar") || g.explicitFields.includes("type"))
      : evaluation.fieldSources.get(starKey)?.has("type");
    if (!hasType) continue;
    const sourceId = "system-silhouette-scaffold";
    for (const entity of truthByStar.get(star.id) ?? []) {
      if (entity.kind !== "planet") continue;
      grantEntityBundles(evaluation, entity, silhouetteBundles, sourceId, silhouetteFields);
    }
  }
  resolveDisclosures(state, evaluation);
  return evaluation;
}

function getStore(state: GameState, factionId: number): FactionIntelligenceState {
  const key = String(factionId);
  return state.intelligenceByFaction[key] ??= createEmptyFactionIntelligenceState();
}

function rememberObservation(
  store: FactionIntelligenceState,
  entity: TruthEntity,
  fieldId: string,
  value: unknown,
  observedAtYear: number,
  sourceIds: Iterable<string>,
  copies?: WeakMap<object, unknown>,
  rootsOnly = false,
): void {
  const key = intelEntityKey(entity.kind, entity.id);
  const stored = store.entities[key] ??= { kind: entity.kind, fields: {} };
  let copied: unknown;
  if (value && typeof value === "object" && copies) {
    if (copies.has(value)) copied = copies.get(value);
    else {
      copied = cloneIntelValue(value);
      const rememberCopies = (source: object, target: unknown): void => {
        copies.set(source, target);
        for (const [key, child] of Object.entries(source)) {
          if (child && typeof child === "object" && !copies.has(child)) rememberCopies(child, (target as Record<string, unknown>)[key]);
        }
      };
      if (rootsOnly) copies.set(value, copied);
      else rememberCopies(value, copied);
    }
  } else copied = cloneIntelValue(value);
  stored.fields[fieldId] = { value: copied, observedAtYear, sourceIds: [...sourceIds].sort() };
}

function seedStartingIntelligence(state: GameState, truth: Map<string, TruthEntity>): void {
  if (state.startingIntelligenceSeeded) return;
  for (const observer of state.factions) {
    const store = getStore(state, observer.id);
    for (const rival of state.factions) {
      if (rival.id === observer.id) continue;
      const sourceIds = [`starting-report:${rival.id}`];
      const star = truth.get(intelEntityKey("star", rival.homeStarId));
      if (star) for (const fieldId of ["existence", "name", "type", "x", "z"]) {
        const field = star.fields[fieldId];
        if (field) rememberObservation(store, star, fieldId, field.value, state.clock.year, sourceIds);
      }
      const capitalSystem = truth.get(intelEntityKey("system", rival.homeStarId));
      if (capitalSystem) for (const fieldId of ["starId", "ownerId"]) {
        const field = capitalSystem.fields[fieldId];
        if (field) rememberObservation(store, capitalSystem, fieldId, field.value, state.clock.year, sourceIds);
      }
      const capitalStarbase = Array.from(truth.values()).find((entity) => (
        entity.kind === "starbase"
        && entity.starId === rival.homeStarId
        && entity.fields.ownerId?.value === rival.id
      ));
      if (capitalStarbase) for (const [fieldId, field] of Object.entries(capitalStarbase.fields)) {
        if (field.bundle === "starbaseIdentity") {
          rememberObservation(store, capitalStarbase, fieldId, field.value, state.clock.year, sourceIds);
        }
      }
      const capitalPlanet = Array.from(truth.values()).find((entity) => (
        entity.kind === "planet"
        && entity.starId === rival.homeStarId
        && entity.fields.ownerId?.value === rival.id
        && entity.fields.isHabited?.value === true
      ));
      if (capitalPlanet) for (const fieldId of ["existence", "starId", "planetIndex", "orbitRadius", "diameter", "name", "type", "isHabited", "ownerId"]) {
        const field = capitalPlanet.fields[fieldId];
        if (field) rememberObservation(store, capitalPlanet, fieldId, field.value, state.clock.year, sourceIds);
      }
      for (const neighborId of state.adjacency[rival.homeStarId] ?? []) {
        const neighbor = truth.get(intelEntityKey("star", neighborId));
        if (neighbor) for (const fieldId of ["existence", "name", "type", "x", "z"]) {
          const field = neighbor.fields[fieldId];
          if (field) rememberObservation(store, neighbor, fieldId, field.value, state.clock.year, sourceIds);
        }
        const laneKey = intelLaneKey(rival.homeStarId, neighborId);
        store.lanes[laneKey] = { value: [rival.homeStarId, neighborId], observedAtYear: state.clock.year, sourceIds };
      }
      const scaffoldStarIds = new Set([rival.homeStarId, ...(state.adjacency[rival.homeStarId] ?? [])]);
      for (const entity of truth.values()) {
        if (entity.kind !== "planet" || entity.starId === null || !scaffoldStarIds.has(entity.starId)) continue;
        for (const fieldId of ["existence", "starId", "planetIndex", "orbitRadius", "diameter"]) {
          const field = entity.fields[fieldId];
          if (field) rememberObservation(store, entity, fieldId, field.value, state.clock.year, sourceIds);
        }
      }
    }
  }
  state.startingIntelligenceSeeded = true;
}

// Never serialized or enabled by the server. Batch runs can omit redundant
// per-leaf UI tooltips while retaining complete values at every granted root.
// Dotted roots such as objectDetails.size and defenses.armies are independent.
const compactLaboratories = new WeakSet<GameState>();
export function useLaboratoryIntelRoots(state: GameState): void {
  compactLaboratories.add(state);
  for (const store of Object.values(state.intelligenceByFaction)) {
    for (const entity of Object.values(store.entities)) {
      for (const key of Object.keys(entity.fields)) {
        const separator = key.indexOf(".");
        if (separator > 0 && Object.hasOwn(entity.fields, key.slice(0, separator))) delete entity.fields[key];
      }
    }
  }
  refreshIntelligence(state, true);
}

export function refreshIntelligence(state: GameState, preserveObservations = false, options: { disableSharedSources?: boolean; disableIncremental?: boolean } = {}): void {
  const truth = buildTruth(state);
  seedStartingIntelligence(state, truth);
  const cache = new Map<number, FactionEvaluation>();
  const index = spatialIndex(state, truth);
  const copies = new WeakMap<object, unknown>();
  const incremental = !preserveObservations && !options.disableIncremental && !options.disableSharedSources;
  const layout = incremental ? sensorLayout(state, truth, index) : undefined;
  for (const faction of state.factions) {
    const evaluation = createEvaluation(state, faction.id, truth, index, !options.disableSharedSources,
      incremental, layout);
    const store = getStore(state, faction.id);
    // Upgrade old authority-ledger observations that contained the full private
    // war ownership map, including its individually addressable array leaves.
    const ledgerKey = intelEntityKey("faction", faction.id);
    const ledger = store.entities[ledgerKey];
    // The owner receives the complete current roster. Expired daily candidates
    // disappear from that roster permanently; retaining their stable-id leaves
    // added tens of thousands of stale fields per country per year. Do not
    // prune foreign ledgers or historical sightings of ships/planets.
    const ledgerTruth = truth.get(ledgerKey);
    if (!preserveObservations && !evaluation.reused?.has(ledgerKey) && ledger && evaluation.fieldSources.get(ledgerKey)?.has("leaders") && ledgerTruth) {
      for (const fieldId of Object.keys(ledger.fields)) {
        if (fieldId.startsWith("leaders.") && !Object.hasOwn(ledgerTruth.fields, fieldId)) delete ledger.fields[fieldId];
      }
    }
    if (ledger && (preserveObservations || !screenedLedgers.has(ledger.fields))) {
      for (const [fieldId, observation] of Object.entries(ledger.fields)) {
        if (!fieldId.startsWith("diplomacy")) continue;
        if (fieldId.endsWith(".preWarOwnership.length")) { observation.value = 0; continue; }
        if (fieldId.includes(".preWarOwnership.")) { delete ledger.fields[fieldId]; continue; }
        if (fieldId.endsWith(".preWarOwnership")) { observation.value = []; continue; }
        const clearWarMaps = (value: unknown): void => {
          if (!value || typeof value !== "object") return;
          for (const [key, child] of Object.entries(value)) {
            if (key === "preWarOwnership") (value as Record<string, unknown>)[key] = [];
            else if (child && typeof child === "object") clearWarMaps(child);
          }
        };
        clearWarMaps(observation.value);
      }
      screenedLedgers.add(ledger.fields);
    }
    const absent: string[] = [];
    // A former owner knows a ship has left its own complete roster even
    // if it lost the local sensors with it. Other countries must rescan
    // the last location before forgetting a contact. Retain base history.
    for (const [entityKey, stored] of Object.entries(preserveObservations ? {} : store.entities)) {
      if (!["fleet", "ship", "starbase"].includes(stored.kind)) continue;
      if (evaluation.fieldSources.get(entityKey)?.get("existence")?.size) continue;
      if (stored.kind !== "starbase" && stored.fields.ownerId?.value === faction.id) {
        absent.push(entityKey);
        continue;
      }
      const fleetId = stored.fields.fleetId?.value;
      const fleet = typeof fleetId === "string" ? store.entities[intelEntityKey("fleet", fleetId)] : undefined;
      const starId = Number(stored.fields.starId?.value ?? stored.fields.currentStarId?.value ?? fleet?.fields.currentStarId?.value);
      if (!Number.isInteger(starId)) continue;
      const requiredBundle: IntelBundleId = stored.kind === "starbase" ? "starbaseIdentity" : "fleetContact";
      const confirmedAbsent = evaluation.sourceBands.some((entry) => (
        entry.starId === starId
        && SENSOR_SUITE_DEFINITIONS[entry.suiteId].bands[entry.distance]?.bundles.includes(requiredBundle)
      ));
      if (confirmedAbsent) absent.push(entityKey);
    }
    // Ships may need their last-known fleet location even when both ghosts disappear.
    for (const key of absent) delete store.entities[key];
    for (const [entityKey, fieldMap] of preserveObservations ? [] : evaluation.fieldSources) {
      const entity = truth.get(entityKey);
      if (!entity) continue;
      if (evaluation.reused?.has(entityKey)) {
        const fields = store.entities[entityKey].fields;
        if (!evaluation.rootsOnly) {
          let targets = timestampTargets.get(fieldMap);
          if (targets?.fields !== fields) {
            targets = { fields, rows: Array.from(fieldMap.keys(), id => fields[id]) };
            timestampTargets.set(fieldMap, targets);
          }
          for (const observation of targets.rows) observation.observedAtYear = state.clock.year;
          continue;
        }
        for (const [fieldId, sources] of fieldMap) {
          if (!sameObservedValue(entity.fields[fieldId].value, fields[fieldId]?.value)) {
            rememberObservation(store, entity, fieldId, entity.fields[fieldId].value, state.clock.year, sources, copies, true);
          } else fields[fieldId].observedAtYear = state.clock.year;
        }
        continue;
      }
      for (const [fieldId, sources] of fieldMap) {
        const field = entity.fields[fieldId];
        if (field) rememberObservation(store, entity, fieldId, field.value, state.clock.year, sources, copies, evaluation.rootsOnly);
      }
    }
    for (const laneKey of preserveObservations ? [] : evaluation.currentLanes) {
      const pair = index.lanes.get(laneKey);
      if (!pair) continue;
      store.lanes[laneKey] = { value: pair, observedAtYear: state.clock.year, sourceIds: ["sensor-coverage"] };
    }
    evaluation.knownLanes = new Set(Object.keys(store.lanes));
    cache.set(faction.id, evaluation);
  }
  evaluationCache.set(state, cache);
}

function ensureEvaluation(state: GameState, factionId: number): FactionEvaluation {
  let evaluation = evaluationCache.get(state)?.get(factionId);
  if (!evaluation) {
    refreshIntelligence(state);
    evaluation = evaluationCache.get(state)?.get(factionId);
  }
  if (!evaluation) throw new Error(`Unable to evaluate intelligence for faction ${factionId}.`);
  return evaluation;
}

/** First observed field in priority order, with the same freshness as its
 * sparse player view. A stale primary field still beats a current fallback.
 * Combat only needs the status and should never clone full fleet records. */
export function firstObservedStatus(
  state: GameState, factionId: number, kind: IntelEntityKind, id: string | number,
  fieldIds: readonly IntelFieldId[],
): "unknown" | "stale" | "current" {
  const evaluation = ensureEvaluation(state, factionId);
  const key = intelEntityKey(kind, id);
  const fields = getStore(state, factionId).entities[key]?.fields;
  if (fields) for (const fieldId of fieldIds) {
    if (Object.hasOwn(fields, fieldId)) return evaluation.fieldSources.get(key)?.get(fieldId)?.size ? "current" : "stale";
  }
  return "unknown";
}

export function getIntelEntityView(
  state: GameState,
  factionId: number,
  kind: IntelEntityKind,
  id: string | number,
): IntelEntityView | null {
  const assembly = viewAssemblyCaches.get(state);
  const assemblyKey = `${factionId}:${kind}:${id}`;
  if (assembly?.views.has(assemblyKey)) return assembly.views.get(assemblyKey)!;
  const evaluation = ensureEvaluation(state, factionId);
  const key = intelEntityKey(kind, id);
  const truthEntity = evaluation.truth.get(key);
  const storedEntity = getStore(state, factionId).entities[key];
  if (!truthEntity && !storedEntity) { assembly?.views.set(assemblyKey, null); return null; }
  if (assembly?.lazyFields && !storedEntity) {
    const empty = { id: String(id), kind, fields: {} };
    assembly.views.set(assemblyKey, empty); return empty;
  }
  // Unknown fields are omitted from the sparse wire view. This is essential:
  // enumerating truth-side array indices would leak an unknown collection's size.
  const resolved: Record<string, IntelValue<unknown>> = {};
  const resolveField = (fieldId: string): IntelValue<unknown> | undefined => {
    if (Object.hasOwn(resolved, fieldId)) return resolved[fieldId];
    const observation = storedEntity?.fields[fieldId];
    if (!observation) return undefined;
    const sources = evaluation.fieldSources.get(key)?.get(fieldId);
    return resolved[fieldId] = {
      status: sources && sources.size > 0 ? "current" : "stale",
      value: assembly ? observation.value : cloneIntelValue(observation.value),
      observedAtYear: observation.observedAtYear,
      sourceIds: [...observation.sourceIds],
    };
  };
  // Only compact AI assembly uses lazy fields. The proxy stays inside this
  // synchronous scope: compact metadata replaces it before the final clone.
  const fields = assembly?.lazyFields ? new Proxy(resolved, {
    get: (_target, fieldId) => typeof fieldId === "string" ? resolveField(fieldId) : undefined,
    ownKeys: () => Object.keys(storedEntity?.fields ?? {}),
    getOwnPropertyDescriptor: (_target, fieldId) => typeof fieldId === "string" && storedEntity?.fields[fieldId]
      ? { configurable: true, enumerable: true, value: resolveField(fieldId), writable: false } : undefined,
  }) : resolved;
  if (!assembly?.lazyFields) for (const fieldId of Object.keys(storedEntity?.fields ?? {})) resolveField(fieldId);
  const view = { id: String(id), kind, fields };
  assembly?.views.set(assemblyKey, view);
  return view;
}

export function getAllIntelEntityViews(state: GameState, factionId: number, kinds?: ReadonlySet<IntelEntityKind>): IntelEntityView[] {
  ensureEvaluation(state, factionId);
  const keys = Object.keys(getStore(state, factionId).entities);
  const views: IntelEntityView[] = [];
  for (const key of keys) {
    const separator = key.indexOf(":");
    const kind = key.slice(0, separator) as IntelEntityKind;
    if (kinds && !kinds.has(kind)) continue;
    const id = key.slice(separator + 1);
    const view = getIntelEntityView(state, factionId, kind, id);
    if (view && (viewAssemblyCaches.get(state)?.lazyFields ? Object.keys(getStore(state, factionId).entities[key]?.fields ?? {}).length > 0
      : Object.values(view.fields).some((field) => field.status !== "unknown"))) views.push(view);
  }
  return views.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
}

/** Enumerate disclosed entities from remembered intelligence, never truth-side membership. */
export function getKnownDiscreteEntityViews(state: GameState, factionId: number, kind: "fleet" | "ship" | "starbase"): IntelEntityView[] {
  return Object.entries(getStore(state, factionId).entities)
    .filter(([, entity]) => entity.kind === kind)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([key]) => {
      const view = getIntelEntityView(state, factionId, kind, key.slice(kind.length + 1));
      const existence = view?.fields.existence;
      return view && existence && existence.status !== "unknown" && existence.value === true ? [view] : [];
    });
}

function materializeObserverEntity(state: GameState, truth: TruthEntity): IntelEntityView {
  expandEntityFields(truth);
  const fields = Object.fromEntries(Object.entries(truth.fields).map(([fieldId, field]) => [fieldId, {
    status: "current" as const,
    value: cloneIntelValue(field.value),
    observedAtYear: state.clock.year,
    sourceIds: ["observer-full-truth"],
  }]));
  return { id: truth.id, kind: truth.kind, fields };
}

export function getObserverEntityView(state: GameState, kind: IntelEntityKind, id: string | number): IntelEntityView | null {
  const truth = buildTruth(state).get(intelEntityKey(kind, id));
  return truth ? materializeObserverEntity(state, truth) : null;
}

export function getKnownStarIds(state: GameState, factionId: number): Set<number> {
  const result = new Set<number>();
  ensureEvaluation(state, factionId);
  const { entities } = getStore(state, factionId);
  for (const star of state.stars) {
    if (entities[intelEntityKey("star", star.id)]?.fields.type) result.add(star.id);
  }
  return result;
}

export function getCurrentStarIds(state: GameState, factionId: number): Set<number> {
  return new Set(ensureEvaluation(state, factionId).coveredStars);
}

export function getKnownLanePairs(state: GameState, factionId: number): Array<[number, number]> {
  return Object.values(getStore(state, factionId).lanes).map((lane) => [...lane.value] as [number, number]);
}

/** The map includes current and last-known positive reports of habitation. */
export function hasKnownHabitation(state: GameState, factionId: number, planetId: string): boolean {
  ensureEvaluation(state, factionId);
  return getStore(state, factionId).entities[intelEntityKey("planet", planetId)]?.fields.isHabited?.value === true;
}

export function getKnownSystemOwner(state: GameState, factionId: number, starId: number): number {
  ensureEvaluation(state, factionId);
  const owner = getStore(state, factionId).entities[intelEntityKey("system", starId)]?.fields.ownerId;
  return owner ? Number(owner.value) : -1;
}

export function isFleetCurrentlyVisible(state: GameState, factionId: number, fleetId: string): boolean {
  const view = getIntelEntityView(state, factionId, "fleet", fleetId);
  return view?.fields.existence?.status === "current";
}

export function getSensorDebugView(state: GameState, factionId: number) {
  const evaluation = ensureEvaluation(state, factionId);
  return {
    sourceBands: evaluation.sourceBands,
    coveredStarIds: Array.from(evaluation.coveredStars),
    currentLanes: Array.from(evaluation.currentLanes),
    knownLanes: Array.from(evaluation.knownLanes),
    nebulaBlocks: evaluation.nebulaBlocks,
  };
}

export function grantOneShotIntelReport(
  state: GameState,
  factionId: number,
  kind: IntelEntityKind,
  id: string | number,
  fieldIds?: string[],
): boolean {
  const truth = buildTruth(state).get(intelEntityKey(kind, id));
  if (!truth) return false;
  const store = getStore(state, factionId);
  expandEntityFields(truth);
  const selected = fieldIds?.length ? new Set(fieldIds) : null;
  for (const [fieldId, field] of Object.entries(truth.fields)) {
    if (selected && !selected.has(fieldId)) continue;
    rememberObservation(store, truth, fieldId, field.value, state.clock.year, ["admin-report"]);
  }
  evaluationCache.delete(state);
  return true;
}

export function revokeIntelReport(
  state: GameState,
  factionId: number,
  kind?: IntelEntityKind,
  id?: string | number,
): number {
  const store = getStore(state, factionId);
  if (!kind || id === undefined) {
    const count = Object.keys(store.entities).length + Object.keys(store.lanes).length;
    store.entities = {};
    store.lanes = {};
    state.startingIntelligenceSeeded = true;
    evaluationCache.delete(state);
    return count;
  }
  const deleted = delete store.entities[intelEntityKey(kind, id)] ? 1 : 0;
  evaluationCache.delete(state);
  return deleted;
}

export function getPerspectiveEntityView(
  state: GameState,
  perspective: GalaxyPerspective,
  kind: IntelEntityKind,
  id: string | number,
): IntelEntityView | null {
  return perspective.mode === "observer"
    ? getObserverEntityView(state, kind, id)
    : getIntelEntityView(state, perspective.factionId, kind, id);
}

export function getGalaxyIntelligenceView(
  state: GameState,
  perspective: GalaxyPerspective,
  kinds?: ReadonlySet<IntelEntityKind>,
): GalaxyIntelligenceView {
  if (perspective.mode === "observer") {
    const truth = buildTruth(state);
    return {
      entities: Array.from(truth.values()).map((entity) => materializeObserverEntity(state, entity)),
      lanes: state.hyperlanes.map((endpoints) => ({
        endpoints,
        status: "current",
        observedAtYear: state.clock.year,
        sourceIds: ["observer-full-truth"],
      })),
    };
  }
  const evaluation = ensureEvaluation(state, perspective.factionId);
  const store = getStore(state, perspective.factionId);
  return {
    entities: getAllIntelEntityViews(state, perspective.factionId, kinds),
    lanes: Object.entries(store.lanes).map(([key, observation]) => ({
      endpoints: [...observation.value] as [number, number],
      status: evaluation.currentLanes.has(key) ? "current" : "stale",
      observedAtYear: observation.observedAtYear,
      sourceIds: [...observation.sourceIds],
    })),
    sensorDebug: getSensorDebugView(state, perspective.factionId),
  };
}
