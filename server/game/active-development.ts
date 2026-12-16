import {
  getPlanetBuildingKind, getPlanetBuildingLevel, isPlanetBuildingEnabled, RESOURCE_KINDS,
  type PlanetEconomySummary, type PlanetState, type ResourceCounts,
} from "../../src/data/Economy";
import { MARKET_RESOURCE_KINDS } from "../../src/data/Market";
import { RECONSTRUCTION_ID } from "../../src/data/Reconstruction";
import { effectiveLabResearch } from "../../src/data/Technology";
import { strategyOf } from "./active-policy";
import { GAME_DAYS_PER_YEAR } from "../../src/game/GameTime";
import { aiActionCost, aiResourceReserve } from "./passive";
import { exportAmount, marketCost, affordableImport } from "./active-trade";
import { buildingKey, jobLockKey } from "./active-economy";
import { planetForecast, productionChange } from "./ai-forecast";
import { getAiCandidates } from "./ai-candidates";
import { projectPlanningView } from "./active-investment";
import type { GameAction } from "./actions";
import type { ActiveEpisode, EconomicPlan } from "./types";
import type { PlannerObservation } from "./ai-observation";

const goods = ["energy", "food", "minerals", "goods", "alloys"] as const;
const value: ResourceCounts = { food: 1.8, energy: 1.3, minerals: 1.15, goods: 2.7, alloys: 2.3, research: 0 };
const floors: ResourceCounts = { food: 300, energy: 550, minerals: 700, goods: 250, alloys: 300, research: 0 };
const buffer: ResourceCounts = { food: 25, energy: 45, minerals: 65, goods: 10, alloys: 16, research: 0 };
// A night offline lasts 40–50 game months. Use a little more than one visit
// of growth, with a much shorter horizon for immediate cash constraints.
const HORIZON = 36;
// The longest regular gap is 9 real hours, or 45 months. A purchase can
// consume the last order of a visit, before the project itself is placed.
const PROCUREMENT_MONTHS = 46;
const REVIEW_DAYS = 30;
const PLAN_DAYS = 1800;
const same = (a: GameAction | undefined, b: GameAction) => a && JSON.stringify(a) === JSON.stringify(b);
type Plan = { project: GameAction; preparation?: GameAction; purpose: EconomicPlan["purpose"]; score: number; urgent: boolean };

function pressure(production: ResourceCounts, balance: ResourceCounts, stocks: ResourceCounts) {
  let penalty = 0;
  for (const r of goods) {
    // Operating losses matter even when the warehouse is full. A deficit
    // that will exhaust supplies before the next visit matters much more.
    const delta = balance[r], surplus = Math.max(0, stocks[r] - floors[r]);
    const goal = Math.max(buffer[r], production[r] * 0.1);
    const shortage = Math.max(0, -delta - surplus / HORIZON);
    const losses = Math.max(0, -delta);
    const gap = Math.max(0, goal - Math.max(0, delta) - surplus / 200);
    // Keep an industrial base after the first colonization ship. Inventory
    // earned before rezoning cannot finance a navy indefinitely.
    if (r === "alloys") penalty += Math.max(0, 15 - Math.max(0, delta) - surplus / 300) * 2.5;
    penalty += value[r] * (shortage * 3 + losses * 0.75 + gap * 0.38);
  }
  return penalty;
}

function localPressure(p: PlanetEconomySummary, population: number) {
  const crowded = Math.max(0, population * 1.04 - p.housing) / 1e9;
  return crowded * 24 + Math.max(0, 55 - p.stability) * 2 + Math.max(0, p.crime - 8)
    + Math.min(population * 0.25, p.unemployedPopulation) / 1e9 * 6;
}

function developmentRoom(economy: PlanetEconomySummary, population: number) {
  const capacity = economy.populationGrowth.capacity;
  const target = population + Math.max(0.9e9, population * 0.1);
  // A full world needs productive jobs and housing *before* more people
  // can arrive. Give the first working district on a colony extra weight.
  return Math.min(1.25, Math.max(0, target - capacity) / 1e9) * (population < 1e9 ? 38 : 19);
}

