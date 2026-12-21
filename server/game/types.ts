import type { WebSocket } from "ws";
import type { AuthAccount, DevGameRuntimeRow } from "../../src/auth/types";
import type { FactionInfo, GalaxyPerspective } from "../../src/data/Factions";
import type { StarData } from "../../src/data/StarMap";
import type { NebulaRegion } from "../../src/data/Nebula";
import type { PlanetState, FactionEconomyState } from "../../src/data/Economy";
import type { FactionTechState } from "../../src/data/Technology";
import type { FactionGovernmentState } from "../../src/data/Government";
import type { SpeciesState, FactionSpeciesRightsState } from "../../src/data/Species";
import type { DiplomacyState } from "../../src/data/Diplomacy";
import type { MarketState } from "../../src/data/Market";
import type { LeaderState } from "../../src/data/Leaders";
import type { ActiveSituation } from "../../src/data/Situations";
import type { ActiveEvent } from "../../src/data/Events";
import type { FactionModifierState } from "../../src/data/GameEffects";
import type { ShipDesign } from "../../src/data/ShipDesigns";
import type { IntelligenceByFaction } from "../../src/data/Intelligence";
import type { ArmyUnit, GroundBattleState } from "../../src/data/Armies";
import type {
  GameClock,
  GameDetailScope,
  ServerCombatContact,
  ServerCombatProjectile,
  CombatAfterActionReport,
  ServerFleet,
  ServerShip,
  ServerStarbase,
  ServerUpdateField,
  ShipTransitPhase,
} from "../../src/game/GameProtocol";
import type { GameRuntimeAuthPort, StoredGame } from "../auth-store";

export interface GameFleet extends ServerFleet {
  phaseElapsedMs: number;
  darkMatterBoostActive: boolean;
  darkMatterBoostPaidUntilYear: number | null;
}

export interface GameShip extends ServerShip {}

export interface CaretakerFleetBaseline {
  fleetId: string;
  ships: Array<{ shipId: string; shipKind: import("../../src/data/Starbase").StarbaseShipKind; designId: string | null }>;
}

export interface CaretakerEpisode {
  accountId: number;
  startedAt: number;
  lastActivityAt: number;
  nextDecisionYear: number;
  fleets: CaretakerFleetBaseline[];
  /** Queue reservations are tied to one baseline fleet, even after a restart. */
  queuedShips: Record<string, { fleetId: string; shipKind: import("../../src/data/Starbase").StarbaseShipKind; designId: string | null }>;
  /** Completed replacements are assigned to their original fleet until merged. */
  reinforcements: Record<string, { fleetId: string; shipKind: import("../../src/data/Starbase").StarbaseShipKind; designId: string | null; absentSinceYear?: number }>;
  repairOrders?: Record<string, { targetFleetId: string; issuedAtYear: number }>;
}

export interface PassiveEpisode extends CaretakerEpisode {
  source: "unclaimed" | "afk";
  nextOutpostYear: number;
  nextColonyYear: number;
  nextDevelopmentYear: number;
  nextShipYear: number;
  /** Accepted AI pauses only; player-disabled buildings are never restarted. */
  pausedBuildings?: Record<string, number>;
  managedJobLocks?: string[];
}

export interface EconomicPlan {
  /** A reservation in the planner only. Authoritative funds are never moved. */
  project: import("./actions").GameAction;
  purpose: "housing" | "supply" | "investment";
  reserve: Partial<import("../../src/data/Economy").ResourceCounts>;
  sinceYear: number;
  expiresYear: number;
}

export interface ActiveEpisode extends PassiveEpisode {
  strategy?: import("./active-policy").Strategy;
  chosenTechId?: string;
  economicPlan?: EconomicPlan;
  nextReviewYear?: number;
  nextZoningYear?: Record<string, number>;
  nextWarYear: number;
  nextDiplomacyYear: number;
  offerAfterYear?: Record<string, number>;
  observedWars?: Record<string, number>;
  truceUntilYear?: Record<string, number>;
  /** Prevent scouts from endlessly alternating between equally useful systems. */
  exploredStarIds: number[];
  militaryOrdersSinceOutpost?: number;
  blockedScoutTargets?: Record<string, number>;
  /** Only the two endpoints of a refused order are known to the player. */
  routeRefusals?: Array<{ from: number; to: number; attempts: number; year: number }>;
  scoutRetryYearByStar?: Record<string, number>;
  rejectedSurveyByStar?: Record<string, string>;
  occupiedSiteYearByStar?: Record<string, number>;
  scoutFailuresByStar?: Record<string, number>;
  outpostRetryYearByStar?: Record<string, number>;
  warBaselineSystems?: Record<string, number[]>;
  nextInvestmentYear?: number;
  nextArmyYear?: number;
  /** Strongest defense seen while participating in a recent ground battle. */
  groundReports?: Record<string, { ownerId: number; defense: number; expires: number }>;
  nextCouncilYear?: number;
  nextStationYear?: number;
}

