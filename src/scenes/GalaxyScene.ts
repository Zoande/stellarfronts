import { GALAXY_MAP } from "../data/GalaxyMap";
import {
  FOG_OF_WAR_MAX_JUMPS,
  buildFactions,
  buildHomeSystemOwnership,
  getPerspectiveVisibleStarIds,
} from "../data/Factions";
import type { FactionInfo, GalaxyPerspective } from "../data/Factions";
import { applyPlanetStatesToStars, generateStarMap, PLANET_TYPES } from "../data/StarMap";
import type { PlanetConfig, StarData } from "../data/StarMap";
import type { PlanetState } from "../data/Economy";
import type { LeaderState } from "../data/Leaders";
import { NEBULA_DEFINITIONS, connectNebulaeWithHyperlanes, findNebulaForStar } from "../data/Nebula";
import type { NebulaRegion } from "../data/Nebula";
import { SelectionPanel } from "../ui/SelectionPanel";
import type { FleetPolicyControl, FleetPolicyValue, SelectionData, SelectionShipData } from "../ui/SelectionPanel";
import { CelestialObjectPanel } from "../ui/CelestialObjectPanel";
import { StarbasePanel } from "../ui/StarbasePanel";
import { GalaxySystemTooltip } from "../ui/GalaxySystemTooltip";
import type { GalaxySystemTooltipData, GalaxySystemTooltipRow } from "../ui/GalaxySystemTooltip";
import { SHIP_HULL_DEFINITIONS } from "../data/ShipDesigns";
import { OUTPOST_CONSTRUCTION_COST } from "../data/Starbase";
import type { ShipDesign } from "../data/ShipDesigns";
import { computeStarbasePower } from "../game/combatPower";
import {
  getEmpireBorderColor,
  getEmpireSystemRelation,
} from "../game/EmpireDisplayColors";
import type { EmpireSystemRelation } from "../game/EmpireDisplayColors";
import type { FleetDoctrine, FleetEngagementRule, FleetRetreatPreset } from "../game/CombatTypes";
import { formatIntelFreshness, getClientIntelField } from "../game/ClientIntelligence";
import type { IntelValue } from "../data/Intelligence";
import type { GalaxyShipTransit, ShipAction } from "../game/GameplayTypes";
import type { ClientCommand, DiplomacyMovementPayload, ServerFleet, ServerShip, ServerStarbase, ServerStarbaseSummary } from "../game/GameProtocol";
import type { FactionTechnologyView } from "../data/Technology";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { ContextActionMenu } from "./shared/ContextActionMenu";
import type { ContextMenuItem } from "./shared/ContextActionMenu";
import { getCanvasPoint } from "./shared/pointerMath";

import { buildHyperlaneAdjacency, buildHyperlanePairs } from "../data/Hyperlanes";
import type { Flight } from "../engine/Flight";
import type { Frame } from "../engine/Frame";
import { GalacticMap } from "../engine/GalacticMap";
import { clamp, Vec3 } from "../engine/math";
import { GalaxyLabels, type GalaxyIconClickType, type GalaxyShipIcon } from "./GalaxyLabels";

type EnterSystemHandler = (star: StarData) => void | Promise<void>;

export interface GalaxySceneOptions {
  stars?: StarData[];
  nebulae?: NebulaRegion[];
  hyperlanes?: Array<[number, number]>;
  factions?: FactionInfo[];
  perspective?: GalaxyPerspective;
  visibilityJumps?: number;
  visibleStarIds?: Iterable<number> | null;
  knownStarIds?: Iterable<number> | null;
  starOwnership?: number[];
  diplomacy?: DiplomacyMovementPayload;
  playerFactionId?: number;
  playerShipStarId?: number;
  playerShipTransit?: GalaxyShipTransit | null;
  clockYear?: number;
  serverFleets?: ServerFleet[];
  serverShips?: ServerShip[];
  shipDesigns?: ShipDesign[];
  starbaseSystemIds?: Iterable<number>;
  promotedStarbaseSystemIds?: Iterable<number>;
  starbases?: ServerStarbaseSummary[];
  planetStates?: PlanetState[];
  leaders?: LeaderState[];
  technology?: FactionTechnologyView | null;
  habitedPlanetSystemIds?: Iterable<number>;
  selectedFleetIds?: Iterable<string>;
  onGameplayFrame?: (deltaTime: number) => void;
  onShipCommand?: (action: ShipAction, targetStarId: number, shipId?: string) => void;
  onFleetCommand?: (command: ClientCommand) => void;
  onSelectedFleetIdsChange?: (fleetIds: string[]) => void;
  onPlanetCommand?: (command: ClientCommand) => void;
  onReleasePlanetDetails?: (planetId: string) => void;
  onRequestStarbaseDetails?: (starbaseId: string) => Promise<ServerStarbase | null>;
  onReleaseStarbaseDetails?: (starbaseId: string) => void;
  onOpenHabitedPlanet?: (starId: number) => void | Promise<void>;
}

const ACTION_MENU_STYLE_ID = "space-action-menu-style";
const SHIP_ICON_TRANSIT_MIN_CLEARANCE = 13;

