import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import type { AiCandidates } from "../game/ai-candidates";
import { createActiveEpisode, recordActiveRejection } from "../game/active";
import { filterRefusedRoutes } from "../game/active-routes";
import { reviewFrontiers } from "../game/active-scouting";

const game = createHeadlessGame({ worldSeed: 22, simulationSeed: 73, initialWorld: { starCount: 12, factionCount: 2 } });
function divided() {
  const view = structuredClone(game.observe(0));
  const episode = createActiveEpisode(view, null, 0, 0);
  const { snapshot, fleets, planets, diplomacy } = view;
  const ship = fleets.fleets.find(f => f.ownerId === 0)!;
  fleets.fleets = [1, 2, 4, 5].map(currentStarId => ({ ...ship, id: "fleet-" + currentStarId, currentStarId }));
  snapshot.knownStarIds = [1, 2, 3, 4, 5];
  snapshot.hyperlanes = [[1, 2], [2, 3], [3, 4], [4, 5]];
  snapshot.starOwnership = snapshot.knownStarIds.map(id => [id, 0]);
  snapshot.intelligence.entities = snapshot.knownStarIds.map(id => ({ id: String(id), kind: "system",
    fields: { ownerId: { status: id === 3 ? "stale" : "current", value: 0, observedAtYear: snapshot.clock.year, sourceIds: [] } } }));
  const contact = { ...diplomacy.countries[0], isSelf: false, faction: { ...diplomacy.countries[0].faction, id: 1 },
    atWar: false, theirBorderPolicy: "closed" as const };
  diplomacy.countries = [contact];
  const planet = planets.planets[0];
  planets.planets = [{ ...planet, starId: 5 }];
  const colony = { type: "colonizePlanet" as const, fleetId: "fleet-1", planetId: planet.planetState.id };
  const attack = { type: "attackSystem" as const, fleetId: "fleet-1", targetStarId: 5 };
  function candidates(saved = episode) {
    const choices: AiCandidates = {
      movement: [
        { type: "moveFleet", fleetId: "fleet-2", targetStarId: 4 },
        { type: "moveFleet", fleetId: "fleet-5", targetStarId: 1 },
        { type: "moveFleet", fleetId: "fleet-1", targetStarId: 2 },
      ],
      expansion: [{ type: "buildStarbase", fleetId: "fleet-1", targetStarId: 4 }],
      colonization: [colony, { ...colony, fleetId: "fleet-4" }],
      economy: [], research: [], repairs: [], ships: [], infrastructure: [],
    };
    filterRefusedRoutes(view, saved, choices);
    return choices;
  }
  const rejected = (action: typeof colony | typeof attack = colony, message = "No discovered safe route to planet.") =>
    recordActiveRejection(episode, action, snapshot.clock.year, message, view);
  return { view, snapshot, episode, rejected, candidates, colony, attack };
}

test("a stranded colonizer leaves other jobs and an arrival-side ship available across saves", () => {
  const { view, episode, rejected, candidates, colony, attack } = divided();
  const before = structuredClone(view);
  rejected();
  rejected(attack);
  assert.deepEqual(episode.routeRefusals, [{ from: 1, to: 5, attempts: 1, year: view.snapshot.clock.year }]);
  const filtered = candidates(JSON.parse(JSON.stringify(episode)));
  assert.deepEqual(filtered.colonization, [{ ...colony, fleetId: "fleet-4" }]);
  assert.deepEqual(filtered.movement, [{ type: "moveFleet", fleetId: "fleet-1", targetStarId: 2 }]);
  assert.deepEqual(filtered.expansion, []);
  assert.deepEqual(view, before);
});

test("a newly verified corridor reopens immediately with sensors, access or war", () => {
  for (const reason of ["sensors", "open", "war"]) {
    const { view, snapshot, episode, rejected, candidates, attack } = divided();
    rejected(attack, "No discovered safe route to target.");
    const bridge = snapshot.intelligence.entities[2].fields.ownerId!;
    assert.ok(bridge.status !== "unknown");
    const current = { ...bridge, status: "current" as const, value: 1 };
    snapshot.intelligence.entities[2].fields.ownerId = current;
    assert.equal(candidates().movement.length, 1);
    if (reason === "open") view.diplomacy.countries[0].theirBorderPolicy = "open";
    if (reason === "war") view.diplomacy.countries[0].atWar = true;
    if (reason === "sensors") current.value = -1;
    assert.equal(candidates().movement.length, 3);
    assert.deepEqual(episode.routeRefusals, []);
  }
});

test("failed journeys back off by visit, expire, and never spread through stale links", () => {
  const { snapshot, episode, rejected, candidates, colony } = divided();
  rejected(colony, "Not enough resources.");
  assert.equal(episode.routeRefusals, undefined);
  for (const years of [2.5, 10, 30, 30]) {
    rejected();
    snapshot.clock.year += years - 0.1;
    assert.equal(candidates().colonization.length, 1);
    snapshot.clock.year += 0.1;
    assert.equal(candidates().colonization.length, 2);
  }
  rejected();
  snapshot.intelligence.entities[1].fields.ownerId!.status = "stale";
  assert.equal(candidates().movement.length, 2, "a different departure point merits its own attempt");
  snapshot.clock.year += 101;
  candidates();
  assert.deepEqual(episode.routeRefusals, []);
});

test("losing a route into an unexplored system never counts as finding a new way in", () => {
  const { episode, view, snapshot } = divided();
  const order = { type: "moveFleet" as const, fleetId: "fleet-1", targetStarId: 77 };
  snapshot.hyperlanes.push([1, 77], [4, 77]);
  recordActiveRejection(episode, order, snapshot.clock.year, "No discovered safe route to target.", view);
  snapshot.hyperlanes.pop();
  reviewFrontiers(view, episode);
  assert.ok(episode.scoutRetryYearByStar![77] > snapshot.clock.year);
  snapshot.hyperlanes.push([4, 77]);
  reviewFrontiers(view, episode);
  assert.equal(episode.scoutRetryYearByStar![77], undefined);
});
