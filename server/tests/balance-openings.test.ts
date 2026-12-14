import assert from "node:assert/strict";
import test from "node:test";
import { spaceHomeSystems } from "../../src/data/Factions";
import { buildHyperlaneAdjacency, buildHyperlanePairs } from "../../src/data/Hyperlanes";
import { computeJumpDistances } from "../game/pure-helpers";
import { createHeadlessGame } from "../game/headless-game";
import { openingSeats, openingStats } from "../balance/openings";

test("the opening audit is repeatable and records geography and starting support for every seat", () => {
  const rows = openingSeats(31, 32, 4);
  assert.deepEqual(rows, openingSeats(31, 32, 4));
  const stats = openingStats(rows);
  assert.equal(stats.seats, 4);
  assert.equal(stats.maps, 1);
  assert.equal(new Set(rows.map((r) => r.home)).size, 4);
  assert.ok(rows.every((r) => r.capacity > 0 && r.population > 0 && r.net.research > 0));
  assert.equal(stats.flows.goods.deficits, rows.filter((r) => r.net.goods < 0).length);
  assert.ok(rows.every((r) => r.nearbySites === 0 || r.bestNearby >= 50));
});

test("loading legacy homes restores the original native species even after a capture", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 100, initialWorld: { starCount: 48, factionCount: 4 } }).exportCheckpoint();
  const native = checkpoint.state.factions[0].foundingSpeciesId!;
  const home = checkpoint.state.planetStates.find((p) => p.ownerId === 0 && p.isHabited)!;
  assert.equal(home.homeSpeciesId, native);
  delete home.homeSpeciesId;
  home.ownerId = 1;
  const game = createHeadlessGame({ checkpoint });
  const result = game.diagnosticState().planetStates.find((p) => p.id === home.id)!;
  assert.equal(result.homeSpeciesId, native);
  assert.equal(result.ownerId, 1);
  assert.equal(result.speciesPopulations[0].speciesId, native);
});

test("the stranded capital on galaxy 123 and all other star systems are mutually reachable", () => {
  const rows = openingSeats(123, 80, 6);
  assert.ok(rows.every((r) => r.reachableStars === r.actualStars));
  assert.equal(openingStats(rows).disconnected, 0);
});

test("isolated star clusters are joined deterministically without duplicates or exceeding three lanes", () => {
  const stars = createHeadlessGame({ worldSeed: 100, initialWorld: { starCount: 24, factionCount: 2 } })
    .diagnosticState().stars.map((star, i) => ({ ...star, x: (Math.floor(i / 4) - 3) * 500 + i % 2, z: (i % 4) >> 1 }));
  const shape = { spiralArms: 1, armSpread: 0, spiralTightness: 0, innerRadiusFraction: 0, outerRadiusFraction: 1 };
  for (let seed = 0; seed < 24; seed++) {
    const lanes = buildHyperlanePairs(stars, 1000, 1000, shape, seed);
    assert.deepEqual(lanes, buildHyperlanePairs(stars, 1000, 1000, shape, seed));
    assert.ok(lanes.every(([a, b]) => a < b));
    assert.equal(new Set(lanes.map(String)).size, lanes.length);
    const graph = buildHyperlaneAdjacency(lanes, stars.length);
    assert.ok(graph.every((neighbors) => neighbors.length >= 2 && neighbors.length <= 3));
    assert.equal(computeJumpDistances(graph, 0, stars.length).size, stars.length);
  }
});

test("starting regions are preserved when safe and dense maps still place every seat exactly once", () => {
  const game = createHeadlessGame({ worldSeed: 100, initialWorld: { starCount: 48, factionCount: 4 } });
  const { stars } = game.diagnosticState();
  const line = stars.map((_, id) => [id - 1, id + 1].filter((n) => n >= 0 && n < stars.length));
  const open = stars.filter((star) => star.system.planets.some((p) => !p.isHabited && (p.objectDetails.habitability ?? 0) >= 60));
  const ends = [open[0].id, open.at(-1)!.id];
  assert.ok(ends[1] - ends[0] >= 3);
  assert.deepEqual(spaceHomeSystems(stars, ends, line, 9), ends);
  const close = spaceHomeSystems(stars, [1, 2, 3], line, 9);
  assert.ok(close.every((a) => close.every((b) => a === b || Math.abs(a - b) >= 3)));
  const dense = spaceHomeSystems(stars, stars.map((s) => s.id), line, 9);
  assert.equal(new Set(dense).size, stars.length);
  assert.ok(dense.every((id) => id >= 0 && id < stars.length));
});

test("restoration keeps a saved home system even if a new game would choose a different site", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 137, initialWorld: { starCount: 48, factionCount: 4 } }).exportCheckpoint();
  const expected = checkpoint.state.factions.map((f) => f.homeStarId);
  [expected[0], expected[1]] = [expected[1], expected[0]];
  checkpoint.state.factions.forEach((f, index) => { f.homeStarId = expected[index]; });
  assert.deepEqual(createHeadlessGame({ checkpoint }).diagnosticState().factions.map((f) => f.homeStarId), expected);
});
