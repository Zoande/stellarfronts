import { createEmptyResourceCounts, RESOURCE_KINDS, RESOURCE_LABELS } from "../data/Economy";
import {
  STARBASE_BUILDING_DEFINITIONS,
  STARBASE_BUILDING_KINDS,
  STARBASE_LEVEL_DEFINITIONS,
  STARBASE_SHIP_DEFINITIONS,
  STARBASE_SHIP_KINDS,
  countStarbaseShipyards,
  stationRanges,
  getNextStarbaseLevel,
  hasQueuedStarbaseBuildingTarget,
} from "../data/Starbase";
import type { FactionEconomyState, PlanetState, ResourceCounts } from "../data/Economy";
import type { SpeciesState } from "../data/Species";
import { ARMY_TOTAL_CREW_DEMAND, ARMY_TRANSPORT_BUILD_DAYS, ARMY_TYPE_DEFINITIONS, MOBILE_ARMY_TYPE_IDS, getArmyMaxHp } from "../data/Armies";
import type { ArmyUnit } from "../data/Armies";
import type { StarbaseBuildingKind } from "../data/Starbase";
import type { ShipDesign } from "../data/ShipDesigns";
import { NEBULA_DEFINITIONS, getNebulaGatedBuildingKinds } from "../data/Nebula";
import type { NebulaKind } from "../data/Nebula";
import { computeStarbasePower } from "../game/combatPower";
import { modelArt } from "./ModelArt";
import { StarbasePreview } from "./StarbasePreview";
import type { ClientCommand, ServerFleet, ServerShip, ServerStarbase, ServerStarbaseSummary } from "../game/GameProtocol";
import {
  getFirstRequiredTechName,
  getRequiredTechIdsForShipHull,
  getRequiredTechIdsForStarbaseBuilding,
} from "../data/Technology";
import type { FactionTechnologyView, TechId } from "../data/Technology";
import { PanelInteractionGate, captureScrollState, restoreScrollStateSoon } from "./panelDomState";
import { dailyToRealMinute, monthlyToRealMinute, RESOURCE_RATE_LABEL } from "../game/ResourceRate";

export interface StarbasePanelData {
  id: string;
  name: string;
  systemName: string;
  ownerName?: string;
  ownerColor?: [number, number, number];
  status?: string;
  power?: string;
  summary?: ServerStarbaseSummary;
  starbase?: ServerStarbase;
  fleets?: ServerFleet[];
  ships?: ServerShip[];
  shipDesigns?: ShipDesign[];
  technology?: FactionTechnologyView | null;
  factionEconomy?: FactionEconomyState | null;
  planetStates?: PlanetState[];
  species?: SpeciesState[];
  armies?: ArmyUnit[];
  playerFactionId?: number;
  /** Kind of nebula the starbase's system sits in, if any (gates some buildings). */
  nebulaKind?: NebulaKind | null;
  onStarbaseCommand?: (command: ClientCommand) => void;
  onClose?: (starbaseId: string) => void;
}

const STYLE_ID = "starbase-panel-style";
const STARBASE_SCROLL_SELECTORS = [
  ".sbContent",
  ".sbBuildingList",
  ".sbQueueList",
  ".sbOrbitList",
  ".sbShipQueueList",
  ".sbAvailableShipList",
  ".sbDefensePlatformList",
  ".sbDefenseDesignList",
  ".sbArmyRecruitmentList",
] as const;

type StarbaseTab = "starbase" | "defenses" | "shipyard";

