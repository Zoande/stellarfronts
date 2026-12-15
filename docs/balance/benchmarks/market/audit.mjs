// Run from the repository root with node --import tsx docs/balance/benchmarks/market/audit.mjs
import { calculateBulkMarketQuote as trade, calculateMarketPricingState as state } from "../../../../src/data/Market.ts";
import { execFileSync } from "node:child_process";

const experiments = [];
for (const [kind, supply, demand] of [["food", 250, 240], ["minerals", 0, 0], ["alloys", 150, 6], ["goods", 80, 90]]) {
  for (const balance of [-1000, 0, 2000]) {
    for (const quantity of [500, 3000, 6000, 100000]) {
      for (const first of ["sell", "buy"]) {
        const one = trade(state(kind, supply, demand, balance), first, quantity);
        for (const split of [1, 2, 10, 100]) {
          let cursor = one.postTradeBalance, total = 0;
          for (let i = 0; i < split; i++) {
            const order = trade(state(kind, supply, demand, cursor), first === "buy" ? "sell" : "buy", quantity / split);
            cursor = order.postTradeBalance;
            total += order.totalEnergy;
          }
          if (cursor !== balance) throw new Error("Unbalanced inventory");
          const profit = first === "sell" ? one.totalEnergy - total : total - one.totalEnergy;
          experiments.push({ kind, supply, demand, balance, quantity, first, split, profit });
        }
      }
    }
  }
}
console.log(JSON.stringify({ revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  profitable: experiments.filter((e) => e.profit > 0).length,
  maximumProfit: Math.max(...experiments.map((e) => e.profit)), experiments }, null, 2));
