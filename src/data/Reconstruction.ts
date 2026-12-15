import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import type { ResourceKind } from "./Economy";

/** Two scheduled visits even if a declaration expires just after logout. */
export const RECONSTRUCTION_ID = "economicReconstruction";
export const RECONSTRUCTION_DAYS = 2700;
export const RECONSTRUCTION_YEARS = RECONSTRUCTION_DAYS / GAME_DAYS_PER_YEAR;
export const RELIEF_RESOURCES = ["food", "minerals", "energy", "goods"] as const satisfies readonly ResourceKind[];

export function reconstructionTimeLabel(progress: number): string {
  const minutes = Math.ceil(Math.max(0, 100 - progress) / 100 * RECONSTRUCTION_DAYS * REAL_MS_PER_GAME_DAY / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m left at normal speed`;
}
