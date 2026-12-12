import { STARBASE_MODEL_DEFINITIONS } from "../data/Starbase";
import { PLANET_TYPES, applyPlanetStatesToStars, type PlanetConfig, type StarData, type StarType } from "../data/StarMap";
import type { NebulaRegion } from "../data/Nebula";
import {
  getSystemFleetStagingPosition, getHyperlaneExitSystemPosition, getSystemStarOrbitPosition,
  getSystemStarbasePosition, getSystemStarbaseOrbitPosition, normalizeSystemStarbasePosition, SYSTEM_FLEET_Y,
} from "../data/SystemCoordinates";
import { getCanvasPoint } from "./shared/pointerMath";
import { SystemLabelOverlay, type SystemLabelOverlayItem } from "./system/SystemLabelOverlay";
import { SpatialIndex, type VisualObject } from "../engine/SpatialIndex";
import { BattleEffects } from "../engine/BattleEffects";
import { Solar, solarRadius } from "../engine/Solar";
import { FleetLayer } from "../engine/FleetLayer";
import { smooth, Vec3 } from "../engine/math";
import type { Universe } from "../engine/Universe";
import type { Frame } from "../engine/Frame";
import type { Subject } from "../engine/Flight";
import type { ShipAction } from "../game/GameplayTypes";
import { GAME_START_YEAR } from "../game/GameTime";
import { getFleetTacticalRadius } from "../game/tacticalFormation";
import type { SystemPosition } from "../data/SystemCoordinates";
import type { FactionEconomyState, PlanetState } from "../data/Economy";
import { getPlanetColonizationEligibility } from "../data/Colonization";
import type { LeaderState } from "../data/Leaders";
import type { SpeciesState } from "../data/Species";
import type { ArmyUnit, GroundBattleState } from "../data/Armies";
import type { FactionInfo } from "../data/Factions";
import { OUTPOST_CONSTRUCTION_COST, STARBASE_LEVEL_DEFINITIONS } from "../data/Starbase";
import { SHIP_HULL_DEFINITIONS } from "../data/ShipDesigns";
import type { ShipDesign } from "../data/ShipDesigns";
import type {
  ClientCommand,
  DiplomacyMovementPayload,
  FleetOrbitTarget,
  ServerFleet,
  ServerShip,
  ServerStarbase,
  ServerStarbaseSummary,
  SystemDetailPayload,
} from "../game/GameProtocol";
import type { FactionTechnologyView } from "../data/Technology";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { CelestialObjectPanel } from "../ui/CelestialObjectPanel";
import { SelectionPanel } from "../ui/SelectionPanel";
import type { FleetPolicyControl, FleetPolicyValue, SelectionData, SelectionShipData } from "../ui/SelectionPanel";
import { StarbasePanel } from "../ui/StarbasePanel";
import { computeFleetPower, computeStarbasePower } from "../game/combatPower";
import type { FleetDoctrine, FleetEngagementRule, FleetRetreatPreset } from "../game/CombatTypes";
import { getClientIntelField } from "../game/ClientIntelligence";
import { SystemViewStore } from "./system/SystemViewStore";
import { ContextActionMenu } from "./shared/ContextActionMenu";
import type { ContextMenuItem } from "./shared/ContextActionMenu";
import type { PointerTarget } from "./shared/PointerTarget";

export type SystemActionTargetKind = "star" | "planet" | "starbase" | "hyperlane";

export interface SystemActionTarget {
  kind: SystemActionTargetKind;
  label: string;
  starId: number;
  position: SystemPosition;
  markerPosition: SystemPosition;
  planetId?: string;
  starbaseId?: string;
  connectedStarId?: number;
}

type ExitSystemHandler = () => void | Promise<void>;

interface TacticalFleetView {
  id: string;
  position: SystemPosition;
  tacticalRadius: number;
}

export interface SystemSceneOptions {
  nebula?: NebulaRegion | null;
  starOwnership?: number[];
  diplomacy?: DiplomacyMovementPayload;
  playerFactionId?: number;
  leaders?: LeaderState[];
  species?: SpeciesState[];
  armies?: ArmyUnit[];
  groundBattles?: GroundBattleState[];
  empirePlanetStates?: PlanetState[];
  technology?: FactionTechnologyView | null;
  factionEconomy?: FactionEconomyState | null;
  clockYear?: number;
  selectedFleetIds?: Iterable<string>;
  onSelectedFleetIdsChange?: (fleetIds: string[]) => void;
  onRequestFleetActionInGalaxy?: (fleetId: string, action: ShipAction) => void;
  onPlanetCommand?: (command: ClientCommand) => void;
  onFleetCommand?: (command: ClientCommand) => void;
  onRequestPlanetDetails?: (planetId: string) => Promise<{ planet: PlanetConfig; planetState: PlanetState; armies?: ArmyUnit[]; groundBattle?: GroundBattleState | null }>;
  onReleasePlanetDetails?: (planetId: string) => void;
  onRequestStarbaseDetails?: (starbaseId: string) => Promise<ServerStarbase | null>;
  onReleaseStarbaseDetails?: (starbaseId: string) => void;
}

const FLEET_VISUAL_STACK_KEY_SIZE = 0.18;
const FLEET_VISUAL_SEPARATION_DISTANCE = 1.05;
const SYSTEM_ACTION_MARKER_MAX_EMPTY_MOVE_RADIUS = 72;
const STAR_BANNER_DIR = "/textures/planet-banners";
const STAR_BANNER_TEXTURES: Record<StarType, string> = {
  B: `${STAR_BANNER_DIR}/Star_B_banner.webp`,
  A: `${STAR_BANNER_DIR}/Star_A_banner.webp`,
  F: `${STAR_BANNER_DIR}/Star_F_banner.webp`,
  G: `${STAR_BANNER_DIR}/Star_G_banner.webp`,
  K: `${STAR_BANNER_DIR}/Star_K_banner.webp`,
  M: `${STAR_BANNER_DIR}/Star_M_banner.webp`,
  ["M Red Giant"]: `${STAR_BANNER_DIR}/Star_M_Red_Giant_banner.webp`,
  ["T Brown Dwarf"]: `${STAR_BANNER_DIR}/Star_T_Brown_Dwarf_banner.webp`,
  ["Neutron Star"]: `${STAR_BANNER_DIR}/Star_Neutron_Star_banner.webp`,
  Pulsar: `${STAR_BANNER_DIR}/Star_Pulsar_banner.webp`,
  ["Black Hole"]: `${STAR_BANNER_DIR}/Star_Black_Hole_banner.webp`,
};


/** The local interaction layer shares the galaxy camera, canvas and clock.
 * All displayed positions come from the server timeline via SystemViewStore. */
export class SystemScene {
  private readonly index = new SpatialIndex();
  private readonly solar = new Solar(this.index);
  private readonly systemStore: SystemViewStore;
  private readonly fleets: FleetLayer;
  private readonly battle: BattleEffects;
  private readonly contextMenu = new ContextActionMenu();
  private readonly labelOverlay: SystemLabelOverlay;
  private readonly selectionPanel: SelectionPanel;
  private readonly objectPanel: CelestialObjectPanel;
  private readonly starbasePanel: StarbasePanel;
  private readonly playerFactionId: number;
  private readonly species: SpeciesState[];
  private starOwnership: number[];
  private leaders: LeaderState[];
  private factionEconomy: FactionEconomyState | null;
  private planetStates: PlanetState[];
  private warFactionIds = new Set<number>();
  private openBorderFactionIds = new Set<number>();
  private selectedFleetIds: Set<string>;
  private selectedFleetId: string | null;
  private activeFleetAction: ShipAction | null = null;
  private fleetSystemPositions: Record<string, SystemPosition>;
  private clockYear: number;
  private isExiting = false;
  private disposed = false;
  private planetPanelRequestSequence = 0;
  private hoverKey?: string;
  private starsVisible = true;
  private bloomEnabled = true;
  private labelsVisible = true;
  private rangesVisible = true;
  private footprintsVisible = false;
  private debug?: HTMLElement;
  private fleetPower = new Map<string,string>();

  private get serverFleets() { return this.systemStore.getFleets(); }
  private get serverShips() { return this.systemStore.getShips(); }
  private get shipDesigns() { return this.systemStore.getShipDesigns(); }
  private get factions() { return this.systemStore.getFactions(); }
  private get starbases() { return this.systemStore.getStarbases(); }
  private get star() { return this.systemStore.getStar(); }
  private get planetConfigs() { return this.systemStore.getPlanetConfigs(); }
  private get hyperlaneExits() { return this.systemStore.getHyperlaneExits(); }

