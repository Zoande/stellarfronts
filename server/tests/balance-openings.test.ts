import assert from "node:assert/strict";
import test from "node:test";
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
