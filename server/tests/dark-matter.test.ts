import assert from "node:assert/strict";
import { test } from "node:test";
import { SYSTEM_FLEET_Y } from "../../src/data/SystemCoordinates";
import {
  DARK_MATTER_FLEET_SPEED_MULTIPLIER,
  LEGACY_FLEET_BOOST_MULTIPLIER,
  fleetBoostPrompt,
  getConstructionDarkMatterCost,
  getFleetDarkMatterBillingPlan,
} from "../../src/game/DarkMatter";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import { createGameCore } from "../game-runtime";
import { getAiCandidates } from "../game/ai-candidates";
import { createHeadlessGame, createMemoryAuth } from "../game/headless-game";
import { rescaleFleetMovementPlan } from "../game/fleet-combat";
import { normalizeFleet } from "../game/state-normalization";
import type { GameFleet, RuntimeContext } from "../game/types";

const daysToYears = (days: number): number => days / GAME_DAYS_PER_YEAR;

test("construction skips charge one Dark Matter per 20 remaining days, rounded up", () => {
  assert.equal(getConstructionDarkMatterCost(0), 1);
  assert.equal(getConstructionDarkMatterCost(0.1), 1);
  assert.equal(getConstructionDarkMatterCost(20), 1);
  assert.equal(getConstructionDarkMatterCost(20.01), 2);
  assert.equal(getConstructionDarkMatterCost(80), 4);
  assert.equal(getConstructionDarkMatterCost(Number.NaN), 1);
});

test("fleet boost billing charges only moving-day boundaries before arrival", () => {
  const paidUntil = GAME_START_YEAR + daysToYears(1);

  assert.deepEqual(
    getFleetDarkMatterBillingPlan(
      paidUntil,
      GAME_START_YEAR + daysToYears(0.9),
      GAME_START_YEAR + daysToYears(10),
      10,
    ),
    {
      chargesDue: 0,
      chargedDays: 0,
      darkMatterCost: 0,
      nextPaidUntilYear: paidUntil,
      exhaustedAtYear: null,
    },
  );

  const atBoundary = getFleetDarkMatterBillingPlan(
    paidUntil,
    paidUntil,
    GAME_START_YEAR + daysToYears(10),
    10,
  );
  assert.equal(atBoundary.chargesDue, 1);
  assert.equal(atBoundary.darkMatterCost, 1);
  assert.equal(atBoundary.exhaustedAtYear, null);

  const arrivingAtBoundary = getFleetDarkMatterBillingPlan(
    paidUntil,
    paidUntil,
    paidUntil,
    10,
  );
  assert.equal(arrivingAtBoundary.chargesDue, 0);
});

test("fleet boost billing records the exact moving day where funds run out", () => {
  const paidUntil = GAME_START_YEAR + daysToYears(1);
  const billing = getFleetDarkMatterBillingPlan(
    paidUntil,
    GAME_START_YEAR + daysToYears(3.4),
    GAME_START_YEAR + daysToYears(10),
    2,
  );

  assert.equal(billing.chargesDue, 3);
  assert.equal(billing.chargedDays, 2);
  assert.equal(billing.darkMatterCost, 2);
  assert.ok(billing.exhaustedAtYear !== null);
  assert.ok(Math.abs(billing.exhaustedAtYear! - (GAME_START_YEAR + daysToYears(3))) < 1e-9);
});

test("movement plan rescaling preserves position while changing only remaining travel time", () => {
  const start = GAME_START_YEAR;
  const midpoint = start + daysToYears(5);
  const ctx = {
    state: { clock: { year: midpoint } },
  } as unknown as RuntimeContext;
  const fleet = {
    id: "fleet-dark-matter",
    ownerId: 0,
    currentStarId: 0,
    phase: "movingSystem",
    phaseStartedAtYear: start,
    phaseDurationDays: 10,
    phaseProgress: 0.5,
    systemPosition: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
    movementPlan: {
      destinationStarId: 0,
      startedAtYear: start,
      endsAtYear: start + daysToYears(10),
      totalDays: 10,
      segments: [{
        kind: "system",
        fromStarId: 0,
        toStarId: 0,
        from: { x: 0, y: SYSTEM_FLEET_Y, z: 0 },
        to: { x: 10, y: SYSTEM_FLEET_Y, z: 0 },
        startYear: start,
        endYear: start + daysToYears(10),
      }],
    },
  } as GameFleet;

  rescaleFleetMovementPlan(ctx, fleet, 1 / DARK_MATTER_FLEET_SPEED_MULTIPLIER, midpoint);
  assert.ok(Math.abs(fleet.systemPosition.x - 5) < 1e-9);
  assert.ok(Math.abs((fleet.movementPlan!.endsAtYear - midpoint) * GAME_DAYS_PER_YEAR - 5 / DARK_MATTER_FLEET_SPEED_MULTIPLIER) < 1e-8);
  assert.ok(Math.abs(fleet.movementPlan!.segments[0].from.x - 5) < 1e-9);

  rescaleFleetMovementPlan(ctx, fleet, DARK_MATTER_FLEET_SPEED_MULTIPLIER, midpoint);
  assert.ok(Math.abs(fleet.systemPosition.x - 5) < 1e-9);
  assert.ok(Math.abs((fleet.movementPlan!.endsAtYear - midpoint) * GAME_DAYS_PER_YEAR - 5) < 1e-8);
});