  constructor(
    private universe: Universe,
    payload: SystemDetailPayload,
    private onExitSystem: ExitSystemHandler,
    private options: SystemSceneOptions,
  ) {
    this.clockYear = options.clockYear ?? GAME_START_YEAR;
    this.leaders = options.leaders ?? [];
    this.systemStore = new SystemViewStore({ ...payload, leaders: this.leaders }, this.clockYear);
    this.systemStore.setSelectedFleetIds(options.selectedFleetIds ?? []);
    this.selectedFleetIds = new Set(this.systemStore.getSelectedFleetIds());
    this.selectedFleetId = this.systemStore.getPrimarySelectedFleetId();
    this.playerFactionId = options.playerFactionId ?? 0;
    this.species = options.species ?? [];
    this.factionEconomy = options.factionEconomy ?? null;
    this.starOwnership = [...(options.starOwnership ?? [])];
    this.starOwnership[this.star.id] = payload.starOwnerId ?? -1;
    this.applyDiplomacyMovement(options.diplomacy);
    this.planetStates = [...payload.planetStates];
    applyPlanetStatesToStars([this.star], this.planetStates);
    this.fleetSystemPositions = this.systemStore.getFleetSystemPositions();
    this.fleets = new FleetLayer(this.index, universe.assets, this.systemStore);
    this.battle = new BattleEffects(this.fleets, strength => universe.flight.impulse(strength));
    this.battle.sync(payload.recentCombatContacts, payload.combatProjectiles ?? [], this.clockYear);
    const station = this.starbases[0];
    if (station) {
      universe.flight.frameStation(normalizeSystemStarbasePosition(station.systemPosition),
        STARBASE_MODEL_DEFINITIONS[station.level].targetSize * .5 + solarRadius(this.star) + .64);
    }
    const canvas = universe.canvas;
    this.objectPanel = new CelestialObjectPanel();
    this.selectionPanel = new SelectionPanel(canvas, {
      onShipAction: (action, selection) => this.handleSelectedFleetAction(action, selection),
      onFleetPolicyChange: (control, value, selection) => this.setFleetPolicy(control, value, selection),
      onRepairFleet: (constructionFleetId, targetFleetId) => this.options.onFleetCommand?.({ type: "repairFleet", constructionFleetId, targetFleetId }),
    });
    this.labelOverlay = new SystemLabelOverlay();
    this.renderSelectedFleetPanels();
    this.starbasePanel = new StarbasePanel();
    this.setClockYear(this.clockYear);
  }

  prepare(f: Frame): void {
    this.index.objects.clear();
    this.solar.update(this.star, this.hyperlaneExits, this.clockYear);
    this.fleetSystemPositions = this.systemStore.getFleetSystemPositions();
    this.fleets.update(f, this.getVisibleFleetViews());
  }

  draw(f: Frame, cinematic: boolean): void {
    const mix = this.universe.flight.systemMix;
    f.backgroundStars = this.starsVisible;
    f.settings.bloom &&= this.bloomEnabled;
    this.solar.draw(f, this.star, this.planetStates, mix, cinematic);
    this.fleets.draw(f, mix, this.selectedFleetIds, this.hoverKey, cinematic);
    this.battle.draw(f, this.clockYear, mix);
    if (this.debug) {
      const v = this.universe.view;
      this.debug.hidden = cinematic;
      this.debug.textContent = `${v.name}  ·  ${v.fps.toFixed(0)} fps  ·  ${Math.round(v.scale * 100)}%  ·  ${v.stats.calls} draws  ·  ${v.stats.triangles.toLocaleString()} triangles`;
    }
    if (cinematic || mix < .35) {
      this.labelOverlay.hide();
      return;
    }
    this.drawOrders(f, mix);
    const opacity = smooth(10, 48, f.camera.radius) * smooth(.54, .96, mix);
    if (!this.labelsVisible || opacity < .04) {
      this.labelOverlay.hide();
      return;
    }
    const items: SystemLabelOverlayItem[] = [];
    for (const object of this.index.objects.values()) {
      if (object.role === "ship" || !this.index.visible(f.camera, object)) continue;
      const item = this.buildLabel(object);
      if (item) items.push(item);
    }
    this.labelOverlay.draw(f.camera, items, opacity, this.hoverKey);
  }

  private drawOrders(f: Frame, mix: number): void {
    const alpha = smooth(6, 51, f.camera.radius) * mix;
    if (alpha > .01 && this.rangesVisible) {
      for (const base of this.starbases) {
        const radius = this.getStarbaseMaxWeaponRange(base);
        const point = this.index.get("starbase", base.id);
        if (point && radius > 0) f.circle(point.position, radius, [.36, .7, .95], .88, .21 * alpha, true);
      }
    }
    for (const fleet of this.serverFleets) {
      const anchor = this.index.get("fleet", fleet.id);
      if (!anchor) continue;
      if (this.footprintsVisible) f.circle(anchor.position, anchor.radius, [.19, .62, 1], 1, .54 * mix);
      if (!this.selectedFleetIds.has(fleet.id)) continue;
      if (this.rangesVisible && fleet.maxWeaponRange && alpha > .01) {
        f.circle(anchor.position, fleet.maxWeaponRange, [.06, .94, .7], .97, .44 * alpha, true);
      }
      if (!fleet.movementPlan || fleet.ownerId !== this.playerFactionId) continue;
      let start = anchor.position;
      for (const segment of fleet.movementPlan.segments) {
        if (segment.endYear <= this.clockYear) continue;
        if (segment.kind === "hyperlane" || segment.fromStarId !== this.star.id || segment.toStarId !== this.star.id) break;
        const end = Vec3.from(segment.to);
        f.line(start, end, [1, .334, .084], 1.48, mix * .88, .71);
        f.sprite(Vec3.lerp(start, end, (f.time * .5) % 1), 8, [1, .576, .08], mix);
        f.sprite(end, 11, [1, .438, .146], mix, "reticle");
        start = end;
      }
    }
    for (const target of this.getSystemActionTargets()) {
      const o = this.marker(target);
      if (!o || !this.index.visible(f.camera, o)) continue;
      const radius = f.camera.extent(o.position, o.radius);
      if (radius) f.sprite(o.position, Math.max(17, radius * 1.78), [.16, 1, .9],
        mix * (.88 + Math.sin(f.time * 4.2) * .16), "reticle");
    }
  }

  private buildLabel(object: VisualObject): SystemLabelOverlayItem | null {
    const {role, id} = object;
    const onClick = (event: MouseEvent) => this.inspect(object, event.shiftKey);
    if (role === "fleet") {
      const fleet = this.systemStore.getFleetById(id);
      if (!fleet) return null;
      if (!this.fleetPower.has(id)) this.fleetPower.set(id, this.formatFleetPower(fleet));
      const faction = this.getFaction(fleet.ownerId);
      return {
        object, priority: this.selectedFleetIds.has(id) ? 105 : fleet.ownerId === this.playerFactionId ? 98 : 82,
        text: `${this.formatFactionShipPrefix(faction, fleet.ownerId)}  ·  ${this.fleetPower.get(id)}`,
        detail: `${fleet.shipIds.length}  /  ${this.formatFleetStatus(fleet)}`,
        accent: this.factionColorCss(faction, "#9cdcf8"), onClick,
      };
    }
    if (role === "starbase") {
      const base = this.systemStore.getStarbaseById(id);
      if (!base) return null;
      return {
        object, priority: 93, text: STARBASE_LEVEL_DEFINITIONS[base.level].label,
        detail: base.status === "building" ? `Building ${Math.floor(base.buildProgress * 100)}%` : this.formatStarbasePower(base),
        accent: this.factionColorCss(this.getFaction(base.ownerId), "#fcce8b"), onClick,
      };
    }
    if (role === "star") return {object, priority: 75, text: this.star.name, accent: "#ffd79d", onClick};
    if (role === "planet") {
      const planet = this.planetConfigs.find(p => p.id === id);
      return planet ? {object, priority: planet.isHabited ? 91 : 61, text: planet.name,
        accent: planet.isHabited ? "#6df4cd" : "#bcd9eb", onClick} : null;
    }
    const gate = this.hyperlaneExits.find(exit => exit.starId === Number(id));
    return gate ? {object, priority: 32, text: "↗ " + gate.name, accent: "#87c2ff"} : null;
  }

  private inspect(object: VisualObject, append: boolean): void {
    const {role, id} = object;
    if (role === "ship" || role === "fleet") {
      const fleet = this.systemStore.getFleetById(object.fleetId ?? id);
      if (fleet) this.selectFleetFromCard(fleet, append);
    } else if (role === "planet") {
      const planet = this.planetConfigs.find(p => p.id === id);
      this.clearFleetSelection();
      if (planet) void this.showPlanetObjectPanel(planet);
    } else if (role === "starbase") {
      this.selectStarbaseById(id);
    } else if (role === "star") {
      this.clearFleetSelection();
      this.showStarObjectPanel();
    }
  }

  private at(x: number, y: number, tolerance = 10): VisualObject | null {
    return this.labelOverlay.hit(x, y)?.object ?? this.index.pick(this.universe.flight.camera, x, y, tolerance);
  }

  subject(x: number, y: number): Subject | null {
    const object = this.at(x, y);
    return object ? this.index.subject(object) : null;
  }

