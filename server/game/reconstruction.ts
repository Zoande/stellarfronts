import { RECONSTRUCTION_ID, RECONSTRUCTION_YEARS, RELIEF_RESOURCES } from "../../src/data/Reconstruction";
import { GAME_DAYS_PER_YEAR, gameYearToHourIndex } from "../../src/game/GameTime";
import type { ResourceCounts } from "../../src/data/Economy";
import type { ActiveSituation } from "../../src/data/Situations";
import type { GameState } from "./types";

export function reconstruction(state: GameState, factionId: number) {
  return state.situations.find((s) => s.defId === RECONSTRUCTION_ID && s.factionId === factionId);
}

/** Cover net operating losses only. An order, a market trade or the next
 * installment of a ship's cost is paid separately and cannot be refunded.
 * Prorate at the accounting boundaries for catch-up and large lab steps. */
export function coverOperatingLosses(plan: ActiveSituation, gain: ResourceCounts, fromHour: number, toHour: number): void {
  if (toHour <= fromHour) return;
  const start = Math.max(fromHour, gameYearToHourIndex(plan.startedAtYear));
  const end = Math.min(toHour, gameYearToHourIndex(plan.startedAtYear + RECONSTRUCTION_YEARS));
  if (end <= start) return;
  const charged = 1 - (end - start) / (toHour - fromHour);
  for (const resource of RELIEF_RESOURCES) {
    if (gain[resource] < 0) gain[resource] = charged > 0 ? gain[resource] * charged : 0;
  }
}

/** Return the covered part of this tick, including the final partial tick.
 * The existing situation feed carries a timer through saves and player handoff. */
export function advanceReconstruction(state: GameState, plan: ActiveSituation, days: number) {
  const elapsed = state.clock.year - plan.startedAtYear;
  const timeLeft = (RECONSTRUCTION_YEARS - elapsed) * GAME_DAYS_PER_YEAR;
  const covered = Math.max(0, Math.min(days, days + timeLeft, elapsed * GAME_DAYS_PER_YEAR));
  if (timeLeft <= 1e-8) state.situations = state.situations.filter((s) => s !== plan);
  else plan.progress = Math.max(0, Math.floor(1000 * elapsed / RECONSTRUCTION_YEARS) / 10);
  return covered;
}
