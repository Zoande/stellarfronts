import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { createGameCore } from "../game-runtime";
import { fireSituationThresholds, processEventTimeouts } from "../game/leaders-events";
import { SHORTAGE_SITUATION_ID, situationInstanceId } from "../../src/data/Situations";
import { SHORTAGE_CRISIS_EVENT_ID } from "../../src/data/Events";
import { RECONSTRUCTION_ID, RECONSTRUCTION_YEARS } from "../../src/data/Reconstruction";
import { deriveIndicators } from "../../src/data/Notifications";
import { advanceReconstruction, coverOperatingLosses, reconstruction } from "../game/reconstruction";
import { createPlannerObservation } from "../game/ai-observation";
import { createActiveEpisode } from "../game/active";
import { planDevelopment } from "../game/active-development";
import { gameYearToHourIndex } from "../../src/game/GameTime";
import { SHORTAGE_PROGRESS_RISE_PER_DAY } from "../game/constants";
import { calculateFactionResourceFlow } from "../game/economy-market";
import { computeShortageSeverity } from "../game/state-queries";
import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";

test("shortage severity follows unmet demand and stops when inventory covers the gap", () => {
  assert.equal(computeShortageSeverity(0, -3, 100), 0.03);
  assert.equal(computeShortageSeverity(0, -100, 100), 1);
  assert.equal(computeShortageSeverity(0, 0, 100), 0);
  assert.equal(computeShortageSeverity(1, -100, 100), 0);
});

function failure() {
  const saved = createHeadlessGame({ worldSeed: 116, initialWorld: { starCount: 18, factionCount: 2 } }).exportCheckpoint();
  const core = createGameCore(saved.game, createMemoryAuth(), { initialState: saved.state, now: () => saved.nowMs });
  const ctx = core.context, state = ctx.state;
  const situation = (id: number, subject: string, progress = 100) => {
    const row = { defId: SHORTAGE_SITUATION_ID, subject, progress, lastThreshold: 0, factionId: id,
      id: situationInstanceId(SHORTAGE_SITUATION_ID, id, subject), startedAtYear: state.clock.year };
    state.situations.push(row);
    fireSituationThresholds(ctx, row, progress - 1);
  };
  const own = () => state.events.filter((e) => e.defId === SHORTAGE_CRISIS_EVENT_ID && e.factionId === 0);
  const ships = () => state.ships.filter((s) => s.ownerId === 0).length;
  situation(0, "food");
  situation(0, "goods");
  situation(0, "energy", 99);
  situation(1, "goods");
  return { core, ctx, state, situation, own, ships };
}

test("one declaration resolves all outstanding deficits of this empire only", () => {
  const { core, state, own, situation } = failure();
  assert.equal(own().length, 1);
  const actor = core.createAiActor(0);
  const order = { type: "resolveEvent", eventId: own()[0].id, choiceId: "declare" };
  const result = core.executeGameCommand(actor, order);
  assert.ok(result.ok, result.message);
  assert.equal(core.executeGameCommand(actor, order).ok, false);
  assert.equal(own().length, 0);
  assert.deepEqual(state.situations.filter((s) => s.defId === SHORTAGE_SITUATION_ID).map((s) => s.factionId), [1]);
  assert.ok(state.events.some((event) => event.factionId === 1 && event.defId === SHORTAGE_CRISIS_EVENT_ID));
  situation(0, "energy");
  assert.equal(own().length, 1, "a separate failure still counts");
});

test("a legacy save with duplicate timeouts only loses ships once and retains no empty fleets", () => {
  const { ctx, state, own, ships } = failure();
  const ship = state.ships.find((s) => s.ownerId === 0)!;
  const fleet = state.fleets.find((f) => f.id === ship.fleetId)!;
  for (let i = 0; i < 18; i++) {
    const id = "ship-" + i, fleetId = "escort-" + i;
    state.ships.push({ ...structuredClone(ship), id, fleetId, shipKind: "corvette" });
    state.fleets.push({ ...structuredClone(fleet), id: fleetId, shipIds: [id] });
  }
  const before = ships();
  assert.ok(before >= 3);
  const event = own()[0];
  // Old saves persist the original effects instead of looking them up.
  event.choices = [{ id: "declare", label: "Legacy", effects: [{ type: "disbandShipsFraction", fraction: 0.7 }] }];
  event.expiresAtYear = state.clock.year;
  state.events.push({ ...event, id: "another-shortage" });
  assert.equal(processEventTimeouts(ctx), true);
  assert.equal(ships(), before - Math.floor(before * 0.7));
  assert.equal(own().length, 0);
  for (const fleet of state.fleets) {
    assert.ok(fleet.shipIds.length);
    assert.deepEqual(fleet.shipIds, state.ships.filter((s) => s.fleetId === fleet.id).map((s) => s.id));
  }
  assert.equal(processEventTimeouts(ctx), false);
});