  focus(): void {
    const selected = this.getPrimarySelectedFleetId();
    const station = this.starbases[0];
    const obj = (selected && this.index.get("fleet", selected))
      || (station && this.index.get("starbase", station.id)) || this.index.get("star", this.star.id);
    if (obj) this.universe.flight.track(this.index.subject(obj), obj.radius * 3.92);
  }

  hover(ev: PointerEvent | null): void {
    const point = ev && getCanvasPoint(this.universe.canvas, ev);
    const object = point && this.at(point.canvasX, point.canvasY);
    this.hoverKey = object?.key;
    this.universe.canvas.style.cursor = this.hoverKey ? "pointer" : "";
  }

  click(ev: PointerEvent): void {
    const point = getCanvasPoint(this.universe.canvas, ev);
    if (!point) return;
    if (ev.button === 2) {
      this.openSystemContextMenu(ev);
      return;
    }
    this.contextMenu.close();
    if (this.tryIssueActiveFleetActionAtPointer(ev)) return;
    const hit = this.at(point.canvasX, point.canvasY, ev.pointerType === "touch" ? 22 : 10);
    if (hit) this.inspect(hit, ev.shiftKey);
    else if (!ev.shiftKey) this.clearFleetSelection();
  }

  escape(): void {
    if (this.contextMenu.isOpen) this.contextMenu.close();
    else if (this.activeFleetAction) this.clearFleetAction();
    else this.requestExit();
  }

  private getPrimarySelectedFleetId(): string | null {
    if (this.selectedFleetId && this.selectedFleetIds.has(this.selectedFleetId)) return this.selectedFleetId;
    return this.selectedFleetIds.values().next().value ?? null;
  }