export class StarbasePanel {
  private root: HTMLDivElement;
  private preview?: StarbasePreview;
  private panelElement: HTMLDivElement | null = null;
  private currentData: StarbasePanelData | null = null;
  private activeTab: StarbaseTab = "starbase";
  private position = { x: 42, y: 74 };
  private dragOffset = { x: 0, y: 0 };
  private isDragging = false;
  private buildingPickerSlotIndex: number | null = null;
  private defensePlatformPickerOpen = false;
  private pendingRefreshData: StarbasePanelData | null = null;
  private pendingRefreshTimer: number | null = null;
  private readonly interactionGate = new PanelInteractionGate();

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (!this.isDragging || !this.panelElement) return;
    ev.preventDefault();
    const rect = this.panelElement.getBoundingClientRect();
    this.position.x = Math.max(8, Math.min(window.innerWidth - rect.width - 8, ev.clientX - this.dragOffset.x));
    this.position.y = Math.max(8, Math.min(window.innerHeight - rect.height - 8, ev.clientY - this.dragOffset.y));
    this.applyPosition();
  };

  private readonly onPointerUp = (): void => {
    this.isDragging = false;
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
  };

  constructor() {
    this.root = document.getElementById("spaceHudRoot") as HTMLDivElement;
    if (!this.root) {
      this.root = document.createElement("div");
      this.root.id = "spaceHudRoot";
      document.body.appendChild(this.root);
    }
    this.injectStyles();
  }

  public show(data: StarbasePanelData): void {
    if (this.currentData?.id !== data.id) {
      if (this.currentData) this.currentData.onClose?.(this.currentData.id);
      this.activeTab = "starbase";
      this.buildingPickerSlotIndex = null;
      this.defensePlatformPickerOpen = false;
    }
    this.clearPendingRefresh();
    this.currentData = data;
    const scrollState = captureScrollState(this.panelElement, STARBASE_SCROLL_SELECTORS);
    if (!this.panelElement) {
      this.panelElement = document.createElement("div");
      this.panelElement.className = "starbasePanel";
      this.panelElement.setAttribute("role", "dialog");
      this.panelElement.innerHTML = `
        <div class="sbHeader" data-starbase-drag></div>
        <div class="sbHeroRow"></div>
        <div class="sbContent"></div>
        <nav class="sbTabs"></nav>`;
      this.root.appendChild(this.panelElement);
      this.preview = new StarbasePreview(this.panelElement.querySelector<HTMLElement>(".sbHeroRow")!, index => {
        if (!this.currentData || this.activeTab !== "starbase") return;
        const button = this.panelElement?.querySelector<HTMLButtonElement>(`[data-sb-building-slot="${index}"]`);
        if (!button) return;
        this.preview?.expand(false);
        button.click();
      });
      this.bindDrag();
      window.addEventListener("resize", this.applyPosition);
    }
    this.interactionGate.bind(this.panelElement);

    const accent = data.ownerColor
      ? `rgba(${Math.round(data.ownerColor[0] * 255)}, ${Math.round(data.ownerColor[1] * 255)}, ${Math.round(data.ownerColor[2] * 255)}, 0.95)`
      : "rgba(114, 226, 255, 0.95)";
    this.panelElement.style.setProperty("--starbase-accent", accent);
    this.panelElement.setAttribute("aria-label", data.name);
    const changedTab = this.panelElement.dataset.tab !== this.activeTab;
    this.panelElement.dataset.tab = this.activeTab;
    const wasChoosing = !!this.panelElement.querySelector(".sbBuildingPicker");
    this.panelElement.querySelector<HTMLElement>(".sbHeader")!.innerHTML = this.renderHeader(data);
    this.panelElement.querySelector<HTMLElement>(".sbContent")!.innerHTML = this.renderBody(data);
    this.panelElement.querySelector<HTMLElement>(".sbTabs")!.innerHTML = [
      this.renderTab("starbase", "Starbase"),
      this.renderTab("defenses", "Defenses"),
      this.renderTab("shipyard", "Shipyard"),
    ].join("");
    this.preview?.update(data, this.activeTab === "starbase" ? this.buildingPickerSlotIndex : null);
    this.applyPosition();
    this.bindEvents(data);
    const choosing = !!this.panelElement.querySelector(".sbBuildingPicker");
    if (changedTab || wasChoosing !== choosing) {
      this.panelElement.querySelector<HTMLElement>(".sbContent")!.scrollTop = 0;
    } else restoreScrollStateSoon(this.panelElement, scrollState);
  }

  public escape(): boolean {
    if (!this.currentData) return false;
    if (this.preview?.back()) return true;
    if (this.activeTab === "starbase" && this.buildingPickerSlotIndex !== null) {
      this.buildingPickerSlotIndex = null;
      this.show(this.currentData);
    } else if (this.activeTab === "defenses" && this.defensePlatformPickerOpen) {
      this.defensePlatformPickerOpen = false;
      this.show(this.currentData);
    } else this.close();
    return true;
  }

  public close(): void {
    const closingId = this.currentData?.id ?? null;
    const onClose = this.currentData?.onClose;
    this.onPointerUp();
    this.clearPendingRefresh();
    this.interactionGate.clear();
    window.removeEventListener("resize", this.applyPosition);
    this.preview?.dispose();
    this.preview = undefined;
    this.panelElement?.remove();
    this.panelElement = null;
    this.currentData = null;
    this.activeTab = "starbase";
    this.defensePlatformPickerOpen = false;
    if (closingId) onClose?.(closingId);
  }

  public unavailable(id: string): void {
    if (this.currentData?.id === id) this.close();
  }

  public refreshStarbase(starbase: ServerStarbase): void {
    if (!this.currentData || this.currentData.id !== starbase.id) return;
    const value = computeStarbasePower(starbase);
    const power = value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : `${Math.round(value / 1000)}K`;
    const nextData = { ...this.currentData, starbase, summary: starbase, status: starbase.status, power };
    this.currentData = nextData;
    this.updateContext(nextData);
  }

  public refreshMilitaryContext(fleets: ServerFleet[], ships: ServerShip[], shipDesigns: ShipDesign[]): void {
    if (!this.currentData) return;
    const nextData = { ...this.currentData, fleets, ships, shipDesigns };
    this.currentData = nextData;
    if (this.activeTab !== "defenses" && this.activeTab !== "shipyard") return;
    this.updateContext(nextData);
  }

  public refreshArmyContext(armies: ArmyUnit[], planetStates?: PlanetState[]): void {
    if (!this.currentData) return;
    const nextData = { ...this.currentData, armies, planetStates: planetStates ?? this.currentData.planetStates };
    this.currentData = nextData;
    if (this.activeTab === "defenses") this.updateContext(nextData);
  }

  public refreshFactionEconomy(factionEconomy: FactionEconomyState | null): void {
    if (!this.currentData) return;
    const nextData = { ...this.currentData, factionEconomy };
    this.currentData = nextData;
    if (this.activeTab === "shipyard") this.updateContext(nextData);
  }

  private updateContext(nextData: StarbasePanelData): void {
    if (this.shouldDeferRefresh()) {
      this.pendingRefreshData = nextData;
      this.schedulePendingRefresh();
    } else this.show(nextData);
  }

  public dispose(): void {
    this.close();
  }

  private bindDrag(): void {
    this.panelElement?.querySelector<HTMLElement>("[data-starbase-drag]")?.addEventListener("pointerdown", (ev) => {
      if (!this.panelElement || (ev.target as HTMLElement).closest("button")) return;
      ev.preventDefault();
      const rect = this.panelElement.getBoundingClientRect();
      this.dragOffset.x = ev.clientX - rect.left;
      this.dragOffset.y = ev.clientY - rect.top;
      this.isDragging = true;
      window.addEventListener("pointermove", this.onPointerMove);
      window.addEventListener("pointerup", this.onPointerUp);
    });
  }

  private bindEvents(data: StarbasePanelData): void {
    if (!this.panelElement) return;
    this.panelElement.querySelector<HTMLButtonElement>("[data-starbase-close]")?.addEventListener("click", () => this.close());
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-berth], [data-sb-pick-building]").forEach((button) => {
      const enter = () => {
        const proposed = button.dataset.sbPickBuilding as StarbaseBuildingKind | undefined;
        const index = proposed ? this.buildingPickerSlotIndex : Number(button.dataset.sbBerth);
        if (index !== null && Number.isInteger(index)) this.preview?.highlight(index, proposed);
      };
      const leave = () => this.preview?.highlight();
      button.addEventListener("pointerenter", enter);
      button.addEventListener("pointerleave", leave);
      button.addEventListener("focus", enter);
      button.addEventListener("blur", leave);
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-starbase-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        this.preview?.expand(false);
        this.activeTab = (button.dataset.starbaseTab as StarbaseTab | undefined) ?? "starbase";
        this.show(this.currentData ?? data);
      });
    });
    this.panelElement.querySelector<HTMLButtonElement>("[data-sb-upgrade]")?.addEventListener("click", () => {
      data.onStarbaseCommand?.({ type: "upgradeStarbase", starbaseId: data.id });
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-building-slot]").forEach((button) => {
      button.addEventListener("click", () => {
        const slotIndex = Number(button.dataset.sbBuildingSlot);
        if (!Number.isInteger(slotIndex)) return;
        this.buildingPickerSlotIndex = slotIndex;
        this.show(this.currentData ?? data);
      });
    });
    this.panelElement.querySelector<HTMLButtonElement>("[data-sb-close-building-picker]")?.addEventListener("click", () => {
      this.buildingPickerSlotIndex = null;
      this.show(this.currentData ?? data);
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-pick-building]").forEach((button) => {
      button.addEventListener("click", () => {
        if (this.buildingPickerSlotIndex === null) return;
        const buildingKind = button.dataset.sbPickBuilding as StarbaseBuildingKind | undefined;
        if (!buildingKind) return;
        data.onStarbaseCommand?.({
          type: "buildStarbaseBuilding",
          starbaseId: data.id,
          slotIndex: this.buildingPickerSlotIndex,
          buildingKind,
        });
      });
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-build-ship]").forEach((button) => {
      button.addEventListener("click", () => {
        const shipKind = button.dataset.sbBuildShip as keyof typeof STARBASE_SHIP_DEFINITIONS | undefined;
        if (!shipKind) return;
        data.onStarbaseCommand?.({
          type: "buildStarbaseShip",
          starbaseId: data.id,
          shipKind,
        });
      });
    });
    this.panelElement.querySelector<HTMLButtonElement>("[data-sb-open-defense-designs]")?.addEventListener("click", () => {
      this.defensePlatformPickerOpen = true;
      this.show(this.currentData ?? data);
    });
    this.panelElement.querySelector<HTMLButtonElement>("[data-sb-close-defense-designs]")?.addEventListener("click", () => {
      this.defensePlatformPickerOpen = false;
      this.show(this.currentData ?? data);
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-build-defense-design]").forEach((button) => {
      button.addEventListener("click", () => {
        const designId = button.dataset.sbBuildDefenseDesign;
        if (!designId) return;
        data.onStarbaseCommand?.({
          type: "buildStarbaseShip",
          starbaseId: data.id,
          shipKind: "defensePlatform",
          designId,
        });
      });
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-reactivate-platform]").forEach((button) => {
      button.addEventListener("click", () => {
        const shipId = button.dataset.sbReactivatePlatform;
        if (!shipId) return;
        data.onStarbaseCommand?.({ type: "upgradeShip", starbaseId: data.id, shipId });
      });
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-cancel-ship-queue]").forEach((button) => {
      button.addEventListener("click", () => {
        const queueItemId = button.dataset.sbCancelShipQueue;
        if (!queueItemId) return;
        data.onStarbaseCommand?.({
          type: "cancelShipConstruction",
          yardKind: "starbase",
          yardId: data.id,
          queueItemId,
        });
      });
    });
    this.panelElement.querySelectorAll<HTMLButtonElement>("[data-sb-recruit-army]").forEach((button) => button.addEventListener("click", () => {
      const [armyTypeId, speciesId] = (button.dataset.sbRecruitArmy ?? "").split(":");
      if (!armyTypeId || !speciesId) return;
      data.onStarbaseCommand?.({ type: "queueArmyRecruitment", yardKind: "starbase", yardId: data.id, armyTypeId: armyTypeId as keyof typeof ARMY_TYPE_DEFINITIONS, speciesId });
    }));
  }

  private applyPosition = (): void => {
    if (!this.panelElement) return;
    const rect = this.panelElement.getBoundingClientRect();
    const x = Math.max(8, Math.min(window.innerWidth - rect.width - 8, this.position.x));
    const y = Math.max(8, Math.min(window.innerHeight - rect.height - 8, this.position.y));
    this.panelElement.style.left = `${x}px`;
    this.panelElement.style.top = `${y}px`;
  };

  private shouldDeferRefresh(): boolean {
    return this.isDragging || this.interactionGate.isBusy(this.panelElement);
  }

  private schedulePendingRefresh(delayMs = 120): void {
    if (this.pendingRefreshTimer !== null) return;
    this.pendingRefreshTimer = window.setTimeout(() => {
      this.pendingRefreshTimer = null;
      if (!this.pendingRefreshData || !this.panelElement) return;
      if (this.shouldDeferRefresh()) {
        this.schedulePendingRefresh();
        return;
      }
      this.show(this.currentData ?? this.pendingRefreshData);
    }, delayMs);
  }

  private clearPendingRefresh(): void {
    if (this.pendingRefreshTimer !== null) {
      window.clearTimeout(this.pendingRefreshTimer);
      this.pendingRefreshTimer = null;
    }
    this.pendingRefreshData = null;
  }

  private renderHeader(data: StarbasePanelData): string {
    return `
        <div class="sbHeaderIcon" aria-hidden="true" style="${modelArt(data.starbase?.level ?? data.summary?.level ?? "outpost")}"></div>
        <div>
          <div class="sbTitle">${this.escapeHtml(data.name)}</div>
          <div class="sbSubtitle">${this.escapeHtml(data.systemName)} | ${this.escapeHtml(data.ownerName ?? "Unknown Command")}</div>
        </div>
        <button class="sbClose" type="button" data-starbase-close aria-label="Close starbase panel">X</button>
    `;
  }

  private renderBody(data: StarbasePanelData): string {
    if (this.activeTab === "defenses") return this.renderDefenses(data);
    if (this.activeTab === "shipyard") return this.renderShipyard(data);
    return this.renderStarbase(data);
  }

  private renderStarbase(data: StarbasePanelData): string {
    const level = data.starbase?.level ?? data.summary?.level ?? "outpost";
    const definition = STARBASE_LEVEL_DEFINITIONS[level] ?? STARBASE_LEVEL_DEFINITIONS.outpost;
    const nextLevel = getNextStarbaseLevel(level);
    const nextDefinition = nextLevel ? STARBASE_LEVEL_DEFINITIONS[nextLevel] : null;
    const upgrade = definition.upgrade;
    const slots = Array.isArray(data.starbase?.buildingSlots)
      ? data.starbase.buildingSlots
      : Array<StarbaseBuildingKind | null>(9).fill(null);
    const queue = Array.isArray(data.starbase?.constructionQueue) ? data.starbase.constructionQueue : [];
    const slot = this.buildingPickerSlotIndex;
    if (slot !== null && (slot >= definition.buildingSlots || slots[slot] || hasQueuedStarbaseBuildingTarget(queue, slot))) {
      this.buildingPickerSlotIndex = null;
    }
    return `
      <section class="sbBody sbStarbaseBody">
        <div class="sbLeftColumn">
          <div class="sbTierGrid">
            <article>
              <span>Current Frame</span>
              <strong>${this.escapeHtml(definition.label)}</strong>
              <small>${definition.buildingSlots} building slots · ${definition.defensePlatformCapacity} platforms</small>
              <small class="sbCapacity">${data.starbase ? `${slots.filter(Boolean).length} / ${definition.buildingSlots} berths occupied` : "Awaiting station details"}</small>
            </article>
            <article>
              <span>Upgrade Target</span>
              <strong>${nextDefinition ? this.escapeHtml(nextDefinition.label) : "Maximum Level"}</strong>
              <small>${upgrade ? `${this.escapeHtml(this.renderInlineCost(upgrade.cost))} | ${upgrade.buildDays} days` : "No further upgrade"}</small>
              ${nextDefinition ? `<button type="button"${data.starbase ? "" : " disabled"} data-sb-upgrade>Upgrade · +${nextDefinition.buildingSlots - definition.buildingSlots} berths</button>` : ""}
            </article>
          </div>
          <div class="sbSectionTitle">Starbase Buildings</div>
          <div class="sbSlotGrid buildings">${this.renderSlots(slots, definition.buildingSlots, queue)}</div>
        </div>
        <aside class="sbSideStack">
          ${this.buildingPickerSlotIndex === null ? `
          <div class="sbEconomyPanel">
            <div class="sbEconomyColumn">
              <div class="sbSectionTitle">Starbase Production</div>
              <div class="sbTokenGrid">${this.renderResourceTokens(data.starbase?.economy?.production ?? definition.production, "positive")}</div>
            </div>
            <div class="sbEconomyColumn">
              <div class="sbSectionTitle">Starbase Upkeep</div>
              <div class="sbTokenGrid">${this.renderResourceTokens(data.starbase?.economy?.upkeep ?? definition.upkeep, "negative")}</div>
            </div>
          </div>
          ` : this.renderBuildingPicker(this.buildingPickerSlotIndex)}
          <div class="sbQueue">
            <div class="sbSectionTitle">Starbase Queue</div>
            <div class="sbQueueList">
              ${queue.length === 0
                ? '<div class="sbQueueEmpty">No queued starbase orders.</div>'
                : queue.map((item) => {
                  const totalDays = Math.max(1, item.totalDays ?? 1);
                  const remainingDays = Math.max(0, item.remainingDays ?? totalDays);
                  const progress = Math.max(0, Math.min(100, ((totalDays - remainingDays) / totalDays) * 100));
                  return `
                    <div class="sbQueueItem">
                      <div class="sbQueueItemMain">
                        <strong title="${this.escapeHtml(item.label ?? "Starbase Order")}">${this.escapeHtml(item.label ?? "Starbase Order")}</strong>
                        <span>${Math.ceil(remainingDays)} days remaining</span>
                      </div>
                      <div class="sbQueueBar"><span style="width: ${progress}%"></span></div>
                    </div>
                  `;
                }).join("")}
            </div>
          </div>
        </aside>
      </section>
    `;
  }

  private renderDefenses(data: StarbasePanelData): string {
    const starbase = data.starbase;
    const definition = STARBASE_LEVEL_DEFINITIONS[starbase?.level ?? data.summary?.level ?? "outpost"] ?? STARBASE_LEVEL_DEFINITIONS.outpost;
    const coverage = stationRanges(definition.level);
    const platformFleetIds = new Set((data.fleets ?? [])
      .filter((fleet) => fleet.stationaryStarbaseId === data.id)
      .map((fleet) => fleet.id));
    const platforms = (data.ships ?? []).filter((ship) => (
      ship.shipKind === "defensePlatform" && platformFleetIds.has(ship.fleetId)
    ));
    const queue = starbase?.shipQueue ?? [];
    const queuedPlatforms = queue.filter((item) => item.kind === "build" && item.shipKind === "defensePlatform").length;
    const reservedCapacity = platforms.length + queuedPlatforms;
    const shipyardCount = starbase ? countStarbaseShipyards(starbase.buildingSlots) : 0;
    const atCapacity = reservedCapacity >= definition.defensePlatformCapacity;
    const designs = (data.shipDesigns ?? []).filter((design) => (
      design.shipKind === "defensePlatform" && design.status === "active"
    ));
    return `
      <section class="sbBody sbDefenseBody">
        <article class="sbDefenseColumn">
          <div class="sbDefenseHeader">
            <div><span>Defense Platforms</span><strong>${platforms.length} deployed${queuedPlatforms > 0 ? ` + ${queuedPlatforms} queued` : ""}</strong></div>
            <div class="sbDefenseCapacity"><span>${reservedCapacity} / ${definition.defensePlatformCapacity}</span><button type="button" data-sb-open-defense-designs ${shipyardCount > 0 && !atCapacity ? "" : "disabled"} aria-label="Add defense platform">+</button></div>
          </div>
          <div class="sbStationRange">All ${coverage.total} station batteries cover ${coverage.fullFrom}–${coverage.fullTo} units from the hull.
            Close passes and longer distances up to ${coverage.farthest} units are covered by ${coverage.distant} ${coverage.distant === 1 ? "battery" : "batteries"}.</div>
          <div class="sbDefensePlatformList">
            ${platforms.length === 0 ? '<div class="sbQueueEmpty">No defense platforms deployed.</div>' : platforms.map((platform) => {
              const design = (data.shipDesigns ?? []).find((candidate) => candidate.id === platform.designId);
              const hullPercent = platform.maxHull > 0 ? Math.round((platform.hull / platform.maxHull) * 100) : 0;
              const queued = queue.some((item) => item.kind === "upgrade" && item.shipId === platform.id);
              const status = platform.disabled ? (queued ? "Reactivation queued" : "Captured - disabled") : "Online";
              return `<div class="sbDefensePlatformCard"><span class="sbShipIcon" aria-hidden="true" style="${modelArt("defensePlatform")}"></span><span><strong>${this.escapeHtml(design?.name ?? "Defense Platform")}</strong><small>${status} | Hull ${hullPercent}% | Shield ${Math.round(platform.shield)} / ${Math.round(platform.maxShield)}</small></span>${platform.disabled && !queued ? `<button type="button" data-sb-reactivate-platform="${this.escapeHtml(platform.id)}" ${shipyardCount > 0 ? "" : "disabled"}>Reactivate</button>` : ""}</div>`;
            }).join("")}
          </div>
        </article>
        <article class="sbDefenseColumn">
          ${this.defensePlatformPickerOpen ? `
            <div class="sbDefenseHeader"><div><span>Platform Designs</span><strong>Select to queue</strong></div><button class="sbDefenseBack" type="button" data-sb-close-defense-designs>Queue</button></div>
            <div class="sbDefenseDesignList">
              ${designs.length === 0 ? '<div class="sbQueueEmpty">Create an active defense-platform design in the Ship Designer first.</div>' : designs.map((design) => `
                <button class="sbDefenseDesignCard" type="button" data-sb-build-defense-design="${this.escapeHtml(design.id)}" ${atCapacity ? "disabled" : ""}>
                  <span class="sbShipIcon" aria-hidden="true" style="${modelArt("defensePlatform")}"></span><span><strong>${this.escapeHtml(design.name)}</strong><small>Queue platform; picker remains open</small></span>
                </button>
              `).join("")}
            </div>
          ` : `
            <div class="sbSectionTitle">Shipyard Queue</div>
            <div class="sbShipQueueList">${this.renderShipQueueItems(starbase, shipyardCount)}</div>
          `}
        </article>
        <article class="sbDefenseColumn sbArmyRecruitmentColumn">
          ${this.renderArmyRecruitment(data, shipyardCount)}
        </article>
      </section>
    `;
  }

  private renderShipyard(data: StarbasePanelData): string {
    const starbase = data.starbase;
    const shipyardCount = starbase ? countStarbaseShipyards(starbase.buildingSlots) : 0;
    const shipQueue = starbase?.shipQueue ?? [];
    const activeCount = Math.min(shipyardCount, shipQueue.length);
    const orbitingFleetIds = new Set((data.fleets ?? [])
      .filter((fleet) => fleet.orbitTarget?.kind === "starbase" && fleet.orbitTarget.starbaseId === starbase?.id)
      .map((fleet) => fleet.id));
    const orbitingShips = (data.ships ?? []).filter((ship) => orbitingFleetIds.has(ship.fleetId));
    return `
      <section class="sbBody sbShipyardBody">
        <article class="sbShipyardColumn sbOrbitColumn">
          <div class="sbShipyardSummary">
            <div class="sbShipyardIcon" aria-hidden="true" style="${modelArt("shipyard")}"></div>
            <div>
              <span>Shipyards</span>
              <strong>${shipyardCount}</strong>
              <small>${activeCount} active slip${activeCount === 1 ? "" : "s"}</small>
            </div>
          </div>
          <div class="sbSectionTitle">Orbiting Ships</div>
          <div class="sbOrbitList">
            ${orbitingShips.length === 0 ? '<div class="sbQueueEmpty">No ships are orbiting this starbase.</div>' : orbitingShips.map((ship) => {
              const design = (data.shipDesigns ?? []).find((candidate) => candidate.id === ship.designId);
              const shield = ship.maxShield > 0 ? Math.round(100 * ship.shield / ship.maxShield) : 100;
              const armor = ship.maxArmor > 0 ? Math.round(100 * ship.armor / ship.maxArmor) : 100;
              const hull = ship.maxHull > 0 ? Math.round(100 * ship.hull / ship.maxHull) : 0;
              const criticals = [
                ship.subsystemState?.engineDisabled ? (ship.subsystemState.emergencyMobility ? "engine stabilized" : "engine disabled") : "",
                (ship.subsystemState?.disabledWeaponKeys.length ?? 0) > 0 ? `${ship.subsystemState!.disabledWeaponKeys.length} weapon disabled` : "",
              ].filter(Boolean).join(", ");
              const service = hull < 100
                ? (shipyardCount > 0 ? "Hull reconstruction active" : "Hull repair requires shipyard")
                : armor < 100 ? "Armor repair active" : shield < 100 ? "Shield recharge active" : "Ready";
              const serviceDetail = hull < 100 && shipyardCount > 0
                ? (() => { const rate = ship.maxHull / 1_440; return `ETA ${Math.ceil((ship.maxHull - ship.hull) / Math.max(0.001, rate))} min | -${(rate * 0.04).toFixed(2)} minerals/min, -${(rate * 0.06).toFixed(2)} alloys/min`; })()
                : armor < 100
                  ? (() => { const rate = ship.maxArmor / 480; return `ETA ${Math.ceil((ship.maxArmor - ship.armor) / Math.max(0.001, rate))} min | -${(rate * 0.02).toFixed(2)} minerals/min, -${(rate * 0.035).toFixed(2)} alloys/min`; })()
                  : shield < 100
                    ? (() => { const rate = ship.maxShield / 60; return `ETA ${Math.ceil((ship.maxShield - ship.shield) / Math.max(0.001, rate))} min | -${(rate * 0.015).toFixed(2)} energy/min`; })()
                    : "";
              return `<div class="sbDefensePlatformCard"><span class="sbShipIcon" aria-hidden="true" style="${modelArt(ship.shipKind)}"></span><span><strong>${this.escapeHtml(design?.name ?? ship.shipKind)}</strong><small>S ${shield}% | A ${armor}% | H ${hull}% · ${this.escapeHtml(service)}${criticals ? ` · ${this.escapeHtml(criticals)}` : ""}${serviceDetail ? `<br>${this.escapeHtml(serviceDetail)}` : ""}</small></span></div>`;
            }).join("")}
          </div>
        </article>
        <article class="sbShipyardColumn">
          <div class="sbSectionTitle">Modifier Effects</div>
          <div class="sbModifierGrid">
            <span>Build Speed +0%</span>
            <span>Alloy Efficiency +0%</span>
            <span>Crew Training +0%</span>
          </div>
          <div class="sbSectionTitle">Shipyard Queue</div>
          <div class="sbShipQueueList">
            ${this.renderShipQueueItems(starbase, shipyardCount)}
          </div>
        </article>
        <article class="sbShipyardColumn">
          <div class="sbSectionTitle">Shipbuilding Demand</div>
          <div class="sbDemandPanel">
            <span>Active shipyard demand: ${this.renderDailyDemand(this.getActiveShipyardDemand(starbase))}</span>
            <span>Available Crew: ${this.formatCompact(data.factionEconomy?.crewStockpile ?? 0)}</span>
            <span>Reserved Crew: ${this.formatCompact(shipQueue.reduce((total, item) => total + item.reservedCrew, 0))}</span>
            <span>Completed ships: spawn as new fleets in orbit</span>
          </div>
          <div class="sbSectionTitle">Available Ships</div>
          <div class="sbAvailableShipList">
            ${STARBASE_SHIP_KINDS.filter((kind) => kind !== "defensePlatform" && kind !== "armyShip").map((kind) => {
              const definition = STARBASE_SHIP_DEFINITIONS[kind];
              const predictedAlloys = definition.alloyUpkeepPerDay * definition.buildDays;
              const lockedByTechnology = !this.isShipHullUnlocked(data.technology, kind);
              const canBuild = shipyardCount > 0 && !lockedByTechnology;
              const note = lockedByTechnology
                ? `Requires ${this.getRequiredShipHullTechnologyName(kind)}`
                : `${this.formatCompact(predictedAlloys)} alloys predicted | ${definition.buildDays} days | ${this.formatCompact(definition.crewDemand)} crew`;
              return `
                <button class="sbAvailableShipCard" type="button" data-sb-build-ship="${kind}" ${canBuild ? "" : "disabled"}>
                  <span class="sbShipIcon" aria-hidden="true" style="${modelArt(kind)}"></span>
                  <span>
                    <strong>${this.escapeHtml(definition.label)}</strong>
                    <small>${this.escapeHtml(definition.className)}</small>
                    <em>${this.escapeHtml(note)}</em>
                  </span>
                </button>
              `;
            }).join("")}
          </div>
        </article>
      </section>
    `;
  }

  private renderArmyRecruitment(data: StarbasePanelData, shipyardCount: number): string {
    const factionId = data.playerFactionId;
    const populationBySpecies = new Map<string, number>();
    for (const planet of data.planetStates ?? []) {
      if (!planet.isHabited || planet.ownerId !== factionId) continue;
      for (const entry of planet.speciesPopulations) populationBySpecies.set(entry.speciesId, (populationBySpecies.get(entry.speciesId) ?? 0) + entry.population);
    }
    const species = (data.species ?? []).filter((entry) => (populationBySpecies.get(entry.id) ?? 0) > 0).sort((a, b) => a.name.localeCompare(b.name));
    const usedBySpecies = new Map<string, number>();
    for (const army of data.armies ?? []) if (army.ownerId === factionId && army.mobility === "mobile") usedBySpecies.set(army.speciesId, (usedBySpecies.get(army.speciesId) ?? 0) + 1);
    for (const planet of data.planetStates ?? []) for (const item of planet.defense.shipQueue) if (planet.ownerId === factionId && item.kind === "armyBuild" && item.speciesId) usedBySpecies.set(item.speciesId, (usedBySpecies.get(item.speciesId) ?? 0) + 1);
    for (const item of data.starbase?.shipQueue ?? []) if (item.kind === "armyBuild" && item.speciesId) usedBySpecies.set(item.speciesId, (usedBySpecies.get(item.speciesId) ?? 0) + 1);
    const crew = data.factionEconomy?.crewStockpile ?? 0;
    return `<div class="sbDefenseHeader"><div><span>Army Recruitment</span><strong>${shipyardCount} active lane${shipyardCount === 1 ? "" : "s"}</strong></div></div>
      <div class="sbArmyRecruitmentList">
        ${MOBILE_ARMY_TYPE_IDS.flatMap((typeId) => {
          const definition = ARMY_TYPE_DEFINITIONS[typeId];
          const techUnlocked = !definition.requiredTechnologyId || data.technology?.completedTechIds.includes(definition.requiredTechnologyId as TechId) === true;
          return species.map((entry) => {
            const cap = Math.floor((populationBySpecies.get(entry.id) ?? 0) / 100_000_000);
            const used = usedBySpecies.get(entry.id) ?? 0;
            const disabledReason = shipyardCount <= 0 ? "No completed shipyard" : crew < ARMY_TOTAL_CREW_DEMAND ? "Insufficient Crew" : !techUnlocked ? `Requires ${definition.requiredTechnologyId}` : used >= cap ? `Species army cap reached (${used}/${cap})` : "";
            return `<button class="sbDefenseDesignCard sbArmyRecruitmentCard" type="button" data-sb-recruit-army="${typeId}:${this.escapeHtml(entry.id)}" ${disabledReason ? `disabled title="${this.escapeHtml(disabledReason)}"` : ""}>
              <span class="sbShipIcon">${this.escapeHtml(definition.name.slice(0, 2).toUpperCase())}</span>
              <span><strong>${this.escapeHtml(definition.name)} · ${this.escapeHtml(entry.name)}</strong><small>${this.formatCompact(definition.attackPower)} / ${this.formatCompact(definition.defensePower)} nominal · ${getArmyMaxHp(entry.traitIds)} max HP · ${ARMY_TRANSPORT_BUILD_DAYS + definition.trainingDays} days</small><small>${this.escapeHtml(this.renderInlineCost(definition.cost))} · ${this.formatCompact(ARMY_TOTAL_CREW_DEMAND)} Crew · cap ${used}/${cap}${definition.requiredTechnologyId ? ` · ${this.escapeHtml(definition.requiredTechnologyId)}` : " · Starting"}</small></span>
            </button>`;
          });
        }).join("") || '<div class="sbQueueEmpty">No resident species currently meet the recruitment cap.</div>'}
      </div>`;
  }

  private renderShipQueueItems(starbase: ServerStarbase | undefined, shipyardCount: number): string {
    const shipQueue = starbase?.shipQueue ?? [];
    if (shipQueue.length === 0) return '<div class="sbQueueEmpty">No ships queued.</div>';
    return shipQueue.map((item, index) => {
      const totalDays = Math.max(1, item.totalDays);
      const progress = Math.max(0, Math.min(100, ((totalDays - item.remainingDays) / totalDays) * 100));
      const isActive = index < shipyardCount;
      const verb = item.kind === "upgrade" ? "Upgrading" : "Building";
      const waitingVerb = item.kind === "upgrade" ? "Upgrade queued" : "Waiting";
      return `
        <div class="sbShipQueueItem ${isActive ? "active" : ""}">
          <div class="sbShipQueueMain">
            <strong title="${this.escapeHtml(item.label)}">${this.escapeHtml(item.label)}</strong>
            <span>${isActive ? verb : waitingVerb} | ${Math.ceil(item.remainingDays)}d</span>
          </div>
          <button class="sbShipQueueCancel" type="button" data-sb-cancel-ship-queue="${this.escapeHtml(item.id)}">Cancel</button>
          <div class="sbShipQueueCosts">
            <small><span>Demand</span><strong>${this.renderDailyDemand(item.resourceUpkeepPerDay)}</strong></small>
            <small><span>Cost</span><strong>${this.renderInlineCost(item.cost)}</strong></small>
          </div>
          <div class="sbQueueBar"><span style="width: ${progress}%"></span></div>
        </div>
      `;
    }).join("");
  }

  private getActiveShipyardDemand(starbase?: ServerStarbase): ResourceCounts {
    const demand = createEmptyResourceCounts();
    if (!starbase) return demand;
    const shipyardCount = countStarbaseShipyards(starbase.buildingSlots);
    for (const item of starbase.shipQueue.slice(0, shipyardCount)) {
      for (const resource of RESOURCE_KINDS) {
        demand[resource] += item.resourceUpkeepPerDay[resource];
      }
    }
    return demand;
  }

  private renderSlots(
    labels: Array<StarbaseBuildingKind | null>,
    unlockedSlots: number,
    queue: ServerStarbase["constructionQueue"],
  ): string {
    return Array.from({ length: 9 }, (_, index) => {
      const buildingKind = labels[index] ?? null;
      const definition = buildingKind ? STARBASE_BUILDING_DEFINITIONS[buildingKind] : null;
      const queued = queue.find((item) => item.kind === "building" && item.slotIndex === index);
      const pictured = buildingKind ?? queued?.buildingKind;
      const locked = index >= unlockedSlots;
      const canClick = !!this.currentData?.starbase && !locked && !definition && !queued;
      return `
      <button ${locked ? "" : `data-sb-berth="${index}"`} class="sbSlot ${definition ? "filled" : "empty"} ${locked ? "locked" : ""} ${queued ? "queued" : ""}" type="button" ${canClick ? `data-sb-building-slot="${index}"` : "disabled"}>
        ${pictured && !locked ? `<span aria-hidden="true" style="${modelArt(pictured)}"></span>` : `<span>${queued ? "Q" : "+"}</span>`}
        <small>${locked ? "Locked" : queued ? `${this.escapeHtml(queued.label)} queued` : definition ? this.escapeHtml(definition.label) : `Slot ${index + 1}`}</small>
      </button>
    `;
    }).join("");
  }

  private renderBuildingPicker(slotIndex: number): string {
    return `
      <div class="sbBuildingPicker">
        <div class="sbPickerHeader">
          <div>
            <strong>Build Starbase Building</strong>
            <span>Slot ${slotIndex + 1}</span>
          </div>
          <button type="button" data-sb-close-building-picker>X</button>
        </div>
        <div class="sbBuildingList">
          ${STARBASE_BUILDING_KINDS
            .filter((kind) => this.isStarbaseBuildingAvailableHere(kind))
            .map((kind) => {
            const definition = STARBASE_BUILDING_DEFINITIONS[kind];
            const lockedByTechnology = !this.isStarbaseBuildingUnlocked(this.currentData?.technology, kind);
            const note = lockedByTechnology
              ? `Requires ${this.getRequiredStarbaseBuildingTechnologyName(kind)}`
              : `${this.renderInlineCost(definition.cost)} | ${definition.buildDays} days`;
            return `
              <button class="sbBuildingCard ${lockedByTechnology ? "locked" : ""}" type="button" data-sb-pick-building="${kind}" ${lockedByTechnology ? "disabled" : ""}>
                <span class="sbBuildingIcon" aria-hidden="true" style="${modelArt(kind)}"></span>
                <span class="sbBuildingInfo">
                  <strong>${this.escapeHtml(definition.label)}</strong>
                  <small>${this.escapeHtml(note)}</small>
                  <small>${this.escapeHtml(this.renderBuildingProjectedDelta(definition.production, definition.upkeep))}</small>
                  <em>${this.escapeHtml(definition.description)}</em>
                </span>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  // Nebula-gated buildings (e.g. the Mineral Harvester) only appear when the
  // starbase sits inside the enabling nebula type.
  private isStarbaseBuildingAvailableHere(building: StarbaseBuildingKind): boolean {
    if (!getNebulaGatedBuildingKinds().has(building)) return true;
    const nebulaKind = this.currentData?.nebulaKind;
    return !!nebulaKind && NEBULA_DEFINITIONS[nebulaKind].enablesStarbaseBuilding === building;
  }

  private isStarbaseBuildingUnlocked(technology: FactionTechnologyView | null | undefined, building: StarbaseBuildingKind): boolean {
    const requiredTechIds = getRequiredTechIdsForStarbaseBuilding(building);
    if (requiredTechIds.length === 0) return true;
    return requiredTechIds.some((techId) => this.isTechnologyCompleted(technology, techId));
  }

  private isShipHullUnlocked(technology: FactionTechnologyView | null | undefined, shipKind: keyof typeof STARBASE_SHIP_DEFINITIONS): boolean {
    const requiredTechIds = getRequiredTechIdsForShipHull(shipKind);
    if (requiredTechIds.length === 0) return true;
    return requiredTechIds.some((techId) => this.isTechnologyCompleted(technology, techId));
  }

  private isTechnologyCompleted(technology: FactionTechnologyView | null | undefined, techId: TechId): boolean {
    return technology?.completedTechIds.includes(techId) === true;
  }

  private getRequiredStarbaseBuildingTechnologyName(building: StarbaseBuildingKind): string {
    return getFirstRequiredTechName(getRequiredTechIdsForStarbaseBuilding(building));
  }

  private getRequiredShipHullTechnologyName(shipKind: keyof typeof STARBASE_SHIP_DEFINITIONS): string {
    return getFirstRequiredTechName(getRequiredTechIdsForShipHull(shipKind));
  }

  private renderResourceTokens(counts: ResourceCounts, className: "positive" | "negative"): string {
    const rows = RESOURCE_KINDS
      .filter((resource) => Math.abs(counts[resource]) > 0.0001)
      .map((resource) => `<span class="${className}">${this.escapeHtml(RESOURCE_LABELS[resource])} ${className === "negative" ? "-" : "+"}${this.formatCompact(monthlyToRealMinute(counts[resource]))}${RESOURCE_RATE_LABEL}</span>`);
    return rows.length > 0 ? rows.join("") : '<span class="muted">None</span>';
  }

  private formatCompact(value: number): string {
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${(abs / 1_000).toFixed(1)}K`;
    return abs.toFixed(abs >= 10 ? 0 : 1);
  }

  private renderInlineCost(counts: ResourceCounts): string {
    const parts = RESOURCE_KINDS
      .filter((resource) => Math.abs(counts[resource]) > 0.0001)
      .map((resource) => `${this.formatCompact(counts[resource])} ${RESOURCE_LABELS[resource]}`);
    return parts.length > 0 ? parts.join(", ") : "Free";
  }

  private renderBuildingProjectedDelta(production: ResourceCounts, upkeep: ResourceCounts): string {
    const parts = RESOURCE_KINDS
      .map((resource) => ({ resource, value: production[resource] - upkeep[resource] }))
      .filter(({ value }) => Math.abs(value) > 0.0001)
      .map(({ resource, value }) => `${value >= 0 ? "+" : "-"}${this.formatCompact(value)} ${RESOURCE_LABELS[resource]}/month`);
    return parts.length > 0 ? `Projected: ${parts.join(", ")}` : "Projected: no direct resource change";
  }

  private renderDailyDemand(counts: ResourceCounts): string {
    const parts = RESOURCE_KINDS
      .filter((resource) => Math.abs(counts[resource]) > 0.0001)
      .map((resource) => `${this.formatCompact(dailyToRealMinute(counts[resource]))} ${RESOURCE_LABELS[resource]}${RESOURCE_RATE_LABEL}`);
    return parts.length > 0 ? parts.join(", ") : "None";
  }

  private renderTab(tab: StarbaseTab, label: string): string {
    return `<button class="${this.activeTab === tab ? "active" : ""}" type="button" data-starbase-tab="${tab}">${label}</button>`;
  }

  private injectStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
.starbasePanel {
  --starbase-accent: rgba(114, 226, 255, 0.95);
  position: fixed;
  width: min(860px, calc(100vw - 32px));
  height: min(690px, calc(100vh - 32px));
  box-sizing: border-box;
  z-index: 58;
  pointer-events: auto;
  display: grid;
  grid-template-rows: 58px clamp(115px, 26vh, 204px) minmax(0, 1fr) 44px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--starbase-accent) 76%, transparent);
  background:
    radial-gradient(circle at 70% 22%, color-mix(in srgb, var(--starbase-accent) 12%, transparent), transparent 18rem),
    linear-gradient(180deg, rgba(7, 28, 31, 0.98), rgba(2, 12, 15, 0.99));
  color: #e9fff8;
  font-family: "Orbitron", "Rajdhani", "Trebuchet MS", sans-serif;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.56), inset 0 0 0 1px rgba(255, 255, 255, 0.04);
  user-select: none;
}

.sbHeader {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  cursor: grab;
  border-bottom: 1px solid rgba(103, 255, 221, 0.24);
  background: linear-gradient(90deg, rgba(20, 70, 62, 0.86), rgba(4, 19, 23, 0.92));
}

.sbHeaderIcon {
  flex: 0 0 60px;
  height: 34px;
  background: #092230;
  border: 1px solid rgba(140, 226, 238, .38);
  border-radius: 3px;
}

.sbTitle {
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 0.04em;
}

.sbSubtitle {
  margin-top: 2px;
  color: rgba(206, 232, 226, 0.68);
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.sbClose {
  margin-left: auto;
  width: 36px;
  height: 36px;
  border: 1px solid rgba(103, 255, 221, 0.62);
  background: rgba(6, 42, 38, 0.76);
  color: #bfffee;
  font: inherit;
  cursor: pointer;
}

.sbContent {
  min-height: 0;
  overflow: auto;
  scrollbar-color: #3a7378 transparent;
}

.sbBody {
  min-height: 342px;
  height: 100%;
  box-sizing: border-box;
  padding: 8px;
}

.sbStarbaseBody {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 270px;
  gap: 8px;
}

.sbLeftColumn {
  min-height: 0;
  overflow: auto;
}

.sbTierGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}

.sbTierGrid article,
.sbQueue,
.sbEconomyPanel,
.sbDefenseCard {
  border: 1px solid rgba(103, 255, 221, 0.26);
  background: rgba(5, 24, 25, 0.72);
}

.sbTierGrid article {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 8px;
}

.sbTierGrid span,
.sbTierGrid strong,
.sbTierGrid small {
  grid-column: 1 / span 2;
}

.sbTierGrid span,
.sbSlot small,
.sbQueueItem span,
.sbDefenseCard span {
  color: rgba(206, 232, 226, 0.66);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.sbTierGrid strong {
  font-size: 14px;
}

.sbTierGrid button,
.sbWideButton {
  min-height: 28px;
  border: 1px solid rgba(103, 255, 221, 0.42);
  background: rgba(6, 42, 38, 0.72);
  color: #d8fff6;
  font: inherit;
  font-size: 11px;
}

.sbTierGrid button[data-sb-upgrade] { grid-column: 1 / -1; cursor: pointer; }
.sbTierGrid .sbCapacity { color: #97e8df; align-self: center; }
.sbSlot:not(:disabled):is(:hover, :focus-visible) { opacity: 1; border-color: #9ff7ff; }
.sbTierGrid button:disabled {
  opacity: 0.42;
}

.sbSectionTitle {
  margin: 6px 0;
  color: #eafef8;
  font-size: 13px;
  font-weight: 900;
}

.sbSlotGrid {
  display: grid;
  gap: 5px;
}

.sbSlotGrid.buildings {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.sbSlot {
  min-height: 62px;
  display: grid;
  place-items: center;
  gap: 2px;
  border: 1px solid rgba(103, 255, 221, 0.36);
  background: linear-gradient(145deg, rgba(18, 70, 64, 0.68), rgba(4, 18, 22, 0.94));
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.sbSlot.empty {
  opacity: 0.72;
}

.sbSlot:disabled {
  cursor: default;
}

.sbSlot.locked {
  opacity: 0.24;
  filter: grayscale(0.6);
}

.sbSlot.queued {
  opacity: 0.78;
  border-color: rgba(255, 209, 106, 0.58);
  background: linear-gradient(145deg, rgba(72, 53, 18, 0.72), rgba(4, 18, 22, 0.94));
}

.sbSlot span {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  background: rgba(103, 255, 221, 0.12);
  border: 1px solid rgba(103, 255, 221, 0.38);
  color: #a9ffea;
  font-size: 11px;
  font-weight: 900;
}

.sbSlot:is(.filled, .queued) span {
  width: 34px;
  height: 34px;
  border-color: rgba(140, 226, 238, .26);
}

.sbSlot small {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sbSideStack {
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr) minmax(96px, 0.52fr);
  gap: 8px;
}

.sbBuildingPicker {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-height: 0;
  overflow: auto;
  border: 1px solid rgba(103, 255, 221, 0.26);
  background: rgba(5, 24, 25, 0.72);
  padding: 8px;
}

.sbPickerHeader {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.sbPickerHeader div {
  display: grid;
  gap: 2px;
}

.sbPickerHeader strong {
  font-size: 12px;
}

.sbPickerHeader span {
  color: rgba(206, 232, 226, 0.62);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.sbPickerHeader button {
  margin-left: auto;
  width: 28px;
  height: 28px;
  border: 1px solid rgba(103, 255, 221, 0.5);
  background: rgba(6, 42, 38, 0.72);
  color: #d8fff6;
  font: inherit;
  cursor: pointer;
}

.sbBuildingList {
  grid-auto-rows: max-content;
  max-height: 250px;
  overflow-y: auto;
  display: grid;
  gap: 6px;
  padding-right: 3px;
  scrollbar-width: thin;
}

.sbBuildingList::-webkit-scrollbar {
  width: 6px;
}

.sbBuildingList::-webkit-scrollbar-thumb {
  background: rgba(103, 255, 221, 0.34);
  border-radius: 999px;
}

.sbBuildingCard {
  display: grid;
  padding: 8px;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  min-height: 70px;
  border: 1px solid rgba(103, 255, 221, 0.28);
  background: linear-gradient(135deg, rgba(16, 57, 52, 0.76), rgba(4, 17, 21, 0.94));
  color: #e9fff8;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.sbBuildingCard:hover {
  border-color: rgba(103, 255, 221, 0.72);
}

.sbBuildingIcon {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(103, 255, 221, 0.42);
  background: rgba(103, 255, 221, 0.1);
  color: #a9ffea;
  font-weight: 900;
  font-size: 11px;
}

.sbBuildingInfo {
  min-width: 0;
  display: grid;
  gap: 2px;
}

.sbBuildingInfo strong {
  font-size: 12px;
}

.sbBuildingInfo small {
  color: #ffd16a;
  font-size: 10px;
}

.sbBuildingInfo em {
  color: rgba(216, 238, 232, 0.62);
  font-size: 10px;
  font-style: normal;
  line-height: 1.25;
}

.sbEconomyPanel {
  min-height: 0;
  display: grid;
  grid-template-rows: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 8px;
}

.sbEconomyColumn {
  min-height: 0;
}

.sbTokenGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  font-size: 11px;
}

.sbTokenGrid span {
  padding: 3px 5px;
  border: 1px solid rgba(103, 255, 221, 0.16);
  background: rgba(0, 0, 0, 0.18);
}

.sbTokenGrid .positive {
  color: #6cff9a;
}

.sbTokenGrid .negative {
  color: #ff9b84;
}

.sbTokenGrid .muted {
  grid-column: 1 / span 2;
  color: rgba(206, 232, 226, 0.48);
}

.sbQueue {
  padding: 8px;
  min-height: 0;
  overflow: hidden;
}

.sbQueueList {
  max-height: 118px;
  overflow-y: auto;
  padding-right: 3px;
  scrollbar-width: thin;
}

.sbQueueList::-webkit-scrollbar {
  width: 6px;
}

.sbQueueList::-webkit-scrollbar-thumb {
  background: rgba(103, 255, 221, 0.34);
  border-radius: 999px;
}

.sbQueueItem {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 8px;
  border: 1px solid rgba(255, 224, 123, 0.34);
  background: rgba(42, 31, 11, 0.58);
}

.sbQueueItemMain {
  min-width: 0;
}

.sbQueueItem strong,
.sbQueueItem span {
  display: block;
  min-width: 0;
}

.sbQueueItem strong {
  color: #ffe989;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sbQueueBar {
  height: 5px;
  margin-top: 8px;
  background: rgba(0, 0, 0, 0.48);
  overflow: hidden;
}

.sbQueueBar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #ffd16a, #73ffd9);
}

.sbQueueEmpty {
  margin-top: 8px;
  color: rgba(206, 232, 226, 0.48);
  font-size: 11px;
}

.sbDetailBody {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.sbDefenseBody {
  display: grid;
  grid-template-columns: 1fr 1.08fr 0.92fr;
  gap: 8px;
}

.sbDefenseColumn {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  border: 1px solid rgba(103, 255, 221, 0.26);
  background: rgba(5, 24, 25, 0.72);
  padding: 8px;
}

.sbStationRange {
  margin-bottom: 8px;
  color: #a4c9cc;
  font-size: 12px;
  line-height: 1.4;
}

.sbDefenseHeader {
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 7px;
  padding-bottom: 7px;
  border-bottom: 1px solid rgba(103, 255, 221, 0.18);
}

.sbDefenseHeader > div:first-child {
  min-width: 0;
  display: grid;
  gap: 3px;
}

.sbDefenseHeader span,
.sbGroundArmyPlaceholder > span {
  color: rgba(206, 232, 226, 0.62);
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.09em;
}

.sbDefenseHeader strong {
  font-size: 12px;
}

.sbDefenseCapacity {
  margin-left: auto;
  display: flex !important;
  grid-auto-flow: column;
  align-items: center;
  gap: 6px !important;
  white-space: nowrap;
}

.sbDefenseCapacity span {
  color: #eafff8;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0;
}

.sbDefenseCapacity button,
.sbDefenseBack {
  min-width: 30px;
  height: 30px;
  border: 1px solid rgba(103, 255, 221, 0.52);
  background: rgba(6, 42, 38, 0.8);
  color: #d8fff6;
  font: inherit;
  cursor: pointer;
}

.sbDefenseCapacity button:disabled,
.sbDefenseDesignCard:disabled {
  opacity: 0.38;
  cursor: default;
}

.sbDefenseBack {
  margin-left: auto;
  padding: 0 8px;
  font-size: 10px;
}

.sbDefensePlatformList,
.sbDefenseDesignList {
  grid-auto-rows: max-content;
  min-height: 0;
  max-height: 250px;
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 5px;
  padding-right: 3px;
  scrollbar-width: thin;
}

.sbDefensePlatformCard,
.sbDefenseDesignCard {
  min-width: 0;
  min-height: 52px;
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  padding: 6px;
  border: 1px solid rgba(103, 255, 221, 0.24);
  background: linear-gradient(135deg, rgba(16, 57, 52, 0.68), rgba(4, 17, 21, 0.92));
  color: #e9fff8;
  font: inherit;
  text-align: left;
}

.sbDefenseDesignCard:not(:disabled) {
  cursor: pointer;
}

.sbDefenseDesignCard:not(:disabled):hover {
  border-color: rgba(103, 255, 221, 0.72);
}

.sbDefensePlatformCard strong,
.sbDefensePlatformCard small,
.sbDefenseDesignCard strong,
.sbDefenseDesignCard small {
  display: block;
  min-width: 0;
}

.sbDefensePlatformCard strong,
.sbDefenseDesignCard strong {
  overflow: hidden;
  color: #eafff8;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sbDefensePlatformCard small,
.sbDefenseDesignCard small {
  margin-top: 3px;
  color: rgba(206, 232, 226, 0.58);
  font-size: 9px;
  line-height: 1.3;
}

.sbGroundArmyPlaceholder strong {
  display: block;
  margin-top: 7px;
  font-size: 15px;
}

.sbGroundArmyPlaceholder p {
  color: rgba(216, 238, 232, 0.64);
  font-size: 11px;
  line-height: 1.5;
}

.sbShipyardBody {
  display: grid;
  grid-template-columns: 1fr 1.08fr 1.16fr;
  gap: 8px;
}

.sbShipyardColumn {
  min-height: 0;
  overflow: auto;
  border: 1px solid rgba(103, 255, 221, 0.26);
  background: rgba(5, 24, 25, 0.72);
  padding: 8px;
}

.sbShipyardSummary {
  min-height: 64px;
  display: grid;
  grid-template-columns: 54px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  border: 1px solid rgba(103, 255, 221, 0.22);
  background: linear-gradient(135deg, rgba(16, 57, 52, 0.76), rgba(4, 17, 21, 0.92));
  padding: 7px;
}

.sbShipyardIcon {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(103, 255, 221, 0.42);
  background: rgba(103, 255, 221, 0.12);
  color: #a9ffea;
  font-weight: 900;
}

.sbShipyardSummary span,
.sbShipyardSummary small {
  color: rgba(206, 232, 226, 0.66);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.sbShipyardSummary strong {
  display: block;
  color: #eafff8;
  font-size: 24px;
  line-height: 1;
}

.sbOrbitList,
.sbShipQueueList,
.sbAvailableShipList {
  grid-auto-rows: max-content;
  min-height: 0;
  max-height: 236px;
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 5px;
  padding-right: 3px;
  scrollbar-width: thin;
}

.sbOrbitList::-webkit-scrollbar,
.sbShipQueueList::-webkit-scrollbar,
.sbAvailableShipList::-webkit-scrollbar {
  width: 6px;
}

.sbOrbitList::-webkit-scrollbar-thumb,
.sbShipQueueList::-webkit-scrollbar-thumb,
.sbAvailableShipList::-webkit-scrollbar-thumb {
  background: rgba(103, 255, 221, 0.34);
  border-radius: 999px;
}

.sbOrbitPlaceholder {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  align-items: center;
  min-height: 28px;
  border-left: 3px solid rgba(103, 255, 221, 0.74);
  border-bottom: 1px solid rgba(103, 255, 221, 0.14);
  background: rgba(1, 8, 10, 0.36);
  padding: 3px 6px;
}

.sbOrbitPlaceholder span {
  color: #eafff8;
  font-size: 11px;
  font-weight: 900;
}

.sbOrbitPlaceholder small {
  color: rgba(206, 232, 226, 0.38);
  font-size: 10px;
}

.sbModifierGrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  margin-bottom: 8px;
}

.sbModifierGrid span {
  min-height: 32px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(103, 255, 221, 0.22);
  background: rgba(0, 0, 0, 0.18);
  color: #75ff9b;
  font-size: 10px;
}

.sbShipQueueItem {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  min-width: 0;
  padding: 8px;
  border: 1px solid rgba(103, 255, 221, 0.2);
  background: rgba(1, 8, 10, 0.46);
}

.sbShipQueueItem.active {
  border-color: rgba(103, 255, 221, 0.58);
  box-shadow: inset 3px 0 0 rgba(103, 255, 221, 0.78);
}
.sbArmyRecruitmentList { display: grid; align-content: start; gap: 6px; min-height: 0; overflow-y: auto; padding-right: 3px; }
.sbArmyRecruitmentColumn { min-width: 0; }
.sbArmyRecruitmentCard { width: 100%; text-align: left; }

.sbShipQueueCancel {
  justify-self: end;
  min-height: 24px;
  padding: 2px 8px;
  border: 1px solid rgba(255, 126, 101, 0.48);
  background: rgba(68, 22, 17, 0.72);
  color: #ffc0b3;
  font: inherit;
  font-size: 9px;
  cursor: pointer;
}

.sbShipQueueItem strong,
.sbShipQueueItem span,
.sbShipQueueItem small {
  display: block;
  min-width: 0;
}

.sbShipQueueMain {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.sbShipQueueItem strong {
  min-width: 0;
  font-size: 12px;
  color: #eafff8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sbShipQueueItem span,
.sbShipQueueItem small {
  color: rgba(206, 232, 226, 0.66);
  font-size: 10px;
}

.sbShipQueueCosts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.sbShipQueueCosts small {
  min-width: 0;
  padding: 5px;
  border: 1px solid rgba(103, 255, 221, 0.16);
  background: rgba(0, 0, 0, 0.2);
  line-height: 1.25;
}

.sbShipQueueCosts small > span {
  margin-bottom: 2px;
  color: rgba(206, 232, 226, 0.44);
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.sbShipQueueCosts small > strong {
  color: rgba(232, 255, 247, 0.84);
  font-size: 10px;
  font-weight: 700;
  white-space: normal;
  overflow-wrap: anywhere;
}

.sbShipQueueItem .sbQueueBar {
  margin-top: 0;
}

.sbDemandPanel {
  display: grid;
  gap: 5px;
  margin-bottom: 8px;
  padding: 8px;
  border: 1px solid rgba(103, 255, 221, 0.18);
  background: rgba(0, 0, 0, 0.18);
}

.sbDemandPanel span {
  color: rgba(216, 238, 232, 0.72);
  font-size: 10px;
  line-height: 1.35;
}

.sbAvailableShipCard {
  display: grid;
  padding: 6px;
  grid-template-columns: 54px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  min-height: 58px;
  border: 1px solid rgba(103, 255, 221, 0.28);
  background: linear-gradient(135deg, rgba(16, 57, 52, 0.76), rgba(4, 17, 21, 0.94));
  color: #e9fff8;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.sbAvailableShipCard:disabled {
  opacity: 0.42;
  cursor: default;
}

.sbAvailableShipCard:not(:disabled):hover {
  border-color: rgba(103, 255, 221, 0.72);
}

.sbDefensePlatformCard, .sbDefenseDesignCard:not(.sbArmyRecruitmentCard) {
  grid-template-columns: 54px minmax(0, 1fr);
}

.sbDefensePlatformCard > button {
  grid-column: 1 / -1;
}

.sbShipIcon[aria-hidden] {
  width: 54px;
  height: 31px;
  border: 1px solid rgba(140, 226, 238, .26);
}

.sbShipIcon {
  display: grid;
  place-items: center;
  color: #dffcff;
  font-size: 18px;
}

.sbAvailableShipCard strong,
.sbAvailableShipCard small,
.sbAvailableShipCard em {
  display: block;
}

.sbAvailableShipCard strong {
  font-size: 12px;
}

.sbAvailableShipCard small {
  color: #75ff9b;
  font-size: 10px;
}

.sbAvailableShipCard em {
  color: rgba(216, 238, 232, 0.62);
  font-size: 10px;
  font-style: normal;
  line-height: 1.25;
}

.sbDefenseCard {
  padding: 12px;
}

.sbDefenseCard strong {
  display: block;
  margin-top: 5px;
  font-size: 18px;
}

.sbDefenseCard p {
  color: rgba(216, 238, 232, 0.72);
  line-height: 1.45;
}

.sbTabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid rgba(103, 255, 221, 0.24);
}

.sbTabs button {
  border: 0;
  border-right: 1px solid rgba(103, 255, 221, 0.18);
  background: linear-gradient(135deg, rgba(22, 67, 58, 0.72), rgba(8, 19, 22, 0.94));
  color: rgba(228, 248, 242, 0.78);
  font: inherit;
  font-weight: 900;
  cursor: pointer;
}

@media (max-width: 760px) {
  .starbasePanel {
    width: calc(100vw - 24px);
    height: calc(100dvh - 28px);
    grid-template-rows: 58px clamp(115px, 24vh, 204px) minmax(0, 1fr) 44px;
  }
  .sbBody {
    height: auto;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
  }
  .sbSideStack {
    grid-template-rows: auto auto;
  }
  .sbStarbaseBody:has(.sbBuildingPicker) .sbSideStack { grid-row: 1; }
  .sbHeader > div:nth-child(2) { flex: 1; min-width: 0; }
  .sbHeader .sbTitle, .sbHeader .sbSubtitle {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sbBody :is(.sbTierGrid small, .sbSlot small, .sbQueueEmpty, .sbBuildingInfo small) { font-size: 11px; }
  .sbTierGrid .sbCapacity { font-size: 12px; }
  .sbSlot { min-width: 0; }
  .sbSlot small { white-space: normal; font-size: 10px; }
  .sbBuildingPicker { grid-template-rows: auto auto; }
  .sbQueue { min-height: 90px; }
  .sbShipyardColumn, .sbDefenseColumn, .sbEconomyPanel { min-width: 0; }
  .sbTabs button { font-size: 13px; }
}
.sbTabs button.active {
  color: #ffffff;
  background: linear-gradient(135deg, rgba(39, 104, 88, 0.82), rgba(13, 39, 39, 0.96));
}
    `;
    document.head.appendChild(style);
  }

  private escapeHtml(value: unknown): string {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}
