import type { FactionEconomyView, GameClock } from "../game/GameProtocol";
import { RECONSTRUCTION_ID } from "../data/Reconstruction";
import { OUTPUT_DROP_PERCENT, PLANNING_HOURS, reserveTime, supplyOutlook } from "../game/SupplyOutlook";
import { RESOURCE_KINDS, RESOURCE_LABELS } from "../data/Economy";
import type { ResourceCounts, ResourceKind } from "../data/Economy";
import {
  gameYearToDateTime,
  estimateClockYear,
} from "../game/GameTime";
import { monthlyToRealMinute, RESOURCE_RATE_LABEL } from "../game/ResourceRate";
import { createFlagDesign } from "../flags/flagGenerator";
import { renderFlagSvg } from "../flags/renderFlagSvg";
import type { FlagDesign } from "../flags/flagTypes";
import { FloatingTooltipManager } from "./FloatingTooltipManager";
import type { ActiveEvent } from "../data/Events";
import type { ActiveSituation } from "../data/Situations";
import { deriveIndicators } from "../data/Notifications";
import type { NotificationIndicator } from "../data/Notifications";
import type { MarketTradeAlert } from "../data/Market";

export type HudSidebarItemKey =
  | "government"
  | "society"
  | "technology"
  | "leaders"
  | "planets"
  | "fleets"
  | "diplomacy"
  | "espionage"
  | "market";


export interface HudConnectedSystem {
  id: number;
  name: string;
}

export interface HudState {
  title: string;
  canExitSystem: boolean;
  connectedSystems: HudConnectedSystem[];
  clock?: GameClock;
  economy?: FactionEconomyView | null;
  darkMatter?: number;
  resourcePlanets?: HudResourcePlanetSummary[];
  flagDesign?: FlagDesign | null;
  situations?: ActiveSituation[];
  events?: ActiveEvent[];
  tradeAlerts?: MarketTradeAlert[];
}

export interface HudResourcePlanetSummary {
  id: string;
  name: string;
  starName: string;
  population: number;
  production: ResourceCounts;
  upkeep: ResourceCounts;
  net: ResourceCounts;
  deficit: ResourceCounts;
}

export interface HudCallbacks {
  onExitSystem: () => void;
  onNavigateConnectedSystem: (systemId: number) => void;
  onSidebarItem?: (key: HudSidebarItemKey) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenSituation?: (situationId: string) => void;
  onOpenMarket?: () => void;
}

const STYLE_ID = "space-rts-hud-style";
const FLEET_SIDEBAR_ICON_URL = "/textures/sidebar-icons/side_bar_fleet_icon.webp";
const TECH_SIDEBAR_ICON_URL = "/textures/sidebar-icons/side_bar_tech_icon.webp";
const GOVERNMENT_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_government_icon.webp";
const SOCIETY_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_society_icon.webp";
const LEADERS_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_leaders_icon.webp";
const PLANETS_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_planets_icon.webp";
const DIPLOMACY_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_diplomacy_icon.webp";
const ESPIONAGE_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_espionage_icon.webp";
const MARKET_SIDEBAR_ICON_URL = "/textures/sidebar-icons/sidebar_market_icon.webp";
const RESOURCE_ICON_URLS: Record<ResourceKind, string> = {
  food: "/textures/resource-icons/full/food.webp",
  minerals: "/textures/resource-icons/full/minerals.webp",
  energy: "/textures/resource-icons/full/energy.webp",
  goods: "/textures/resource-icons/full/goods.webp",
  alloys: "/textures/resource-icons/full/alloys.webp",
  research: "/textures/resource-icons/full/research.webp",
};

const SIDEBAR_ITEMS: Array<{ key: HudSidebarItemKey; label: string; icon?: string; iconUrl?: string }> = [
  { key: "government", label: "Government", iconUrl: GOVERNMENT_SIDEBAR_ICON_URL },
  { key: "society", label: "Society", iconUrl: SOCIETY_SIDEBAR_ICON_URL },
  { key: "technology", label: "Technology", iconUrl: TECH_SIDEBAR_ICON_URL },
  { key: "leaders", label: "Leaders", iconUrl: LEADERS_SIDEBAR_ICON_URL },
  { key: "planets", label: "Planets", iconUrl: PLANETS_SIDEBAR_ICON_URL },
  { key: "fleets", label: "Fleets", iconUrl: FLEET_SIDEBAR_ICON_URL },
  { key: "diplomacy", label: "Diplomacy", iconUrl: DIPLOMACY_SIDEBAR_ICON_URL },
  { key: "espionage", label: "Espionage", iconUrl: ESPIONAGE_SIDEBAR_ICON_URL },
  { key: "market", label: "Market", iconUrl: MARKET_SIDEBAR_ICON_URL },
] as const;

