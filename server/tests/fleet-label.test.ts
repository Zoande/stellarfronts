import assert from "node:assert/strict";
import { test } from "node:test";
import { setClientIntelligence } from "../../src/game/ClientIntelligence";
import { fleetLabel } from "../../src/scenes/system/FleetLabel";

test("fleet badges identify single classes and keep mixed groups distinct", () => {
  const vessel = { id: "one", shipKind: "constructionShip" as const, maxHull: 144 };
  const group = { id: "group", shipIds: ["one", "two"] };
  const readout = () => "270  ·  Building";
  const single = fleetLabel({ ...group, shipIds: ["one"] }, [vessel], "C", readout);
  assert.deepEqual(single, { text: "Construction Ship", portrait: "constructionShip", detail: "C  ·  270  ·  Building" });
  const pair = fleetLabel(group, [vessel, { ...vessel, id: "two" }], "C", readout);
  assert.equal(pair.text, "2 × Construction Ship");
  assert.equal(pair.portrait, "constructionShip");
  const mixed = fleetLabel(group, [vessel, { ...vessel, id: "two", shipKind: "cruiser" }], "C", readout);
  assert.equal(mixed.text, "2 ships · Mixed");
  assert.equal(mixed.portrait, undefined);
});

test("fleet badges never treat a redacted placeholder as a single operational corvette", t => {
  const clear = () => setClientIntelligence({ entities: [], lanes: [] });
  t.after(clear);
  clear();
  const contact = { id: "fleet", shipIds: ["unknown:fleet:0"] };
  const ship = { id: "test", shipKind: "corvette" as const, maxHull: 0 };
  const describe = () => fleetLabel(contact, [ship], "", () => assert.fail("power used without telemetry"));
  assert.deepEqual(describe(), { text: "Fleet contact", detail: "Unclassified" });
  const data = { status: "current" as const, observedAtYear: 2102, sourceIds: [] };
  const fleet = { id: "fleet", kind: "fleet" as const, fields: { shipCount: { ...data, value: 1 } } };
  setClientIntelligence({ entities: [fleet], lanes: [] });
  assert.equal(describe().text, "1 ship");
  assert.equal(describe().portrait, undefined);
  const known = { id: ship.id, kind: "ship" as const, fields: { shipKind: { ...data, value: "corvette" } } };
  setClientIntelligence({ entities: [fleet, known], lanes: [] });
  assert.deepEqual(describe(), { text: "Corvette", portrait: "corvette", detail: "No telemetry" });
  const existence = { ...data, status: "stale" as const, value: true };
  setClientIntelligence({ entities: [{ ...fleet, fields: { ...fleet.fields, existence } }, known], lanes: [] });
  assert.deepEqual(describe(), { text: "Fleet contact", detail: "Last seen" });
});
