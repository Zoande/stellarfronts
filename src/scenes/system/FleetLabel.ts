import { SHIP_HULL_DEFINITIONS } from "../../data/ShipDesigns";
import type { StarbaseShipKind } from "../../data/Starbase";
import { getClientIntelField } from "../../game/ClientIntelligence";
import type { ServerFleet, ServerShip } from "../../game/GameProtocol";

export interface FleetLabel {
  text: string;
  detail: string;
  portrait?: StarbaseShipKind;
}

/** A contact can have a placeholder member and an idle phase even when
 * sensors can't determine its size or orders. Only identify a class when
 * the entire formation is accounted for. */
export function fleetLabel(
  fleet: Pick<ServerFleet, "id" | "shipIds">,
  ships: readonly Pick<ServerShip, "id" | "shipKind" | "maxHull">[],
  prefix: string,
  readout: () => string,
): FleetLabel {
  const withPrefix = (detail: string) => prefix ? `${prefix}  ·  ${detail}` : detail;
  if (getClientIntelField("fleet", fleet.id, "existence").status === "stale") {
    return { text: "Fleet contact", detail: withPrefix("Last seen") };
  }
  const telemetry = fleet.shipIds.length > 0 && !fleet.shipIds[0].startsWith("unknown:");
  const count = getClientIntelField<number>("fleet", fleet.id, "shipCount");
  const size = telemetry ? fleet.shipIds.length : count.status === "current" ? count.value : 0;
  if (!size) return { text: "Fleet contact", detail: withPrefix("Unclassified") };

  const complete = ships.length === size;
  const live = telemetry && complete && ships.every(ship => ship.maxHull > 0);
  const known = live || (complete && ships.every(ship => {
    const field = getClientIntelField<StarbaseShipKind>("ship", ship.id, "shipKind");
    return field.status === "current" && field.value === ship.shipKind;
  }));
  const kind = known && ships.every(ship => ship.shipKind === ships[0].shipKind) ? ships[0].shipKind : undefined;
  const hull = kind && SHIP_HULL_DEFINITIONS[kind]?.label;
  const text = hull ? (size > 1 ? `${size} × ${hull}` : hull)
    : `${size} ${size === 1 ? "ship" : "ships"}${known ? " · Mixed" : ""}`;
  return { text, portrait: kind, detail: withPrefix(live ? readout() : "No telemetry") };
}
