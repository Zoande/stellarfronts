import test from "node:test";
import assert from "node:assert/strict";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance } from "../game/active";
import { councilOrder } from "../game/active-council";

function opening() {
  const game = createHeadlessGame({ worldSeed: 39, simulationSeed: 66, initialWorld: { starCount: 12, factionCount: 2 } });
  const actor = game.controllerAccess(0);
  const view = structuredClone(actor.observe());
  const episode = createActiveEpisode(view, null, 0, 0);
  return { game, view, actor, episode };
}

test("unclaimed seats wait for research, respect the normal policy gate and leave returning players alone", () => {
  const { actor, view, episode } = opening();
  const science = view.snapshot.technologies.find(t => t.factionId === 0)!;
  const choose = () => councilOrder(view, episode, new Set());
  assert.notEqual(choose()?.type, "setGovernmentLaw");
  science.completedTechIds.push("applied_research_methods");
  const directive = choose();
  assert.deepEqual(directive, { type: "setGovernmentLaw", lawId: "researchCharter", optionId: "directedInnovation" });
  assert.equal(actor.executeGameCommand(directive).ok, false, "editing the view cannot grant the real technology");
  episode.strategy = "diplomacy";
  const open = choose();
  assert.deepEqual(open, { type: "setGovernmentLaw", lawId: "researchCharter", optionId: "openScience" });
  assert.equal(actor.executeGameCommand(open).ok, true);
  assert.equal(actor.observe().snapshot.governments[0].selectedLawOptionIds.researchCharter, "openScience");
  assert.equal(councilOrder(view, createActiveEpisode(view, 8, 0, 0), new Set()), undefined);
});

test("cabinet appointments spend a real order and cannot displace an official or hire from another country", () => {
  const { game, view, actor, episode } = opening();
  const prospect = view.snapshot.leaders.find(l => l.class === "civilian" && l.status === "pool")!;
  const foreign = structuredClone(game.observe(1).snapshot.leaders.find(l => l.class === "civilian")!);
  prospect.traits = foreign.traits = ["brilliantTheorist"];
  view.snapshot.leaders = [foreign, prospect];
  const choose = () => councilOrder(view, episode, new Set());
  const assignment = { kind: "government" as const, targetId: "headOfResearch" };
  const hire = choose();
  assert.deepEqual(hire, { type: "assignLeader", assignment, leaderId: prospect.id });
  assert.equal(actor.executeGameCommand(hire).ok, true);
  const official = actor.observe().snapshot.leaders.find(l => l.id === prospect.id)!;
  assert.equal(official.status, "recruited");
  assert.deepEqual(official.assignment, assignment);
  recordActiveAcceptance(episode, hire!, view.snapshot.clock.year);
  assert.equal(choose(), undefined);
  view.snapshot.clock.year += 1;
  view.snapshot.leaders.unshift({ ...prospect, status: "recruited", id: "incumbent", assignment });
  assert.equal(choose(), undefined);
  view.snapshot.leaders.shift();
  assert.deepEqual(choose(), hire);
});

test("governors need a benefit and commanders wait until a combat fleet has assembled", () => {
  const { view, episode } = opening();
  const civil = view.snapshot.leaders.find(l => l.class === "civilian")!;
  const military = view.snapshot.leaders.find(l => l.class === "military")!;
  view.snapshot.leaders = [civil];
  civil.traits = ["embezzler"];
  const choose = (busy: string[] = []) => councilOrder(view, episode, new Set(busy));
  assert.equal(choose(), undefined);
  civil.traits = ["masterEconomist"];
  const governor = choose();
  assert.ok(governor?.type === "assignLeader" && governor.assignment?.kind === "planet");
  assert.ok(view.planets.planets.some(p => p.planetState.id === governor.assignment?.targetId && p.planetState.ownerId === 0));
  military.traits = ["inspiring"];
  view.snapshot.leaders = [military];
  const ship = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  const fleet = view.fleets.fleets.find(f => f.id === ship.fleetId)!;
  view.fleets.fleets = [fleet];
  fleet.shipIds = [ship.id];
  assert.equal(choose(), undefined);
  ship.shipKind = "battleship";
  assert.equal(choose([fleet.id]), undefined);
  assert.deepEqual(choose(), { type: "assignLeader", leaderId: military.id, assignment: { kind: "fleet", targetId: fleet.id } });
});
