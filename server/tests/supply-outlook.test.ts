import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyResourceCounts } from "../../src/data/Economy";
import { createStarbaseShipQueueItem, remainingYardPayments } from "../../src/data/Starbase";
import { reserveTime, supplyOutlook } from "../../src/game/SupplyOutlook";
import type { FactionEconomyView } from "../../src/game/GameProtocol";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { createGameCore } from "../game-runtime";
import { createVisibleFactionEconomies } from "../game/snapshot";

const resources = createEmptyResourceCounts;
function budget(): FactionEconomyView {
  return {
    factionId: 0, stockpiles: { ...resources(), goods: 264 }, crewStockpile: 0,
    monthlyDelta: { ...resources(), goods: -12 }, lastProcessedHour: 0, lastProcessedMonth: 0,
    planning: { yardPayments: { ...resources(), goods: 24 }, planetProduction: { ...resources(), goods: 117 } },
  };
}

test("unpaid builds, upgrades and transports reserve only the remaining fractions after deposits", () => {
  const cost = { ...resources(), alloys: 2000, minerals: 400 };
  const full = createStarbaseShipQueueItem("cruiser", { totalDays: 100, cost }, "a");
  const half = { ...full, kind: "upgrade" as const, remainingDays: 50 };
  const army = { ...full, kind: "armyBuild" as const, remainingDays: 25 };
  const legacy = { ...full, remainingDays: 10, alloyUpkeepPerDay: 5 };
  Reflect.deleteProperty(legacy, "resourceUpkeepPerDay");
  const result = remainingYardPayments([[full, half], [army, legacy]]);
  assert.equal(result.alloys, 0.95 * 2000 * 1.75 + 50);
  assert.equal(result.minerals, 0.95 * 400 * 1.75);
  assert.equal(full.remainingDays, 100);
});

test("stock and a separate output shock are measured in real hours with outstanding payments set aside once", () => {
  const economy = budget();
  const outlook = supplyOutlook(economy, "goods")!;
  assert.equal(outlook.free, 240);
  assert.equal(outlook.ordinary.end, -300);
  assert.equal(outlook.ordinary.minutes, 240);
  assert.equal(outlook.urgent, true);
  assert.equal(reserveTime(outlook.ordinary.minutes), "4h 0m");
  assert.equal(reserveTime(outlook.reduced.minutes), "2h 1m");
  assert.equal(reserveTime(0.9), "Under 1 min");
  assert.equal(reserveTime(1620), "1d 3h");
  economy.monthlyDelta.minerals = 5.2;
  economy.stockpiles.minerals = 1406;
  economy.planning!.planetProduction.minerals = 738;
  const minerals = supplyOutlook(economy, "minerals")!;
  assert.equal(minerals.urgent, false);
  assert.equal(minerals.sensitive, true);
  assert.equal(minerals.ordinary.minutes, null);
  assert.equal(reserveTime(minerals.ordinary.minutes), "Stable");
  assert.equal(minerals.ordinary.end, 1640);
  assert.ok(Math.abs(minerals.reduced.end + 1681) < 1e-6);
  economy.stockpiles.goods = 20;
  economy.monthlyDelta.goods = 1200;
  assert.equal(supplyOutlook(economy, "goods")!.urgent, true);
  assert.equal(supplyOutlook(economy, "research"), null);
  delete economy.planning;
  assert.equal(supplyOutlook(economy, "food"), null);
});

test("relief expires partway through the estimate, excluding automatic exports and alloys", () => {
  const economy = budget();
  const outlook = supplyOutlook(economy, "goods", 75)!;
  assert.equal(outlook.covered, 270);
  assert.equal(outlook.ordinary.minutes, 510);
  assert.equal(outlook.ordinary.end, -30);
  assert.equal(supplyOutlook(economy, "goods", 0)!.urgent, false);
  economy.marketMonthlyDelta = { ...resources(), goods: -6 };
  const sales = supplyOutlook(economy, "goods", 0)!;
  assert.equal(sales.ordinary.minutes, 480);
  assert.equal(sales.ordinary.end, -30);
  economy.monthlyDelta.alloys = -12;
  assert.equal(supplyOutlook(economy, "alloys", 0)!.ordinary.minutes, 0);
});

test("the HUD sees only its own aggregate yard bill and planet production, and no derived fields are saved", () => {
  const seed = createHeadlessGame({ worldSeed: 112, simulationSeed: 45, initialWorld: { starCount: 12, factionCount: 2 } }).exportCheckpoint();
  const core = createGameCore(seed.game, createMemoryAuth(), { initialState: seed.state, now: () => seed.nowMs });
  const ctx = core.context;
  const mine = ctx.state.starbases.find(b => b.ownerId === 0)!;
  const rival = ctx.state.starbases.find(b => b.ownerId === 1)!;
  const home = ctx.state.planetStates.find(p => p.ownerId === 0 && p.isHabited)!;
  const other = ctx.state.planetStates.find(p => p.ownerId === 1 && p.isHabited)!;
  const order = createStarbaseShipQueueItem("cruiser", { cost: { ...resources(), minerals: 400 }, totalDays: 100 }, "a");
  mine.shipQueue = [order];
  home.defense.shipQueue = [{ ...order, remainingDays: 50 }];
  const observe = () => createVisibleFactionEconomies(ctx, { mode: "faction", factionId: 0 });
  const before = structuredClone(observe());
  assert.equal(before.length, 1);
  assert.equal(before[0].planning!.yardPayments.minerals, 570);
  assert.equal(before[0].planning!.planetProduction.food, home.economy.production.food);
  rival.shipQueue = [order, order];
  other.defense.shipQueue = [order];
  other.economy.production.food += 1000;
  assert.deepEqual(observe(), before);
  assert.deepEqual(createVisibleFactionEconomies(ctx, { mode: "observer" }), []);
  assert.ok(ctx.state.factionEconomies.every(row => !("planning" in row)));
});