function optionsFor(planet: PlanetState, candidates: GameAction[], episode: ActiveEpisode, year: number, atWar: boolean) {
  const seen = new Set<string>(), choices: GameAction[] = [];
  const paused = new Set([...Object.values(planet.buildings).flat(), ...planet.urbanSubDistricts.flatMap((s) => s.buildings)]
    .filter((slot) => slot && !isPlanetBuildingEnabled(slot)).map(getPlanetBuildingKind));
  for (const action of candidates) {
    if (!("planetId" in action) || action.planetId !== planet.id) continue;
    if (action.type === "setPlanetBuildingEnabled") {
      const pausedAt = episode.pausedBuildings?.[buildingKey(action)];
      if (action.enabled && pausedAt !== undefined && year - pausedAt >= 30 / GAME_DAYS_PER_YEAR) choices.push(action);
      continue;
    }
    if (planet.constructionQueue.length >= 2 || year + 1e-9 < episode.nextDevelopmentYear) continue;
    if (action.type === "buildDistrict") choices.push(action);
    if (action.type !== "upgradePlanetBuilding" && action.type !== "buildPlanetBuilding") continue;
    const slot = (action.area === "urbanSubDistrict" ? planet.urbanSubDistricts[action.subDistrictIndex ?? -1]?.buildings : planet.buildings[action.area])?.[action.slotIndex];
    const kind = action.type === "buildPlanetBuilding" ? action.buildingKind : getPlanetBuildingKind(slot);
    if (!kind || paused.has(kind)) continue;
    // Equivalent open slots never need separate forecasts.
    const key = kind + "/" + (slot ? getPlanetBuildingLevel(slot) : 0);
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push(action);
  }
  for (const lock of planet.jobLocks) {
    const action = { type: "setPlanetJobLock", planetId: planet.id, locked: false, job: lock.job } as const;
    if (episode.managedJobLocks?.includes(jobLockKey(action))) choices.push(action);
  }
  if (!atWar && year >= (episode.nextZoningYear?.[planet.id] ?? 0)) {
    const present = new Set<string>();
    for (const [index, sub] of planet.urbanSubDistricts.entries()) {
      if (present.has(sub.kind) || sub.buildings.some(Boolean) || planet.constructionQueue.some((item) => item.subDistrictIndex === index)) continue;
      present.add(sub.kind);
      for (const kind of ["residential", "mixedIndustry", "civilianIndustry", "heavyIndustry", "researchCampus"] as const) {
        if (kind === sub.kind) continue;
        choices.push({ type: "setUrbanSubDistrict", planetId: planet.id, subDistrictIndex: index, subDistrictKind: kind });
      }
    }
  }
  return choices;
}

function adjusted(base: ResourceCounts, change: Partial<ResourceCounts>, factor = 1): ResourceCounts {
  const result = { ...base };
  for (const r of RESOURCE_KINDS) result[r] += (change[r] ?? 0) * factor;
  return result;
}

/** Price the change in usable monthly research across all worlds.
 * Around the opening output, eight points per effective unit gives a
 * small new lab roughly its previous priority. A specialist values it more. */
export function labProjectValue(before: number, after: number, episode: ActiveEpisode) {
  const change = effectiveLabResearch(after) - effectiveLabResearch(before);
  return change * (strategyOf(episode) === "science" ? 12 : 8);
}