const HUD_STYLE = `
#spaceHudRoot {
  --hud-ink: #d6dde7;
  --hud-muted: #8f9cae;
  --hud-line: rgba(136, 151, 171, 0.52);
  --hud-line-strong: rgba(168, 182, 200, 0.72);
  --hud-danger-line: rgba(202, 126, 138, 0.74);
  --hud-panel: rgba(10, 14, 20, 0.96);
  --hud-panel-alt: rgba(16, 22, 30, 0.96);
  --hud-panel-soft: rgba(20, 27, 36, 0.9);
  position: fixed;
  inset: 0;
  z-index: 50;
  pointer-events: none;
  font-family: "Orbitron", "Rajdhani", "Trebuchet MS", sans-serif;
  color: var(--hud-ink);
}

#spaceHudSidebar {
  position: absolute;
  left: 0;
  top: 92px;
  bottom: 86px;
  width: 54px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 7px;
  padding: 8px 5px;
  pointer-events: auto;
}

#spaceHudSidebar::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 7px;
  border-right: 1px solid rgba(94, 173, 142, 0.44);
  background:
    linear-gradient(180deg, rgba(5, 28, 25, 0), rgba(6, 45, 39, 0.86) 16%, rgba(6, 45, 39, 0.86) 84%, rgba(5, 28, 25, 0)),
    radial-gradient(circle at 100% 50%, rgba(108, 255, 218, 0.18), transparent 4rem);
}

.spaceHudSidebarBtn {
  position: relative;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  margin-left: 3px;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(94, 173, 142, 0.44);
  border-left-color: rgba(94, 173, 142, 0.72);
  background:
    linear-gradient(135deg, rgba(9, 46, 39, 0.92), rgba(3, 14, 16, 0.96)),
    radial-gradient(circle at 35% 20%, rgba(127, 255, 220, 0.16), transparent 2.6rem);
  color: #dffff5;
  font: inherit;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.08em;
  cursor: pointer;
  clip-path: polygon(0 0, calc(100% - 5px) 0, 100% 5px, 100% 100%, 0 100%);
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28), inset 0 0 0 1px rgba(255, 255, 255, 0.03);
  transition: transform 0.14s ease, border-color 0.14s ease, background-color 0.14s ease;
}

.spaceHudSidebarBtn::after {
  content: attr(aria-label);
  position: absolute;
  left: 48px;
  top: 50%;
  transform: translateY(-50%) translateX(-4px);
  min-width: 116px;
  padding: 7px 10px;
  border: 1px solid rgba(94, 173, 142, 0.52);
  background: linear-gradient(90deg, rgba(5, 28, 25, 0.96), rgba(6, 18, 20, 0.96));
  color: #dffff5;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  opacity: 0;
  pointer-events: none;
  white-space: nowrap;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.34);
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.spaceHudSidebarBtn:hover {
  transform: translateX(3px);
  border-color: rgba(127, 255, 220, 0.82);
  background:
    linear-gradient(135deg, rgba(14, 66, 56, 0.98), rgba(4, 19, 21, 0.98)),
    radial-gradient(circle at 35% 20%, rgba(127, 255, 220, 0.2), transparent 2.6rem);
}

.spaceHudSidebarBtn:hover::after {
  opacity: 1;
  transform: translateY(-50%) translateX(0);
}

.spaceHudSidebarBtn span {
  position: relative;
  z-index: 1;
}

.spaceHudSidebarBtn img {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  image-rendering: auto;
  filter: drop-shadow(0 0 4px rgba(127, 255, 220, 0.3));
}

#spaceHudClock {
  position: absolute;
  top: 0;
  right: 0;
  transform: scale(1.3);
  transform-origin: top right;
  min-width: 286px;
  min-height: 39px;
  border-left: 1px solid rgba(94, 173, 142, 0.72);
  border-bottom: 1px solid rgba(94, 173, 142, 0.48);
  background:
    linear-gradient(180deg, rgba(9, 34, 25, 0.96), rgba(4, 13, 12, 0.98)),
    radial-gradient(circle at 12% 0%, rgba(246, 170, 77, 0.16), transparent 9rem);
  padding: 5px 12px 7px;
  pointer-events: none;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.34), inset 0 -1px 0 rgba(117, 255, 208, 0.08);
}

.spaceHudClockGrid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
}

#spaceHudResources {
  position: absolute;
  top: 0;
  left: 0;
  transform: scale(1.3);
  transform-origin: top left;
  display: flex;
  align-items: stretch;
  gap: 0;
  max-width: calc(100vw - 250px);
  min-height: 34px;
  padding-left: 64px;
  border-right: 1px solid rgba(94, 173, 142, 0.72);
  border-bottom: 1px solid rgba(94, 173, 142, 0.48);
  background:
    linear-gradient(180deg, rgba(8, 33, 24, 0.96), rgba(4, 13, 12, 0.98)),
    radial-gradient(circle at 30% 0%, rgba(90, 255, 195, 0.12), transparent 18rem);
  pointer-events: auto;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28), inset 0 -1px 0 rgba(117, 255, 208, 0.08);
}

.spaceHudFactionFlag {
  position: absolute;
  left: 6px;
  top: -5px;
  width: 50px;
  height: 50px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.58));
  z-index: 2;
}

.spaceHudFactionFlag svg {
  width: 50px;
  height: 50px;
  display: block;
  overflow: visible;
}

.spaceHudResourceItem {
  min-width: 112px;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  border-right: 1px solid rgba(94, 173, 142, 0.35);
  background: linear-gradient(90deg, rgba(16, 58, 43, 0.26), rgba(4, 12, 12, 0.12));
  padding: 3px 8px 3px 7px;
  cursor: help;
}

.spaceHudResourceItem:focus-visible {
  outline: 1px solid #87ffe1;
  outline-offset: -2px;
}

.spaceHudResourceItem.shortReserve {
  box-shadow: inset 0 -2px #ff9279;
}

.spaceHudResourceItem.shortReserve .spaceHudResourceValue::before {
  content: "! ";
  color: #ff9279;
}

.spaceHudTooltip .supplyWarning { color: #ffae91; }
.spaceHudTooltip .supplyCaution { color: #ffe989; }

.spaceHudResourceIcon {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  clip-path: polygon(50% 0, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%);
  border: 1px solid rgba(152, 255, 219, 0.48);
  background: rgba(11, 44, 38, 0.88);
  color: #eafff7;
  font-size: 8px;
  font-weight: 900;
}

.spaceHudResourceIcon.has-image {
  clip-path: none;
  border: 0;
  background: transparent;
}

.spaceHudResourceIcon.has-image img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
}

.spaceHudResourceIcon.food { color: #91ff75; background: rgba(37, 83, 28, 0.72); }
.spaceHudResourceIcon.minerals { color: #f49a75; background: rgba(83, 38, 28, 0.72); }
.spaceHudResourceIcon.energy { color: #f2e85b; background: rgba(78, 75, 18, 0.72); }
.spaceHudResourceIcon.goods { color: #b9d2ff; background: rgba(36, 53, 84, 0.72); }
.spaceHudResourceIcon.alloys { color: #c9d0d3; background: rgba(67, 72, 74, 0.72); }
.spaceHudResourceIcon.research { color: #8ee8ff; background: rgba(24, 68, 78, 0.72); }

.spaceHudResourceText {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 6px;
}

.spaceHudResourceLabel {
  grid-column: 1 / span 2;
  color: rgba(175, 208, 197, 0.72);
  font-size: 7px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
}

.spaceHudResourceValue {
  color: #edf4ff;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
}

.spaceHudResourceDelta {
  font-size: 9px;
  color: rgba(112, 235, 172, 0.92);
  white-space: nowrap;
}

.spaceHudResourceDelta.negative {
  color: rgba(255, 129, 111, 0.95);
}

/* Anchored just to the right of the faction flag (flag right edge ≈ 73px after the
   resource bar's 1.3 scale) and below the resource strip, so notifications always
   sit beside the flag rather than under it. */
#spaceHudDarkMatter {
  position: absolute;
  top: 44px;
  left: 50%;
  transform: translateX(-50%);
  min-width: 260px;
  min-height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 3px 10px 4px;
  border: 1px solid rgba(94, 173, 142, 0.62);
  border-top: 0;
  border-radius: 0 0 7px 7px;
  background:
    linear-gradient(180deg, rgba(6, 27, 24, 0.98), rgba(3, 13, 15, 0.98)),
    radial-gradient(circle at 50% 0%, rgba(174, 86, 255, 0.16), transparent 7rem);
  color: #e9f3f7;
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.34), inset 0 -1px 0 rgba(117, 255, 208, 0.06);
  pointer-events: none;
  z-index: 6;
}

.spaceHudDarkMatterIcon {
  width: 14px;
  height: 14px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(206, 146, 255, 0.7);
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #f3c7ff 0 12%, #a13ade 34%, #3a115f 72%, #130520 100%);
  color: rgba(255, 255, 255, 0.86);
  font-size: 7px;
  line-height: 1;
  box-shadow: 0 0 8px rgba(177, 71, 255, 0.46);
}

.spaceHudDarkMatterLabel {
  color: rgba(196, 219, 214, 0.82);
  font-size: 8px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
}

.spaceHudDarkMatterValue {
  color: #f5eaff;
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
}

.spaceHudSecondaryDivider {
  width: 1px;
  height: 14px;
  margin: 0 2px;
  background: rgba(112, 210, 180, 0.34);
}

.spaceHudCrewIcon {
  width: 14px;
  height: 14px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(118, 237, 200, 0.68);
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #d7fff1 0 10%, #3bac8b 32%, #125040 72%, #061c18 100%);
  color: #eafff7;
  font-size: 7px;
  font-weight: 900;
  box-shadow: 0 0 8px rgba(71, 229, 180, 0.28);
}

.spaceHudCrewValue {
  color: #bfffea;
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
}

#spaceHudNotifications {
  position: absolute;
  top: 76px;
  left: 84px;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  max-width: min(56vw, 660px);
  pointer-events: auto;
  z-index: 6;
}

.spaceHudIndicator {
  position: relative;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(150, 200, 230, 0.5);
  background: linear-gradient(180deg, rgba(16, 24, 32, 0.95), rgba(8, 12, 18, 0.95));
  color: #dbe8f2;
  font-size: 14px;
  font-weight: 900;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
}

.spaceHudIndicator.clickable { cursor: pointer; }
.spaceHudIndicator.clickable:hover { border-color: rgba(120, 220, 255, 0.95); }

.spaceHudIndicator.sev-info { border-color: rgba(120, 200, 255, 0.55); color: #bfe0ff; }
.spaceHudIndicator.sev-warn { border-color: rgba(247, 203, 110, 0.8); color: #ffdf9a; }
.spaceHudIndicator.sev-crisis {
  border-color: rgba(255, 110, 110, 0.9);
  color: #ffd0d0;
  animation: sfIndicatorPulse 1.6s ease-in-out infinite;
}

@keyframes sfIndicatorPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 90, 90, 0); }
  50% { box-shadow: 0 0 10px 2px rgba(255, 90, 90, 0.55); }
}

.spaceHudIndicatorGlyph { position: relative; z-index: 1; }

.spaceHudIndicatorRing {
  position: absolute;
  inset: 0;
  background: conic-gradient(
    color-mix(in srgb, currentColor 70%, transparent) calc(var(--ind-progress, 0) * 1%),
    rgba(255, 255, 255, 0.06) 0
  );
  opacity: 0.5;
}

.spaceHudTooltip {
  position: fixed;
  z-index: 9999;
  max-height: min(440px, calc(100vh - 24px));
  overflow-y: auto;
  opacity: 0;
  pointer-events: auto;
  padding: 10px;
  border: 1px solid rgba(135, 255, 225, 0.78);
  background:
    linear-gradient(180deg, rgba(8, 31, 29, 0.98), rgba(3, 11, 13, 0.98)),
    radial-gradient(circle at 20% 0%, rgba(103, 255, 221, 0.14), transparent 12rem);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(204, 255, 239, 0.08);
  color: #e8fff7;
  font-family: "Orbitron", "Rajdhani", "Trebuchet MS", sans-serif;
  font-size: 11px;
  line-height: 1.35;
}

.spaceHudTooltip.visible {
  opacity: 1;
}

.spaceHudTooltip.sticky {
  border-color: rgba(248, 218, 103, 0.9);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55), 0 0 18px rgba(248, 218, 103, 0.16);
}

.spaceHudTooltipTitle {
  margin-bottom: 6px;
  color: #eafff8;
  font-size: 14px;
  font-weight: 900;
}

.spaceHudTooltip p {
  margin: 0 0 8px;
  color: rgba(211, 235, 229, 0.78);
}

.spaceHudTooltipGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  margin: 8px 0;
}

.spaceHudTooltipGrid div,
.spaceHudTooltipList span {
  padding: 5px;
  border: 1px solid rgba(103, 255, 221, 0.26);
  background: rgba(6, 26, 26, 0.58);
}

.spaceHudTooltipGrid span,
.spaceHudTooltipGrid strong {
  display: block;
}

.spaceHudTooltipGrid span,
.spaceHudTooltipSectionTitle {
  color: rgba(202, 225, 219, 0.68);
  font-size: 10px;
}

.spaceHudTooltipGrid strong {
  margin-top: 3px;
  color: #ffe989;
}

.spaceHudTooltipSectionTitle {
  margin: 9px 0 4px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.spaceHudTooltipList {
  display: grid;
  gap: 4px;
}

.spaceHudTooltipList span.spaceHudTooltipListRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.spaceHudTooltipListRow em {
  min-width: 0;
  color: rgba(211, 235, 229, 0.78);
  font-style: normal;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spaceHudTooltipDrill {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  max-width: 100%;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #ffe989;
  font: inherit;
  font-weight: 900;
  line-height: 1.25;
  text-align: right;
  cursor: help;
}

.spaceHudTooltipDrill:hover,
.spaceHudTooltipDrill:focus-visible {
  color: #ffffff;
  text-decoration: underline;
  outline: none;
}

.spaceHudClockLabel {
  display: block;
  grid-column: 1 / span 2;
  grid-row: 1;
  color: rgba(175, 208, 197, 0.72);
  font-size: 7px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  text-align: right;
}

.spaceHudClockValue {
  display: block;
  grid-column: 1;
  grid-row: 2;
  color: #edf4ff;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  text-align: right;
}

.spaceHudClockTime {
  display: block;
  grid-column: 2;
  grid-row: 2;
  color: rgba(246, 170, 77, 0.95);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-align: right;
}

/* Keep all six planning tooltips reachable beside the clock. */
@media (max-width: 1420px) {
  #spaceHudResources, #spaceHudClock { transform: none; }
  #spaceHudResources { max-width: calc(100vw - 308px); }
  #spaceHudClock { min-width: 240px; }
  .spaceHudResourceItem { min-width: 126px; }
}
@media (max-width: 1130px) {
  #spaceHudResources {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    max-width: none;
    width: 100%;
    padding-left: 52px;
  }
  .spaceHudResourceItem { min-width: 0; gap: 4px; padding: 4px 6px; }
  .spaceHudFactionFlag, .spaceHudFactionFlag svg { width: 38px; height: 38px; }
  .spaceHudFactionFlag { top: 0; }
  #spaceHudClock, #spaceHudDarkMatter { top: 38px; }
  #spaceHudClock { min-height: 0; padding: 4px 8px; }
  #spaceHudDarkMatter { min-width: 0; left: 52px; transform: none; }
  .spaceHudClockLabel { display: none; }
}
@media (max-width: 835px) {
  #spaceHudResources { grid-template-columns: repeat(3, minmax(0, 1fr)); padding-left: 0; }
  .spaceHudFactionFlag { display: none; }
  .spaceHudResourceItem { min-height: 34px; box-sizing: border-box; }
  #spaceHudClock, #spaceHudDarkMatter { top: 69px; }
  #spaceHudDarkMatter { left: 0; }
  #spaceHudNotifications { top: 102px; left: 56px; max-width: calc(100vw - 68px); }
  #spaceHudSidebar { top: 110px; }
}
@media (max-width: 540px) {
  .spaceHudDarkMatterLabel { display: none; }
  #spaceHudDarkMatter { padding: 3px 4px; gap: 4px; }
  #spaceHudClock { min-width: 0; padding: 5px 6px; }
  .spaceHudClockGrid { grid-template-columns: auto auto; gap: 5px; }
  .spaceHudClockValue, .spaceHudClockTime { font-size: 10px; letter-spacing: 0; }
  .spaceHudResourceItem { grid-template-columns: 16px minmax(0, 1fr); gap: 3px; padding: 3px; }
  .spaceHudResourceIcon { width: 16px; height: 16px; }
  .spaceHudResourceText { column-gap: 2px; }
  .spaceHudResourceValue { font-size: 10px; }
  .spaceHudResourceDelta { font-size: 8px; }
}

@media (max-width: 760px) {
  #spaceHudSidebar {
    top: 112px;
    bottom: 132px;
    width: 46px;
  }

  .spaceHudSidebarBtn {
    width: 36px;
    height: 36px;
    font-size: 9px;
  }
}
`;

function ensureHudStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = HUD_STYLE;
  document.head.appendChild(style);
}

function truncateLabel(name: string, maxLength = 18): string {
  if (name.length <= maxLength) return name;
  return `${name.slice(0, maxLength - 1)}...`;
}

function formatCompactNumber(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${abs.toFixed(abs >= 100 ? 0 : 1)}`;
}

function formatSignedCompactNumber(value: number): string {
  return `${value >= 0 ? "+" : ""}${formatCompactNumber(value)}`;
}

function formatPeople(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return `${sign}${Math.round(abs)}`;
}

function formatDelta(value: number): string {
  const sign = value >= 0 ? "+" : "";
  return `${sign}${formatCompactNumber(value)}${RESOURCE_RATE_LABEL}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export class HudOverlay {
  private readonly callbacks: HudCallbacks;
  private readonly root: HTMLDivElement;
  private readonly connectedContainer: HTMLDivElement;
  private readonly clockEl: HTMLDivElement;
  private readonly resourceEl: HTMLDivElement;
  private readonly darkMatterEl: HTMLDivElement;
  private readonly notificationEl: HTMLDivElement;
  private notificationSignature = "";
  private readonly sidebarEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly exitButton: HTMLButtonElement;
  private currentClock: GameClock | null = null;
  private clockFrame: number | null = null;
  private clockShellVisible = false;
  private connectedSignature: string | null = null;
  private resourceSignature = "";
  private darkMatterSignature = "";
  private flagSignature = "";
  private factionFlagSvg = "";
  private readonly tooltips = new FloatingTooltipManager({
    selector: "[data-hud-tooltip]",
    datasetKey: "hudTooltip",
    className: "spaceHudTooltip",
    width: 320,
  });

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    ensureHudStyles();

    this.root = document.createElement("div");
    this.root.id = "spaceHudRoot";

    const bottom = document.createElement("div");
    bottom.id = "spaceHudBottom";

    this.connectedContainer = document.createElement("div");
    this.connectedContainer.id = "spaceHudConnected";

    this.clockEl = document.createElement("div");
    this.clockEl.id = "spaceHudClock";

    this.resourceEl = document.createElement("div");
    this.resourceEl.id = "spaceHudResources";

    this.darkMatterEl = document.createElement("div");
    this.darkMatterEl.id = "spaceHudDarkMatter";
    this.darkMatterEl.setAttribute("aria-label", "Dark Matter account balance");

    this.notificationEl = document.createElement("div");
    this.notificationEl.id = "spaceHudNotifications";
    this.notificationEl.addEventListener("click", (ev) => {
      const target = (ev.target as HTMLElement).closest<HTMLElement>("[data-indicator-kind]");
      if (!target) return;
      const kind = target.dataset.indicatorKind;
      const refId = target.dataset.indicatorRef;
      if (!refId) return;
      if (kind === "event") this.callbacks.onOpenEvent?.(refId);
      else if (kind === "situation") this.callbacks.onOpenSituation?.(refId);
      else if (kind === "tradeAlert") this.callbacks.onOpenMarket?.();
    });

    this.sidebarEl = document.createElement("div");
    this.sidebarEl.id = "spaceHudSidebar";
    for (const item of SIDEBAR_ITEMS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "spaceHudSidebarBtn";
      button.setAttribute("aria-label", item.label);
      button.title = item.label;
      button.innerHTML = item.iconUrl
        ? `<img src="${item.iconUrl}" alt="" aria-hidden="true">`
        : `<span>${item.icon}</span>`;
      button.addEventListener("click", () => {
        this.callbacks.onSidebarItem?.(item.key);
      });
      this.sidebarEl.appendChild(button);
    }

    this.titleEl = document.createElement("div");
    this.titleEl.id = "spaceHudTitle";

    this.exitButton = document.createElement("button");
    this.exitButton.id = "spaceHudExitBtn";
    this.exitButton.type = "button";
    this.exitButton.textContent = "Galaxy";
    this.exitButton.title = "Return to the galaxy (Esc)";
    this.exitButton.setAttribute("aria-label", "Return to the galaxy");
    this.exitButton.addEventListener("click", () => {
      if (this.exitButton.disabled) return;
      this.callbacks.onExitSystem();
    });

    bottom.appendChild(this.connectedContainer);
    bottom.appendChild(this.titleEl);
    bottom.appendChild(this.exitButton);

    this.root.appendChild(bottom);
    this.root.appendChild(this.clockEl);
    this.root.appendChild(this.resourceEl);
    this.root.appendChild(this.darkMatterEl);
    this.root.appendChild(this.notificationEl);
    this.root.appendChild(this.sidebarEl);
    document.body.appendChild(this.root);
  }

  update(state: HudState): void {
    this.titleEl.textContent = state.title;
    this.root.dataset.layer = state.canExitSystem ? "system" : "galaxy";
    this.titleEl.title = state.canExitSystem ? "Scroll over a planet or fleet to follow it" : "Zoom into a known star to visit its system";
    if (state.clock) {
      this.currentClock = state.clock;
      if (!this.clockShellVisible) {
        this.clockEl.innerHTML = `
          <div class="spaceHudClockGrid">
            <span class="spaceHudClockLabel">Galactic Standard</span>
            <span class="spaceHudClockValue" data-clock-date></span>
            <span class="spaceHudClockTime" data-clock-time></span>
          </div>
        `;
        this.clockShellVisible = true;
      }
      this.renderClock();
      this.ensureClockAnimation();
    } else {
      this.currentClock = null;
      this.stopClockAnimation();
      if (this.clockShellVisible) {
        this.clockEl.innerHTML = "";
        this.clockShellVisible = false;
      }
    }
    if (state.economy) {
      const flagDesign = state.flagDesign ?? createFlagDesign({ seed: "hud-faction-flag" });
      const nextFlagSignature = JSON.stringify(flagDesign);
      if (this.flagSignature !== nextFlagSignature) {
        this.flagSignature = nextFlagSignature;
        this.factionFlagSvg = renderFlagSvg(flagDesign, {
          size: 34,
          className: "spaceHudFactionFlagSvg",
          title: "Faction flag",
          idPrefix: "hud-faction-flag",
        });
        this.resourceSignature = "";
      }
      const economy = state.economy;
      const relief = state.situations?.find(s => s.defId === RECONSTRUCTION_ID && s.factionId === economy.factionId);
      const nextResourceSignature = JSON.stringify({
        planning: economy.planning,
        relief: relief?.progress,
        stockpiles: state.economy.stockpiles,
        monthlyDelta: state.economy.monthlyDelta,
        marketMonthlyDelta: state.economy.marketMonthlyDelta ?? null,
        resourcePlanets: state.resourcePlanets ?? [],
      });
      if (this.resourceSignature !== nextResourceSignature) {
        const flag = `<div class="spaceHudFactionFlag">${this.factionFlagSvg}</div>`;
        const resources = RESOURCE_KINDS.map((resource) => {
          const stockpile = state.economy?.stockpiles[resource] ?? 0;
          const monthlyDelta = state.economy?.monthlyDelta[resource] ?? 0;
          const delta = monthlyToRealMinute(monthlyDelta);
          const outlook = supplyOutlook(economy, resource, relief?.progress);
          const label = RESOURCE_LABELS[resource] + (outlook?.urgent ? ", low reserves" : "");
          return `
            <div class="spaceHudResourceItem${outlook?.urgent ? " shortReserve" : ""}" tabindex="0" aria-label="${escapeHtml(label)}" data-hud-tooltip="${escapeHtml(this.renderResourceTooltip(resource, stockpile, monthlyDelta, economy.marketMonthlyDelta?.[resource] ?? 0, state.resourcePlanets ?? [], outlook))}">
              <span class="spaceHudResourceIcon has-image" aria-hidden="true"><img src="${RESOURCE_ICON_URLS[resource]}" alt="" loading="eager" decoding="async" /></span>
              <span class="spaceHudResourceText">
                <span class="spaceHudResourceLabel">${RESOURCE_LABELS[resource]}</span>
                <span class="spaceHudResourceValue">${formatCompactNumber(stockpile)}</span>
                <span class="spaceHudResourceDelta ${delta < 0 ? "negative" : ""}">${formatDelta(delta)}</span>
              </span>
            </div>
          `;
        }).join("");
        this.resourceEl.innerHTML = `${flag}${resources}`;
        this.tooltips.bind(this.resourceEl);
        this.resourceSignature = nextResourceSignature;
      }
    } else {
      if (this.resourceSignature) {
        this.tooltips.hide();
        this.resourceEl.innerHTML = "";
        this.resourceSignature = "";
      }
    }
    const rawDarkMatter = state.darkMatter;
    const darkMatter = typeof rawDarkMatter === "number" && Number.isFinite(rawDarkMatter)
      ? Math.max(0, Math.floor(rawDarkMatter))
      : 0;
    const crew = Math.max(0, Math.floor(state.economy?.crewStockpile ?? 0));
    const nextDarkMatterSignature = `${darkMatter}:${crew}`;
    if (this.darkMatterSignature !== nextDarkMatterSignature) {
      this.darkMatterEl.innerHTML = `
        <span class="spaceHudDarkMatterIcon" aria-hidden="true">◆</span>
        <span class="spaceHudDarkMatterLabel">Dark Matter</span>
        <span class="spaceHudDarkMatterValue">${formatCompactNumber(darkMatter)}</span>
        <span class="spaceHudSecondaryDivider" aria-hidden="true"></span>
        <span class="spaceHudCrewIcon" aria-hidden="true">C</span>
        <span class="spaceHudDarkMatterLabel">Crew</span>
        <span class="spaceHudCrewValue">${formatCompactNumber(crew)}</span>
      `;
      this.darkMatterSignature = nextDarkMatterSignature;
    }
    this.renderNotifications(state);
    this.exitButton.disabled = !state.canExitSystem;

    const nextConnectedSignature = state.connectedSystems
      .map((system) => `${system.id}:${system.name}`)
      .join("|");
    if (this.connectedSignature !== nextConnectedSignature) {
      this.connectedContainer.innerHTML = "";
      if (state.connectedSystems.length > 0) {
        for (const target of state.connectedSystems) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "spaceHudConnectedBtn";
          btn.textContent = truncateLabel(target.name);
          btn.title = target.name;
          btn.addEventListener("click", () => {
            this.callbacks.onNavigateConnectedSystem(target.id);
          });
          this.connectedContainer.appendChild(btn);
        }
      }
      this.connectedSignature = nextConnectedSignature;
    }

  }

  dispose(): void {
    this.stopClockAnimation();
    this.tooltips.dispose();
    this.root.remove();
  }

  private renderNotifications(state: HudState): void {
    const indicators = deriveIndicators({
      events: state.events ?? [],
      situations: state.situations ?? [],
      economy: state.economy ?? null,
      tradeAlerts: state.tradeAlerts ?? [],
    });
    const signature = indicators
      .map((indicator) => `${indicator.id}:${indicator.severity}:${Math.round(indicator.progress ?? -1)}`)
      .join("|");
    if (signature === this.notificationSignature) return;
    this.notificationSignature = signature;

    if (indicators.length === 0) {
      this.notificationEl.innerHTML = "";
      this.tooltips.bind(this.notificationEl);
      return;
    }
    this.notificationEl.innerHTML = indicators.map((indicator) => this.renderIndicator(indicator)).join("");
    this.tooltips.bind(this.notificationEl);
  }

  private renderIndicator(indicator: NotificationIndicator): string {
    const clickable = indicator.kind === "event" || indicator.kind === "situation" || indicator.kind === "tradeAlert";
    const ring = indicator.progress !== undefined
      ? `<span class="spaceHudIndicatorRing" style="--ind-progress:${Math.max(0, Math.min(100, indicator.progress))}"></span>`
      : "";
    const attrs = clickable
      ? `data-indicator-kind="${indicator.kind}" data-indicator-ref="${escapeHtml(indicator.refId ?? "")}" role="button" tabindex="0"`
      : "";
    return `
      <div class="spaceHudIndicator ${indicator.kind} sev-${indicator.severity}${clickable ? " clickable" : ""}"
        ${attrs}
        data-hud-tooltip="${escapeHtml(indicator.tooltip)}">
        ${ring}
        <span class="spaceHudIndicatorGlyph">${escapeHtml(indicator.icon)}</span>
      </div>
    `;
  }

  private renderResourceTooltip(
    resource: ResourceKind,
    stockpile: number,
    monthlyDelta: number,
    marketMonthlyDelta: number,
    planets: HudResourcePlanetSummary[],
    outlook: ReturnType<typeof supplyOutlook>,
  ): string {
    const minuteDelta = monthlyToRealMinute(monthlyDelta);
    const hasMarketDelta = Math.abs(marketMonthlyDelta) > 0.0001;
    const planetRows = planets
      .filter((planet) => Math.abs(planet.net[resource]) > 0.0001 || Math.abs(planet.production[resource]) > 0.0001 || Math.abs(planet.upkeep[resource]) > 0.0001)
      .sort((a, b) => Math.abs(b.net[resource]) - Math.abs(a.net[resource]));
    return `
      <div class="spaceHudTooltipTitle">${escapeHtml(RESOURCE_LABELS[resource])}</div>
      <p>Net income at normal speed.${hasMarketDelta ? " Assumes automatic trades fill at current prices." : ""}</p>
      <div class="spaceHudTooltipGrid">
        ${this.renderTooltipGridItem("Stockpile", formatCompactNumber(stockpile))}
        ${this.renderTooltipGridItem("Net", formatDelta(minuteDelta))}
        ${hasMarketDelta ? this.renderTooltipGridItem("Market Auto", formatDelta(monthlyToRealMinute(marketMonthlyDelta))) : ""}
        ${outlook ? this.renderTooltipGridItem("Owed to yards", formatCompactNumber(outlook.reserved)) : ""}
        ${outlook ? this.renderTooltipGridItem("Free stock", formatCompactNumber(outlook.free)) : ""}
      </div>
      ${outlook ? this.renderSupplyOutlook(outlook) : ""}
      ${planetRows.length ? `
        <div class="spaceHudTooltipSectionTitle">Planet Net</div>
        <div class="spaceHudTooltipList">
          ${planetRows.map((planet) => this.renderTooltipListRow(
            `${planet.name} (${planet.starName})`,
            `${formatSignedCompactNumber(monthlyToRealMinute(planet.net[resource]))}${RESOURCE_RATE_LABEL}`,
            this.renderPlanetResourceTooltip(resource, planet),
          )).join("")}
        </div>
      ` : ""}
    `;
  }

  private renderSupplyOutlook(outlook: NonNullable<ReturnType<typeof supplyOutlook>>): string {
    const { free, ordinary, reduced, covered, urgent, sensitive } = outlook;
    const balance = (amount: number) => amount < 0
      ? formatCompactNumber(-amount) + " short" : formatCompactNumber(amount);
    const warning = free < 0 ? "Current stock cannot cover all queued orders."
      : urgent ? "Free stock runs out within this window."
      : sensitive ? "A drop in production could exhaust reserves." : "";
    return `
      <div class="spaceHudTooltipSectionTitle">Next ${PLANNING_HOURS} hours</div>
      <p>Estimates set aside every unpaid yard installment. Future jobs, upkeep and new orders can change the result.</p>
      ${covered > 0 ? `<p>Operating relief included for ${reserveTime(covered)}.</p>` : ""}
      <div class="spaceHudTooltipGrid">
        ${this.renderTooltipGridItem("At current rates", balance(ordinary.end))}
        ${this.renderTooltipGridItem("Free stock lasts", free < 0 ? "Underfunded" : reserveTime(ordinary.minutes))}
        ${this.renderTooltipGridItem("Planet output −" + OUTPUT_DROP_PERCENT + "%", balance(reduced.end))}
        ${this.renderTooltipGridItem("At lower output", free < 0 ? "Underfunded" : reserveTime(reduced.minutes))}
      </div>
      ${warning ? `<p class="${urgent ? "supplyWarning" : "supplyCaution"}">${warning}</p>` : ""}
    `;
  }

  private renderPlanetResourceTooltip(resource: ResourceKind, planet: HudResourcePlanetSummary): string {
    return `
      <div class="spaceHudTooltipTitle">${escapeHtml(planet.name)}</div>
      <p>${escapeHtml(planet.starName)} system resource breakdown.</p>
      <div class="spaceHudTooltipGrid">
        ${this.renderTooltipGridItem("Population", formatPeople(planet.population))}
        ${this.renderTooltipGridItem("Net", `${formatSignedCompactNumber(monthlyToRealMinute(planet.net[resource]))}${RESOURCE_RATE_LABEL}`)}
        ${this.renderTooltipGridItem("Production", `${formatCompactNumber(monthlyToRealMinute(planet.production[resource]))}${RESOURCE_RATE_LABEL}`)}
        ${this.renderTooltipGridItem("Upkeep", `${formatCompactNumber(monthlyToRealMinute(planet.upkeep[resource]))}${RESOURCE_RATE_LABEL}`)}
        ${this.renderTooltipGridItem("Deficit", planet.deficit[resource] > 0 ? `${formatCompactNumber(monthlyToRealMinute(planet.deficit[resource]))}${RESOURCE_RATE_LABEL}` : "0/min")}
      </div>
    `;
  }

  private renderTooltipGridItem(label: string, value: string): string {
    return `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
  }

  private renderTooltipListRow(label: string, value: string, tooltip?: string): string {
    return `<span class="spaceHudTooltipListRow"><em>${escapeHtml(label)}</em>${this.renderTooltipValue(value, tooltip)}</span>`;
  }

  private renderTooltipValue(value: string, tooltip?: string): string {
    if (!tooltip) return `<strong>${escapeHtml(value)}</strong>`;
    return `<button class="spaceHudTooltipDrill" type="button" data-hud-tooltip="${escapeHtml(tooltip)}">${escapeHtml(value)}</button>`;
  }

  private ensureClockAnimation(): void {
    if (this.clockFrame !== null) return;
    const tick = (): void => {
      this.renderClock();
      this.clockFrame = window.requestAnimationFrame(tick);
    };
    this.clockFrame = window.requestAnimationFrame(tick);
  }

  private stopClockAnimation(): void {
    if (this.clockFrame === null) return;
    window.cancelAnimationFrame(this.clockFrame);
    this.clockFrame = null;
  }

  private renderClock(): void {
    if (!this.currentClock) return;
    const estimatedYear = estimateClockYear(
      this.currentClock.year,
      this.currentClock.syncedAtMs,
      this.currentClock.speedMultiplier,
    );
    const date = gameYearToDateTime(estimatedYear);
    const dateEl = this.clockEl.querySelector<HTMLElement>("[data-clock-date]");
    const timeEl = this.clockEl.querySelector<HTMLElement>("[data-clock-time]");
    if (dateEl) {
      dateEl.textContent = `${date.year} / ${String(date.month).padStart(2, "0")} / ${String(date.day).padStart(2, "0")}`;
    }
    if (timeEl) {
      timeEl.textContent = `${String(date.hour).padStart(2, "0")}:${String(date.minute).padStart(2, "0")}:${String(date.second).padStart(2, "0")}`;
    }
  }
}