function ensureActionMenuStyles(): void {
  if (document.getElementById(ACTION_MENU_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = ACTION_MENU_STYLE_ID;
  style.textContent = `
.spaceActionMenu {
  position: fixed;
  z-index: 80;
  min-width: 150px;
  border: 1px solid rgba(150, 200, 230, 0.72);
  border-radius: 5px;
  background: linear-gradient(180deg, rgba(16, 22, 30, 0.98), rgba(8, 12, 18, 0.98));
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.46);
  padding: 6px;
  pointer-events: auto;
  font-family: "Orbitron", "Rajdhani", "Trebuchet MS", sans-serif;
}

.spaceActionMenuTitle {
  padding: 6px 8px 8px;
  color: rgba(214, 226, 242, 0.94);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  border-bottom: 1px solid rgba(136, 151, 171, 0.38);
  margin-bottom: 5px;
}

.spaceActionMenuBtn {
  width: 100%;
  min-height: 30px;
  border: 1px solid rgba(136, 151, 171, 0.42);
  border-radius: 4px;
  background: rgba(18, 25, 33, 0.96);
  color: #c4d1e2;
  cursor: pointer;
  font-family: inherit;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  margin-top: 5px;
}

.spaceActionMenuBtn:hover {
  border-color: rgba(90, 220, 255, 0.86);
  color: #edfaff;
  background: rgba(29, 43, 57, 0.98);
}

.spaceActionMenuBtn:disabled {
  cursor: default;
  opacity: 0.45;
  border-color: rgba(90, 100, 112, 0.38);
  color: rgba(160, 168, 178, 0.58);
}

.spaceBuildPicker {
  position: fixed;
  z-index: 81;
  width: 220px;
  border: 1px solid rgba(102, 236, 199, 0.72);
  border-radius: 5px;
  background: linear-gradient(180deg, rgba(13, 29, 29, 0.98), rgba(6, 14, 18, 0.98));
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.5);
  padding: 8px;
  pointer-events: auto;
  font-family: "Orbitron", "Rajdhani", "Trebuchet MS", sans-serif;
}

.spaceBuildPickerTitle {
  padding: 6px 8px 8px;
  color: rgba(205, 255, 239, 0.95);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  border-bottom: 1px solid rgba(102, 236, 199, 0.36);
  margin-bottom: 6px;
}

.spaceBuildPickerBtn {
  width: 100%;
  min-height: 38px;
  border: 1px solid rgba(102, 236, 199, 0.48);
  border-radius: 4px;
  background: rgba(10, 41, 34, 0.94);
  color: rgba(226, 255, 246, 0.96);
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.spaceBuildPickerBtn:hover {
  border-color: rgba(139, 255, 219, 0.9);
  background: rgba(16, 58, 47, 0.98);
}
`;
  document.head.appendChild(style);
}


/** The strategic layer stays resident throughout a match, including while a
 * single solar system is in focus. Only the active layer owns the panels. */
export class GalaxyScene {
  private labels: GalaxyLabels;
  private map!: GalacticMap;
  private active = true;
  private dirty = true;
  private inhabited = new Set<number>();
  private pointerStar: StarData | null = null;
  private stars: StarData[] = [];
  private nebulae: NebulaRegion[] = [];
  private hyperlanePairs: Array<[number, number]> = [];
  private hyperlaneAdjacency: number[][] = [];
  private starOwnership: number[] = [];
  private openBorderFactionIds = new Set<number>();
  private warFactionIds = new Set<number>();
  private factions: FactionInfo[] = [];
  private perspective: GalaxyPerspective = { mode: "observer" };
  private visibleStarIds: Set<number> | null = null;
  private knownStarIds: Set<number> | null = null;
  private explicitVisibleStarIds: Set<number> | null | undefined = undefined;
  private explicitKnownStarIds: Set<number> | null | undefined = undefined;
  private playerFactionId = 0;
  private playerShipStarId = -1;
  private playerShipTransit: GalaxyShipTransit | null = null;
  private clockYear = 2100;
  private serverFleets: ServerFleet[] = [];
  private serverShips: ServerShip[] = [];
  private shipDesigns: ShipDesign[] = [];
  private starbases: ServerStarbaseSummary[] = [];
  private planetStates: PlanetState[] = [];
  private leaders: LeaderState[] = [];
  private hasExplicitHabitedPlanetSystemIds = false;
  private starbaseSystemIds = new Set<number>();
  private promotedStarbaseSystemIds = new Set<number>();
  private selectedShip = false;
  private selectedCommandShipStarId = -1;
  private selectedCommandShipId: string | null = null;
  private selectedFleetIds = new Set<string>();
  private shipIconCycleKey: string | null = null;
  private shipIconCycleIndex = 0;
  private activeShipAction: ShipAction | null = null;
  private targetableStarIds = new Set<number>();
  private readonly contextMenu = new ContextActionMenu();
  private buildPickerElement: HTMLDivElement | null = null;
  private hoveredStarId = -1;
  private selectionPanel!: SelectionPanel;
  private objectPanel!: CelestialObjectPanel;
  private starbasePanel!: StarbasePanel;
  private systemTooltip: GalaxySystemTooltip | null = null;

  private hyperlanesVisible = true;
  private centerCloudVisible = true;
  private starsVisible = true;
  private bloomEnabled = true;
  private ownershipVisible = true;

  private isNavigating = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private flight: Flight,
    private onEnterSystem: EnterSystemHandler,
    private options: GalaxySceneOptions,
  ) {
    this.labels = new GalaxyLabels(canvas);
    const cfg = GALAXY_MAP;
    this.stars =
      this.options.stars && this.options.stars.length > 0
        ? this.options.stars
        : generateStarMap(
          cfg.width,
          cfg.height,
          cfg.starCount,
          cfg.seed,
          cfg.minStarSpacing,
          cfg.shape,
        );
    this.nebulae = this.options.nebulae ?? [];
    this.planetStates = this.options.planetStates ?? [];
    applyPlanetStatesToStars(this.stars, this.planetStates);
    this.factions =
      this.options.factions && this.options.factions.length > 0
        ? this.options.factions
        : buildFactions(this.stars, cfg);
    this.perspective = this.options.perspective ?? { mode: "observer" };
    this.playerFactionId = this.options.playerFactionId
      ?? (this.perspective.mode === "faction" ? this.perspective.factionId : 0);
    this.playerShipStarId = this.options.playerShipStarId
      ?? this.factions[this.playerFactionId]?.homeStarId
      ?? this.factions[0]?.homeStarId
      ?? -1;
    this.playerShipTransit = this.options.playerShipTransit ?? null;
    this.clockYear = this.options.clockYear ?? 2100;
    this.serverFleets = this.options.serverFleets ?? [];
    this.serverShips = this.options.serverShips ?? [];
    this.shipDesigns = this.options.shipDesigns ?? [];
    this.leaders = this.options.leaders ?? [];
    this.applyDiplomacyMovement(this.options.diplomacy);
    this.selectedFleetIds = new Set(this.options.selectedFleetIds ?? []);
    this.starbases = this.options.starbases ?? [];
    this.starbaseSystemIds = new Set(
      this.options.starbaseSystemIds
        ? Array.from(this.options.starbaseSystemIds)
        : this.factions.map((faction) => faction.homeStarId),
    );
    this.promotedStarbaseSystemIds = new Set(
      this.options.promotedStarbaseSystemIds
        ? Array.from(this.options.promotedStarbaseSystemIds)
        : this.getPromotedStarbaseSystemIds(),
    );
    if ("visibleStarIds" in this.options) {
      this.explicitVisibleStarIds = this.options.visibleStarIds
        ? new Set(this.options.visibleStarIds)
        : null;
    }
    if ("knownStarIds" in this.options) {
      this.explicitKnownStarIds = this.options.knownStarIds
        ? new Set(this.options.knownStarIds)
        : null;
    }

    const links = options.hyperlanes ?? connectNebulaeWithHyperlanes(
      buildHyperlanePairs(this.stars, cfg.width, cfg.height, cfg.shape, cfg.seed), this.nebulae, this.stars,
    );
    this.starOwnership = options.starOwnership?.slice() ?? buildHomeSystemOwnership(this.stars, this.factions);
    while (this.starOwnership.length < this.stars.length) this.starOwnership.push(-1);
    this.setMap(this.stars, links, this.nebulae);
    this.updateVisibilityFromPerspective();
    if (options.habitedPlanetSystemIds) this.setHabitedPlanetSystemIds(options.habitedPlanetSystemIds);
    else this.inhabited = new Set(this.stars.filter(s => s.system.planets.some(p => p.isHabited)).map(s => s.id));
    this.selectionPanel = new SelectionPanel(this.canvas, {
      onShipAction: (action, selection) => this.beginShipAction(action, selection),
      onFleetPolicyChange: (control, value, selection) => this.setFleetPolicy(control, value, selection),
      onRepairFleet: (constructionFleetId, targetFleetId) => this.options.onFleetCommand?.({ type: "repairFleet", constructionFleetId, targetFleetId }),
    });
    this.renderSelectedFleetPanels();
    this.objectPanel = new CelestialObjectPanel();
    this.starbasePanel = new StarbasePanel();
    this.systemTooltip = new GalaxySystemTooltip();
  }

  setMap(stars: StarData[], lanes: Array<[number, number]>, regions: NebulaRegion[]): void {
    if (this.map && stars === this.stars && lanes === this.hyperlanePairs && regions === this.nebulae) return;
    this.stars = stars;
    this.hyperlanePairs = lanes;
    this.nebulae = regions;
    this.hyperlaneAdjacency = buildHyperlaneAdjacency(lanes, stars.length);
    this.map = new GalacticMap(stars, lanes, regions);
    this.dirty = true;
    if (this.activeShipAction) this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
  }

  setActive(active: boolean, selection: Iterable<string>): void {
    if (this.active === active) return;
    this.active = active;
    this.hover(null);
    this.closeActionMenu();
    if (!active) {
      this.clearShipAction();
      this.selectionPanel.clear();
      this.starbasePanel.close();
      this.objectPanel.close();
      this.labels.hide();
      this.selectedFleetIds.clear();
      this.selectedCommandShipId = null;
      this.selectedCommandShipStarId = -1;
      this.selectedShip = false;
    } else {
      this.selectedFleetIds = new Set(selection);
      this.renderSelectedFleetPanels();
    }
  }

  tick(dt: number): void {
    this.options.onGameplayFrame?.(dt);
  }

  draw(f: Frame, cinematic: boolean): void {
    const flight = this.flight;
    f.settings.bloom &&= this.bloomEnabled;
    f.backgroundStars = this.starsVisible;
    if (this.dirty && this.ownershipVisible && flight.systemMix < 1) {
      const colors = this.factions.map(faction => getEmpireBorderColor(faction.color, this.getEmpireRelation(faction.id)));
      this.map.updateOwnership(this.starOwnership, colors, this.knownStarIds);
      this.dirty = false;
    }
    this.map.draw(f, flight, {
      known: this.knownStarIds, visible: this.visibleStarIds, targets: this.targetableStarIds,
      hover: this.hoveredStarId, lanes: this.hyperlanesVisible, core: this.centerCloudVisible,
      stars: this.starsVisible, ownership: this.ownershipVisible, cinematic,
    });
    if (cinematic || !this.active || flight.systemMix > .75) {
      this.labels.hide();
      return;
    }
    this.labels.draw(flight, {
      stars: this.stars, nebulae: this.nebulae, known: this.knownStarIds, hover: this.hoveredStarId,
      stations: this.promotedStarbaseSystemIds, inhabited: this.inhabited, fleets: this.buildGalaxyShipIcons(),
      relation: id => this.getEmpireRelation(this.starOwnership[id] ?? -1),
    });
    const fleet = this.getSelectedCommandFleet();
    if (!fleet || fleet.ownerId !== this.playerFactionId) return;
    let last: Vec3 | undefined;
    for (const id of this.getFleetRouteStarIds(fleet)) {
      const star = this.stars[id];
      if (!star) break;
      const pos = flight.galaxyPoint(star.x, star.z);
      if (last) {
        f.line(last, pos, [1,.327,.055], 1.8, .89, .77);
        f.sprite(Vec3.lerp(last, pos, (f.time * .5) % 1), 8, [1,.573,.107], 1.16);
      }
      last = pos;
    }
  }

  canVisit(starId: number): boolean {
    return !!this.stars[starId] && (this.isStarKnownToPerspective(starId)
      || this.serverFleets.some(f => f.ownerId === this.playerFactionId && f.currentStarId === starId
        && !f.hyperlanePosition && f.combatStatus !== "destroyed" && f.phase !== "missingInAction"));
  }

  private at(x: number, y: number, tolerance: number): StarData | null {
    const label = this.labels.hit(x, y);
    if (label?.starId !== undefined) return this.stars[label.starId] ?? null;
    return this.map.nearest(this.flight, x, y, tolerance);
  }

  destination(x: number, y: number): StarData | null {
    const star = this.at(x, y, 29);
    return star && this.canVisit(star.id) ? star : null;
  }

  hover(ev: PointerEvent | null): void {
    const point = ev && getCanvasPoint(this.canvas, ev);
    if (!point || !ev || !this.active) {
      this.pointerStar = null;
      this.hoveredStarId = -1;
      this.systemTooltip?.hide();
      this.canvas.style.cursor = "";
      return;
    }
    this.pointerStar = this.at(point.canvasX, point.canvasY, 11);
    this.canvas.style.cursor = this.pointerStar || this.labels.hit(point.canvasX, point.canvasY) ? "pointer" : "";
    this.updateHoveredStarFromPointer(ev);
  }

  click(ev: PointerEvent): void {
    if (!this.active || this.isNavigating) return;
    const point = getCanvasPoint(this.canvas, ev);
    if (!point) return;
    this.pointerStar = this.at(point.canvasX, point.canvasY, ev.pointerType === "touch" ? 22 : 13);
    if (ev.button === 2) {
      this.openShipActionMenuAtPointer(ev);
      return;
    }
    this.closeActionMenu();
    if (this.tryIssueActiveShipActionAtPointer()) return;
    const hit = this.labels.hit(point.canvasX, point.canvasY);
    if (hit?.fleetIds) this.handleShipIconClick(hit.fleetIds, ev.shiftKey);
    else if (hit?.icon) this.handleIconClick(hit.icon, ev.shiftKey, hit.starId);
    else if (!this.tryEnterSystemAtPointer() && !ev.shiftKey) this.clearFleetSelection();
  }

  escape(): void {
    if (this.contextMenu.isOpen) this.closeActionMenu();
    else if (this.activeShipAction || this.buildPickerElement) this.clearShipAction();
    else this.clearFleetSelection();
  }

  private findNearestStarAtPointer(): StarData | null {
    return this.pointerStar;
  }

  private updateVisibilityFromPerspective(): void {
    if (this.explicitVisibleStarIds !== undefined) {
      this.visibleStarIds = this.explicitVisibleStarIds
        ? new Set(this.explicitVisibleStarIds)
        : null;
    } else {
      this.visibleStarIds = getPerspectiveVisibleStarIds(
        this.perspective,
        this.factions,
        this.hyperlaneAdjacency,
        this.options.visibilityJumps ?? FOG_OF_WAR_MAX_JUMPS,
      );
    }

    if (this.explicitKnownStarIds !== undefined) {
      this.knownStarIds = this.explicitKnownStarIds
        ? new Set(this.explicitKnownStarIds)
        : null;
    } else {
      this.knownStarIds = this.visibleStarIds;
    }
  }

  private isStarKnownToPerspective(starId: number): boolean {
    return this.knownStarIds === null || this.knownStarIds.has(starId);
  }

  private areVisibleStarSetsEqual(a: Set<number> | null, b: Set<number> | null): boolean {
    if (a === null || b === null) return a === b;
    if (a.size !== b.size) return false;
    for (const value of a) {
      if (!b.has(value)) return false;
    }
    return true;
  }

  private getShipOwnerForStarId(starId: number): FactionInfo | null {
    const serverFleet = this.serverFleets.find((fleet) => fleet.currentStarId === starId);
    if (serverFleet) {
      return this.factions.find((faction) => faction.id === serverFleet.ownerId) ?? null;
    }
    return this.factions.find((faction) => faction.homeStarId === starId) ?? null;
  }

  private getFleetForStarId(starId: number): ServerFleet | null {
    return this.serverFleets.find((fleet) => fleet.currentStarId === starId) ?? null;
  }

  private getShipsForFleet(fleetId: string | null): ServerShip[] {
    if (!fleetId) return [];
    return this.serverShips.filter((ship) => ship.fleetId === fleetId);
  }

  private getFleetDefense(fleetId: string | null): {
    shield: number;
    maxShield: number;
    armor: number;
    maxArmor: number;
    hull: number;
    maxHull: number;
  } {
    const ships = this.getShipsForFleet(fleetId);
    if (ships.length === 0) {
      return { shield: 0, maxShield: 0, armor: 0, maxArmor: 0, hull: 0, maxHull: 0 };
    }
    return ships.reduce(
      (total, ship) => ({
        shield: total.shield + ship.shield,
        maxShield: total.maxShield + ship.maxShield,
        armor: total.armor + ship.armor,
        maxArmor: total.maxArmor + ship.maxArmor,
        hull: total.hull + ship.hull,
        maxHull: total.maxHull + ship.maxHull,
      }),
      { shield: 0, maxShield: 0, armor: 0, maxArmor: 0, hull: 0, maxHull: 0 },
    );
  }

  private isOwnShipOwner(ownerId: number | null): boolean {
    return ownerId !== null && ownerId === this.playerFactionId;
  }

  private getCurrentCommandOriginStarId(): number {
    return this.playerShipTransit?.toStarId
      ?? (this.selectedCommandShipStarId >= 0 ? this.selectedCommandShipStarId : this.playerShipStarId);
  }

  private getSelectedCommandFleet(): ServerFleet | null {
    return this.selectedCommandShipId
      ? this.serverFleets.find((fleet) => fleet.id === this.selectedCommandShipId) ?? null
      : null;
  }

  private fleetCanBuildStarbase(fleet: ServerFleet | null | undefined): boolean {
    if (!fleet || fleet.ownerId !== this.playerFactionId) return false;
    return this.getShipsForFleet(fleet.id).some((ship) => ship.shipKind === "constructionShip" && ship.hull > 0);
  }

  private fleetCanColonize(fleet: ServerFleet | null | undefined): boolean {
    if (!fleet || fleet.ownerId !== this.playerFactionId) return false;
    return this.getShipsForFleet(fleet.id).some((ship) => ship.shipKind === "colonizationShip" && ship.hull > 0);
  }

  private getFleetActions(fleet: ServerFleet | null | undefined): ShipAction[] {
    if (fleet?.stationaryStarbaseId) return [];
    const actions: ShipAction[] = ["move"];
    if (this.fleetCanBuildStarbase(fleet)) actions.push("build");
    if (this.fleetCanColonize(fleet)) actions.push("colonize");
    actions.push("attack", "stop", "merge", "retreat", "retreatTo", "emergencyRetreatTo");
    if (fleet?.movementPlan) actions.push("toggleDarkMatterBoost");
    return actions;
  }

  private hasHostilePresenceAtStar(starId: number): boolean {
    const owner = this.starOwnership[starId] ?? -1;
    if (owner >= 0 && owner !== this.playerFactionId && this.warFactionIds.has(owner)) return true;
    return this.starbases.some((starbase) => (
      starbase.starId === starId
      && starbase.ownerId !== this.playerFactionId
      && this.warFactionIds.has(starbase.ownerId)
    )) || this.serverFleets.some((fleet) => (
      fleet.currentStarId === starId
      && fleet.ownerId !== this.playerFactionId
      && this.warFactionIds.has(fleet.ownerId)
    ));
  }

  private canEnterStar(starId: number): boolean {
    const owner = this.starOwnership[starId] ?? -1;
    if (owner < 0 || owner === this.playerFactionId) return true;
    if (this.warFactionIds.has(owner)) return true;
    return this.openBorderFactionIds.has(owner);
  }

  private getReachableStarIds(action: ShipAction): Set<number> {
    const reachable = new Set<number>();
    if (action === "emergencyRetreatTo") {
      if (this.knownStarIds === null) {
        this.stars.forEach((star) => reachable.add(star.id));
      } else {
        for (const starId of this.knownStarIds) reachable.add(starId);
      }
      return reachable;
    }

    const start = this.getCurrentCommandOriginStarId();
    if (start < 0 || start >= this.hyperlaneAdjacency.length) return reachable;

    const queue: number[] = [start];
    let head = 0;
    reachable.add(start);

    while (head < queue.length) {
      const current = queue[head++];
      for (const neighbor of this.hyperlaneAdjacency[current] ?? []) {
        if (neighbor < 0 || neighbor >= this.hyperlaneAdjacency.length) continue;
        if (reachable.has(neighbor)) continue;
        if (!this.canEnterStar(neighbor)) continue;

        reachable.add(neighbor);
        // Only keep expanding through known systems — undiscovered systems are
        // reachable via their visible (fading) hyperlane but can't be used as
        // stepping stones into further unknown space.
        if (this.isStarKnownToPerspective(neighbor)) queue.push(neighbor);
      }
    }

    if (action === "move" || action === "retreatTo") {
      reachable.delete(start);
      return reachable;
    }

    if (action === "attack") {
      for (const starId of Array.from(reachable)) {
        if (!this.hasHostilePresenceAtStar(starId)) reachable.delete(starId);
      }
      return reachable;
    }

    for (const starId of Array.from(reachable)) {
      if (this.starbaseSystemIds.has(starId)) {
        reachable.delete(starId);
      }
    }
    return reachable;
  }

  private beginShipAction(action: ShipAction, selection?: SelectionData): void {
    if (selection?.id) {
      const selectedFleet = this.serverFleets.find((fleet) => fleet.id === selection.id);
      if (selectedFleet && this.selectedFleetIds.has(selectedFleet.id)) {
        this.selectedShip = true;
        this.selectedCommandShipStarId = selectedFleet.currentStarId;
        this.selectedCommandShipId = selectedFleet.id;
      }
    }

    if (!this.selectedShip || this.selectedCommandShipStarId < 0) {
      this.clearShipAction();
      return;
    }

    if (action === "merge") {
      this.mergeSelectedFleetWithSelectedFleets();
      return;
    }

    if (action === "stop") {
      if (this.selectedCommandShipId) {
        this.options.onFleetCommand?.({ type: "stopFleet", fleetId: this.selectedCommandShipId });
      }
      this.clearShipAction();
      return;
    }

    if (action === "toggleDarkMatterBoost") {
      const fleet = this.selectedCommandShipId
        ? this.serverFleets.find((candidate) => candidate.id === this.selectedCommandShipId)
        : null;
      if (!fleet?.movementPlan) {
        this.clearShipAction();
        return;
      }
      const enabled = fleet.darkMatterBoostActive !== true;
      const confirmed = enabled
        ? window.confirm(
          "Activate Dark Matter fleet boost?\n\nEffect: 10x movement speed\nCost: 1 Dark Matter now, then 1 per in-game moving day\nThe boost stops automatically on arrival or when your balance is empty.",
        )
        : window.confirm(
          "Disable the Dark Matter fleet boost?\n\nThe fleet will return to normal movement speed. Prepaid Dark Matter is not refunded.",
        );
      if (confirmed) {
        this.options.onFleetCommand?.({
          type: "setFleetDarkMatterBoost",
          fleetId: fleet.id,
          enabled,
        });
      }
      this.clearShipAction();
      return;
    }

    if (action === "retreat") {
      if (this.selectedCommandShipId) {
        this.options.onFleetCommand?.({ type: "retreatFleet", fleetId: this.selectedCommandShipId });
      }
      this.clearShipAction();
      return;
    }

    if (action === "attack") {
      this.activateShipActionTargeting("attack");
      return;
    }

    if (action === "build") {
      this.openBuildPicker(() => this.activateShipActionTargeting("build"));
      return;
    }

    if (action === "colonize") {
      const fleetId = this.selectedCommandShipId;
      const star = this.stars[this.selectedCommandShipStarId];
      if (!fleetId || !star) {
        this.clearShipAction();
        return;
      }
      this.clearShipAction();
      Promise.resolve(this.onEnterSystem(star))
        .then(() => this.options.onShipCommand?.("colonize", star.id, fleetId))
        .catch((error) => console.error("Failed to open system for colonization", error));
      return;
    }

    this.activateShipActionTargeting(action);
  }

  private activateShipActionTargeting(action: ShipAction): void {
    if (this.activeShipAction === action) {
      this.clearShipAction();
      return;
    }

    this.activeShipAction = action;
    this.targetableStarIds = this.getReachableStarIds(action);
    this.selectionPanel.setActiveShipAction(action);
  }

  private setFleetPolicy(control: FleetPolicyControl, value: FleetPolicyValue, selection?: SelectionData): void {
    const fleetId = selection?.id ?? this.selectedCommandShipId;
    if (!fleetId) return;
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet || !this.isOwnShipOwner(fleet.ownerId)) return;

    if (control === "engagementRule") {
      const options: FleetEngagementRule[] = ["avoid", "defendSystem", "engageSystem"];
      if (!options.includes(value as FleetEngagementRule)) return;
      this.options.onFleetCommand?.({
        type: "setFleetCombatSettings",
        fleetId,
        combatSettings: { engagementRule: value as FleetEngagementRule },
      });
      return;
    }

    if (control === "doctrine") {
      const options: FleetDoctrine[] = ["artillery", "line", "assault", "escort"];
      if (!options.includes(value as FleetDoctrine)) return;
      this.options.onFleetCommand?.({
        type: "setFleetCombatSettings",
        fleetId,
        combatSettings: { doctrine: value as FleetDoctrine },
      });
      return;
    }

    const options: FleetRetreatPreset[] = ["fightOn", "balanced", "preserveFleet", "avoidLosses"];
    if (!options.includes(value as FleetRetreatPreset)) return;
    this.options.onFleetCommand?.({
      type: "setFleetCombatSettings",
      fleetId,
      combatSettings: { retreatPreset: value as FleetRetreatPreset },
    });
  }

  private mergeSelectedFleetWithSelectedFleets(): void {
    const targetFleetId = this.selectedCommandShipId;
    if (!targetFleetId) {
      this.clearShipAction();
      return;
    }
    const targetFleet = this.serverFleets.find((fleet) => fleet.id === targetFleetId);
    if (!targetFleet || targetFleet.ownerId !== this.playerFactionId) {
      this.clearShipAction();
      return;
    }
    const sourceFleetIds = Array.from(this.selectedFleetIds).filter((fleetId) => fleetId !== targetFleet.id);
    if (sourceFleetIds.length === 0) {
      this.clearShipAction();
      return;
    }
    this.options.onFleetCommand?.({ type: "mergeFleets", targetFleetId: targetFleet.id, sourceFleetIds });
    this.clearShipAction();
  }

  private issueBasicAttack(fleetId: string): void {
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet) return;
    const hostileFleet = this.serverFleets.find((candidate) => (
      candidate.id !== fleet.id
      && candidate.currentStarId === fleet.currentStarId
      && candidate.ownerId !== fleet.ownerId
      && this.warFactionIds.has(candidate.ownerId)
    ));
    if (hostileFleet) {
      this.options.onFleetCommand?.({
        type: "attackTarget",
        fleetId,
        targetKind: "fleet",
        targetId: hostileFleet.id,
      });
      return;
    }
    const hostileStarbase = this.starbases.find((candidate) => (
      candidate.starId === fleet.currentStarId
      && candidate.ownerId !== fleet.ownerId
      && this.warFactionIds.has(candidate.ownerId)
    ));
    if (hostileStarbase) {
      this.options.onFleetCommand?.({
        type: "attackTarget",
        fleetId,
        targetKind: "starbase",
        targetId: hostileStarbase.id,
      });
    }
  }

  private openBuildPicker(onSelectStarbase: () => void): void {
    ensureActionMenuStyles();
    this.closeActionMenu();
    this.closeBuildPicker();

    const panel = document.createElement("div");
    panel.className = "spaceBuildPicker";
    panel.style.left = "18px";
    panel.style.bottom = "278px";

    const title = document.createElement("div");
    title.className = "spaceBuildPickerTitle";
    title.textContent = "Build";
    panel.appendChild(title);

    const starbaseButton = document.createElement("button");
    starbaseButton.type = "button";
    starbaseButton.className = "spaceBuildPickerBtn";
    starbaseButton.textContent = "Starbase";
    starbaseButton.addEventListener("click", (ev) => {
      ev.stopPropagation();
      this.closeBuildPicker();
      onSelectStarbase();
    });
    panel.appendChild(starbaseButton);

    panel.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    panel.addEventListener("click", (ev) => ev.stopPropagation());
    document.body.appendChild(panel);
    this.buildPickerElement = panel;
  }

  private closeBuildPicker(): void {
    this.buildPickerElement?.remove();
    this.buildPickerElement = null;
  }

  private clearShipAction(): void {
    this.closeBuildPicker();
    this.activeShipAction = null;
    this.targetableStarIds.clear();
    if (this.active) this.selectionPanel?.setActiveShipAction(null);
  }

  private tryIssueActiveShipActionAtPointer(): boolean {
    if (!this.activeShipAction) return false;

    const nearestStar = this.findNearestStarAtPointer();
    if (!nearestStar) return true;
    if (!this.targetableStarIds.has(nearestStar.id)) return true;

    const action = this.activeShipAction;
    const shipId = this.selectedCommandShipId ?? undefined;
    this.clearShipAction();
    this.options.onShipCommand?.(action, nearestStar.id, shipId);
    return true;
  }

  private openShipActionMenuAtPointer(ev: PointerEvent): void {
    const star = this.findNearestStarAtPointer();
    if (!star || !this.selectedShip) {
      this.closeActionMenu();
      return;
    }

    const commandFleet = this.getSelectedCommandFleet();
    const fleetId = this.selectedCommandShipId ?? undefined;
    const issue = (action: ShipAction): ContextMenuItem["onSelect"] => () => {
      this.options.onShipCommand?.(action, star.id, fleetId);
    };
    const reachable = (action: ShipAction): boolean => this.getReachableStarIds(action).has(star.id);

    const items: ContextMenuItem[] = [
      { label: "Move", disabled: !reachable("move"), onSelect: issue("move") },
    ];
    if (this.hasHostilePresenceAtStar(star.id)) {
      items.push({ label: "Attack", disabled: !reachable("attack"), onSelect: issue("attack") });
    }
    if (this.fleetCanBuildStarbase(commandFleet)) {
      items.push({
        label: `Build Outpost · ${OUTPOST_CONSTRUCTION_COST.minerals}M ${OUTPOST_CONSTRUCTION_COST.goods}G ${OUTPOST_CONSTRUCTION_COST.alloys}A · 180d · upkeep 4E/mo`,
        disabled: !reachable("build"),
        onSelect: issue("build"),
      });
    }
    if (this.fleetCanColonize(commandFleet) && commandFleet?.currentStarId === star.id) {
      // Colonize enters the system and arms the colonize action there.
      items.push({ label: "Colonize", onSelect: () => this.beginShipAction("colonize") });
    }
    items.push({ label: "Retreat To", disabled: !reachable("retreatTo"), onSelect: issue("retreatTo") });
    items.push({ label: "Emergency Retreat", disabled: !reachable("emergencyRetreatTo"), onSelect: issue("emergencyRetreatTo") });

    this.contextMenu.open({ x: ev.clientX, y: ev.clientY, title: star.name, items });
  }

  private closeActionMenu(): void {
    this.contextMenu.close();
  }

  private updateHoveredStarFromPointer(event: PointerEvent): void {
    const hovered = this.findNearestStarAtPointer();
    this.hoveredStarId = hovered ? hovered.id : -1;
    if (!hovered) {
      this.systemTooltip?.hide();
      return;
    }
    this.systemTooltip?.show(this.buildSystemTooltipData(hovered), event.clientX, event.clientY);
  }

  private buildSystemTooltipData(star: StarData): GalaxySystemTooltipData {
    if (this.perspective.mode === "observer") {
      return {
        title: star.name,
        titleStatus: "current",
        rows: this.buildObserverSystemTooltipRows(star),
      };
    }

    if (!this.isStarKnownToPerspective(star.id)) {
      return { title: "Unknown", unknown: true, rows: [] };
    }

    const name = getClientIntelField<string>("star", star.id, "name");
    return {
      title: name.status === "unknown" ? "Unknown System" : String(name.value),
      titleStatus: name.status,
      titleFreshness: formatIntelFreshness(name, this.clockYear),
      rows: this.buildFactionSystemTooltipRows(star),
    };
  }

  private buildObserverSystemTooltipRows(star: StarData): GalaxySystemTooltipRow[] {
    const rows: GalaxySystemTooltipRow[] = [
      { label: "Star", value: this.formatStarType(star.type), status: "current" },
      { label: "Planets", value: String(star.system.planets.length), status: "current" },
    ];
    this.appendNebulaTooltipRow(rows, star.id);
    rows.push(this.buildKnownOwnerTooltipRow(this.starOwnership[star.id] ?? -1, "current"));
    return rows;
  }

  private buildFactionSystemTooltipRows(star: StarData): GalaxySystemTooltipRow[] {
    const type = getClientIntelField<string>("star", star.id, "type");
    const planetCount = getClientIntelField<number>("system", star.id, "planetCount");
    const owner = getClientIntelField<number>("system", star.id, "ownerId");
    const rows: GalaxySystemTooltipRow[] = [
      this.buildIntelTooltipRow("Star", type, (value) => this.formatStarType(value)),
      this.buildIntelTooltipRow("Planets", planetCount, (value) => String(Math.max(0, Math.floor(Number(value))))),
    ];
    this.appendNebulaTooltipRow(rows, star.id);
    rows.push(owner.status === "unknown"
      ? { label: "Owner", value: "Unknown", status: "unknown" }
      : this.buildKnownOwnerTooltipRow(Number(owner.value), owner.status, formatIntelFreshness(owner, this.clockYear)));
    return rows;
  }

  private buildIntelTooltipRow<T>(
    label: string,
    field: IntelValue<T>,
    format: (value: T) => string,
  ): GalaxySystemTooltipRow {
    if (field.status === "unknown") return { label, value: "Unknown", status: "unknown" };
    return {
      label,
      value: format(field.value),
      status: field.status,
      freshness: formatIntelFreshness(field, this.clockYear),
    };
  }

  private buildKnownOwnerTooltipRow(
    ownerId: number,
    status: "current" | "stale",
    freshness: string | null = null,
  ): GalaxySystemTooltipRow {
    if (!Number.isInteger(ownerId) || ownerId < 0) {
      return { label: "Owner", value: "Unclaimed", status, freshness };
    }

    const factionName = this.perspective.mode === "observer"
      ? this.factions.find((faction) => faction.id === ownerId)?.name ?? "Unknown faction"
      : (() => {
          const field = getClientIntelField<string>("faction", ownerId, "name");
          return field.status === "unknown" ? "Unknown faction" : String(field.value);
        })();
    const relation = this.getEmpireRelation(ownerId);
    return {
      label: "Owner",
      value: ownerId === this.playerFactionId ? `${factionName} (You)` : factionName,
      status,
      freshness,
      tone: relation === "own" ? "friendly" : relation === "hostile" ? "hostile" : "neutral",
    };
  }

  private appendNebulaTooltipRow(rows: GalaxySystemTooltipRow[], starId: number): void {
    const nebula = findNebulaForStar(this.nebulae, starId);
    if (!nebula) return;
    rows.push({
      label: "Nebula",
      value: NEBULA_DEFINITIONS[nebula.kind].label,
      status: "current",
    });
  }

  private formatStarType(type: unknown): string {
    const value = String(type);
    return /^[BAFGKM]$/.test(value) ? `${value}-class star` : value;
  }

  private tryEnterSystemAtPointer(): boolean {
    const nearestStar = this.findNearestStarAtPointer();
    if (!nearestStar) return false;
    this.requestEnterSystem(nearestStar);
    return true;
  }

  private updateSelectedFleetIds(fleetId: string | null, shiftKey: boolean): void {
    if (!shiftKey) this.selectedFleetIds.clear();
    if (fleetId) this.selectedFleetIds.add(fleetId);
    this.options.onSelectedFleetIdsChange?.(Array.from(this.selectedFleetIds));
  }

  private clearFleetSelection(clearPanel = true): void {
    this.selectedFleetIds.clear();
    this.shipIconCycleKey = null;
    this.shipIconCycleIndex = 0;
    this.selectedShip = false;
    this.selectedCommandShipStarId = -1;
    this.selectedCommandShipId = null;
    this.clearShipAction();
    if (clearPanel) this.selectionPanel?.clear();
    this.options.onSelectedFleetIdsChange?.([]);
  }

  private renderSelectedFleetPanels(): void {
    if (!this.active || !this.selectionPanel || this.selectedFleetIds.size === 0) return;
    this.selectionPanel.clear();
    let append = false;
    for (const fleetId of this.selectedFleetIds) {
      const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
      if (!fleet) continue;
      this.selectionPanel.select(this.createFleetSelectionData(fleet), append);
      append = true;
      if (!this.selectedCommandShipId) {
        this.selectedShip = true;
        this.selectedCommandShipStarId = fleet.currentStarId;
        this.selectedCommandShipId = fleet.id;
      }
    }
    if (!append) {
      this.clearFleetSelection(false);
    }
  }

  private createFleetSelectionData(fleet: ServerFleet): SelectionData {
    const owner = this.factions.find((faction) => faction.id === fleet.ownerId) ?? null;
    const canCommand = this.isOwnShipOwner(owner?.id ?? null) && !fleet.stationaryStarbaseId;
    const fleetShips = this.getShipsForFleet(fleet.id);
    const fleetSize = fleet.shipIds.length || fleetShips.length || 1;
    const defense = this.getFleetDefense(fleet.id);
    const engaged = fleet.combatStatus === "engaging" || fleet.combatStatus === "firing" || fleet.combatStatus === "retreating";
    const actions = this.getFleetActions(fleet);
    return {
      type: "fleet",
      id: fleet.id,
      readoutId: this.formatFleetReadoutId(fleet),
      name: fleet.stationaryStarbaseId
        ? `${owner?.name ?? "Unidentified"} Defense Platforms`
        : owner ? `${owner.name} Fleet` : "Unidentified Fleet",
      hp: defense.hull,
      maxHp: defense.maxHull,
      shield: defense.shield,
      maxShield: defense.maxShield,
      armor: defense.armor,
      maxArmor: defense.maxArmor,
      hull: defense.hull,
      maxHull: defense.maxHull,
      shipCount: fleetSize,
      ships: this.createSelectionShipRows(fleet, owner),
      class: fleet.stationaryStarbaseId ? `${fleetSize} Stationary Platform${fleetSize === 1 ? "" : "s"}` : fleetSize === 1 ? "Single-Ship Fleet" : `${fleetSize} Ships`,
      status: engaged ? fleet.combatStatus : this.formatSelectionFleetStatus(fleet),
      detail: canCommand
        ? this.formatFleetNavigationDetail(fleet)
        : "Foreign fleet. Command controls unavailable.",
      movement: this.createFleetMovementSelectionData(fleet),
      ownerName: owner?.name ?? "Unknown",
      ownerColor: owner?.color,
      canCommand,
      actions: canCommand ? actions : undefined,
      engagementRule: fleet.combatSettings.engagementRule ?? "defendSystem",
      doctrine: fleet.combatSettings.doctrine ?? "line",
      retreatPreset: fleet.combatSettings.retreatPreset ?? "preserveFleet",
      repairTargets: this.getShipsForFleet(fleet.id).some((ship) => ship.shipKind === "constructionShip") ? this.getFieldRepairTargets(fleet) : undefined,
      activeRepairTargetFleetId: fleet.repairOrder?.targetFleetId ?? null,
      repairStatus: fleet.repairOrder ? `${fleet.repairOrder.stage}${fleet.combatStatus !== "idle" ? " (paused during combat)" : ""}` : null,
      leader: this.getAssignedLeader("fleet", fleet.id),
    };
  }

  private createFleetMovementSelectionData(fleet: ServerFleet | null): SelectionData["movement"] {
    if (!fleet?.movementPlan) return undefined;
    const destination = fleet.movementPlan.destinationPlanetId
      ? this.findPlanetName(fleet.movementPlan.destinationPlanetId)
      : (fleet.movementPlan.destinationOrbitTarget
        ? this.formatOrbitTargetName(fleet.movementPlan.destinationOrbitTarget)
        : this.getStarName(fleet.movementPlan.destinationStarId));
    return {
      destination,
      startedYear: fleet.movementPlan.startedAtYear,
      arrivalYear: fleet.movementPlan.endsAtYear,
      darkMatterBoostActive: fleet.darkMatterBoostActive === true,
    };
  }

  private createSelectionShipRows(fleet: ServerFleet, owner: FactionInfo | null): SelectionShipData[] {
    const order = new Map(fleet.shipIds.map((shipId, index) => [shipId, index]));
    return this.getShipsForFleet(fleet.id)
      .slice()
      .sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER))
      .map((ship, index) => {
        const hull = SHIP_HULL_DEFINITIONS[ship.shipKind];
        const design = ship.designId
          ? this.shipDesigns.find((candidate) => candidate.id === ship.designId && candidate.ownerId === ship.ownerId)
          : undefined;
        const shipCode = `${this.formatFactionShipPrefix(owner, ship.ownerId)}S-${String(index + 1).padStart(2, "0")}`;
        return {
          id: ship.id,
          shipKind: ship.shipKind,
          name: `${shipCode} ${this.formatShipDisplayName(design, hull?.baseClassName ?? hull?.label ?? ship.shipKind)}`,
          designName: design?.name ?? `${hull?.baseClassName ?? hull?.label ?? ship.shipKind}-class`,
          className: hull?.label ?? this.formatPolicyLikeValue(ship.shipKind),
          shield: ship.shield,
          maxShield: ship.maxShield,
          armor: ship.armor,
          maxArmor: ship.maxArmor,
          hull: ship.hull,
          maxHull: ship.maxHull,
          ownerColor: owner?.color,
        };
      });
  }

  private formatFleetReadoutId(fleet: ServerFleet): string {
    return `CF-${String(fleet.ownerId + 1).padStart(3, "0")}`;
  }

  private formatFactionShipPrefix(owner: FactionInfo | null, ownerId: number): string {
    const colorMatch = owner?.name.match(/^Color\s+(\d+)$/i);
    if (colorMatch) return `C${colorMatch[1]}`;
    if (owner?.name) {
      const initials = owner.name
        .split(/\s+/)
        .map((part) => part[0])
        .join("")
        .replace(/[^a-z0-9]/gi, "")
        .slice(0, 2)
        .toUpperCase();
      if (initials) return initials;
    }
    return `F${ownerId + 1}`;
  }

  private formatShipDisplayName(design: ShipDesign | undefined, fallback: string): string {
    const raw = design?.name ?? fallback;
    const withoutClass = raw
      .replace(/-class\s+.*/i, "")
      .replace(/\s+class\s+.*/i, "")
      .trim();
    return withoutClass || raw;
  }

  private formatSelectionFleetStatus(fleet: ServerFleet): string {
    if (fleet.retreatState) return fleet.retreatState.status;
    switch (fleet.phase) {
      case "departingSystem":
        return "departing";
      case "arrivingSystem":
        return "arriving";
      case "buildingStarbase":
        return "building";
      case "jumpingHyperlane":
        return "in transit";
      case "movingSystem":
        if (fleet.orderType === "colonize") return "colonizing";
        return fleet.orderType === "merge" ? "merging" : "maneuvering";
      case "orbiting":
      case "orbitingPlanet":
        return "orbiting";
      case "idle":
      default:
        return fleet.orbitTarget || fleet.orbitTargetPlanetId ? "orbiting" : "operational";
    }
  }

  private formatPolicyLikeValue(value: string): string {
    return value
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (char) => char.toUpperCase());
  }

  private requestEnterSystem(star: StarData): void {
    if (this.isNavigating || !this.canVisit(star.id)) return;
    this.isNavigating = true;
    Promise.resolve(this.onEnterSystem(star))
      .catch((err) => console.error("Failed to open system view", err))
      .finally(() => {
        this.isNavigating = false;
      });
  }

  private handleIconClick(type: GalaxyIconClickType, shiftKey: boolean, starId?: number): void {
    if (type === "ship") {
      const shipStarId = starId ?? this.playerShipStarId;
      this.selectFleetFromIcon(this.getFleetForStarId(shipStarId), shipStarId, shiftKey);
      return;
    }

    if (type === "starbase") {
      if (!shiftKey) {
        this.clearFleetSelection(false);
      }
      if (starId !== undefined) {
        this.openStarbasePanelForStar(starId);
      }
      return;
    }

    if (type === "habitedPlanet" && starId !== undefined) {
      if (!shiftKey) this.clearFleetSelection();
      if (this.options.onOpenHabitedPlanet) {
        void Promise.resolve(this.options.onOpenHabitedPlanet(starId))
          .catch((error) => console.error("Failed to open habited planet details", error));
        return;
      }
      this.showFirstHabitedPlanet(starId);
    }
  }

  /**
   * Resolve a ship-icon click to a concrete fleet, cycling through every fleet
   * sharing a system on repeated clicks of the same icon.
   */
  private handleShipIconClick(fleetIds: string[], shiftKey: boolean): void {
    const available = fleetIds.filter((id) => this.serverFleets.some((fleet) => fleet.id === id));
    if (available.length === 0) {
      // Fallback for the synthetic player ship (observer / no server fleets).
      this.handleIconClick("ship", shiftKey, this.playerShipStarId);
      return;
    }

    const key = available.join(",");
    if (key === this.shipIconCycleKey && !shiftKey) {
      this.shipIconCycleIndex = (this.shipIconCycleIndex + 1) % available.length;
    } else {
      this.shipIconCycleKey = key;
      this.shipIconCycleIndex = 0;
    }

    const fleet = this.serverFleets.find((candidate) => candidate.id === available[this.shipIconCycleIndex]) ?? null;
    this.selectFleetFromIcon(fleet, fleet?.currentStarId ?? this.playerShipStarId, shiftKey);
  }

  private selectFleetFromIcon(serverFleet: ServerFleet | null, shipStarId: number, shiftKey: boolean): void {
    const owner = serverFleet
      ? this.factions.find((faction) => faction.id === serverFleet.ownerId) ?? null
      : this.getShipOwnerForStarId(shipStarId);
    const ownerId = owner?.id ?? null;
    const canCommand = this.isOwnShipOwner(ownerId) && !serverFleet?.stationaryStarbaseId;
    const fleetShips = this.getShipsForFleet(serverFleet?.id ?? null);
    const fleetSize = serverFleet?.shipIds.length ?? (fleetShips.length || 1);
    const defense = this.getFleetDefense(serverFleet?.id ?? null);
    const engaged = serverFleet?.combatStatus === "engaging"
      || serverFleet?.combatStatus === "firing"
      || serverFleet?.combatStatus === "retreating";
    const actions = this.getFleetActions(serverFleet);

    if (canCommand) {
      this.selectedShip = true;
      this.selectedCommandShipStarId = shipStarId;
      this.selectedCommandShipId = serverFleet?.id ?? null;
      this.updateSelectedFleetIds(serverFleet?.id ?? null, shiftKey);
    } else if (!shiftKey) {
      this.selectedShip = false;
      this.selectedCommandShipStarId = -1;
      this.selectedCommandShipId = null;
      this.clearShipAction();
      this.updateSelectedFleetIds(null, false);
    }

    this.selectionPanel.select(
      {
        type: "fleet",
        id: serverFleet?.id ?? String(shipStarId),
        readoutId: serverFleet ? this.formatFleetReadoutId(serverFleet) : `SYS-${String(shipStarId).padStart(3, "0")}`,
        name: serverFleet?.stationaryStarbaseId
          ? `${owner?.name ?? "Unidentified"} Defense Platforms`
          : owner ? `${owner.name} Fleet` : "Unidentified Fleet",
        hp: defense.hull,
        maxHp: defense.maxHull,
        shield: defense.shield,
        maxShield: defense.maxShield,
        armor: defense.armor,
        maxArmor: defense.maxArmor,
        hull: defense.hull,
        maxHull: defense.maxHull,
        shipCount: fleetSize,
        ships: serverFleet ? this.createSelectionShipRows(serverFleet, owner) : [],
        class: serverFleet?.stationaryStarbaseId ? `${fleetSize} Stationary Platform${fleetSize === 1 ? "" : "s"}` : fleetSize === 1 ? "Single-Ship Fleet" : `${fleetSize} Ships`,
        status: engaged
          ? serverFleet?.combatStatus ?? "engaged"
          : serverFleet
            ? this.formatSelectionFleetStatus(serverFleet)
            : this.playerShipTransit && shipStarId === this.playerShipStarId ? "Moving" : "Operational",
        detail: serverFleet?.stationaryStarbaseId
          ? "Anchored starbase defense group. Platforms engage hostile contacts automatically."
          : canCommand
          ? this.formatFleetNavigationDetail(serverFleet)
          : "Foreign fleet. Command controls unavailable.",
        movement: this.createFleetMovementSelectionData(serverFleet),
        ownerName: owner?.name ?? "Unknown",
        ownerColor: owner?.color,
        canCommand,
        actions: canCommand ? actions : undefined,
        engagementRule: serverFleet?.combatSettings.engagementRule ?? "defendSystem",
        doctrine: serverFleet?.combatSettings.doctrine ?? "line",
        retreatPreset: serverFleet?.combatSettings.retreatPreset ?? "preserveFleet",
        repairTargets: serverFleet && this.getShipsForFleet(serverFleet.id).some((ship) => ship.shipKind === "constructionShip") ? this.getFieldRepairTargets(serverFleet) : undefined,
        activeRepairTargetFleetId: serverFleet?.repairOrder?.targetFleetId ?? null,
        repairStatus: serverFleet?.repairOrder ? `${serverFleet.repairOrder.stage}${serverFleet.combatStatus !== "idle" ? " (paused during combat)" : ""}` : null,
        leader: serverFleet ? this.getAssignedLeader("fleet", serverFleet.id) : null,
      },
      shiftKey,
    );
  }

  /**
   * Build the galaxy ship icons for this frame from the authoritative server
   * fleets. Fleets sharing a system collapse into one (cyclable) icon; fleets in
   * a hyperlane get their own icon nudged clear of both endpoints.
   */
  private buildGalaxyShipIcons(): GalaxyShipIcon[] {
    const icons: GalaxyShipIcon[] = [];
    const year = this.getClockYearEstimate();
    const stationaryByStar = new Map<number, ServerFleet[]>();

    for (const fleet of this.serverFleets) {
      const transit = this.getFleetGalaxyTransit(fleet, year);
      if (transit) {
        const from = this.stars[transit.fromStarId];
        const to = this.stars[transit.toStarId];
        if (!from || !to) continue;
        if (fleet.ownerId !== this.playerFactionId && !this.isStarKnownToPerspective(transit.fromStarId)
          && !this.isStarKnownToPerspective(transit.toStarId)) continue;

        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const length = Math.hypot(dx, dz) || 1;
        // Keep the icon away from both systems so it never overlaps a parked ship.
        const clearanceFraction = Math.min(0.45, SHIP_ICON_TRANSIT_MIN_CLEARANCE / length);
        const t = Math.min(Math.max(transit.progress, clearanceFraction), 1 - clearanceFraction);
        icons.push({
          fleetIds: [fleet.id],
          x: from.x + dx * t,
          z: from.z + dz * t,
          color: this.getFleetIconColor(fleet),
          moving: true,
          selected: this.selectedFleetIds.has(fleet.id),
        });
        continue;
      }

      const starId = fleet.currentStarId;
      if (starId < 0) continue;
      const list = stationaryByStar.get(starId);
      if (list) list.push(fleet);
      else stationaryByStar.set(starId, [fleet]);
    }

    for (const [starId, fleets] of stationaryByStar) {
      const star = this.stars[starId];
      if (!star) continue;
      fleets.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const colorFleet = fleets.find((fleet) => fleet.ownerId === this.playerFactionId) ?? fleets[0];
      icons.push({
        fleetIds: fleets.map((fleet) => fleet.id),
        x: star.x, starId: star.id,
        z: star.z,
        color: this.getFleetIconColor(colorFleet),
        moving: false,
        selected: fleets.some((fleet) => this.selectedFleetIds.has(fleet.id)),
      });
    }

    // Fallback: synthetic player ship when the snapshot has no server fleets.
    if (this.serverFleets.length === 0
      && this.playerShipStarId >= 0
      && this.isStarKnownToPerspective(this.playerShipStarId)) {
      const star = this.stars[this.playerShipStarId];
      if (star) {
        const owner = this.factions[this.playerFactionId] ?? this.factions[0] ?? null;
        icons.push({
          fleetIds: [],
          x: star.x, starId: star.id,
          z: star.z,
          color: owner?.color ?? [1, 1, 1],
          moving: false,
        });
      }
    }

    return icons;
  }

  private getFleetIconColor(fleet: ServerFleet): [number, number, number] {
    if (getClientIntelField("fleet", fleet.id, "existence").status === "stale") return [0.48, 0.52, 0.54];
    const owner = this.factions.find((faction) => faction.id === fleet.ownerId);
    return owner?.color ?? [1, 1, 1];
  }

  /** Active hyperlane transit for a fleet at `year`, or null if it is in-system. */
  private getFleetGalaxyTransit(
    fleet: ServerFleet,
    year: number,
  ): { fromStarId: number; toStarId: number; progress: number } | null {
    if (fleet.movementPlan) {
      const segment = fleet.movementPlan.segments.find((candidate) => (
        candidate.kind === "hyperlane"
        && year >= candidate.startYear
        && year < candidate.endYear
      ));
      if (segment) {
        return {
          fromStarId: segment.fromStarId,
          toStarId: segment.toStarId,
          progress: clamp((year - segment.startYear) / Math.max(0.000001, segment.endYear - segment.startYear), 0, 1),
        };
      }
    }
    if (fleet.hyperlanePosition) return fleet.hyperlanePosition;
    if (fleet.phase === "jumpingHyperlane") {
      const fromStarId = fleet.route[fleet.routeIndex];
      const toStarId = fleet.route[fleet.routeIndex + 1];
      if (fromStarId !== undefined && toStarId !== undefined) {
        const elapsedDays = (year - fleet.phaseStartedAtYear) * GAME_DAYS_PER_YEAR;
        const progress = fleet.phaseDurationDays > 0 ? clamp(elapsedDays / fleet.phaseDurationDays, 0, 1) : 0;
        return { fromStarId, toStarId, progress };
      }
    }
    return null;
  }

  private getFleetRouteStarIds(fleet: ServerFleet): number[] {
    const year = this.getClockYearEstimate();
    if (fleet.movementPlan) {
      const hops = fleet.movementPlan.segments.filter((segment) => (
        segment.kind === "hyperlane" && segment.endYear > year
      ));
      if (hops.length === 0) return [];
      const ids: number[] = [hops[0].fromStarId];
      for (const hop of hops) ids.push(hop.toStarId);
      return ids;
    }
    if (fleet.route.length > 1 && fleet.routeIndex < fleet.route.length - 1) {
      return fleet.route.slice(fleet.routeIndex);
    }
    return [];
  }

  private showFirstHabitedPlanet(starId: number): void {
    this.clearFleetSelection();
    const star = this.stars[starId];
    const planet = star?.system.planets.find((candidate) => candidate.isHabited === true);
    if (!star || !planet) return;
    const planetState = this.getPlanetState(planet.id);
    this.objectPanel.show({
      kind: "planet",
      objectId: planet.id,
      name: planet.name,
      subtitle: `${star.name} System`,
      isHabited: planet.isHabited === true,
      objectDetails: planet.objectDetails,
      planetState,
      imageUrl: this.getPlanetTextureUrl(planet),
      accentColor: "rgba(102, 236, 199, 0.95)",
      technology: this.options.technology,
      assignedLeader: this.getAssignedLeader("planet", planet.id),
      canManageLeaders: this.starOwnership[star.id] === this.playerFactionId,
      onPlanetCommand: (command) => this.options.onPlanetCommand?.(command),
      onClose: (objectId, kind) => {
        if (kind === "planet") this.options.onReleasePlanetDetails?.(objectId);
      },
    });
  }

  private openStarbasePanelForStar(starId: number): void {
    this.clearFleetSelection();
    const star = this.stars[starId];
    if (!star) return;
    const starbase = this.starbases.find((candidate) => candidate.starId === starId);
    const ownerId = starbase?.ownerId ?? this.starOwnership[starId] ?? -1;
    const owner = this.factions.find((faction) => faction.id === ownerId) ?? null;

    this.starbasePanel.show({
      id: starbase?.id ?? `starbase-${starId}`,
      name: `${star.name} Station`,
      systemName: `${star.name} System`,
      ownerName: owner?.name,
      ownerColor: owner?.color,
      status: starbase?.status ?? "online",
      power: this.formatStarbasePower(starbase),
      fleets: this.serverFleets,
      ships: this.serverShips,
      shipDesigns: this.shipDesigns,
      technology: this.options.technology,
      nebulaKind: findNebulaForStar(this.nebulae, starId)?.kind ?? null,
      onStarbaseCommand: (command) => this.options.onPlanetCommand?.(command),
      onClose: (starbaseId) => this.options.onReleaseStarbaseDetails?.(starbaseId),
    });
    if (starbase) {
      void this.options.onRequestStarbaseDetails?.(starbase.id).then((detail) => {
        if (detail) this.starbasePanel.refreshStarbase(detail);
      });
    }
  }

  private formatStarbasePower(starbase?: ServerStarbaseSummary): string {
    if (!starbase) return "0K";
    const power = computeStarbasePower(starbase);
    return power >= 1_000_000 ? `${(power / 1_000_000).toFixed(1)}M` : `${Math.round(power / 1000)}K`;
  }

  private getPlanetState(planetId: string): PlanetState | undefined {
    return this.planetStates.find((planetState) => planetState.id === planetId);
  }

  private formatFleetNavigationDetail(fleet: ServerFleet | null): string {
    if (!fleet?.movementPlan) return "Select a command, then choose a highlighted system.";
    const destination = this.createFleetMovementSelectionData(fleet)?.destination ?? this.getStarName(fleet.movementPlan.destinationStarId);
    const remainingDays = Math.max(0, (fleet.movementPlan.endsAtYear - this.getClockYearEstimate()) * GAME_DAYS_PER_YEAR);
    const remainingMinutes = remainingDays * REAL_MS_PER_GAME_DAY / 60_000;
    return `Destination: ${destination}. Time remaining: ${remainingDays.toFixed(1)} days (${remainingMinutes.toFixed(1)} minutes).`;
  }

  private getClockYearEstimate(): number {
    return this.clockYear;
  }

  private findPlanetName(planetId: string): string {
    for (const star of this.stars) {
      const planet = star.system.planets.find((candidate) => candidate.id === planetId);
      if (planet) return planet.name;
    }
    return planetId;
  }

  private getStarName(starId: number): string {
    return this.stars[starId]?.name ?? `Star ${starId}`;
  }

  private formatOrbitTargetName(target: NonNullable<ServerFleet["orbitTarget"]>): string {
    if (target.kind === "planet" && target.planetId) return this.findPlanetName(target.planetId);
    if (target.kind === "star") return this.getStarName(target.starId);
    if (target.kind === "starbase") return `${this.getStarName(target.starId)} Starbase`;
    if (target.kind === "hyperlane") {
      return target.connectedStarId !== null && target.connectedStarId !== undefined
        ? `${this.getStarName(target.starId)} Hyperlane to ${this.getStarName(target.connectedStarId)}`
        : `${this.getStarName(target.starId)} Hyperlane`;
    }
    if (target.kind === "fleet") return "Fleet rendezvous";
    return this.getStarName(target.starId);
  }

  private getPlanetTextureUrl(planet: PlanetConfig): string {
    const cfg = PLANET_TYPES[planet.type];
    const variation = String(planet.textureVariation + 1).padStart(2, "0");
    return `${cfg.texturePrefix}_${variation}-1024x512.webp`;
  }

  getStars(): StarData[] {
    return this.stars;
  }

  getConnectedStars(starId: number): StarData[] {
    if (starId < 0 || starId >= this.hyperlaneAdjacency.length) return [];
    const neighborIds = this.hyperlaneAdjacency[starId] ?? [];
    const out: StarData[] = [];
    for (const neighborId of neighborIds) {
      if (!this.isStarKnownToPerspective(neighborId)) continue;
      const star = this.stars[neighborId];
      if (star) out.push(star);
    }
    return out;
  }


  setHyperlanesVisible(visible: boolean): void { this.hyperlanesVisible = visible; }
  setCenterCloudVisible(visible: boolean): void { this.centerCloudVisible = visible; }
  setStarsVisible(visible: boolean): void { this.starsVisible = visible; }
  setBloomEnabled(enabled: boolean): void { this.bloomEnabled = enabled; }
  setOwnershipVisible(visible: boolean): void { this.ownershipVisible = visible; }

  setVisibleStarIds(starIds: Iterable<number> | null): void {
    const previousVisibleStarIds = this.visibleStarIds ? new Set(this.visibleStarIds) : null;
    this.explicitVisibleStarIds = starIds ? new Set(starIds) : null;
    this.updateVisibilityFromPerspective();
    const visibilityChanged = !this.areVisibleStarSetsEqual(previousVisibleStarIds, this.visibleStarIds);
    if (!visibilityChanged) return;

    this.dirty = true;
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setKnownStarIds(starIds: Iterable<number> | null): void {
    const previousKnownStarIds = this.knownStarIds ? new Set(this.knownStarIds) : null;
    this.explicitKnownStarIds = starIds ? new Set(starIds) : null;
    this.updateVisibilityFromPerspective();
    const knownChanged = !this.areVisibleStarSetsEqual(previousKnownStarIds, this.knownStarIds);
    if (!knownChanged) return;

    this.dirty = true;
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setPlayerShipState(starId: number, transit: GalaxyShipTransit | null): void {
    this.playerShipStarId = starId;
    this.playerShipTransit = transit;
  }

  setServerShips(ships: ServerShip[]): void {
    this.serverShips = ships;
    this.starbasePanel?.refreshMilitaryContext(this.serverFleets, this.serverShips, this.shipDesigns);
    if (this.selectedFleetIds.size > 0) this.renderSelectedFleetPanels();
  }

  setShipDesigns(shipDesigns: ShipDesign[]): void {
    this.shipDesigns = shipDesigns;
    this.starbasePanel?.refreshMilitaryContext(this.serverFleets, this.serverShips, this.shipDesigns);
    if (this.selectedFleetIds.size > 0) this.renderSelectedFleetPanels();
  }

  setFactions(factions: FactionInfo[]): void {
    this.factions = factions;
    this.refreshEmpireRelationshipVisuals();
    if (this.selectedFleetIds.size > 0) this.renderSelectedFleetPanels();
  }

  private getFieldRepairTargets(constructionFleet: ServerFleet): Array<{ fleetId: string; label: string }> {
    return this.serverFleets
      .filter((fleet) => fleet.id !== constructionFleet.id && fleet.currentStarId === constructionFleet.currentStarId)
      .filter((fleet) => this.getShipsForFleet(fleet.id).some((ship) => ship.hull < ship.maxHull || ship.armor < ship.maxArmor || ship.shield < ship.maxShield || ship.subsystemState?.engineDisabled || (ship.subsystemState?.disabledWeaponKeys.length ?? 0) > 0))
      .map((fleet) => ({ fleetId: fleet.id, label: `${this.factions.find((faction) => faction.id === fleet.ownerId)?.name ?? "Unknown"} · ${fleet.id}` }));
  }

  setServerFleets(fleets: ServerFleet[]): void {
    this.serverFleets = fleets;
    this.starbasePanel?.refreshMilitaryContext(this.serverFleets, this.serverShips, this.shipDesigns);
    if (this.selectedCommandShipId && !fleets.some((fleet) => fleet.id === this.selectedCommandShipId)) {
      this.selectedShip = false;
      this.selectedCommandShipStarId = -1;
      this.selectedCommandShipId = null;
      this.clearShipAction();
    }
    let selectionChanged = false;
    for (const fleetId of Array.from(this.selectedFleetIds)) {
      if (!fleets.some((fleet) => fleet.id === fleetId)) {
        this.selectedFleetIds.delete(fleetId);
        selectionChanged = true;
      }
    }
    if (selectionChanged && this.active) {
      this.options.onSelectedFleetIdsChange?.(Array.from(this.selectedFleetIds));
    }
    if (this.selectedFleetIds.size > 0) {
      this.renderSelectedFleetPanels();
    } else if (selectionChanged && this.active) {
      this.selectionPanel?.clear();
    }
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setClockYear(year: number): void {
    this.clockYear = year;
    if (!this.active) return;
    this.selectionPanel?.setClockYear(year);
    this.objectPanel?.setClockYear(year);
  }

  selectFleetById(fleetId: string): boolean {
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet) return false;
    this.selectedFleetIds = new Set([fleetId]);
    this.selectedShip = true;
    this.selectedCommandShipStarId = fleet.currentStarId;
    this.selectedCommandShipId = fleet.id;
    this.options.onSelectedFleetIdsChange?.([fleetId]);
    this.renderSelectedFleetPanels();
    return true;
  }

  startFleetAction(fleetId: string, action: ShipAction): void {
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet) return;
    this.selectedFleetIds = new Set([fleetId]);
    this.selectedShip = true;
    this.selectedCommandShipStarId = fleet.currentStarId;
    this.selectedCommandShipId = fleet.id;
    this.options.onSelectedFleetIdsChange?.([fleetId]);
    this.renderSelectedFleetPanels();
    this.beginShipAction(action);
  }

  setPlanetStates(planetStates: PlanetState[]): void {
    this.planetStates = planetStates;
    applyPlanetStatesToStars(this.stars, planetStates);
    for (const planetState of planetStates) {
      const planet = this.stars[planetState.starId]?.system.planets[planetState.planetIndex];
      if (planet) {
        this.objectPanel?.refreshPlanetState(planet.id, planetState, planet.objectDetails, planet.isHabited === true);
      }
    }
    if (!this.hasExplicitHabitedPlanetSystemIds) {
      const habitedSystemIds = this.stars
        .filter((star) => star.system.planets.some((planet) => planet.isHabited === true))
        .map((star) => star.id);
      this.inhabited = new Set(habitedSystemIds);
    }
  }

  setHabitedPlanetSystemIds(starIds: Iterable<number>): void {
    this.hasExplicitHabitedPlanetSystemIds = true;
    this.inhabited = new Set(starIds);
  }

  setTechnology(technology: FactionTechnologyView | null): void {
    this.options.technology = technology;
  }

  setLeaders(leaders: LeaderState[]): void {
    this.leaders = leaders;
    if (this.selectedFleetIds.size > 0) this.renderSelectedFleetPanels();
    const currentObjectId = this.objectPanel?.getCurrentObjectId();
    if (currentObjectId && this.objectPanel?.getCurrentKind() === "planet") {
      this.objectPanel.refreshAssignedLeader(
        currentObjectId,
        this.getAssignedLeader("planet", currentObjectId),
      );
    }
    if (this.objectPanel) {
      for (const planetState of this.planetStates) {
        const planet = this.stars[planetState.starId]?.system.planets[planetState.planetIndex];
        if (planet) {
          this.objectPanel.refreshAssignedLeader(
            planet.id,
            this.getAssignedLeader("planet", planet.id),
            planetState.ownerId === this.playerFactionId,
          );
        }
      }
    }
  }

  private getAssignedLeader(kind: "planet" | "fleet", targetId: string): LeaderState | null {
    return this.leaders.find((leader) => (
      leader.status === "recruited"
      && leader.assignment?.kind === kind
      && leader.assignment.targetId === targetId
    )) ?? null;
  }

  showPlanetDetails(star: StarData, planet: PlanetConfig, planetState: PlanetState, interactive = true): void {
    this.objectPanel.show({
      kind: "planet",
      objectId: planet.id,
      name: planet.name,
      subtitle: `${star.name} System`,
      isHabited: planet.isHabited === true,
      objectDetails: planet.objectDetails,
      planetState,
      imageUrl: this.getPlanetTextureUrl(planet),
      accentColor: "rgba(102, 236, 199, 0.95)",
      technology: this.options.technology,
      assignedLeader: this.getAssignedLeader("planet", planet.id),
      canManageLeaders: interactive && this.starOwnership[star.id] === this.playerFactionId,
      onPlanetCommand: interactive ? (command) => this.options.onPlanetCommand?.(command) : undefined,
      onClose: (objectId, kind) => {
        if (kind === "planet") this.options.onReleasePlanetDetails?.(objectId);
      },
    });
  }

  isShowingPlanetDetails(planetId: string): boolean {
    return this.objectPanel.isShowing(planetId, "planet");
  }

  refreshPlanetDetails(planet: PlanetConfig, planetState: PlanetState): void {
    const nextPlanetStates = this.planetStates.filter((candidate) => candidate.id !== planetState.id);
    nextPlanetStates.push(planetState);
    this.planetStates = nextPlanetStates;
    if (this.stars[planetState.starId]?.system.planets[planetState.planetIndex]) {
      this.stars[planetState.starId].system.planets[planetState.planetIndex] = planet;
    }
    applyPlanetStatesToStars(this.stars, this.planetStates);
    this.objectPanel?.refreshPlanetState(
      planet.id,
      planetState,
      planet.objectDetails,
      planet.isHabited === true,
    );
  }

  setStarbaseSystemIds(starIds: Iterable<number>): void {
    this.starbaseSystemIds = new Set(starIds);
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setPromotedStarbaseSystemIds(starIds: Iterable<number>): void {
    this.promotedStarbaseSystemIds = new Set(starIds);
  }

  setServerStarbases(starbases: ServerStarbaseSummary[]): void {
    this.starbases = starbases;
    this.setPromotedStarbaseSystemIds(this.getPromotedStarbaseSystemIds());
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  refreshStarbaseDetails(starbase: ServerStarbase): void {
    this.starbasePanel?.refreshStarbase(starbase);
  }

  private getPromotedStarbaseSystemIds(): number[] {
    return this.starbases
      .filter((starbase) => starbase.status === "online" && starbase.level !== "outpost")
      .map((starbase) => starbase.starId);
  }

  setStarOwnership(starId: number, owner: number): void {
    if (starId < 0 || starId >= this.starOwnership.length) return;
    this.starOwnership[starId] = owner;
    this.dirty = true;
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setStarOwnerships(ownerByStar: number[]): void {
    if (
      ownerByStar.length === this.starOwnership.length
      && ownerByStar.every((owner, index) => owner === this.starOwnership[index])
    ) {
      return;
    }

    this.starOwnership = ownerByStar.slice(0, this.stars.length);
    while (this.starOwnership.length < this.stars.length) {
      this.starOwnership.push(-1);
    }
    this.dirty = true;
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  setDiplomacyMovement(diplomacy: DiplomacyMovementPayload | undefined): void {
    this.applyDiplomacyMovement(diplomacy);
    this.refreshEmpireRelationshipVisuals();
    if (this.activeShipAction) {
      this.targetableStarIds = this.getReachableStarIds(this.activeShipAction);
    }
  }

  private applyDiplomacyMovement(diplomacy: DiplomacyMovementPayload | undefined): void {
    this.openBorderFactionIds = new Set(diplomacy?.openBorderFactionIds ?? []);
    this.warFactionIds = new Set(diplomacy?.warFactionIds ?? []);
  }

  private getEmpireRelation(ownerFactionId: number): EmpireSystemRelation {
    return getEmpireSystemRelation(ownerFactionId, this.playerFactionId, this.warFactionIds);
  }


  private refreshEmpireRelationshipVisuals(): void {
    this.dirty = true;
  }

  dispose(): void {
    this.contextMenu.dispose();
    this.closeBuildPicker();
    this.selectionPanel.clear();
    this.objectPanel.dispose();
    this.starbasePanel.dispose();
    this.systemTooltip?.dispose();
    this.labels.dispose();
  }
}