export function rankDevelopment(view: PlannerObservation, episode: ActiveEpisode): Plan | undefined {
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === view.factionId);
  if (!economy) return;
  const { stockpiles, monthlyDelta } = economy, year = view.snapshot.clock.year;
  const atWar = view.diplomacy.countries.some((country) => country.atWar);
  const projects = getAiCandidates(projectPlanningView(view)).economy;
  const colonies = view.planets.planets.filter(({ planetState: p }) => p.isHabited && p.ownerId === view.factionId);
  const models = colonies.map((entry) => {
    const planet = entry.planetState;
    const future = planetForecast(view, entry, HORIZON, true);
    const near = planetForecast(view, entry, 6, true);
    return { planet, future, near, local: localPressure(future.before, future.population) };
  });
  const net = (model: "future" | "near") => models.reduce((running, m) =>
    adjusted(running, productionChange(m.planet.economy, m[model].before)), monthlyDelta);
  const futureNet = net("future"), soon = net("near");
  const totals = models.reduce((sum, m) => adjusted(sum, m.future.before.production), { food: 0, energy: 0, minerals: 0, goods: 0, alloys: 0, research: 0 });
  const futurePenalty = pressure(totals, futureNet, stockpiles), nearPenalty = pressure(totals, soon, stockpiles);
  const research = view.snapshot.technologies.find((c) => c.factionId === view.factionId)?.technologies.some((t) => !t.completed);
  const distracted = atWar || year < (episode.nextInvestmentYear ?? 0);
  let best: Plan | undefined;
  for (const { planet, near, future, local } of models) {
    for (const project of optionsFor(planet, projects, episode, year, atWar)) {
      let later = future.after(project);
      if (!later) continue;
      // On an undeveloped colony a first city can draw every colonizer
      // into factory jobs. Forecast the ordinary, optional job lock as a
      // separate order. New arrivals can still take all the new jobs.
      const firstCity = project.type === "buildDistrict" && project.districtKind === "city"
        && !planet.builtDistricts.city && !planet.constructionQueue.some((item) => item.districtKind === "city")
        && planet.population < 1e9;
      let preparation: GameAction | undefined;
      if (firstCity && !planet.jobLocks.some((lock) => lock.job === "colonizer")
        && planet.economy.popGroups.some((group) => group.job === "colonizer" && group.population > 0)) {
        const lock = { type: "setPlanetJobLock", planetId: planet.id, job: "colonizer", locked: true } as const;
        const staffed = future.after(lock, project);
        if (staffed && staffed.stability >= later.stability + 10) {
          preparation = lock;
          later = staffed;
        }
      }
      const change = productionChange(future.before, later);
      const cost = aiActionCost(view, project);
      const next = adjusted(futureNet, change);
      const stocks = adjusted(stockpiles, cost, -1);
      const relief = futurePenalty - pressure(totals, next, stocks);
      const housing = local - localPressure(later, future.population);
      const room = developmentRoom(future.before, future.population) - developmentRoom(later, future.population)
        + (firstCity && later.populationGrowth.capacity > future.before.populationGrowth.capacity ? 20 : 0);
      const science = research ? labProjectValue(futureNet.research, next.research, episode) : 0;
      const restart = project.type === "setPlanetBuildingEnabled" ? 9 : 0;
      const keeping = same(episode.economicPlan?.project, project);
      if (relief + housing + room + science + restart < 3 && !keeping) continue;
      const immediate = preparation ? near.after(preparation, project) : near.after(project);
      if (!immediate) continue;
      const shortNet = adjusted(soon, productionChange(near.before, immediate));
      const shortRelief = nearPenalty - pressure(totals, shortNet, stocks);
      const urgent = relief > 20 || shortRelief > 20 || housing > 24;
      if (!urgent && distracted) continue;
      if (atWar && change.alloys < -1 && next.alloys < 0) continue;
      const consumption = goods.reduce((sum, r) => sum + (cost[r] ?? 0) * value[r], 0);
      // A paid structural fix needs time to amortize. A reversible zoning
      // switch needs a clear gain and a long cooldown to avoid oscillation.
      const fee = project.type === "setUrbanSubDistrict" ? 28 : consumption / 140;
      const raw = 0.7 * relief + 0.3 * shortRelief + housing + room + science + restart - fee;
      const score = keeping ? raw * 1.18 + 5 : raw;
      if (score <= (best?.score ?? 5)) continue;
      const purpose = housing > Math.max(10, relief) ? "housing" : urgent ? "supply" : "investment";
      best = { project, purpose, score, urgent, preparation };
    }
  }
  return best;
}

/** One order per decision. On the next decision re-read the actual balance,
 * installed jobs and paid queues before spending any of the proceeds. */
