import { REAL_MS_PER_GAME_DAY, GAME_DAYS_PER_YEAR } from "../../src/game/GameTime";
import { campaignStep } from "../game/campaign-schedule";
import type { GameState } from "../game/types";

export const REAL_DAY_MS = 86_400_000;
export const GAME_DAYS_PER_REAL_DAY = REAL_DAY_MS / REAL_MS_PER_GAME_DAY;
export const ACTIVITIES = ["three", "regular", "competitive", "continuous", "absent", "mixed"] as const;
export type Activity = typeof ACTIVITIES[number];
export type SeatActivity = Exclude<Activity, "mixed">;
export const PROFILES = ["tick", "adaptive", "monthly", "sweep"] as const;
export type Profile = typeof PROFILES[number];

export function seatActivity(activity: Activity, seat: number, rotation: number): SeatActivity {
  return activity === "mixed" ? (["three", "regular", "competitive"] as const)[(seat + rotation) % 3] : activity;
}

// Hour zero represents 07:00 local time. No overnight reactivity. A visit gives
// a few consecutive decision opportunities separated by a game day (24s).
// The first and last competitive visits allow more planning. Command limits
// apply to attempts, including failed orders.
const visitHours = { three: [0, 6, 14], regular: [0, 5, 11, 15], competitive: [0, 2, 4, 6, 8, 10, 13, 15] };
export interface DecisionWindow { day: number; commands: number; visit: boolean }
function windowsFor(activity: keyof typeof visitHours): DecisionWindow[] {
  return visitHours[activity].flatMap((hour) => {
    const long = activity === "competitive" && (hour === 0 || hour === 15);
    return Array.from({ length: long ? 10 : 3 }, (_, i) => ({
      day: hour * GAME_DAYS_PER_REAL_DAY / 24 + i, commands: long ? 5 : 3, visit: i === 0,
    }));
  });
}
const windows = { three: windowsFor("three"), regular: windowsFor("regular"), competitive: windowsFor("competitive") };
/** Return the first window at or after this exact integer game day. */
export function decisionWindow(activity: SeatActivity, day: number): DecisionWindow {
  if (activity === "continuous") return { day, commands: 5, visit: true };
  // One complete skipped real day in each week, including a full weekend
  // absence in week two. The rest of the week follows regular play.
  const list = windows[activity === "absent" ? "regular" : activity];
  let base = Math.floor(day / GAME_DAYS_PER_REAL_DAY) * GAME_DAYS_PER_REAL_DAY;
  for (;;) {
    const weekday = (base / GAME_DAYS_PER_REAL_DAY) % 14;
    if (activity !== "absent" || (weekday !== 6 && weekday !== 12 && weekday !== 13)) {
      const match = list.find((entry) => entry.day + base >= day);
      if (match) return { ...match, day: base + match.day };
    }
    base += GAME_DAYS_PER_REAL_DAY;
  }
}

export function decisionAt(activity: SeatActivity, elapsedMs: number): DecisionWindow | undefined {
  const day = elapsedMs / REAL_MS_PER_GAME_DAY;
  if (!Number.isInteger(day)) return;
  const window = decisionWindow(activity, day);
  return window.day === day ? window : undefined;
}

export function nextStep(state: Readonly<GameState>, profile: Profile, elapsedMs: number, stopMs: number,
  activities: readonly SeatActivity[]): { ms: number; reason: string } {
  if (stopMs <= elapsedMs) throw new Error("Schedule must advance.");
  if (profile === "tick") return { ms: Math.min(100, stopMs - elapsedMs), reason: "production" };
  let ms = stopMs - elapsedMs;
  let reason = "sample";
  function bound(duration: number, kind: string) {
    if (duration > 0 && duration < ms) { ms = duration; reason = kind; }
  }
  const gameDay = Math.floor(elapsedMs / REAL_MS_PER_GAME_DAY);
  for (const activity of activities) {
    bound(decisionWindow(activity, gameDay + 1).day * REAL_MS_PER_GAME_DAY - elapsedMs, "visit");
  }
  if (profile === "adaptive") return campaignStep(state, ms, REAL_MS_PER_GAME_DAY);
  const step = (profile === "monthly" ? 30 : 90) * REAL_MS_PER_GAME_DAY;
  bound(step - elapsedMs % step, "accounting");
  // Include system entries, including waypoints, for movement during war.
  // Peaceful survey paths may under-report incidental sights in sweep runs.
  const wars = state.diplomacy.wars.filter((war) => !war.endedAtYear);
  const atWar = new Set(wars.flatMap((war) => [war.attackerFactionId, war.defenderFactionId]));
  for (const fleet of state.fleets) {
    if (!fleet.movementPlan || (!atWar.has(fleet.ownerId) && profile === "sweep")) continue;
    for (const segment of fleet.movementPlan.segments) {
      const deltaMs = (segment.endYear - state.clock.year) * GAME_DAYS_PER_YEAR * REAL_MS_PER_GAME_DAY;
      if (deltaMs <= 0.01) continue;
      // Movement is resolved before combat. Never let a fleet that arrives
      // at the end of a long interval fight for the entire approach.
      const arrival = Math.ceil((deltaMs - 0.01) / 100) * 100;
      if (atWar.has(fleet.ownerId) && arrival > 100) bound(arrival - 100, "approach");
      else bound(arrival, "travel");
    }
  }
  // The actual combat routine still resolves individual simulation substeps.
  // Bound outside economic, movement and repair work during local fighting.
  if (state.groundBattles.length || state.combatProjectiles.length ||
    state.fleets.some((f) => f.currentTargetId || f.battleSnapshot)) bound(REAL_MS_PER_GAME_DAY, "engagement");
  return { ms, reason };
}
