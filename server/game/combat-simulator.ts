import { createDeterministicState } from "./determinism";
import { GAME_HOURS_PER_YEAR } from "../../src/game/GameTime";
import { processContinuousFleetCombat } from "./fleet-combat";
import type { RuntimeContext } from "./types";

export interface HeadlessCombatSimulationOptions {
  seed: number;
  stepHours?: number;
  maxHours?: number;
  starId?: number;
  /** Coalesce intermediate visibility refreshes in isolated tactical trials. */
  laboratory?: boolean;
}

export interface HeadlessCombatSimulationResult {
  elapsedHours: number;
  steps: number;
  survivingOwners: number[];
  shipsRemaining: number;
  projectilesResolved: number;
  reportsCreated: number;
}

export { createSeededRandom } from "./determinism";

/**
 * Advances the authoritative combat runtime with deterministic randomness.
 * It deliberately calls the production event/projectile resolver rather than
 * maintaining a second balance-only combat implementation.
 */
export function simulateHeadlessCombat(
  ctx: RuntimeContext,
  options: HeadlessCombatSimulationOptions,
): HeadlessCombatSimulationResult {
  const stepHours = options.stepHours ?? 1;
  const maxHours = options.maxHours ?? 24 * 60;
  if (![stepHours, maxHours].every((n) => Number.isFinite(n) && n > 0) || !Number.isSafeInteger(options.seed)) {
    throw new Error("Combat trials need a finite positive interval and horizon and an integer seed.");
  }
  const reportsBefore = ctx.state.combatReports.length;
  let projectilesResolved = 0;
  let elapsedHours = 0;
  let steps = 0;
  // Generated worlds already have deterministic state. Vary only the combat
  // stream and retain the runtime ID sequence and the other streams.
  const deterministic = ctx.state.determinism ??= createDeterministicState(options.seed);
  deterministic.streams.combat = options.seed >>> 0;
  const owners = new Set<number>();
  const inScope = (id: number) => options.starId === undefined || id === options.starId;
  const onProjectilesResolved = (count: number) => { projectilesResolved += count; };
  while (elapsedHours < maxHours) {
    const duration = Math.min(stepHours, maxHours - elapsedHours);
    ctx.state.clock.year += duration / GAME_HOURS_PER_YEAR;
    processContinuousFleetCombat(ctx, duration, duration / 24, { laboratory: options.laboratory, onProjectilesResolved });
    elapsedHours += duration;
    steps += 1;
    owners.clear();
    const living = new Set(ctx.state.ships.filter((s) => s.hull > 0).map((s) => s.fleetId));
    for (const fleet of ctx.state.fleets) {
      if (inScope(fleet.currentStarId) && living.has(fleet.id)) owners.add(fleet.ownerId);
    }
    // A surviving station can continue to fight after its platforms fall.
    for (const base of ctx.state.starbases) {
      if (inScope(base.starId) && base.status === "online" && base.hull > 0) owners.add(base.ownerId);
    }
    if (owners.size <= 1 && ctx.state.combatProjectiles.length === 0) break;
  }
  const survivingOwners = [...owners].sort((a, b) => a - b);
  return {
    elapsedHours,
    steps,
    survivingOwners,
    shipsRemaining: ctx.state.ships.filter((ship) => ship.hull > 0).length,
    projectilesResolved,
    reportsCreated: Math.max(0, ctx.state.combatReports.length - reportsBefore),
  };
}