export function financeDevelopment(view: PlannerObservation, project?: GameAction, supplyRelief = false): GameAction | undefined {
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === view.factionId);
  if (!economy) return;
  const { stockpiles: stock, monthlyDelta: income } = economy;
  const cost = project ? aiActionCost(view, project) : {};
  const commitments = aiResourceReserve(view, project);
  const target = adjusted(commitments, cost);
  // A farm needs some food to be built. In famine, waiting to stock six
  // months of the very resource a project would supply can make recovery
  // impossible. Keep the queue fully covered and one month of these inputs.
  if (supplyRelief && project?.type === "buildDistrict") {
    const input = project.districtKind === "agriculture" ? "food"
      : project.districtKind === "mining" ? "minerals" : project.districtKind === "generator" ? "energy" : null;
    if (input && income[input] < 0) {
      target[input] -= Math.max(0, -income[input] * 6 - Math.max(-income[input], 100));
    }
  }
  if (project && goods.every((r) => !cost[r] || stock[r] >= target[r])) return project;
  const need = (r: typeof goods[number]) => Math.max(0, target[r] - stock[r]);
  // First fund the construction bill. In the absence of an investable plan
  // buy a bridge to the next visit, with food taking priority over industry.
  const shortage = (r: typeof goods[number]) => Math.max(0, floors[r] - stock[r] - income[r] * HORIZON);
  const inputs = MARKET_RESOURCE_KINDS.filter((r) => project ? cost[r] && need(r) > 0 : income[r] < 0 && shortage(r) > 0)
    .sort((a, b) => (a === "food" ? -1 : b === "food" ? 1 :
      stock[a] / Math.max(1, -income[a]) - stock[b] / Math.max(1, -income[b])));
  const missing = inputs[0];
  const orderSize = (r: typeof inputs[number]) => Math.ceil(project
    ? need(r) + Math.max(0, -income[r]) * PROCUREMENT_MONTHS : shortage(r));
  const minimum = missing ? Math.ceil(project ? need(missing) : shortage(missing)) : 0;
  const wanted = missing ? orderSize(missing) : 0;
  const energyTarget = project ? target.energy : Math.max(target.energy, floors.energy - income.energy * HORIZON);
  const budget = stock.energy - energyTarget;
  const amount = missing ? affordableImport(view, missing, budget, wanted) : 0;
  // Price the entire bill before liquidating inventory. Alternating a sale
  // and a tiny purchase per ingredient can consume the whole visit without
  // ever getting all the inputs into the warehouse at the same time.
  const bill = project ? inputs.reduce((sum, r) => sum + marketCost(view, r, orderSize(r)), 0)
    : missing ? marketCost(view, missing, wanted) : 0;
  const lastPurchase = project && inputs.length === 1 && missing
    && amount >= minimum + Math.ceil(Math.max(0, -income[missing]));
  if (missing && amount > 0 && (bill <= budget || lastPurchase
    || amount >= Math.max(50, -income[missing] * 4) && !project)) {
    return { type: "marketTrade", resourceId: missing, tradeType: "buy", amount };
  }
  const shortfall = Math.max(0, bill - budget);
  if (shortfall < 1) return;
  const atWar = view.diplomacy.countries.some((country) => country.atWar);
  const sales = MARKET_RESOURCE_KINDS.filter((r) => r !== missing).map((r) => {
    const surplus = Math.floor(stock[r] - Math.max(target[r], floors[r] * (atWar && r === "alloys" ? 6 : 2), -income[r] * 60));
    const max = Math.min(1_000_000, surplus);
    return { r, max, profit: marketCost(view, r, max, "sell") };
  }).filter((s) => s.max >= 50 && s.profit > 0).sort((a, b) => b.profit - a.profit);
  const sale = sales[0];
  if (sale) {
    // Leave enough energy to carry the materials through an overnight gap.
    const desired = shortfall + Math.max(100, -income.energy * (project ? PROCUREMENT_MONTHS : 1));
    const amount = exportAmount(view, sale.r, sale.max, desired);
    if (amount > 0) return { type: "marketTrade", resourceId: sale.r, tradeType: "sell", amount };
  }
  if (missing && amount >= (project ? minimum + Math.ceil(Math.max(0, -income[missing]) / 10) : Math.max(25, -income[missing] / 2))) {
    return { type: "marketTrade", resourceId: missing, tradeType: "buy", amount };
  }
}

/** Rebuild the supply chain with the protected inventory. Buying food now
 * cannot help a covered food deficit, and can spend the last mining budget.
 * Include paid projects in the forecast so one visit can fund several
 * complementary districts without duplicating them at each decision. */