test("reconstruction preserves support vessels, funds basic districts and never adds to a full store", () => {
  const { ctx, state, own } = failure();
  const econ = state.factionEconomies.find((row) => row.factionId === 0)!;
  Object.assign(econ.stockpiles, { food: 5000, minerals: 0, energy: 0, goods: 0, alloys: 5 });
  const ship = state.ships.find((s) => s.ownerId === 0)!;
  const kinds = ["constructionShip", "scienceShip", "colonizationShip", "armyShip", "defensePlatform", "destroyer", "cruiser", "battleship"] as const;
  for (const kind of kinds) state.ships.push({ ...structuredClone(ship), id: "test-" + kind, shipKind: kind });
  const military = () => state.ships.filter((s) => s.ownerId === 0 && ["corvette", "destroyer", "cruiser", "battleship", "defensePlatform"].includes(s.shipKind)).length;
  const expected = Math.ceil(military() / 2);
  own()[0].expiresAtYear = state.clock.year;
  processEventTimeouts(ctx);
  for (const kind of kinds.slice(0, 4)) assert.ok(state.ships.some((s) => s.id === "test-" + kind));
  assert.equal(military(), expected);
  assert.deepEqual(econ.stockpiles, { food: 5000, minerals: 2450, energy: 1150, goods: 100, alloys: 5, research: 0 });
  const plan = reconstruction(state, 0)!;
  const indicators = deriveIndicators({ situations: [plan], events: [], economy: econ });
  assert.ok(indicators.some((i) => i.refId === plan.id && i.tooltip.includes("18h")));
  assert.equal(reconstruction(state, 1), undefined);
});

test("the public recovery timer lets a short visit fund basic production including a mine", () => {
  const { ctx, core, state, own } = failure();
  const home = state.planetStates.find((p) => p.ownerId === 0 && p.isHabited)!;
  for (const kind of ["mining", "generator", "agriculture"] as const) {
    home.builtDistricts[kind] = 0;
    home.buildings[kind].fill(null);
  }
  const econ = state.factionEconomies.find((row) => row.factionId === 0)!;
  Object.assign(econ.stockpiles, { food: 0, minerals: 0, energy: 0, goods: 0, alloys: 0 });
  const actor = core.createAiActor(0);
  const result = core.executeGameCommand(actor, { type: "resolveEvent", eventId: own()[0].id, choiceId: "declare" });
  assert.ok(result.ok, result.message);
  const view = createPlannerObservation(ctx, 0);
  assert.equal(view.snapshot.situations.length, 1);
  assert.equal(view.snapshot.situations[0].defId, RECONSTRUCTION_ID);
  assert.ok(!createPlannerObservation(ctx, 1).snapshot.situations.some((s) => s.defId === RECONSTRUCTION_ID));
  const episode = createActiveEpisode(view, null, 0, 0);
  const districts = [];
  for (let i = 0; i < 3; i++) {
    const action = planDevelopment(createPlannerObservation(ctx, 0), episode)?.action;
    assert.ok(action?.type === "buildDistrict");
    const outcome = core.executeGameCommand(actor, action);
    assert.ok(outcome.ok, outcome.message);
    districts.push(action.districtKind);
  }
  assert.ok(districts.includes("mining"));
  assert.ok(districts.includes("agriculture"), JSON.stringify(districts));
});

test("operating aid prorates the last hour, allows surpluses and leaves alloy costs intact", () => {
  const { ctx, state, own } = failure();
  own()[0].expiresAtYear = state.clock.year;
  processEventTimeouts(ctx);
  const plan = reconstruction(state, 0)!;
  const end = gameYearToHourIndex(state.clock.year + RECONSTRUCTION_YEARS);
  const loss = () => ({ food: -100, energy: -20, minerals: 45, goods: -14, alloys: -12, research: 0 });
  const covered = loss(), partial = loss(), after = loss();
  coverOperatingLosses(plan, covered, end - 2, end);
  coverOperatingLosses(plan, partial, end - 1, end + 1);
  coverOperatingLosses(plan, after, end, end + 2);
  assert.deepEqual(covered, { ...loss(), food: 0, energy: 0, goods: 0 });
  assert.deepEqual(partial, { ...loss(), food: -50, energy: -10, goods: -7 });
  assert.deepEqual(after, loss());
  state.clock.year += RECONSTRUCTION_YEARS + 0.5;
  assert.equal(advanceReconstruction(state, plan, 360), 180);
  assert.ok(!state.situations.some((s) => s.defId === RECONSTRUCTION_ID));
});

test("the normal server tick passes a monthly deficit and monthly consumption in the same units", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 116, simulationSeed: (116 ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: 80, factionCount: 6 }, epochMs: 1_700_000_000_000 }).exportCheckpoint();
  const factionId = 2;
  const speciesId = checkpoint.state.factions.find((faction) => faction.id === factionId)!.foundingSpeciesId;
  assert.ok(speciesId, "fixture should have a founding species");
  // Set up modest extra goods consumption instead of relying on opening balance.
  checkpoint.state.species.find((species) => species.id === speciesId)!.traitIds = ["wasteful"];
  checkpoint.state.speciesRights.find((rights) => rights.factionId === factionId)!
    .rightsBySpeciesId[speciesId].livingStandard = "comfortable";
  checkpoint.state.factionEconomies.find((row) => row.factionId === factionId)!.stockpiles.goods = 0;
  const game = createHeadlessGame({ checkpoint });
  game.step(100);
  const state = game.exportCheckpoint().state;
  const { consumption, production } = calculateFactionResourceFlow(state, factionId);
  const deficit = (consumption.goods - production.goods) / consumption.goods;
  assert.ok(deficit > 0.01 && deficit < 0.2, `fixture should have a modest deficit, got ${deficit}`);
  const situation = state.situations.find((s) => s.subject === "goods" && s.factionId === factionId);
  assert.ok(situation, "a goods shortage should begin on the first tick");
  const progress = situation.progress;
  assert.ok(Math.abs(progress / SHORTAGE_PROGRESS_RISE_PER_DAY * REAL_MS_PER_GAME_DAY / 100 - deficit) < 1e-8);
});
