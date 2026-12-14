import { calculateBulkMarketQuote, calculateMarketPricingState, type MarketResourceKind } from "../../src/data/Market";
import { RESOURCE_KINDS, type ResourceCounts } from "../../src/data/Economy";
import type { PlannerObservation } from "./ai-observation";

/** Match the book and transaction fee shown in the player market. The cost
 * of a block includes its effect on demand, even in a one-member market. */
export function marketCost(view: PlannerObservation, resource: MarketResourceKind, amount: number, side: "buy" | "sell" = "buy") {
  const quote = view.market.resources.find((q) => q.resourceId === resource);
  if (!quote || amount < 0 || !Number.isFinite(amount) || amount > 1_000_000) return side === "buy" ? Infinity : 0;
  const pricing = calculateMarketPricingState(resource, quote.monthlyProduction, quote.monthlyUpkeep, quote.tradeBalance);
  return calculateBulkMarketQuote(pricing, side, amount).totalEnergy;
}

export function affordableImport(view: PlannerObservation, resource: MarketResourceKind, budget: number, wanted: number): number {
  if (!(budget > 0) || !(wanted >= 1)) return 0;
  let low = 0, high = Math.min(1_000_000, Math.floor(wanted));
  if (marketCost(view, resource, high) <= budget) return high;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (marketCost(view, resource, mid) <= budget) low = mid;
    else high = mid;
  }
  return low;
}

/** Raise a specific amount of working capital in one sale. Units below
 * the caller's reservation never reach the order book. */
export function exportAmount(view: PlannerObservation, resource: MarketResourceKind, surplus: number, cash: number) {
  if (!(cash > 0) || !(surplus >= 1)) return 0;
  let low = 0, high = Math.min(1_000_000, Math.floor(surplus));
  const price = marketCost(view, resource, high, "sell");
  if (!(price > 0)) return 0;
  if (price <= cash) return high;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (marketCost(view, resource, mid, "sell") >= cash) high = mid;
    else low = mid;
  }
  return high;
}

/** Conservative steady-state cashflow at the country's own visible quotes.
 * Export only recurring surplus, discount receipts, stress import prices, and
 * exclude research (not a commodity). Existing inventory is not income. */
export function tradeBudget(observation: PlannerObservation, additional: Partial<ResourceCounts> = {}) {
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === observation.factionId);
  let imports = 0, exports = 0;
  if (!economy) return { imports: Infinity, exports: 0, cashflow: -Infinity, sustainable: false };
  for (const resource of RESOURCE_KINDS) {
    if (resource === "energy" || resource === "research") continue;
    const delta = economy.monthlyDelta[resource] - (additional[resource] ?? 0);
    const quote = observation.market.resources.find((entry) => entry.resourceId === resource);
    if (!quote && delta < 0) { imports = Infinity; continue; }
    if (!quote) continue;
    if (delta < 0) imports += -delta * quote.buyPrice * (1 + observation.market.marketFee) * 1.2;
    else exports += delta * quote.sellPrice * (1 - observation.market.marketFee) * 0.8;
  }
  const cashflow = economy.monthlyDelta.energy - (additional.energy ?? 0) + exports - imports;
  return { imports, exports, cashflow, sustainable: Number.isFinite(cashflow) && cashflow >= 5 };
}

export function hasTradeLiquidity(observation: PlannerObservation, additional: Partial<ResourceCounts> = {}, cost: Partial<ResourceCounts> = {}) {
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === observation.factionId);
  const budget = tradeBudget(observation, additional);
  return !!economy && budget.sustainable && economy.stockpiles.energy - (cost.energy ?? 0) >= Math.max(500, budget.imports * 2)
    && RESOURCE_KINDS.every((resource) => resource === "research" || resource === "energy"
      || economy.stockpiles[resource] - (cost[resource] ?? 0) >= Math.max(100, -(economy.monthlyDelta[resource] - (additional[resource] ?? 0)) * 2));
}