  private beginFleetAction(action: ShipAction): void {
    const fleetId = this.getPrimarySelectedFleetId();
    if (!fleetId) {
      this.clearFleetAction();
      return;
    }

    if (action === "merge") {
      this.mergeSelectedFleets();
      return;
    }
    if (action === "stop") {
      this.options.onFleetCommand?.({ type: "stopFleet", fleetId });
      this.clearFleetAction();
      return;
    }
    if (action === "toggleDarkMatterBoost") {
      const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
      if (!fleet?.movementPlan) {
        this.clearFleetAction();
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
          fleetId,
          enabled,
        });
      }
      this.clearFleetAction();
      return;
    }
    if (action === "retreatTo" || action === "emergencyRetreatTo") {
      this.options.onRequestFleetActionInGalaxy?.(fleetId, action);
      this.clearFleetAction();
      return;
    }
    if (action === "build") {
      this.options.onRequestFleetActionInGalaxy?.(fleetId, "build");
      this.clearFleetAction();
      return;
    }
    if (action === "retreat") {
      this.options.onFleetCommand?.({
        type: "issueFleetTacticalOrder",
        fleetId,
        order: { type: "retreat", issuedAtYear: this.clockYear },
      });
      this.clearFleetAction();
      return;
    }
    if (action === "hold") {
      this.options.onFleetCommand?.({
        type: "issueFleetTacticalOrder",
        fleetId,
        order: { type: "hold", issuedAtYear: this.clockYear },
      });
      this.clearFleetAction();
      return;
    }
    if (action === "guard") {
      const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
      const position = fleet ? this.getFleetRenderPosition(fleet) : undefined;
      this.options.onFleetCommand?.({
        type: "issueFleetTacticalOrder",
        fleetId,
        order: { type: "guard", guardPosition: position, issuedAtYear: this.clockYear },
      });
      this.clearFleetAction();
      return;
    }
    if (action === "attack") {
      if (this.hasLocalHostileTarget(fleetId)) {
        this.issueBasicAttack(fleetId);
      } else {
        this.options.onRequestFleetActionInGalaxy?.(fleetId, "attack");
      }
      this.clearFleetAction();
      return;
    }

    if (this.activeFleetAction === action) {
      this.clearFleetAction();
      return;
    }
    this.activeFleetAction = action;
    this.selectionPanel?.setActiveShipAction(action);
  }

  private clearFleetAction(): void {
    this.activeFleetAction = null;
    this.selectionPanel?.setActiveShipAction(null);
  }

  private setFleetPolicy(control: FleetPolicyControl, value: FleetPolicyValue, selection?: SelectionData): void {
    const fleetId = selection?.id ?? this.getPrimarySelectedFleetId();
    if (!fleetId) return;
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet || fleet.ownerId !== this.playerFactionId) return;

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

  private mergeSelectedFleets(): void {
    const targetFleetId = this.selectedFleetId ?? this.getPrimarySelectedFleetId();
    if (!targetFleetId) {
      this.clearFleetAction();
      return;
    }
    const sourceFleetIds = Array.from(this.selectedFleetIds).filter((fleetId) => fleetId !== targetFleetId);
    if (sourceFleetIds.length === 0) {
      this.clearFleetAction();
      return;
    }
    this.options.onFleetCommand?.({ type: "mergeFleets", targetFleetId, sourceFleetIds });
    this.clearFleetAction();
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

  private hasLocalHostileTarget(fleetId: string): boolean {
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
    if (!fleet) return false;
    return this.serverFleets.some((candidate) => (
      candidate.id !== fleet.id
      && candidate.currentStarId === fleet.currentStarId
      && candidate.ownerId !== fleet.ownerId
      && this.warFactionIds.has(candidate.ownerId)
    )) || this.starbases.some((candidate) => (
      candidate.starId === fleet.currentStarId
      && candidate.ownerId !== fleet.ownerId
      && this.warFactionIds.has(candidate.ownerId)
    ));
  }

  private canPlayerEnterStar(starId: number): boolean {
    const owner = this.starOwnership[starId] ?? -1;
    if (owner < 0 || owner === this.playerFactionId) return true;
    if (this.warFactionIds.has(owner)) return true;
    return this.openBorderFactionIds.has(owner);
  }

  private getSystemActionTargets(): SystemActionTarget[] {
    if (!this.activeFleetAction) return [];
    if (this.activeFleetAction === "build") {
      const starPosition = getSystemStarOrbitPosition();
      return [{
        kind: "star",
        label: this.star.name,
        starId: this.star.id,
        position: starPosition,
        markerPosition: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
      }];
    }
    const isColonize = this.activeFleetAction === "colonize";
    if (this.activeFleetAction !== "move" && !isColonize) return [];

    const targets: SystemActionTarget[] = [];
    const selectedFleetId = this.getPrimarySelectedFleetId();
    const selectedFleet = selectedFleetId
      ? this.serverFleets.find((fleet) => fleet.id === selectedFleetId) ?? null
      : null;

    // Planets are valid targets for both move (orbit) and colonize.
    for (let i = 0; i < this.planetConfigs.length; i++) {
      const planet = this.planetConfigs[i];
      const mesh = this.index.get("planet", planet.id);
      if (!planet || !mesh) continue;
      if (isColonize && !this.fleetCanColonizePlanet(selectedFleet, planet)) continue;
      targets.push({
        kind: "planet",
        label: planet.name,
        starId: this.star.id,
        planetId: planet.id,
        position: { x: mesh.position.x, y: SYSTEM_FLEET_Y, z: mesh.position.z },
        markerPosition: { x: mesh.position.x, y: SYSTEM_FLEET_Y, z: mesh.position.z },
      });
    }

    // Colonize only targets planets; everything below is movement-only.
    if (isColonize) return targets;

    const starPosition = getSystemStarOrbitPosition();
    targets.unshift({
      kind: "star",
      label: this.star.name,
      starId: this.star.id,
      position: starPosition,
      markerPosition: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
    });

    const starbase = this.getStarbasesInCurrentSystem()[0];
    if (starbase) {
      const starbasePosition = normalizeSystemStarbasePosition(starbase.systemPosition ?? getSystemStarbasePosition());
      const starbaseOrbitPosition = getSystemStarbaseOrbitPosition(starbasePosition);
      targets.push({
        kind: "starbase",
        label: "Starbase",
        starId: this.star.id,
        starbaseId: starbase.id,
        position: starbaseOrbitPosition,
        markerPosition: starbasePosition,
      });
    }

    for (const exit of this.hyperlaneExits) {
      if (!this.canPlayerEnterStar(exit.starId)) continue;
      const markerPosition = exit.systemPosition ?? getHyperlaneExitSystemPosition(exit);
      const destinationPosition = getHyperlaneExitSystemPosition({ dx: -exit.dx, dz: -exit.dz });
      targets.push({
        kind: "hyperlane",
        label: exit.name,
        starId: exit.starId,
        connectedStarId: exit.starId,
        position: destinationPosition,
        markerPosition: { x: markerPosition.x, y: SYSTEM_FLEET_Y, z: markerPosition.z },
      });
    }
    return targets;
  }

  private tryIssueActiveFleetActionAtPointer(ev: PointerEvent): boolean {
    if (!this.activeFleetAction) return false;
    const markerTarget = this.pickSystemActionTarget(ev);
    if (markerTarget) {
      this.issueFleetActionTarget(markerTarget);
      return true;
    }
    if (this.activeFleetAction === "move") {
      const position = this.getPointerSystemPlanePosition(ev);
      if (position) {
        this.issueMoveToSystemPosition(position);
      } else {
        this.clearFleetAction();
      }
      return true;
    }
    this.clearFleetAction();
    return true;
  }


  private marker(target: SystemActionTarget): VisualObject | undefined {
    return this.index.get(target.kind, target.planetId ?? target.starbaseId ?? target.connectedStarId ?? this.star.id);
  }

  private pickSystemActionTarget(ev: PointerEvent): SystemActionTarget | null {
    const point = getCanvasPoint(this.universe.canvas, ev);
    if (!point) return null;
    const {canvasX: x, canvasY: y} = point;
    const camera = this.universe.flight.camera;
    const hit = this.at(x, y);
    let closest: SystemActionTarget | null = null;
    let distance = Infinity;
    for (const target of this.getSystemActionTargets()) {
      const o = this.marker(target);
      if (!o || !this.index.visible(camera, o)) continue;
      if (hit?.key === o.key) return target;
      const p = camera.project(o.position);
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      const size = camera.focal * o.radius / p.depth;
      if (d < Math.max(ev.pointerType === "touch" ? 22 : 15, size * 1.46) && d < distance) {
        closest = target;
        distance = d;
      }
    }
    return closest;
  }

  private getRawPointerSystemPlanePosition(ev: PointerEvent): SystemPosition | null {
    const p = getCanvasPoint(this.universe.canvas, ev);
    return p && this.universe.flight.camera.ground(p.canvasX, p.canvasY, SYSTEM_FLEET_Y);
  }

  private getPointerSystemPlanePosition(ev: PointerEvent): SystemPosition | null {
    const hit = this.getRawPointerSystemPlanePosition(ev);
    if (!hit) return null;
    const distance = Math.hypot(hit.x, hit.z);
    const scale = distance > SYSTEM_ACTION_MARKER_MAX_EMPTY_MOVE_RADIUS
      ? SYSTEM_ACTION_MARKER_MAX_EMPTY_MOVE_RADIUS / distance
      : 1;
    return { x: hit.x * scale, y: SYSTEM_FLEET_Y, z: hit.z * scale };
  }

  private issueFleetActionTarget(target: SystemActionTarget): void {
    if (this.activeFleetAction === "build") {
      this.issueBuildAtStar();
      return;
    }
    if (this.activeFleetAction === "colonize") {
      if (target.kind === "planet" && target.planetId) {
        const fleetId = this.getPrimarySelectedFleetId();
        if (fleetId) this.options.onFleetCommand?.({ type: "colonizePlanet", fleetId, planetId: target.planetId });
      }
      this.clearFleetAction();
      return;
    }
    if (this.activeFleetAction !== "move") {
      this.clearFleetAction();
      return;
    }
    if (target.kind === "planet" && target.planetId) {
      const fleetId = this.getPrimarySelectedFleetId();
      if (fleetId) this.options.onFleetCommand?.({ type: "orbitPlanet", fleetId, planetId: target.planetId });
      this.clearFleetAction();
      return;
    }
    const orbitTarget = this.createFleetOrbitTarget(target);
    this.issueMoveToSystemPosition(target.position, target.starId, orbitTarget);
  }

  private issueMoveToSystemPosition(
    position: SystemPosition,
    targetStarId = this.star.id,
    orbitTarget: FleetOrbitTarget | null = null,
  ): void {
    const fleetId = this.getPrimarySelectedFleetId();
    if (!fleetId) {
      this.clearFleetAction();
      return;
    }
    this.options.onFleetCommand?.({
      type: "moveFleet",
      fleetId,
      targetStarId,
      targetSystemPosition: position,
      orbitTarget,
    });
    this.clearFleetAction();
  }

  private issueBuildAtStar(): void {
    const fleetId = this.getPrimarySelectedFleetId();
    if (fleetId) {
      this.options.onFleetCommand?.({ type: "buildStarbase", fleetId, targetStarId: this.star.id });
    }
    this.clearFleetAction();
  }

  private createFleetOrbitTarget(target: SystemActionTarget): FleetOrbitTarget | null {
    if (target.kind === "planet" || !target.kind) return null;
    return {
      kind: target.kind,
      starId: target.starId,
      position: target.position,
      starbaseId: target.starbaseId ?? null,
      connectedStarId: target.connectedStarId ?? null,
    };
  }

  private getFleetsInCurrentSystem(): ServerFleet[] {
    return this.serverFleets.filter((fleet) => (
      fleet.currentStarId === this.star.id && fleet.phase !== "jumpingHyperlane"
    ));
  }

  private getFleetRenderPosition(fleet: ServerFleet): SystemPosition {
    const keyedPosition = this.fleetSystemPositions[fleet.id];
    return keyedPosition ?? fleet.systemPosition ?? getSystemFleetStagingPosition();
  }

  private getVisibleFleetViews(): TacticalFleetView[] {
    const views = this.getFleetsInCurrentSystem()
      .filter(fleet => fleet.shipIds.length > 0 && fleet.phase !== "missingInAction" && fleet.combatStatus !== "destroyed")
      .map(fleet => ({
        id: fleet.id,
        position: this.getFleetRenderPosition(fleet),
        tacticalRadius: fleet.tacticalRadius ?? getFleetTacticalRadius(fleet.shipIds.length),
      }));
    return this.applyFleetVisualSeparation(views);
  }

  private applyFleetVisualSeparation(views: TacticalFleetView[]): TacticalFleetView[] {
    const groups = new Map<string, TacticalFleetView[]>();
    for (const view of views) {
      const key = [
        Math.round(view.position.x / FLEET_VISUAL_STACK_KEY_SIZE),
        Math.round(view.position.z / FLEET_VISUAL_STACK_KEY_SIZE),
      ].join(":");
      const group = groups.get(key) ?? [];
      group.push(view);
      groups.set(key, group);
    }

    const offsets = new Map<string, { x: number; z: number }>();
    for (const [key, group] of groups) {
      if (group.length <= 1) continue;
      const sorted = group.slice().sort((a, b) => a.id.localeCompare(b.id));
      const baseAngle = ((this.hashString(key) % 360) / 360) * Math.PI * 2;
      const firstRingCount = Math.min(sorted.length, 8);
      for (let index = 0; index < sorted.length; index += 1) {
        const ringIndex = Math.floor(index / 8);
        const ringOffsetIndex = index % 8;
        const ringCount = ringIndex === 0 ? firstRingCount : Math.min(8, sorted.length - ringIndex * 8);
        const radius = FLEET_VISUAL_SEPARATION_DISTANCE * (sorted.length === 2 ? 0.62 : 0.92 + ringIndex * 0.72);
        const angle = baseAngle + (ringOffsetIndex / Math.max(1, ringCount)) * Math.PI * 2;
        offsets.set(sorted[index].id, {
          x: Math.cos(angle) * radius,
          z: Math.sin(angle) * radius,
        });
      }
    }

    return views.map((view) => {
      const offset = offsets.get(view.id);
      if (!offset) return view;
      return {
        ...view,
        position: {
          ...view.position,
          x: view.position.x + offset.x,
          z: view.position.z + offset.z,
        },
      };
    });
  }

  private getStarbasesInCurrentSystem(): ServerStarbaseSummary[] {
    return this.starbases.filter((starbase) => starbase.starId === this.star.id);
  }

  private selectFleetFromCard(fleet: ServerFleet, shiftKey: boolean): void {
    if (!shiftKey) this.selectedFleetIds.clear();
    this.selectedFleetIds.add(fleet.id);
    this.selectedFleetId = fleet.id;
    this.systemStore?.setSelectedFleetIds(this.selectedFleetIds);
    this.notifyFleetSelectionChanged();
    this.selectionPanel.select(this.createFleetSelectionData(fleet), shiftKey);
  }

  private fleetCanBuildStarbase(fleet: ServerFleet | null | undefined): boolean {
    if (!fleet || fleet.ownerId !== this.playerFactionId) return false;
    return this.getShipsForFleet(fleet.id).some((ship) => ship.shipKind === "constructionShip" && ship.hull > 0);
  }

  private fleetCanColonize(fleet: ServerFleet | null | undefined): boolean {
    if (!fleet || fleet.ownerId !== this.playerFactionId) return false;
    return this.getShipsForFleet(fleet.id).some((ship) => ship.shipKind === "colonizationShip" && ship.hull > 0);
  }

  private fleetCanColonizePlanet(fleet: ServerFleet | null | undefined, planet: PlanetConfig): boolean {
    if (!this.fleetCanColonize(fleet)) return false;
    const planetState = this.planetStates.find((candidate) => candidate.id === planet.id);
    if (!planetState) return false;
    const foundingSpeciesId = this.factions.find((faction) => faction.id === this.playerFactionId)?.foundingSpeciesId;
    if (!foundingSpeciesId) return false;
    return getPlanetColonizationEligibility({
      planet,
      planetState,
      systemOwnerId: this.starOwnership[planetState.starId] ?? -1,
      factionId: this.playerFactionId,
      foundingSpeciesId,
      speciesContext: { species: this.species },
      hasColonizationShip: true,
      fleetAvailable: true,
    }).eligible;
  }

  private getFleetActions(fleet: ServerFleet): ShipAction[] {
    if (fleet.stationaryStarbaseId) return [];
    const actions: ShipAction[] = ["move"];
    if (this.fleetCanBuildStarbase(fleet)) actions.push("build");
    if (this.fleetCanColonize(fleet)) actions.push("colonize");
    actions.push("attack", "stop", "hold", "guard", "retreat", "retreatTo", "emergencyRetreatTo", "merge");
    if (fleet.movementPlan) actions.push("toggleDarkMatterBoost");
    return actions;
  }

  private createFleetSelectionData(fleet: ServerFleet): SelectionData {
    const owner = this.getFaction(fleet.ownerId);
    const ships = this.getShipsForFleet(fleet.id);
    const shipCount = fleet.shipIds.length || ships.length || 1;
    const defense = this.getFleetDefense(fleet.id);
    const actions = this.getFleetActions(fleet);
    const doctrine = fleet.combatSettings
      ? `${fleet.combatSettings.engagementRule ?? "defendSystem"} | ${fleet.combatSettings.doctrine ?? "line"} | ${fleet.combatSettings.retreatPreset ?? "preserveFleet"}`
      : this.formatFleetNavigationDetail(fleet);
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
      shipCount,
      ships: this.createSelectionShipRows(fleet, owner),
      class: fleet.stationaryStarbaseId ? `${shipCount} Stationary Platform${shipCount === 1 ? "" : "s"}` : shipCount === 1 ? "Single-Ship Fleet" : `${shipCount} Ships`,
      status: fleet.combatStatus && fleet.combatStatus !== "idle" ? fleet.combatStatus : this.formatFleetStatus(fleet),
      detail: fleet.ownerId === this.playerFactionId
        ? doctrine
        : "Foreign fleet. Tactical details are limited.",
      movement: this.createFleetMovementSelectionData(fleet),
      ownerName: owner?.name ?? "Unknown",
      ownerColor: owner?.color,
      canCommand: fleet.ownerId === this.playerFactionId && !fleet.stationaryStarbaseId,
      actions: fleet.ownerId === this.playerFactionId && !fleet.stationaryStarbaseId ? actions : undefined,
      engagementRule: fleet.combatSettings.engagementRule ?? "defendSystem",
      doctrine: fleet.combatSettings.doctrine ?? "line",
      retreatPreset: fleet.combatSettings.retreatPreset ?? "preserveFleet",
      repairTargets: ships.some((ship) => ship.shipKind === "constructionShip") ? this.getFieldRepairTargets(fleet) : undefined,
      activeRepairTargetFleetId: fleet.repairOrder?.targetFleetId ?? null,
      repairStatus: fleet.repairOrder ? `${fleet.repairOrder.stage}${fleet.combatStatus !== "idle" ? " (paused during combat)" : ""}` : null,
      leader: this.getAssignedLeader("fleet", fleet.id),
    };
  }

  private createFleetMovementSelectionData(fleet: ServerFleet): SelectionData["movement"] {
    if (!fleet.movementPlan) return undefined;
    const destination = fleet.movementPlan.destinationPlanetId
      ? this.getPlanetName(fleet.movementPlan.destinationPlanetId)
      : (fleet.movementPlan.destinationOrbitTarget
        ? this.formatOrbitTargetName(fleet.movementPlan.destinationOrbitTarget)
        : this.star.id === fleet.movementPlan.destinationStarId
          ? this.star.name
          : `Star ${fleet.movementPlan.destinationStarId}`);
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

  private formatPolicyLikeValue(value: string): string {
    return value
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (char) => char.toUpperCase());
  }

  private renderSelectedFleetPanels(): void {
    if (!this.selectionPanel) return;
    this.selectionPanel.clear();
    let append = false;
    for (const fleetId of this.selectedFleetIds) {
      const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId);
      if (!fleet) continue;
      this.selectionPanel.select(this.createFleetSelectionData(fleet), append);
      append = true;
    }
    if (append && this.activeFleetAction) {
      this.selectionPanel.setActiveShipAction(this.activeFleetAction);
    }
    if (!append) {
      this.selectedFleetIds.clear();
      this.selectedFleetId = null;
      this.systemStore?.setSelectedFleetIds([]);
      this.clearFleetAction();
      this.notifyFleetSelectionChanged();
    }
  }

  private clearFleetSelection(): void {
    if (this.selectedFleetIds.size === 0 && !this.selectedFleetId) return;
    this.selectedFleetIds.clear();
    this.selectedFleetId = null;
    this.systemStore?.setSelectedFleetIds([]);
    this.selectionPanel?.clear();
    this.clearFleetAction();
    this.notifyFleetSelectionChanged();
  }

  private notifyFleetSelectionChanged(): void {
    this.options.onSelectedFleetIdsChange?.(Array.from(this.selectedFleetIds));
  }

  private handleSelectedFleetAction(action: ShipAction, selection?: SelectionData): void {
    if (selection?.id && this.selectedFleetIds.has(selection.id)) {
      this.selectedFleetId = selection.id;
    }
    this.beginFleetAction(action);
  }

  private openStarbasePanel(starbase: ServerStarbaseSummary): void {
    const owner = this.getFaction(starbase.ownerId);
    this.clearFleetSelection();
    this.starbasePanel.show({
      id: starbase.id,
      name: `${this.star.name} Station`,
      systemName: `${this.star.name} System`,
      ownerName: owner?.name,
      ownerColor: owner?.color,
      status: starbase.status,
      power: this.formatStarbasePower(starbase),
      fleets: this.serverFleets,
      ships: this.serverShips,
      shipDesigns: this.shipDesigns,
      technology: this.options.technology,
      factionEconomy: this.factionEconomy,
      planetStates: this.options.empirePlanetStates ?? this.planetStates,
      species: this.options.species,
      armies: this.options.armies,
      playerFactionId: this.playerFactionId,
      nebulaKind: this.options.nebula?.kind ?? null,
      onStarbaseCommand: (command) => this.options.onPlanetCommand?.(command),
      onClose: (starbaseId) => this.options.onReleaseStarbaseDetails?.(starbaseId),
    });
    void this.options.onRequestStarbaseDetails?.(starbase.id).then((detail) => {
      if (detail && !this.disposed) this.starbasePanel.refreshStarbase(detail);
    });
  }

  private getFaction(ownerId: number): FactionInfo | null {
    return this.factions.find((faction) => faction.id === ownerId) ?? null;
  }

  private factionColorCss(faction: FactionInfo | null, fallback: string): string {
    if (!faction) return fallback;
    const [r, g, b] = faction.color.map((channel) => Math.round(Math.max(0, Math.min(1, channel)) * 255));
    return `rgba(${r}, ${g}, ${b}, 0.95)`;
  }

  private getShipsForFleet(fleetId: string): ServerShip[] {
    return this.systemStore.getShipsForFleet(fleetId);
  }

  private getFleetDefense(fleetId: string): {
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

  private formatFleetPower(fleet: ServerFleet): string {
    const ships = this.getShipsForFleet(fleet.id);
    const value = computeFleetPower(ships, Math.max(1, fleet.shipIds.length), undefined, this.shipDesigns);
    return value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : `${Math.round(value / 1000)}K`;
  }

  private formatStarbasePower(starbase: ServerStarbaseSummary): string {
    const power = computeStarbasePower(starbase);
    return power >= 1_000_000 ? `${(power / 1_000_000).toFixed(1)}M` : `${Math.round(power / 1000)}K`;
  }

  private formatFleetStatus(fleet: ServerFleet): string {
    if (fleet.combatStatus === "engaging" || fleet.combatStatus === "firing" || fleet.combatStatus === "retreating") {
      return fleet.combatStatus;
    }
    switch (fleet.phase) {
      case "departingSystem":
        return "Departing";
      case "arrivingSystem":
        return "Arriving";
      case "buildingStarbase":
        return "Building";
      case "jumpingHyperlane":
        return "In Transit";
      case "movingSystem":
        if (fleet.orderType === "colonize") return "Colonizing";
        return fleet.orderType === "merge" ? "Merging" : "Maneuvering";
      case "orbiting":
      case "orbitingPlanet":
        return "Orbiting";
      case "idle":
      default:
        return "Operational";
    }
  }

  private formatFleetNavigationDetail(fleet: ServerFleet): string {
    if (!fleet.movementPlan) {
      if (fleet.phase === "orbitingPlanet" && fleet.orbitTargetPlanetId) {
        return `Orbiting ${this.getPlanetName(fleet.orbitTargetPlanetId)}.`;
      }
      if (fleet.phase === "orbiting" && fleet.orbitTarget) {
        return `Holding orbit at ${this.formatOrbitTargetName(fleet.orbitTarget)}.`;
      }
      return "Fleet selected. Choose a command or click empty space while Move is active.";
    }
    const destination = fleet.movementPlan.destinationPlanetId
      ? this.getPlanetName(fleet.movementPlan.destinationPlanetId)
      : (fleet.movementPlan.destinationOrbitTarget
        ? this.formatOrbitTargetName(fleet.movementPlan.destinationOrbitTarget)
        : `Star ${fleet.movementPlan.destinationStarId}`);
    const remainingDays = Math.max(0, (fleet.movementPlan.endsAtYear - this.clockYear) * GAME_DAYS_PER_YEAR);
    const remainingMinutes = remainingDays * REAL_MS_PER_GAME_DAY / 60_000;
    return `Destination: ${destination}. Time remaining: ${remainingDays.toFixed(1)} days (${remainingMinutes.toFixed(1)} minutes).`;
  }

  private getPlanetName(planetId: string): string {
    return this.star.system.planets.find((planet) => planet.id === planetId)?.name ?? planetId;
  }

  private formatOrbitTargetName(target: FleetOrbitTarget): string {
    if (target.kind === "star") return this.star.id === target.starId ? this.star.name : `Star ${target.starId}`;
    if (target.kind === "starbase") return "Starbase";
    if (target.kind === "hyperlane") return "Hyperlane point";
    if (target.kind === "planet" && target.planetId) return this.getPlanetName(target.planetId);
    if (target.kind === "fleet") return "merge rendezvous";
    return "system point";
  }

  private hashString(value: string): number {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) {
      hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  private getStarbaseMaxWeaponRange(starbase: ServerStarbaseSummary): number {
    const mounts = STARBASE_LEVEL_DEFINITIONS[starbase.level]?.combat.weaponMounts ?? [];
    return mounts.reduce((max, mount) => {
      const range = this.rangeBandToSystemDistance(mount.maxRangeBand ?? "close");
      return Math.max(max, Number.isFinite(range) ? range : 0);
    }, 0);
  }

  private rangeBandToSystemDistance(rangeBand: string): number {
    switch (rangeBand) {
      case "pointBlank":
        return 6;
      case "close":
        return 16;
      case "medium":
        return 30;
      case "long":
        return 46;
      case "extreme":
        return 64;
      default:
        return 16;
    }
  }

  private resolvePointerTarget(ev: PointerEvent): PointerTarget {
    const point = getCanvasPoint(this.universe.canvas, ev);
    const obj = point && this.at(point.canvasX, point.canvasY);
    if (obj) {
      const {id, role} = obj;
      const starId = this.star.id;
      const position = {x: obj.position.x, y: SYSTEM_FLEET_Y, z: obj.position.z};
      if (role === "planet") return {
        kind: role, id, starId, position, label: this.planetConfigs.find(p => p.id === id)?.name,
      };
      if (role === "star") return {kind: role, starId, label: this.star.name, position: getSystemStarOrbitPosition()};
      if (role === "starbase") return {
        kind: role, id, starId, position, ownerId: this.systemStore.getStarbaseById(id)?.ownerId, label: "Starbase",
      };
      if (role === "fleet" || role === "ship") {
        const fleet = this.systemStore.getFleetById(obj.fleetId ?? id);
        if (fleet) return {
          kind: "fleet", id: fleet.id, starId, ownerId: fleet.ownerId, label: "Fleet", position: this.getFleetRenderPosition(fleet),
        };
      }
      if (role === "hyperlane") {
        const exit = this.hyperlaneExits.find(e => e.starId === Number(id));
        if (exit) return {
          kind: "hyperlaneGate", starId, toStarId: exit.starId, label: exit.name,
          position: getHyperlaneExitSystemPosition({dx: -exit.dx, dz: -exit.dz}),
        };
      }
    }
    return { kind: "empty", label: "Deep Space", position: this.getPointerSystemPlanePosition(ev) ?? undefined };
  }

  private openSystemContextMenu(ev: PointerEvent): void {
    const target = this.resolvePointerTarget(ev);
    const fleetId = this.getPrimarySelectedFleetId();
    const fleet = fleetId ? this.serverFleets.find((candidate) => candidate.id === fleetId) ?? null : null;
    const ownFleet = fleet && fleet.ownerId === this.playerFactionId ? fleet : null;
    const items = ownFleet
      ? this.buildFleetContextItems(ownFleet, target)
      : this.buildInspectContextItems(target);
    if (items.length === 0) return;
    const title = target.label ?? "Options";
    this.contextMenu.open({ x: ev.clientX, y: ev.clientY, title, items });
  }

  private buildFleetContextItems(fleet: ServerFleet, target: PointerTarget): ContextMenuItem[] {
    const items: ContextMenuItem[] = [];
    const moveHere = (): void => {
      if (target.position) this.issueMoveToSystemPosition(target.position);
    };
    const isHostile = (ownerId: number | null | undefined): boolean =>
      ownerId != null && ownerId !== this.playerFactionId && this.warFactionIds.has(ownerId);

    switch (target.kind) {
      case "planet": {
        const planetId = target.id;
        if (planetId) {
          items.push({ label: `Orbit ${target.label ?? "Planet"}`, onSelect: () => this.options.onFleetCommand?.({ type: "orbitPlanet", fleetId: fleet.id, planetId }) });
          const planet = this.planetConfigs.find((candidate) => candidate.id === planetId);
          const planetState = this.planetStates.find((candidate) => candidate.id === planetId);
          const fleetShips = fleet.shipIds.map((shipId) => this.serverShips.find((ship) => ship.id === shipId)).filter((ship): ship is ServerShip => Boolean(ship));
          const isArmyFleet = fleetShips.length === fleet.shipIds.length && fleetShips.length > 0 && fleetShips.every((ship) => ship.shipKind === "armyShip" && ship.armyUnitId);
          const orbitingTarget = fleet.phase === "orbitingPlanet" && fleet.orbitTarget?.kind === "planet" && fleet.orbitTarget.planetId === planetId;
          if (isArmyFleet && orbitingTarget && planetState?.ownerId === this.playerFactionId) {
            items.push({ label: "Land Armies", onSelect: () => this.options.onFleetCommand?.({ type: "landArmyFleet", fleetId: fleet.id, planetId }) });
          } else if (isArmyFleet && orbitingTarget && planetState?.ownerId != null && this.warFactionIds.has(planetState.ownerId)) {
            items.push({ label: "Begin Invasion", onSelect: () => this.options.onFleetCommand?.({ type: "beginPlanetInvasion", fleetId: fleet.id, planetId }) });
          }
          if (planet && this.fleetCanColonizePlanet(fleet, planet)) {
            items.push({ label: `Colonize ${target.label ?? "Planet"}`, onSelect: () => this.options.onFleetCommand?.({ type: "colonizePlanet", fleetId: fleet.id, planetId }) });
          }
        }
        if (target.position) items.push({ label: "Move Here", onSelect: moveHere });
        break;
      }
      case "starbase": {
        if (target.position) {
          const orbitTarget = this.createFleetOrbitTarget({
            kind: "starbase", label: "Starbase", starId: this.star.id, starbaseId: target.id,
            position: target.position, markerPosition: target.position,
          });
          items.push({ label: "Orbit Starbase", onSelect: () => this.issueMoveToSystemPosition(target.position!, this.star.id, orbitTarget) });
          items.push({ label: "Move Here", onSelect: moveHere });
        }
        if (isHostile(target.ownerId) && target.id) {
          items.push({ label: "Attack Starbase", onSelect: () => this.options.onFleetCommand?.({ type: "attackTarget", fleetId: fleet.id, targetKind: "starbase", targetId: target.id! }) });
        }
        break;
      }
      case "star": {
        if (target.position) {
          const orbitTarget = this.createFleetOrbitTarget({
            kind: "star", label: this.star.name, starId: this.star.id,
            position: target.position, markerPosition: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
          });
          items.push({ label: "Orbit Star", onSelect: () => this.issueMoveToSystemPosition(target.position!, this.star.id, orbitTarget) });
        }
        if (this.fleetCanBuildStarbase(fleet)) {
          items.push({
            label: `Build Outpost · ${OUTPOST_CONSTRUCTION_COST.minerals}M ${OUTPOST_CONSTRUCTION_COST.goods}G ${OUTPOST_CONSTRUCTION_COST.alloys}A · 180d · upkeep 4E/mo`,
            onSelect: () => this.issueBuildAtStar(),
          });
        }
        break;
      }
      case "hyperlaneGate": {
        if (target.toStarId !== undefined && target.position) {
          items.push({
            label: `Travel to ${target.label ?? "System"}`,
            onSelect: () => this.options.onFleetCommand?.({ type: "moveFleet", fleetId: fleet.id, targetStarId: target.toStarId!, targetSystemPosition: target.position!, orbitTarget: null }),
          });
        }
        break;
      }
      case "fleet": {
        if (isHostile(target.ownerId) && target.id) {
          items.push({ label: "Attack Fleet", onSelect: () => this.options.onFleetCommand?.({ type: "attackTarget", fleetId: fleet.id, targetKind: "fleet", targetId: target.id! }) });
        }
        if (target.position) items.push({ label: "Move Here", onSelect: moveHere });
        break;
      }
      default: {
        if (target.position) items.push({ label: "Move Here", onSelect: moveHere });
        break;
      }
    }
    return items;
  }

  private buildInspectContextItems(target: PointerTarget): ContextMenuItem[] {
    const items: ContextMenuItem[] = [];
    if (target.kind === "planet" && target.id) {
      const planet = this.planetConfigs.find((candidate) => candidate.id === target.id);
      if (planet) items.push({ label: "Open Details", onSelect: () => void this.showPlanetObjectPanel(planet) });
    } else if (target.kind === "star") {
      items.push({ label: "Open Details", onSelect: () => this.showStarObjectPanel() });
    } else if (target.kind === "starbase" && target.id) {
      const starbaseId = target.id;
      items.push({ label: "Open Details", onSelect: () => this.selectStarbaseById(starbaseId) });
    } else if (target.kind === "fleet" && target.id) {
      const fleet = this.serverFleets.find((candidate) => candidate.id === target.id);
      if (fleet) {
        items.push({ label: "Select Fleet", onSelect: () => { this.selectFleetFromCard(fleet, false); } });
      }
    }
    return items;
  }

  private async showPlanetObjectPanel(planet: PlanetConfig): Promise<void> {
    const requestSequence = ++this.planetPanelRequestSequence;
    const localState = this.getPlanetState(planet.id);
    const needsRefresh = Boolean(this.options.onRequestPlanetDetails);
    this.renderPlanetObjectPanel(planet, localState, !needsRefresh, requestSequence);
    if (!this.options.onRequestPlanetDetails) return;
    try {
      const details = await this.options.onRequestPlanetDetails(planet.id);
      if (requestSequence !== this.planetPanelRequestSequence) return;
      this.renderPlanetObjectPanel(details.planet, details.planetState, true, requestSequence, details.armies, details.groundBattle);
    } catch (error) {
      console.info(error instanceof Error ? error.message : "Information does not exist.");
    }
  }

  private getFieldRepairTargets(constructionFleet: ServerFleet): Array<{ fleetId: string; label: string }> {
    return this.serverFleets
      .filter((fleet) => fleet.id !== constructionFleet.id && fleet.currentStarId === constructionFleet.currentStarId)
      .filter((fleet) => this.getShipsForFleet(fleet.id).some((ship) => ship.hull < ship.maxHull || ship.armor < ship.maxArmor || ship.shield < ship.maxShield || ship.subsystemState?.engineDisabled || (ship.subsystemState?.disabledWeaponKeys.length ?? 0) > 0))
      .map((fleet) => ({ fleetId: fleet.id, label: `${this.getFaction(fleet.ownerId)?.name ?? "Unknown"} · ${fleet.id}` }));
  }

  private renderPlanetObjectPanel(
    panelPlanet: PlanetConfig,
    planetState: PlanetState | undefined,
    interactive: boolean,
    requestSequence: number,
    detailArmies?: ArmyUnit[],
    detailBattle?: GroundBattleState | null,
  ): void {
    const armies = detailArmies ?? this.options.armies?.filter((army) => army.location.kind === "planet" && army.location.planetId === panelPlanet.id) ?? [];
    const groundBattle = detailBattle === undefined ? this.options.groundBattles?.find((battle) => battle.planetId === panelPlanet.id) ?? null : detailBattle;
    this.objectPanel.show({
      kind: "planet",
      objectId: panelPlanet.id,
      name: panelPlanet.name,
      subtitle: `${this.star.name} System`,
      isHabited: panelPlanet.isHabited === true,
      objectDetails: panelPlanet.objectDetails,
      planetState,
      imageUrl: this.getPlanetTextureUrl(panelPlanet),
      accentColor: "rgba(102, 236, 199, 0.95)",
      technology: this.options.technology,
      factionEconomy: this.factionEconomy,
      shipDesigns: this.shipDesigns,
      planetPlatformUsage: this.getPlanetPlatformUsage(panelPlanet.id),
      armies,
      empireArmies: this.options.armies,
      empirePlanetStates: this.options.empirePlanetStates,
      species: this.options.species,
      groundBattle,
      playerFactionId: this.playerFactionId,
      militaryCommander: this.getAssignedLeader("planetMilitary", panelPlanet.id),
      battleCommander: groundBattle ? this.getAssignedLeader("groundBattle", groundBattle.id) : null,
      orbitFleetId: this.getOrbitCapableFleetId(),
      assignedLeader: this.getAssignedLeader("planet", panelPlanet.id),
      canManageLeaders: interactive && planetState?.ownerId === this.playerFactionId,
      onPlanetCommand: interactive ? (command) => this.options.onPlanetCommand?.(command) : undefined,
      onClose: (objectId, kind) => {
        if (kind === "planet") {
          if (requestSequence === this.planetPanelRequestSequence) this.planetPanelRequestSequence++;
          this.options.onReleasePlanetDetails?.(objectId);
        }
      },
    });
  }

  private getCurrentStarOwnerId(): number | null {
    const explicitOwner = this.starOwnership[this.star.id];
    if (Number.isInteger(explicitOwner) && explicitOwner >= 0) return explicitOwner;
    return this.starbases.find((starbase) => starbase.starId === this.star.id)?.ownerId ?? null;
  }

  private getOrbitCapableFleetId(): string | null {
    const primarySelectedFleetId = this.getPrimarySelectedFleetId();
    const selected = primarySelectedFleetId
      ? this.serverFleets.find((fleet) => fleet.id === primarySelectedFleetId)
      : null;
    if (selected && selected.ownerId === this.playerFactionId && selected.currentStarId === this.star.id && (selected.phase === "idle" || selected.phase === "orbitingPlanet" || selected.phase === "orbiting")) {
      return selected.id;
    }
    return this.serverFleets.find((fleet) => (
      fleet.ownerId === this.playerFactionId
      && fleet.currentStarId === this.star.id
      && (fleet.phase === "idle" || fleet.phase === "orbitingPlanet" || fleet.phase === "orbiting")
    ))?.id ?? null;
  }

  private getPlanetPlatformUsage(planetId: string): number {
    const platformShipIds = new Set(this.serverShips
      .filter((ship) => ship.shipKind === "defensePlatform")
      .map((ship) => ship.id));
    return this.serverFleets
      .filter((fleet) => fleet.stationaryPlanetId === planetId)
      .reduce((total, fleet) => total + fleet.shipIds.filter((shipId) => platformShipIds.has(shipId)).length, 0);
  }

  private showStarObjectPanel(): void {
    const [r, g, b] = this.star.color.map((channel) => Math.round(channel * 255));
    this.objectPanel.show({
      kind: "star",
      objectId: `star-${this.star.id}`,
      name: this.star.name,
      subtitle: "Stellar Object",
      isHabited: false,
      objectDetails: this.star.objectDetails,
      imageUrl: this.getStarBannerTextureUrl(),
      accentColor: `rgba(${r}, ${g}, ${b}, 0.95)`,
    });
  }

  private getPlanetState(planetId: string): PlanetState | undefined {
    return this.planetStates.find((planetState) => planetState.id === planetId);
  }

  showPlanetDetails(planet: PlanetConfig, planetState: PlanetState, interactive = true): void {
    this.planetStates = this.planetStates.filter((candidate) => candidate.id !== planetState.id);
    this.planetStates.push(planetState);
    const index = this.planetConfigs.findIndex(p => p.id === planet.id);
    if (index >= 0) this.planetConfigs[index] = planet;
    this.objectPanel.show({
      kind: "planet",
      objectId: planet.id,
      name: planet.name,
      subtitle: `${this.star.name} System`,
      isHabited: planet.isHabited === true,
      objectDetails: planet.objectDetails,
      planetState,
      imageUrl: this.getPlanetTextureUrl(planet),
      accentColor: "rgba(102, 236, 199, 0.95)",
      technology: this.options.technology,
      factionEconomy: this.factionEconomy,
      shipDesigns: this.shipDesigns,
      planetPlatformUsage: this.getPlanetPlatformUsage(planet.id),
      armies: this.options.armies?.filter((army) => army.location.kind === "planet" && army.location.planetId === planet.id) ?? [],
      empireArmies: this.options.armies,
      empirePlanetStates: this.options.empirePlanetStates,
      species: this.options.species,
      groundBattle: this.options.groundBattles?.find((battle) => battle.planetId === planet.id) ?? null,
      playerFactionId: this.playerFactionId,
      militaryCommander: this.getAssignedLeader("planetMilitary", planet.id),
      battleCommander: this.options.groundBattles?.find((battle) => battle.planetId === planet.id) ? this.getAssignedLeader("groundBattle", this.options.groundBattles!.find((battle) => battle.planetId === planet.id)!.id) : null,
      orbitFleetId: this.getOrbitCapableFleetId(),
      assignedLeader: this.getAssignedLeader("planet", planet.id),
      canManageLeaders: interactive && planetState.ownerId === this.playerFactionId,
      onPlanetCommand: interactive ? (command) => this.options.onPlanetCommand?.(command) : undefined,
      onClose: (objectId, kind) => {
        if (kind === "planet") this.options.onReleasePlanetDetails?.(objectId);
      },
    });
  }

  isShowingPlanetDetails(planetId: string): boolean {
    return this.objectPanel.isShowing(planetId, "planet");
  }

  private getPlanetTextureUrl(planet: PlanetConfig): string {
    const cfg = PLANET_TYPES[planet.type];
    const variation = String(planet.textureVariation + 1).padStart(2, "0");
    return `${cfg.texturePrefix}_${variation}-1024x512.webp`;
  }

  private getStarBannerTextureUrl(): string {
    return STAR_BANNER_TEXTURES[this.star.type] ?? "/textures/star_surface.webp";
  }

  private requestExit(): void {
    if (this.isExiting) return;
    this.isExiting = true;
    Promise.resolve(this.onExitSystem())
      .catch((err) => console.error("Failed to exit system view", err))
      .finally(() => {
        this.isExiting = false;
      });
  }

  getStar(): StarData {
    return this.star;
  }

  setStarsVisible(visible: boolean): void { this.starsVisible = visible; }
  setBloomEnabled(enabled: boolean): void { this.bloomEnabled = enabled; }
  setLabelsVisible(visible: boolean): void { this.labelsVisible = visible; }
  setRangeRingsVisible(visible: boolean): void { this.rangesVisible = visible; }
  setFootprintsVisible(visible: boolean): void { this.footprintsVisible = visible; }

  setRenderDebugEnabled(enabled: boolean): void {
    if (!enabled) {
      this.debug?.remove();
      this.debug = undefined;
    } else if (!this.debug) {
      this.debug = document.createElement("output");
      this.debug.className = "systemRenderStats";
      (document.getElementById("spaceHudRoot") ?? document.body).append(this.debug);
    }
  }

  setClockYear(year: number): void {
    this.clockYear = year;
    this.systemStore.setClockYear(year);
    this.selectionPanel.setClockYear(year);
    this.objectPanel.setClockYear(year);
  }

  selectFleetById(fleetId: string): boolean {
    const fleet = this.serverFleets.find((candidate) => candidate.id === fleetId && candidate.currentStarId === this.star.id);
    if (!fleet) return false;
    this.selectFleetFromCard(fleet, false);
    return true;
  }

  startFleetAction(fleetId: string, action: ShipAction): boolean {
    if (!this.selectFleetById(fleetId)) return false;
    this.beginFleetAction(action);
    return true;
  }

  selectStarbaseById(starbaseId: string): boolean {
    const starbase = this.starbases.find((candidate) => candidate.id === starbaseId && candidate.starId === this.star.id);
    if (!starbase) return false;
    this.openStarbasePanel(starbase);
    return true;
  }

  setTechnology(technology: FactionTechnologyView | null): void {
    this.options.technology = technology;
  }

  setFactionEconomy(economy: FactionEconomyState | null): void {
    this.factionEconomy = economy;
    this.objectPanel?.refreshFactionEconomy(economy);
    this.starbasePanel?.refreshFactionEconomy(economy);
  }

  applySystemPayload(
    payload: SystemDetailPayload,
    context: { leaders?: LeaderState[]; selectedFleetIds?: Iterable<string>; clockYear?: number } = {},
  ): void {
    const clockYear = context.clockYear ?? this.clockYear;
    const previousSelection = Array.from(this.selectedFleetIds).join("\0");
    const storePayload = { ...payload, leaders: context.leaders ?? this.leaders };
    this.systemStore.applyPayload(storePayload);
    this.systemStore.setSelectedFleetIds(context.selectedFleetIds ?? this.selectedFleetIds);
    this.planetStates = [...this.systemStore.getPlanetStates()];
    this.leaders = this.systemStore.getLeaders();
    this.options.technology = this.systemStore.getTechnology();
    this.starOwnership = [...this.starOwnership];
    this.starOwnership[this.star.id] = this.systemStore.getStarOwnerId() ?? -1;
    this.selectedFleetIds = new Set(this.systemStore.getSelectedFleetIds());
    this.selectedFleetId = this.systemStore.getPrimarySelectedFleetId();

    applyPlanetStatesToStars([this.star], this.planetStates);
    this.setClockYear(clockYear);
    this.fleets.refresh();
    this.fleetPower.clear();
    this.battle.sync(payload.recentCombatContacts, payload.combatProjectiles ?? [], clockYear);
    if (previousSelection !== Array.from(this.selectedFleetIds).join("\0") || this.selectedFleetIds.size > 0) {
      this.renderSelectedFleetPanels();
    }
  }

  setStation(id: string, base: ServerStarbase | null): void {
    this.fleets.setStation(id, base);
    if (base) this.refreshStarbaseDetails(base);
  }

  setLeaders(leaders: LeaderState[]): void {
    this.leaders = leaders;
    if (this.selectedFleetIds.size > 0) this.renderSelectedFleetPanels();
    const currentObjectId = this.objectPanel?.getCurrentObjectId();
    if (currentObjectId && this.objectPanel?.getCurrentKind() === "planet") {
      this.objectPanel.refreshAssignedLeader(
        currentObjectId,
        this.getAssignedLeader("planet", currentObjectId),
        this.getCurrentStarOwnerId() === this.playerFactionId,
      );
    }
    for (const planetState of this.planetStates) {
      if (planetState.starId !== this.star.id) continue;
      const planet = this.planetConfigs.find(p => p.id === planetState.id);
      if (planet) {
        this.objectPanel?.refreshAssignedLeader(
          planet.id,
          this.getAssignedLeader("planet", planet.id),
          this.getCurrentStarOwnerId() === this.playerFactionId,
        );
      }
    }
  }

  setArmyState(armies: ArmyUnit[], groundBattles: GroundBattleState[]): void {
    this.options.armies = armies;
    this.options.groundBattles = groundBattles;
    const planetId = this.objectPanel?.getCurrentKind() === "planet" ? this.objectPanel.getCurrentObjectId() : null;
    if (planetId) {
      const battle = groundBattles.find((candidate) => candidate.planetId === planetId) ?? null;
      this.objectPanel.refreshArmyState(
        planetId,
        armies.filter((army) => army.location.kind === "planet" && army.location.planetId === planetId),
        battle,
        this.getAssignedLeader("planetMilitary", planetId),
        battle ? this.getAssignedLeader("groundBattle", battle.id) : null,
        armies,
      );
    }
    this.starbasePanel?.refreshArmyContext(armies, this.options.empirePlanetStates);
  }

  setArmyRecruitmentPlanetStates(planetStates: PlanetState[]): void {
    this.options.empirePlanetStates = planetStates;
    this.starbasePanel?.refreshArmyContext(this.options.armies ?? [], planetStates);
  }

  setStarOwnerships(ownerByStar: number[]): void {
    this.starOwnership = ownerByStar;
  }

  setDiplomacyMovement(diplomacy: DiplomacyMovementPayload | undefined): void {
    this.applyDiplomacyMovement(diplomacy);
  }

  private applyDiplomacyMovement(diplomacy: DiplomacyMovementPayload | undefined): void {
    this.openBorderFactionIds = new Set(diplomacy?.openBorderFactionIds ?? []);
    this.warFactionIds = new Set(diplomacy?.warFactionIds ?? []);
  }

  private getAssignedLeader(kind: "planet" | "fleet" | "planetMilitary" | "groundBattle", targetId: string): LeaderState | null {
    return this.leaders.find((leader) => (
      leader.status === "recruited"
      && leader.assignment?.kind === kind
      && leader.assignment.targetId === targetId
    )) ?? null;
  }

  refreshStarbaseDetails(starbase: ServerStarbase): void {
    this.starbasePanel?.refreshStarbase(starbase);
  }

  refreshPlanetDetails(planet: PlanetConfig, planetState: PlanetState): void {
    const nextPlanetStates = this.planetStates.filter((candidate) => candidate.id !== planetState.id);
    nextPlanetStates.push(planetState);
    this.planetStates = nextPlanetStates;
    const index = this.planetConfigs.findIndex(p => p.id === planet.id);
    if (index >= 0) this.planetConfigs[index] = planet;
    this.objectPanel?.refreshPlanetState(
      planet.id,
      planetState,
      planet.objectDetails,
      planet.isHabited === true,
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.planetPanelRequestSequence++;
    this.hover(null);
    this.contextMenu.dispose();
    this.objectPanel.dispose();
    this.selectionPanel.clear();
    this.starbasePanel.dispose();
    this.labelOverlay.dispose();
    this.debug?.remove();
  }
}
