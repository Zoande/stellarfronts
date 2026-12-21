import test from "node:test";
import assert from "node:assert/strict";
import { assembleNavy, assaultOrders } from "../game/active-fleets";
import { createActiveEpisode, decideActive } from "../game/active";
import { decideCaretaker } from "../game/caretaker";
import { createHeadlessGame } from "../game/headless-game";
import { combatStrength, assaultRequirement, localWarOpportunities } from "../game/active-strategy";
import type { GameAction } from "../game/actions";
import type { ServerFleet } from "../../src/game/GameProtocol";

const initial = createHeadlessGame({ worldSeed: 11, simulationSeed: 33, initialWorld: { starCount: 12, factionCount: 2 } }).observe(0);
function formations() {
  const view = structuredClone(initial);
  const template = view.fleets.fleets.find(f => f.ownerId === 0)!;
  const ship = view.fleets.ships.find(s => s.ownerId === 0 && s.shipKind === "corvette")!;
  function group(id: string, count: number, star = 0, capacity = 20) {
    const ships = Array.from({ length: count }, (_, i) => ({ ...ship, id: id + "-" + i, fleetId: id }));
    view.fleets.ships.push(...ships);
    const fleet: ServerFleet = { ...template, id, shipIds: ships.map(s => s.id), currentStarId: star,
      commandUsed: 0, commandCapacity: capacity };
    return fleet;
  }
  return { view, group };
}

test("navies leave space for command, respect separate systems, and use actual deliveries", () => {
  const { view, group } = formations();
  const ships = [group("large", 19), group("other", 17), group("far", 12, 1),
    group("wing", 3), group("extra", 1), group("last", 1)];
  assert.deepEqual(assembleNavy(view, ships), [
    { type: "mergeFleets", targetFleetId: "large", sourceFleetIds: ["extra"] },
    { type: "mergeFleets", targetFleetId: "other", sourceFleetIds: ["wing"] },
  ]);
  const led = group("command", 20, 0, 24);
  const large = group("big", 1);
  view.fleets.ships.find(s => s.id === large.shipIds[0])!.shipKind = "battleship";
  assert.deepEqual(assembleNavy(view, [group("over", 25), led, large, group("light", 4)]), [
    { type: "mergeFleets", targetFleetId: "command", sourceFleetIds: ["light"] },
  ]);
});

test("an attack uses enough co-located groups, waits for command room and requires individual routes", () => {
  const { group } = formations();
  const ready = [group("first", 16), group("second", 14), group("reserve", 12)];
  const movement: GameAction[] = ready.map(f => ({ type: "moveFleet", fleetId: f.id, targetStarId: 3 }));
  const plan = (slots: number, routes = movement) => assaultOrders(ready, f => f.shipIds.length, routes, [{ starId: 3, requiredPower: 30 }], slots);
  assert.deepEqual(plan(3), [
    { type: "attackSystem", fleetId: "first", targetStarId: 3 },
    { type: "attackSystem", fleetId: "second", targetStarId: 3 },
  ]);
  assert.deepEqual(plan(1), []);
  assert.deepEqual(plan(3, movement.slice(1)), []);
  ready[1].currentStarId = 2;
  assert.deepEqual(plan(3), []);
});

test("an inherited delivery does not bypass active assembly or override caretaker handoff", () => {
  const { view, group } = formations();
  const home = view.snapshot.starOwnership.find(([, owner]) => owner === 0)![0];
  const full = group("full", 20, home), delivery = group("delivery", 1, home);
  view.fleets.fleets = [full];
  const episode = createActiveEpisode(view, null, 0, 0);
  view.fleets.fleets.push(delivery);
  episode.reinforcements[delivery.shipIds[0]] = { fleetId: full.id, shipKind: "corvette", designId: "design-0-corvette-default" };
  const oldOrders = decideCaretaker(view, structuredClone(episode));
  assert.ok(oldOrders.some(d => d.action.type === "mergeFleets" && d.action.targetFleetId === full.id));
  const orders = decideActive(view, structuredClone(episode));
  assert.ok(!orders.some(d => d.action.type === "mergeFleets"));
  full.shipIds.pop();
  assert.ok(decideActive(view, structuredClone(episode)).some(d => d.action.type === "mergeFleets"
    && d.action.targetFleetId === full.id && d.action.sourceFleetIds.includes(delivery.id)));
});

test("a newer station identification supersedes stale damage and an unknown defense still blocks a declaration", () => {
  const { view } = formations();
  const home = view.snapshot.starOwnership.find(([, owner]) => owner === 0)![0];
  const star = home + 100;
  const station = { ...view.fleets.starbases.find(b => b.ownerId === 0)!, id: "target", level: "outpost" as const,
    ownerId: 1, starId: star, hull: 600, armor: 300, shield: 0 };
  view.fleets.starbases.push(station);
  view.snapshot.hyperlanes = [[home, star]];
  view.snapshot.starOwnership = [[home, 0], [star, 1]];
  const intel = { kind: "starbase" as const, id: station.id, fields: { hull: {
    status: "stale" as "current" | "stale", observedAtYear: view.snapshot.clock.year, sourceIds: ["test"], value: station.hull,
  } } };
  view.snapshot.intelligence.entities.push(intel);
  const target = () => localWarOpportunities(view)[0];
  assert.equal(target().defense, 2800);
  assert.equal(target().requiredPower, assaultRequirement(2800, true));
  intel.fields.hull.status = "current";
  assert.equal(target().requiredPower, assaultRequirement(900, false));
  station.maxHull = 0;
  assert.equal(target().reason, "unknown-defenses");
});

test("the fleet estimate permits viable late assaults and excludes transports and marginal attacks", () => {
  assert.equal(combatStrength("armyShip", 5000), 0);
  const need = assaultRequirement(24100, false);
  assert.ok(4 * combatStrength("battleship", 4468) < need);
  assert.ok(5 * combatStrength("battleship", 4468) > need);
  assert.ok(5 * combatStrength("battleship", 4468) < assaultRequirement(24100, true));
});
