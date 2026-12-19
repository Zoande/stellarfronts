import type { ServerFleet, ServerShip } from "./GameProtocol";

/** A disabled ship can move locally. A construction ship can restore
 * emergency travel before completing the rest of the repairs. */
export function blocksHyperlaneTravel(ship?: Pick<ServerShip, "subsystemState">): boolean {
  return !!ship?.subsystemState?.engineDisabled && !ship.subsystemState.emergencyMobility;
}

/** Both kinds of platform track their host and cannot be ordered away. */
export function isStationaryFleet(fleet?: Pick<ServerFleet, "stationaryPlanetId" | "stationaryStarbaseId"> | null): boolean {
  return !!(fleet?.stationaryStarbaseId || fleet?.stationaryPlanetId);
}