test("legacy fleets normalize with Dark Matter boost disabled", () => {
  const ctx = {
    state: { clock: { year: GAME_START_YEAR } },
  } as unknown as RuntimeContext;
  const fleet = normalizeFleet(ctx, {
    id: "legacy-fleet",
    ownerId: 0,
    currentStarId: 0,
  });

  assert.equal(fleet.darkMatterBoostActive, false);
  assert.equal(fleet.darkMatterBoostPaidUntilYear, null);
  assert.equal(fleet.darkMatterBoostMultiplier, DARK_MATTER_FLEET_SPEED_MULTIPLIER);
});

test("travel confirmation uses the advertised rate, includes activation and rounds partial days up", () => {
  const exact = GAME_START_YEAR + daysToYears(15) - GAME_START_YEAR;
  assert.match(fleetBoostPrompt(true, 3, exact), /3×.*\n\n.*about 5 Dark Matter/);
  assert.match(fleetBoostPrompt(true, 3, daysToYears(15.1)), /about 6 Dark Matter/);
  assert.match(fleetBoostPrompt(true, undefined, daysToYears(15)), /10×.*\n\n.*about 2 Dark Matter/);
  assert.match(fleetBoostPrompt(true, 3, daysToYears(0.1)), /about 1 Dark Matter/);
  assert.match(fleetBoostPrompt(false, 3, exact), /not refunded/);
});

function movingCorvette() {
  const game = createHeadlessGame({
    worldSeed: 149, simulationSeed: 149, initialWorld: { starCount: 48, factionCount: 4 },
    accounts: { owners: { 0: 17 }, balances: { 17: 5 } },
  });
  const view = game.observe(0);
  const ship = view.fleets.ships.find((s) => s.ownerId === 0 && s.shipKind === "corvette")!;
  const fleetId = ship.fleetId;
  const start = view.fleets.fleets.find((f) => f.id === fleetId)!.currentStarId;
  const order = getAiCandidates(view).movement.find((action) => action.type === "moveFleet" && action.fleetId === fleetId &&
    view.snapshot.hyperlanes.some(([u, v]) =>
      u === start && v === action.targetStarId || v === start && u === action.targetStarId));
  assert.ok(order);
  const captain = game.createHumanActor(17, 0);
  assert.ok(game.act(captain, order).ok);
  const checkpoint = game.exportCheckpoint();
  const fleet = checkpoint.state.fleets.find((f) => f.id === fleetId)!;
  const origin = checkpoint.state.clock.year;
  const duration = (f: GameFleet) => (f.movementPlan!.endsAtYear - origin) * GAME_DAYS_PER_YEAR;
  const ordinary = duration(fleet);
  const boost = { type: "setFleetDarkMatterBoost", fleetId, enabled: true };
  return { game, captain, checkpoint, fleet, duration, ordinary, boost };
}

test("a saved boost keeps its original compression until disabled, including pre-rate saves", () => {
  const { game, captain, checkpoint, fleet, duration, ordinary, boost } = movingCorvette();
  assert.ok(game.act(captain, boost).ok);
  const current = game.exportCheckpoint();
  const ctx = { state: checkpoint.state } as RuntimeContext;
  // Recreate a plan written by a server from before the rate field existed.
  rescaleFleetMovementPlan(ctx, fleet, 1 / LEGACY_FLEET_BOOST_MULTIPLIER);
  fleet.darkMatterBoostActive = true;
  fleet.darkMatterBoostPaidUntilYear = checkpoint.state.clock.year + daysToYears(1);
  delete fleet.darkMatterBoostMultiplier;
  for (const saved of [current, checkpoint]) {
    const restored = createHeadlessGame({ checkpoint: saved });
    const find = () => restored.diagnosticState().fleets.find((f) => f.id === fleet.id)!;
    const rate = saved === current ? DARK_MATTER_FLEET_SPEED_MULTIPLIER : LEGACY_FLEET_BOOST_MULTIPLIER;
    assert.equal(find().darkMatterBoostMultiplier, rate);
    assert.ok(Math.abs(duration(find()) - ordinary / rate) < 1e-7);
    assert.ok(restored.act(restored.createHumanActor(17, 0), { ...boost, enabled: false }).ok);
    assert.ok(Math.abs(duration(find()) - ordinary) < 1e-7);
    assert.equal(find().darkMatterBoostMultiplier, DARK_MATTER_FLEET_SPEED_MULTIPLIER);
  }
  fleet.darkMatterBoostPaidUntilYear = null;
  const missingPayment = createHeadlessGame({ checkpoint });
  missingPayment.step(100);
  const recovered = missingPayment.diagnosticState().fleets.find((f) => f.id === fleet.id)!;
  assert.equal(recovered.darkMatterBoostActive, false);
  assert.ok(Math.abs(duration(recovered) - ordinary) < 1e-7);
});

test("a lost race for the account balance ends acceleration at the prepaid boundary", () => {
  const { checkpoint, fleet, duration, ordinary, boost } = movingCorvette();
  const auth = createMemoryAuth(checkpoint.accounts);
  let now = checkpoint.nowMs;
  const core = createGameCore(checkpoint.game, auth, {
    initialState: checkpoint.state, now: () => now, realNow: () => now, simulationSeed: 149,
  });
  assert.ok(core.executeGameCommand(core.createHumanActor(17, 0), boost).ok);
  assert.equal(auth.getPlayerDarkMatter(17), 4);
  let attempts = 0;
  auth.spendPlayerDarkMatter = () => { attempts++; return null; };
  now += 3 * REAL_MS_PER_GAME_DAY;
  core.context.advanceState(now);
  const active = core.context.state.fleets.find((f) => f.id === fleet.id)!;
  assert.equal(attempts, 1);
  assert.equal(active.darkMatterBoostActive, false);
  assert.ok(Math.abs(duration(active) - (ordinary - (DARK_MATTER_FLEET_SPEED_MULTIPLIER - 1))) < 1e-7);
});