export interface GameState {
  /** Private authoritative state; never included in faction observations. */
  determinism?: import("./determinism").DeterministicState;
  caretakerEpisodes?: Record<string, CaretakerEpisode>;
  passiveEpisodes?: Record<string, PassiveEpisode>;
  activeEpisodes?: Record<string, ActiveEpisode>;
  /** Server-owned game tag. Absent/false keeps AI from initiating wars. */
  aiSettings?: { allowWarDeclarations: boolean };
  schemaVersion: 30;
  stars: StarData[];
  nebulae: NebulaRegion[];
  planetStates: PlanetState[];
  factionEconomies: FactionEconomyState[];
  factionTechnologies: FactionTechState[];
  governments: FactionGovernmentState[];
  species: SpeciesState[];
  speciesRights: FactionSpeciesRightsState[];
  diplomacy: DiplomacyState;
  market: MarketState;
  leaders: LeaderState[];
  situations: ActiveSituation[];
  events: ActiveEvent[];
  factionModifiers: FactionModifierState[];
  hyperlanes: Array<[number, number]>;
  adjacency: number[][];
  factions: FactionInfo[];
  starOwnership: number[];
  starbases: ServerStarbase[];
  shipDesigns: ShipDesign[];
  armies: ArmyUnit[];
  groundBattles: GroundBattleState[];
  ships: GameShip[];
  fleets: GameFleet[];
  recentCombatContacts: ServerCombatContact[];
  combatProjectiles: ServerCombatProjectile[];
  combatReports: CombatAfterActionReport[];
  intelligenceByFaction: IntelligenceByFaction;
  startingIntelligenceSeeded: boolean;
  clock: GameClock & {
    lastUpdatedAt: number;
    lastProcessedPopulationWeek: number;
    lastProcessedPopulationMonth: number;
    lastProcessedLeaderDay: number;
  };
}

export interface DetailSubscription {
  scope: GameDetailScope;
  id: string | number | null;
  lastRevision: string | null;
}

export interface ClientSession {
  socket: WebSocket;
  account: AuthAccount;
  perspective: GalaxyPerspective;
  detailSubscriptions: Map<string, DetailSubscription>;
  sentInitialSnapshot: boolean;
  lastActivitySignalAt?: number;
}

export interface GameRuntime {
  game: StoredGame;
  attachClient: (socket: WebSocket, account: AuthAccount, perspective: GalaxyPerspective) => void;
  touchMembershipNames: () => void;
  tick: (now: number) => void;
  save: () => Promise<void>;
  dispose: (message?: string, deleteState?: boolean, saveBeforeRelease?: boolean) => Promise<void>;
  getStats: () => DevGameRuntimeRow;
}

export interface RuntimeContext {
  commandEffects?: import("./mutation-coordinator").MutationEffects;
  game: StoredGame;
  statePath: string;
  state: GameState;
  clients: Set<ClientSession>;
  pendingPlanetDetailRefreshes: Set<string>;
  hasDirtyState: boolean;
  lastSaveAt: number;
  saveInFlight: Promise<void> | null;
  saveQueued: boolean;
  ownershipToken: string | null;
  runtimeIdCounter: number;
  eventInstanceSeq: number;
  services: {
    authStore: GameRuntimeAuthPort;
    now: () => number;
    realNow: () => number;
    simulationSeed?: number;
    initialWorld?: { starCount: number; factionCount: number };
  };
  // Method fields wired up inside createGameRuntime (hoisted declarations, so safe to reference at ctx init).
  setFleetPhase: (fleet: GameFleet, phase: ShipTransitPhase) => void;
  // Infrastructure callbacks — defined late in createGameRuntime but safe to reference here because
  // these are hoisted function declarations.
  recalculatePlanetEconomies: () => void;
  refreshFactionEconomyDeltas: () => void;
  queuePlanetDetailRefresh: (planetId: string) => void;
  refreshDiscovery: () => void;
  refreshIntelligence: () => void;
  syncSystemOwnershipFromStarbases: () => boolean;
  syncFleetMembership: () => boolean;
  createRuntimeId: (prefix: string, parts?: Array<string | number | undefined>) => string;
  // Orchestration callbacks used by extracted admin commands (hoisted declarations in createGameRuntime).
  syncClockSpeedFields: () => void;
  advanceState: (now: number) => Set<ServerUpdateField>;
  broadcastSnapshots: () => void;
  broadcastUpdates: (changed: ServerUpdateField[]) => void;
  createInitialState: () => GameState;
}
