import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance } from "../game/active";
import { stationProject } from "../game/active-stations";
import { STARBASE_LEVEL_DEFINITIONS } from "../../src/data/Starbase";
import { aiActionCost } from "../game/passive";

function colony() {
  const game = createHeadlessGame({ worldSeed: 43, initialWorld: { starCount: 15, factionCount: 2 } });
  const view = structuredClone(game.observe(0));
  const episode = createActiveEpisode(view, null, 0, 0);
  const home = view.fleets.starbases.find(b => b.ownerId === 0)!;
  home.buildingSlots[1] = "shipyard";
  const remote = { ...structuredClone(home), id: "outer", level: "outpost" as const, starId: 700 };
  remote.buildingSlots[1] = null;
  view.fleets.starbases.push(remote);
  const report = { status: "current" as "current" | "stale", value: 0, sourceIds: ["test"], observedAtYear: view.snapshot.clock.year };
  view.snapshot.intelligence.entities.push({ id: remote.id, kind: "starbase", fields: { ownerId: report } });
  const world = view.planets.planets.find(p => p.planetState.ownerId === 0 && p.planetState.isHabited)!;
  const next = structuredClone(world);
  next.starId = next.planetState.starId = remote.starId;
  next.planetState.id = "colony";
  next.planetState.population = 3e9;
  view.planets.planets.push(next);
  view.snapshot.starOwnership = [[home.starId, 0], [remote.starId, 0], [701, 1]];
  view.snapshot.hyperlanes = [[home.starId, remote.starId], [remote.starId, 701]];
  const economy = view.snapshot.factionEconomies.find(e => e.factionId === 0)!;
  for (const r of ["energy", "alloys", "goods", "minerals", "food"] as const) {
    economy.stockpiles[r] = 50_000;
    economy.monthlyDelta[r] = 100;
  }
  const corvette = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  const buildNavy = () => view.fleets.ships.push(...Array.from({ length: 14 }, (_, i) => ({...corvette, id: "escort-" + i})));
  const choose = () => stationProject(view, episode);
  return { view, episode, home, remote, economy, report, buildNavy, choose };
}

test("an exposed colony gets a backup yard only after a usable navy, then upgrades within budget", () => {
  const { view, episode, remote, buildNavy, choose } = colony();
  assert.equal(choose(), undefined);
  buildNavy();
  const yard = choose();
  assert.deepEqual(yard, { type: "buildStarbaseBuilding", starbaseId: remote.id, buildingKind: "shipyard", slotIndex: 1 });
  recordActiveAcceptance(episode, yard!, view.snapshot.clock.year);
  remote.buildingSlots[1] = "shipyard";
  assert.equal(choose(), undefined);
  view.snapshot.clock.year += 3;
  const order = choose();
  assert.deepEqual(order, { type: "upgradeStarbase", starbaseId: remote.id });
  assert.deepEqual(aiActionCost(view, order!), STARBASE_LEVEL_DEFINITIONS.outpost.upgrade!.cost);
  assert.equal(stationProject(view, createActiveEpisode(view, 99, 0, 0)), undefined);
});

test("stale ownership, unfinished installments and an overnight deficit prevent discretionary spending", () => {
  const { report, remote, home, economy, buildNavy, choose } = colony();
  buildNavy();
  assert.ok(choose());
  report.status = "stale";
  assert.equal(choose(), undefined);
  report.status = "current";
  remote.constructionQueue.push({kind:"upgrade"} as typeof remote.constructionQueue[number]);
  assert.equal(choose(), undefined);
  remote.constructionQueue.length = 0;
  home.shipQueue.push({remainingDays: 100, alloyUpkeepPerDay: 500} as typeof home.shipQueue[number]);
  assert.equal(choose(), undefined);
  home.shipQueue.length = 0;
  economy.monthlyDelta.energy = -100;
  economy.stockpiles.energy = 4500;
  assert.equal(choose(), undefined);
  economy.stockpiles.energy = 6000;
  assert.ok(choose());
});
