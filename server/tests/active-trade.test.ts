import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { exportAmount, affordableImport, marketCost, tradeBudget, hasTradeLiquidity } from "../game/active-trade";

test("import funding requires stressed recurring exports and liquid reserves", () => {
  const observation = structuredClone(createHeadlessGame({ initialWorld: { starCount: 6, factionCount: 2 } }).observe(0));
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === 0)!;
  for (const resource of ["food", "minerals", "energy", "goods", "alloys", "research"] as const) {
    economy.monthlyDelta[resource] = 0; economy.stockpiles[resource] = 10000;
  }
  economy.monthlyDelta.minerals = -50;
  economy.monthlyDelta.alloys = 300;
  assert.ok(tradeBudget(observation).sustainable);
  assert.ok(hasTradeLiquidity(observation, { energy: 1, alloys: 1 }));
  economy.monthlyDelta.alloys = 0;
  assert.equal(tradeBudget(observation).sustainable, false, "selling finite inventory is not a sustainable income");
  economy.monthlyDelta.alloys = 300; economy.stockpiles.energy = 100;
  assert.equal(hasTradeLiquidity(observation), false);
  economy.stockpiles.energy = 10000; economy.stockpiles.minerals = 10;
  assert.equal(hasTradeLiquidity(observation), false, "inputs must last until the next purchases");
  economy.stockpiles.minerals = 10000;
  observation.market.resources = observation.market.resources.filter((quote) => quote.resourceId !== "minerals");
  assert.equal(hasTradeLiquidity(observation), false, "an unquoted import cannot be funded");
});

test("bulk orders preserve liquid reserves at the actual price of each quantity, including prior demand", () => {
  const game = createHeadlessGame({ worldSeed: 41, initialWorld: { starCount: 48, factionCount: 4 } });
  const access = game.controllerAccess(0);
  for (const resource of ["alloys", "alloys", "goods", "food"] as const) {
    const observation = access.observe();
    const before = observation.snapshot.factionEconomies[0].stockpiles.energy;
    const budget = (before - 500) / 2;
    const amount = affordableImport(observation, resource, budget, 10_000);
    const expected = marketCost(observation, resource, amount);
    assert.ok(expected <= budget && marketCost(observation, resource, amount + 1) > budget);
    assert.ok(access.executeGameCommand({ type: "marketTrade", resourceId: resource, tradeType: "buy", amount }).ok);
    const after = access.observe().snapshot.factionEconomies[0].stockpiles.energy;
    assert.equal(after, before - expected);
    assert.ok(after >= 500);
  }
  assert.equal(affordableImport(access.observe(), "goods", 0, 1000), 0);
  assert.equal(affordableImport(access.observe(), "food", 1e15, 2e6), 1e6);
});

test("liquidation raises working capital without selling long-term reserves or dozens of small batches", () => {
  const view = createHeadlessGame({ worldSeed: 41, initialWorld: { starCount: 48, factionCount: 4 } }).observe(0);
  const target = 1600;
  const amount = exportAmount(view, "minerals", 5000, target);
  assert.ok(amount > 500 && amount <= 5000);
  assert.ok(marketCost(view, "minerals", amount, "sell") >= target);
  assert.ok(marketCost(view, "minerals", amount - 1, "sell") < target);
  assert.equal(exportAmount(view, "minerals", 100, target), 100);
  assert.equal(exportAmount(view, "minerals", -3, target), 0);
});
