import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { getAiCandidates } from "../game/ai-candidates";
import { decideActive, createActiveEpisode } from "../game/active";
import { decideCaretaker, createCaretakerEpisode } from "../game/caretaker";

function fixture() {
  const game = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 48, factionCount: 4 } });
  const view = structuredClone(game.observe(0));
  const template = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  const scoutShip = { ...template, id: "survey-ship", fleetId: "survey", shipKind: "scienceShip" as const };
  const builderId = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "constructionShip")!.fleetId;
  const builder = view.fleets.fleets.find(f => f.id === builderId)!;
  const scout = { ...builder, id: scoutShip.fleetId, shipIds: [scoutShip.id] };
  view.fleets.ships.push(scoutShip);
  view.fleets.fleets.push(scout);
  scoutShip.subsystemState = { disabledWeaponKeys: [], engineDisabled: true, emergencyMobility: false };
  const home = scout.currentStarId;
  const destination = view.snapshot.knownStarIds!.find(id => id !== home)!;
  assert.ok(Number.isInteger(destination));
  view.snapshot.hyperlanes = [[home, destination]];
  view.snapshot.starOwnership = [[home, 0], [destination, 0]];
  return { view, scout, scoutShip, builder, destination };
}

test("the scout waits for help with a disabled engine, then resumes travel on emergency power", () => {
  const { view, scout, scoutShip, builder, destination } = fixture();
  const before = getAiCandidates(view);
  assert.ok(!before.movement.some(a => a.type === "moveFleet" && a.fleetId === scout.id));
  const episode = createActiveEpisode(view, null, 0, 0);
  const decisions = decideActive(view, episode, true).map(d => d.action);
  assert.ok(!decisions.some(a => a.type === "moveFleet" && a.fleetId === scout.id));
  assert.ok(decisions.some(a => a.type === "repairFleet" && a.targetFleetId === scout.id && a.constructionFleetId === builder.id));
  scoutShip.subsystemState!.emergencyMobility = true;
  const after = getAiCandidates(view);
  assert.ok(after.movement.some(a => a.type === "moveFleet" && a.fleetId === scout.id && a.targetStarId === destination));
});

test("a reachable rescue takes priority over local wear and stops once help is on site", () => {
  const { view, scout, builder, destination } = fixture();
  const other = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  other.armor = Math.max(0, other.maxArmor - 5);
  scout.currentStarId = destination;
  const episode = createCaretakerEpisode(view, 1, 0, 0);
  const decisions = () => decideCaretaker(view, episode).map(d => d.action);
  assert.ok(decisions().some(a => a.type === "moveFleet" && a.fleetId === builder.id && a.targetStarId === destination));
  builder.currentStarId = destination;
  assert.ok(decisions().some(a => a.type === "repairFleet" && a.targetFleetId === scout.id));
  builder.repairOrder = { targetFleetId: scout.id, stage: "emergencyMobility", startedAtYear: view.snapshot.clock.year, progressHours: 40 };
  assert.ok(!decisions().some(a => a.type === "repairFleet" || a.type === "moveFleet" && a.fleetId === builder.id));
});
