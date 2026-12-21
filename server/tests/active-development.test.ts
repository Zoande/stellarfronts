import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance, recordActiveRejection } from "../game/active";
import { financeDevelopment, labProjectValue, planDevelopment, rankDevelopment } from "../game/active-development";
import { marketCost } from "../game/active-trade";
import { aiActionCost, aiResourceReserve } from "../game/passive";
import { planetForecast } from "../game/ai-forecast";
import { createPlanetBuildingState, createPlanetStateFromSeed, DISTRICT_COSTS } from "../../src/data/Economy";

const game = createHeadlessGame({ worldSeed: 41, initialWorld: { starCount: 48, factionCount: 4 } });
function fixture() {
  const view = structuredClone(game.observe(1)), episode = createActiveEpisode(view, null, 0, 0);
  const entry = view.planets.planets.find(({ planetState: p }) => p.ownerId === 1 && p.isHabited)!;
  return { view, episode, entry, economy: view.snapshot.factionEconomies.find((row) => row.factionId === 1)! };
}

test("headquarters services let the first city recruit workers without imposing a job lock", () => {
  const { view, episode, entry, economy } = fixture();
  const { id, starId, planetIndex, speciesPopulations } = entry.planetState;
  const population = 500e6, speciesId = speciesPopulations[0].speciesId;
  const builtDistricts = { city: 0, agriculture: 0, mining: 0, generator: 0 };
  const p = entry.planetState = createPlanetStateFromSeed({
    id, starId, planetIndex, isHabited: true, habitability: 80, builtDistricts,
    districtLimits: entry.planet.objectDetails.districtLimits, starterInfrastructure: false, startingPopulation: population,
  }, {
    ownerId: 1, isHabited: true, population, speciesPopulations: [{ speciesId, population }], builtDistricts,
    buildings: { city: [createPlanetBuildingState("planetaryCapital", 1), null, null, null, null, null],
      agriculture: [null, null, null], mining: [null, null, null], generator: [null, null, null] },
  });
  Object.assign(economy.stockpiles, { food: 1e5, minerals: 1e5, alloys: 1e5, goods: 1e5, energy: 1e5 });
  const plan = planDevelopment(view, episode);
  const city = { type: "buildDistrict", planetId: id, districtKind: "city" } as const;
  assert.deepEqual(plan?.project, city);
  assert.deepEqual(plan?.action, city);
  const future = planetForecast(view, entry, 0, true).after(city)!;
  assert.ok(future.amenities >= 250);
  assert.ok(future.stability >= 45);
  p.jobLocks = [{ job: "colonizer", allocations: [{ speciesId, population: 499e6 }] }];
  assert.deepEqual(planDevelopment(view, episode)?.action, city);
  assert.equal(episode.managedJobLocks?.length ?? 0, 0, "a player's lock stays under their control");
});

test("development reserves a real plan across decisions, then releases it on completion, rejection or loss of the planet", () => {
  const { view, episode, entry, economy } = fixture();
  economy.stockpiles.minerals = 0;
  economy.stockpiles.energy = 50000;
  const before = structuredClone(view), plan = planDevelopment(view, episode)!;
  assert.equal(plan.action?.type, "marketTrade");
  assert.ok(episode.economicPlan);
  assert.deepEqual(episode.economicPlan.reserve, aiActionCost(view, plan.project));
  assert.deepEqual(before, view);
  const checkpoint = game.exportCheckpoint();
  checkpoint.state.activeEpisodes = { 1: episode };
  const saved = createHeadlessGame({ checkpoint }).exportCheckpoint().state.activeEpisodes![1];
  assert.deepEqual(saved.economicPlan, episode.economicPlan);
  if (plan.action?.type !== "marketTrade") return;
  assert.equal(plan.action.tradeType, "buy");
  assert.equal(plan.action.resourceId, "minerals");
  recordActiveAcceptance(saved, plan.action, view.snapshot.clock.year);
  assert.ok(saved.economicPlan);
  economy.stockpiles.energy -= marketCost(view, "minerals", plan.action.amount);
  economy.stockpiles.minerals += plan.action.amount;
  const next = planDevelopment(view, saved)!;
  assert.deepEqual(next.action, plan.project);
  const failed = structuredClone(saved);
  recordActiveRejection(failed, next.action!, view.snapshot.clock.year, "Unavailable.");
  assert.equal(failed.economicPlan, undefined);
  recordActiveAcceptance(saved, next.action!, view.snapshot.clock.year);
  assert.equal(saved.economicPlan, undefined);
  entry.planetState.ownerId = 2;
  assert.equal(planDevelopment(view, episode), undefined);
  assert.equal(episode.economicPlan, undefined);
});

