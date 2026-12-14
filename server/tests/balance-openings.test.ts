import assert from "node:assert/strict";
import test from "node:test";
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
