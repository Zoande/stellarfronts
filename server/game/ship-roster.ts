import type { RuntimeContext } from "./types";

/** Retire ships and their embarked units together. Never retain an empty
 * fleet as a sensor, command target or destination for reinforcements. */
export function removeShipsFromRoster(ctx: RuntimeContext, ids: ReadonlySet<string>): boolean {
  if (!ids.size) return false;
  const armies = new Set<string>();
  ctx.state.ships = ctx.state.ships.filter((ship) => {
    if (!ids.has(ship.id)) return true;
    if (ship.armyUnitId) armies.add(ship.armyUnitId);
    return false;
  });
  if (armies.size) ctx.state.armies = ctx.state.armies.filter((army) => !armies.has(army.id));
  return ctx.syncFleetMembership();
}
