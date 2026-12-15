import test from "node:test";
import assert from "node:assert/strict";
import { assembleNavy, assaultOrders } from "../game/active-fleets";
import { createActiveEpisode, decideActive } from "../game/active";
import { decideCaretaker } from "../game/caretaker";
import { createHeadlessGame } from "../game/headless-game";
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
