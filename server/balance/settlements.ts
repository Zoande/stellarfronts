import type { PlanetState, ResourceCounts } from "../../src/data/Economy";
import { MARKET_RESOURCE_DEFINITIONS as goods } from "../../src/data/Market";
import { calculateShipDesignStats, createDefaultShipDesign } from "../../src/data/ShipDesigns";
import { GAME_DAYS_PER_MONTH } from "../../src/game/GameTime";
import { GAME_DAYS_PER_REAL_DAY } from "./schedule";

// Use a common basket even if the country has no trading partner. This is
// local material output at reference prices, not energy earned through sales.
// Research, people, travel, shared outposts and military value are unpriced.
export function materialValue(resources: ResourceCounts) {
  return resources.energy + resources.food * goods.food.basePrice + resources.minerals * goods.minerals.basePrice
    + resources.goods * goods.goods.basePrice + resources.alloys * goods.alloys.basePrice;
}

const shipValue = materialValue(calculateShipDesignStats(createDefaultShipDesign(0, "colonizationShip")).cost);
export interface Settlement {
  owner: number;
  founded: number;
  habitability: number | null;
  ship: number;
  construction: number;
  output: number;
  science: number;
  monthly: number;
  research: number;
  queue: string[];
  firstSurplus?: number;
  firstPayback?: number;
  lost?: number;
  atThreeDays?: number;
  atSevenDays?: number;
}
export type SettlementHistory = Record<string, Settlement>;

/** Call once after each naturally occurring simulation step, including day
 * zero. The first owner's account closes on loss. Recapture never creates
 * a new colony. Only charge new queue entries, not the remaining installments
 * of construction already recorded. */
export function measureSettlements(history: SettlementHistory, planets: readonly PlanetState[], day: number, days: number) {
  for (const planet of planets) {
    let row = history[planet.id];
    if (row && (row.founded === 0 || row.lost !== undefined)) continue;
    if (row && (!planet.isHabited || planet.ownerId !== row.owner)) {
      row.lost = day;
      continue;
    }
    if (!planet.isHabited || planet.ownerId === null) continue;
    if (!row) {
      row = history[planet.id] = {
        owner: planet.ownerId, founded: day, habitability: planet.habitability,
        ship: day === 0 ? 0 : shipValue, construction: 0, output: 0, science: 0, monthly: 0, research: 0, queue: [],
      };
      if (day === 0) continue;
    } else {
      // Prior observed rate over the completed interval. A world founded
      // during a step earns nothing for the interval preceding its discovery.
      row.output += row.monthly * days / GAME_DAYS_PER_MONTH;
      row.science += row.research * days / GAME_DAYS_PER_MONTH;
    }
    row.monthly = materialValue(planet.economy.net);
    row.research = planet.economy.net.research;
    for (const item of planet.constructionQueue) {
      if (!row.queue.includes(item.id)) row.construction += materialValue(item.cost);
    }
    if (row.queue.length || planet.constructionQueue.length) row.queue = planet.constructionQueue.map((item) => item.id);
    const balance = row.output - row.ship - row.construction;
    if (row.monthly > 0) row.firstSurplus ??= day;
    if (balance >= 0) row.firstPayback ??= day;
    if (day - row.founded >= 3 * GAME_DAYS_PER_REAL_DAY) row.atThreeDays ??= balance;
    if (day - row.founded >= 7 * GAME_DAYS_PER_REAL_DAY) row.atSevenDays ??= balance;
  }
}
