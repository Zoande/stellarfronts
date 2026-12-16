import type { ServerFleet } from "./GameProtocol";

/** Both kinds of platform track their host and cannot be ordered away. */
export function isStationaryFleet(fleet?: Pick<ServerFleet, "stationaryPlanetId" | "stationaryStarbaseId"> | null): boolean {
  return !!(fleet?.stationaryStarbaseId || fleet?.stationaryPlanetId);
}
