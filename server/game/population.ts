import { GAME_HOURS_PER_MONTH, GAME_HOURS_PER_WEEK } from "../../src/game/GameTime";
import { processMonthlyFamine } from "./population-famine";
import { processWeeklyPopulationGrowth } from "./population-growth";
import { processMonthlyMigration, type MigrationObserver } from "./population-migration";
import type { RuntimeContext } from "./types";

export function processPopulationPeriods(
  ctx: RuntimeContext,
  targetWeek: number,
  targetMonth: number,
  groupWeeks = false,
  onMigration?: MigrationObserver,
): boolean {
  let week = ctx.state.clock.lastProcessedPopulationWeek ?? targetWeek;
  let month = ctx.state.clock.lastProcessedPopulationMonth ?? targetMonth;
  if (week >= targetWeek && month >= targetMonth) return false;

  let changed = false;
  let migrationPending = false;
  while (week < targetWeek || month < targetMonth) {
    const nextWeekHour = week < targetWeek ? (week + 1) * GAME_HOURS_PER_WEEK : Number.POSITIVE_INFINITY;
    const nextMonthHour = month < targetMonth ? (month + 1) * GAME_HOURS_PER_MONTH : Number.POSITIVE_INFINITY;

    if (nextWeekHour <= nextMonthHour) {
      // No other simulation phase runs between adjacent growth weeks.
      // Keep every weekly job change unless the sweep profile was requested.
      const count = Math.min(targetWeek, Math.floor(nextMonthHour / GAME_HOURS_PER_WEEK)) - week;
      changed = processWeeklyPopulationGrowth(ctx, count, groupWeeks) || changed;
      migrationPending = false;
      week += count;
      ctx.state.clock.lastProcessedPopulationWeek = week;
    }
    if (nextMonthHour <= nextWeekHour) {
      const famine = processMonthlyFamine(ctx);
      if (famine || migrationPending) ctx.recalculatePlanetEconomies();
      changed ||= famine;
      month += 1;
      changed = processMonthlyMigration(ctx, month, onMigration) || changed;
      migrationPending = true;
      ctx.state.clock.lastProcessedPopulationMonth = month;
    }
  }

  if (migrationPending) ctx.recalculatePlanetEconomies();
  ctx.refreshFactionEconomyDeltas();
  ctx.hasDirtyState = true;
  return changed;
}
