// =============================================================================
// Ship design resolution helpers — extracted from server/index.ts
//
// These are the foundational lookups that map a ship (owner + kind + designId)
// to a concrete ShipDesign, with sensible fallbacks. The pure-array variants
// (findShipDesign / findShipDesignById / getNewestActiveShipDesign) take the
// shipDesigns array explicitly and never touch RuntimeContext; the ctx-aware
// resolveShipDesign / getShipDesignForShip wrap them with the live game state.
// =============================================================================

import {
  STARBASE_SHIP_DEFINITIONS,
  isStarbaseShipKind,
} from "../../src/data/Starbase";
import type { StarbaseShipKind } from "../../src/data/Starbase";
import { createDefaultShipDesign } from "../../src/data/ShipDesigns";
import type { ShipDesign } from "../../src/data/ShipDesigns";
import type { ServerShip } from "../../src/game/GameProtocol";
import { GAME_START_YEAR } from "../../src/game/GameTime";
import type { RuntimeContext } from "./types";

export function getShipDefinition(shipKind?: string) {
  const kind = shipKind && isStarbaseShipKind(shipKind) ? shipKind : "corvette";
  return STARBASE_SHIP_DEFINITIONS[kind];
}

export function findShipDesignById(
  shipDesigns: ShipDesign[],
  ownerId: number,
  shipKind: StarbaseShipKind,
  designId: string | null | undefined,
  includeDecommissioned = true,
): ShipDesign | null {
  if (!designId) return null;
  return shipDesigns.find((design) => (
    design.id === designId
    && design.ownerId === ownerId
    && design.shipKind === shipKind
    && (includeDecommissioned || design.status === "active")
  )) ?? null;
}

export function findShipDesign(
  shipDesigns: ShipDesign[],
  ownerId: number,
  shipKind: StarbaseShipKind,
  designId?: string | null,
  includeDecommissioned = true,
): ShipDesign | null {
  if (designId) {
    const explicit = findShipDesignById(shipDesigns, ownerId, shipKind, designId, includeDecommissioned);
    if (explicit) return explicit;
  }
  return shipDesigns.find((design) => (
    design.ownerId === ownerId
    && design.shipKind === shipKind
    && design.status === "active"
  )) ?? shipDesigns.find((design) => (
    design.ownerId === ownerId
    && design.shipKind === shipKind
    && includeDecommissioned
  )) ?? null;
}

export function getNewestActiveShipDesign(
  shipDesigns: ShipDesign[],
  ownerId: number,
  shipKind: StarbaseShipKind,
): ShipDesign | null {
  return shipDesigns
    .filter((design) => design.ownerId === ownerId && design.shipKind === shipKind && design.status === "active")
    .sort((a, b) => {
      const yearDelta = (b.updatedAtYear ?? b.createdAtYear) - (a.updatedAtYear ?? a.createdAtYear);
      if (yearDelta !== 0) return yearDelta;
      return b.createdAtYear - a.createdAtYear;
    })[0] ?? null;
}

export function resolveShipDesign(
  shipDesigns: ShipDesign[],
  ownerId: number,
  shipKind: StarbaseShipKind,
  designId?: string | null,
  fallbackYear: number = GAME_START_YEAR,
): ShipDesign {
  return findShipDesign(shipDesigns, ownerId, shipKind, designId, true)
    ?? createDefaultShipDesign(ownerId, shipKind, fallbackYear);
}

export function getShipDesignForShip(
  ctx: RuntimeContext,
  ship: Pick<ServerShip, "ownerId" | "shipKind" | "designId">,
): ShipDesign {
  return resolveShipDesign(
    ctx.state.shipDesigns,
    ship.ownerId,
    ship.shipKind,
    ship.designId,
    ctx.state?.clock?.year ?? GAME_START_YEAR,
  );
}

/** Ships and yard orders resolve their paid equipment by ID, including after a
 * reload. Keep that ID stable until the ship is actually refitted at a yard. */
export function needsShipDesignRevision(ctx: RuntimeContext, current: ShipDesign, next: ShipDesign): boolean {
  const slots = ["weaponSectionModuleIds", "defenseSectionModuleIds", "weaponModuleIds",
    "defenseModuleIds", "utilityModuleIds"] as const;
  const changed = slots.some((key) => current[key].length !== next[key].length
    || current[key].some((id, i) => id !== next[key][i]));
  if (!changed) return false;
  const state = ctx.state;
  const used = (item: { designId?: string | null; targetDesignId?: string | null }) =>
    item.designId === current.id || item.targetDesignId === current.id;
  return state.ships.some(used)
    || state.starbases.some((base) => base.shipQueue.some(used))
    || state.planetStates.some((planet) => planet.defense.shipQueue.some(used));
}

/** Retire a template for new purchases. Existing orders finish on their
 * original terms. A suggested refit does not change a ship's current stats. */
export function retireShipDesign(ctx: RuntimeContext, design: ShipDesign, target: ShipDesign): boolean {
  design.status = "decommissioned";
  design.updatedAtYear = ctx.state.clock.year;
  let changed = false;
  for (const ship of ctx.state.ships) {
    if (ship.ownerId !== design.ownerId || ship.shipKind !== design.shipKind) continue;
    if (ship.targetDesignId === design.id || (ship.designId === design.id && !ship.targetDesignId)) {
      ship.targetDesignId = target.id === ship.designId ? null : target.id;
      changed = true;
    }
  }
  return changed;
}