test("construction commitments, stock floors and realistic prices constrain emergency exports and purchases", () => {
  const { view, economy, entry } = fixture();
  const project = { type: "buildDistrict", planetId: entry.planetState.id, districtKind: "agriculture" } as const;
  const base = view.fleets.starbases.find((b) => b.ownerId === 1)!;
  Object.assign(economy.stockpiles, { energy: 15, food: 0, goods: 300, alloys: 5500, minerals: 50000 });
  base.shipQueue.push({ kind: "build", remainingDays: 180, alloyUpkeepPerDay: 30 } as typeof base.shipQueue[number]);
  const sale = financeDevelopment(view, project);
  assert.ok(sale?.type === "marketTrade" && sale.tradeType === "sell");
  assert.equal(sale.resourceId, "minerals");
  economy.stockpiles.minerals -= sale.amount;
  economy.stockpiles.energy += marketCost(view, sale.resourceId, sale.amount, "sell");
  assert.ok(economy.stockpiles.minerals >= aiResourceReserve(view, project).minerals + DISTRICT_COSTS.agriculture.minerals);
  const purchase = financeDevelopment(view, project);
  assert.ok(purchase?.type === "marketTrade" && purchase.tradeType === "buy" && purchase.resourceId === "food");
  economy.stockpiles.energy -= marketCost(view, purchase.resourceId, purchase.amount);
  economy.stockpiles.food += purchase.amount;
  assert.deepEqual(financeDevelopment(view, project), project);
});

test("future workforce counts paid construction once and cannot displace player-disabled factories or occupied zones", () => {
  const { entry, view, episode, economy } = fixture(), planet = entry.planetState;
  const action = { type: "buildDistrict", planetId: planet.id, districtKind: "agriculture" } as const;
  const estimate = planetForecast(view, entry, 36).after(action);
  planet.constructionQueue.push({ kind: "district", districtKind: "agriculture", label: "Farms", cost: DISTRICT_COSTS.agriculture,
    id: "farm", remainingDays: 150, totalDays: 180, mineralCost: DISTRICT_COSTS.agriculture.minerals });
  assert.deepEqual(planetForecast(view, entry, 36, true).before, estimate);
  for (const sub of planet.urbanSubDistricts) sub.buildings[0] = createPlanetBuildingState("civilianFabricators", 1, false);
  economy.monthlyDelta.goods = -200;
  const choice = rankDevelopment(view, episode)?.project;
  assert.notEqual(choice?.type, "setUrbanSubDistrict");
  assert.notEqual(choice?.type, "setPlanetBuildingEnabled");
  if (choice?.type === "buildPlanetBuilding") assert.notEqual(choice.buildingKind, "civilianFabricators");
});

test("cost funding covers intervening daily drains and cannot loop on one-unit purchases", () => {
  const { view, economy, entry } = fixture();
  const project = { type: "buildDistrict", planetId: entry.planetState.id, districtKind: "mining" } as const;
  Object.assign(economy.monthlyDelta, { minerals: -33 });
  Object.assign(economy.stockpiles, { energy: 30_000, minerals: 0 });
  const purchase = financeDevelopment(view, project);
  assert.ok(purchase?.type === "marketTrade" && purchase.tradeType === "buy" && purchase.resourceId === "minerals");
  economy.stockpiles.minerals += purchase.amount + economy.monthlyDelta.minerals / 30;
  economy.stockpiles.energy -= marketCost(view, "minerals", purchase.amount);
  assert.deepEqual(financeDevelopment(view, project), project);
});

test("one sale funds two inputs that still cover the project after nine hours offline", () => {
  const { view, economy, entry } = fixture();
  const project = { type: "buildDistrict", planetId: entry.planetState.id, districtKind: "city" } as const;
  const stock = economy.stockpiles;
  Object.assign(economy.monthlyDelta, { minerals: -13, goods: -4, energy: -8 });
  Object.assign(stock, { energy: 500, food: 300, goods: 90, minerals: 400, alloys: 26000 });
  for (const side of ["sell", "buy", "buy"]) {
    const order = financeDevelopment(view, project);
    assert.ok(order?.type === "marketTrade" && order.tradeType === side);
    if (side === "sell") assert.equal(order.resourceId, "alloys");
    const direction = order.tradeType === "buy" ? 1 : -1;
    stock.energy -= direction * marketCost(view, order.resourceId, order.amount, order.tradeType);
    stock[order.resourceId] += direction * order.amount;
    assert.ok(stock.energy >= 0 && stock[order.resourceId] >= 0);
    for (const r of ["minerals", "goods", "energy"] as const) stock[r] += economy.monthlyDelta[r] / 30;
  }
  for (const r of ["minerals", "goods", "energy"] as const) stock[r] += economy.monthlyDelta[r] * 45;
  assert.deepEqual(financeDevelopment(view, project), project);
});

test("an emergency farm can break the shortage cycle before storing six months of food", () => {
  const { view, economy, entry } = fixture();
  const project = { type: "buildDistrict", planetId: entry.planetState.id, districtKind: "agriculture" } as const;
  Object.assign(economy.monthlyDelta, { food: -150 });
  Object.assign(economy.stockpiles, { energy: 4_000, minerals: 2500, food: 300 });
  assert.deepEqual(financeDevelopment(view, project, true), project);
  assert.notDeepEqual(financeDevelopment(view, project, false), project);
});

test("lab projects reflect empire-wide diminishing returns and the cost of displacing existing research", () => {
  const { episode } = fixture();
  episode.strategy = "balanced";
  const first = labProjectValue(40, 60, episode);
  const later = labProjectValue(400, 420, episode);
  assert.ok(first > 0 && later > 0 && first > 5 * later);
  assert.equal(labProjectValue(60, 40, episode), -first);
  assert.equal(labProjectValue(40, 40, episode), 0);
  episode.strategy = "science";
  assert.ok(labProjectValue(40, 60, episode) > first);
});