function reconstructionProject(view: PlannerObservation): GameAction | undefined {
  const { snapshot, factionId } = view;
  const plan = snapshot.situations.find((s) => s.factionId === factionId && s.defId === RECONSTRUCTION_ID);
  const economy = snapshot.factionEconomies.find((row) => row.factionId === factionId);
  if (!plan || !economy) return;
  const projects = getAiCandidates(view).economy;
  let net = economy.monthlyDelta;
  const worlds = view.planets.planets.filter(({ planetState: p }) => p.isHabited && p.ownerId === factionId).map((entry) => {
    const forecast = planetForecast(view, entry, 6, true);
    net = adjusted(net, productionChange(entry.planetState.economy, forecast.before));
    return { planet: entry.planetState, forecast };
  });
  const { stockpiles } = economy;
  const urgent = (["minerals", "food", "energy"] as const).some((r) =>
    net[r] < 0 && stockpiles[r] < -net[r] * PROCUREMENT_MONTHS);
  if (!urgent) return;
  let best: GameAction | undefined, bestScore = 0;
  for (const project of projects) {
    if (project.type !== "buildDistrict" || project.districtKind === "city") continue;
    const world = worlds.find(({ planet }) => planet.id === project.planetId);
    if (!world || world.planet.constructionQueue.length >= 3) continue;
    const after = world.forecast.after(project);
    if (!after) continue;
    const change = productionChange(world.forecast.before, after);
    const r = project.districtKind === "agriculture" ? "food" : project.districtKind === "mining" ? "minerals" : "energy";
    if (change[r] <= 0) continue;
    // Mines finance further repairs even if the primary difficulty is food.
    const bootstrap = r === "minerals" && net.minerals < 20 && stockpiles.minerals < 3000 &&
      worlds.every(({ forecast }) => forecast.before.production.minerals < 20);
    const missing = net[r] < 0 && worlds.every(({ forecast }) => forecast.before.production[r] < 1);
    const unmet = Math.max(0, -net[r] - stockpiles[r] / PROCUREMENT_MONTHS);
    const score = ((bootstrap ? 300 : 0) + (missing ? 120 : 0) + Math.min(change[r], unmet) * value[r])
      / (1 + world.planet.constructionQueue.length * 0.1);
    if (score > bestScore) { best = project; bestScore = score; }
  }
  return best;
}

/** Persistent intentions are never executable instructions. Re-score their
 * benefit and re-check eligibility at each review, including after reload. */
export function planDevelopment(view: PlannerObservation, episode: ActiveEpisode) {
  const year = view.snapshot.clock.year;
  const emergency = reconstructionProject(view);
  if (emergency) {
    delete episode.economicPlan;
    return { action: emergency, project: emergency, urgent: true };
  }
  const old = episode.economicPlan;
  const target = old && "planetId" in old.project ? old.project.planetId : undefined;
  if (old && (old.expiresYear <= year || !target
    || !view.planets.planets.some((e) => e.planetState.id === target
      && e.planetState.ownerId === view.factionId && e.planetState.isHabited))) delete episode.economicPlan;
  if (year + 1e-9 < (episode.nextReviewYear ?? 0)) return;
  const choice = rankDevelopment(view, episode);
  if (!choice) {
    delete episode.economicPlan;
    episode.nextReviewYear = year + REVIEW_DAYS / GAME_DAYS_PER_YEAR;
    return;
  }
  const { project, purpose, urgent } = choice;
  const sinceYear = same(episode.economicPlan?.project, project) ? episode.economicPlan!.sinceYear : year;
  episode.economicPlan = { project, purpose, reserve: aiActionCost(view, project), sinceYear, expiresYear: sinceYear + PLAN_DAYS / GAME_DAYS_PER_YEAR };
  const funded = financeDevelopment(view, project, urgent);
  const action = funded === project && choice.preparation ? choice.preparation : funded;
  if (!action) episode.nextReviewYear = year + REVIEW_DAYS / GAME_DAYS_PER_YEAR;
  return { action, urgent, project };
}

export function recordDevelopment(episode: ActiveEpisode, action: GameAction, year: number, accepted: boolean) {
  if (same(episode.economicPlan?.project, action)) {
    delete episode.economicPlan;
    episode.nextReviewYear = year + (accepted ? 7 : REVIEW_DAYS) / GAME_DAYS_PER_YEAR;
  }
  if (accepted && action.type === "setUrbanSubDistrict") {
    (episode.nextZoningYear ??= {})[action.planetId] = year + 5;
  }
}
