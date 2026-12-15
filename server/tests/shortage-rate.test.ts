import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { createGameCore } from "../game-runtime";
import { fireSituationThresholds, processEventTimeouts } from "../game/leaders-events";
import { SHORTAGE_SITUATION_ID, situationInstanceId } from "../../src/data/Situations";
import { SHORTAGE_CRISIS_EVENT_ID } from "../../src/data/Events";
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
  assert.deepEqual(state.situations.map((s) => s.factionId), [1]);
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

test("the normal server tick passes a monthly deficit and monthly consumption in the same units", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 116, simulationSeed: (116 ^ 0x5f3759df) >>> 0,
    initialWorld: { starCount: 80, factionCount: 6 }, epochMs: 1_700_000_000_000 }).exportCheckpoint();
  checkpoint.state.factionEconomies.find((row) => row.factionId === 2)!.stockpiles.goods = 0;
  const game = createHeadlessGame({ checkpoint });
  game.step(100);
  const state = game.exportCheckpoint().state;
  const { consumption, production } = calculateFactionResourceFlow(state, 2);
  const deficit = (consumption.goods - production.goods) / consumption.goods;
  assert.ok(deficit > 0.01 && deficit < 0.2, "fixture should have a modest deficit");
  const progress = state.situations.find((s) => s.subject === "goods" && s.factionId === 2)!.progress;
  assert.ok(Math.abs(progress / SHORTAGE_PROGRESS_RISE_PER_DAY * REAL_MS_PER_GAME_DAY / 100 - deficit) < 1e-8);
});
