import type { ResourceKind } from "../data/Economy";
import { RECONSTRUCTION_DAYS, RELIEF_RESOURCES } from "../data/Reconstruction";
import type { FactionEconomyView } from "./GameProtocol";
import { REAL_MS_PER_GAME_DAY } from "./GameTime";
import { monthlyToRealMinute } from "./ResourceRate";

export const PLANNING_HOURS = 9;
export const OUTPUT_DROP_PERCENT = 10;
const horizon = PLANNING_HOURS * 60;

/** A conservative budget. Set aside every queued installment now, even
 * though yards bill over time. Negative balances describe missing materials,
 * never an actual debt. All durations use standard server speed. */
export function supplyOutlook(economy: FactionEconomyView, kind: ResourceKind, reliefProgress?: number) {
  if (kind === "research" || !economy.planning) return null;
  const { yardPayments, planetProduction } = economy.planning;
  const reserved = yardPayments[kind];
  const free = economy.stockpiles[kind] - reserved;
  const market = monthlyToRealMinute(economy.marketMonthlyDelta?.[kind] ?? 0);
  const net = monthlyToRealMinute(economy.monthlyDelta[kind]);
  const covered = reliefProgress === undefined || !RELIEF_RESOURCES.some(r => r === kind) ? 0
    : RECONSTRUCTION_DAYS * REAL_MS_PER_GAME_DAY / 60000 * (1 - Math.min(1, Math.max(0, reliefProgress / 100)));

  // Reconstruction protects operating shortfalls. Voluntary exports and
  // payments still leave the stockpile, even while the country is rebuilding.
  function project(rate: number) {
    const during = Math.max(0, rate - market) + market;
    const end = free + during * Math.min(horizon, covered) + rate * Math.max(0, horizon - covered);
    let minutes: number | null = null;
    if (free < 0) minutes = 0;
    else if (during < 0 && free <= -during * covered) minutes = free / -during;
    else if (rate < 0) minutes = covered + (free + during * covered) / -rate;
    return { end, minutes };
  }
  const ordinary = project(net);
  const reduced = project(net - monthlyToRealMinute(planetProduction[kind]) * OUTPUT_DROP_PERCENT / 100);
  return { reserved, free, covered, ordinary, reduced,
    urgent: ordinary.minutes !== null && ordinary.minutes <= horizon,
    sensitive: reduced.minutes !== null && reduced.minutes <= horizon };
}

export function reserveTime(minutes: number | null) {
  if (minutes === null) return "Stable";
  if (minutes <= 0) return "Now";
  if (minutes < 1) return "Under 1 min";
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + "d " + (hours % 24) + "h";
  return (hours > 0 ? hours + "h " : "") + Math.floor(minutes % 60) + "m";
}
