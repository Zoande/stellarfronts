import test from "node:test";
import assert from "node:assert/strict";
import { createDistrictConstructionQueueItem, createEmptyResourceCounts } from "../../src/data/Economy";
import { createHeadlessGame } from "../game/headless-game";
import { materialValue, measureSettlements, type SettlementHistory } from "../balance/settlements";

test("settlement returns charge one standard ship and each local project once, ending at first loss", () => {
  const { planetStates } = createHeadlessGame({ worldSeed: 93, initialWorld: {
    starCount: 12, factionCount: 2,
  } }).exportCheckpoint().state;
  const home = planetStates.find((p) => p.ownerId === 0 && p.isHabited)!;
  const world = structuredClone(home);
  world.id = "new";
  world.isHabited = false;
  const history: SettlementHistory = {};
  const advance = (day: number, days: number) => measureSettlements(history, [home, world], day, days);
  advance(0, 0);
  assert.ok(!Object.hasOwn(history, "new"));
  world.isHabited = true;
  const farm = createDistrictConstructionQueueItem("agriculture", "a");
  world.constructionQueue = [farm];
  world.economy.net = { ...createEmptyResourceCounts(), research: 6, energy: -10 };
  advance(30, 30);
  const row = history["new"];
  assert.ok(row.ship > 0);
  assert.equal(row.construction, materialValue(farm.cost));
  assert.equal(row.output, 0);
  world.economy.net.energy = 200;
  advance(60, 30);
  assert.equal(row.firstSurplus, 60);
  assert.equal(row.output, -10);
  assert.equal(row.science, 6);
  assert.equal(row.construction, materialValue(farm.cost));
  world.constructionQueue = [];
  advance(10830, 10770);
  assert.ok(row.firstPayback);
  assert.equal(row.atThreeDays, row.output - row.ship - row.construction);
  assert.equal(history[home.id].firstSurplus, undefined);
  world.ownerId = 1;
  advance(10860, 30);
  const returned = structuredClone(row);
  assert.equal(row.lost, 10860);
  world.ownerId = 0;
  advance(25230, 14370);
  assert.deepEqual(returned, row);
  assert.equal(row.atSevenDays, undefined);
});
