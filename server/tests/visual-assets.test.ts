import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDefaultShipDesign, SHIP_MODULE_DEFINITIONS } from "../../src/data/ShipDesigns";
import {
  SHIP_MODEL_DEFINITIONS, STARBASE_BUILDING_KINDS, STARBASE_LEVEL_DEFINITIONS,
  STARBASE_LEVEL_ORDER, STARBASE_MODEL_DEFINITIONS, STARBASE_SHIP_KINDS,
} from "../../src/data/Starbase";
import { Vec3, type Pose } from "../../src/engine/math";
import { shipHardpoints } from "../../src/engine/models/Loadout";

interface AssetNode {
  name: string;
  rotation?: [number, number, number, number];
  translation?: [number, number, number];
  scale?: [number, number, number];
  mesh?: number;
  children?: number[];
  extras?: {
    role?: string; section?: number; index?: number; size?: string;
    moduleId?: string; buildingKind?: string;
  };
}

function asset(path: string) {
  const bytes = readFileSync(new URL("../../public" + path, import.meta.url));
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString("utf8", 20, end));
  assert.equal(end + 8 + doc.buffers[0].byteLength, bytes.length);
  assert.ok(doc.meshes.length > 0 && doc.materials.length > 1);
  const nodes: AssetNode[] = doc.nodes;
  const roles = (role: string) => nodes.filter(n => n.extras?.role === role);
  return {nodes, roles, animation: doc.animations?.[0]};
}

function assertTransform(item: AssetNode, pose: Pose): void {
  const [x, y, z, w] = item.rotation ?? [0, 0, 0, 1];
  const axis = new Vec3(x, y, z);
  const [tx, ty, tz] = item.translation ?? [0, 0, 0];
  const [sx, sy, sz] = item.scale ?? [1, 1, 1];
  const input = new Vec3(.22, .39, .723);
  const p = new Vec3(input.x * sx, input.y * sy, -input.z * sz);
  const rotated = p.add(axis.cross(p).scale(2 * w)).add(axis.cross(axis.cross(p)).scale(2));
  const result = rotated.add(new Vec3(tx, ty, tz));
  result.z *= -1;
  assert.ok(Vec3.distance(pose.apply(input), result) < 1e-6, item.name);
}

test("editable ships preserve socket names, axes, default loadout and attachment hierarchy", () => {
  for (const kind of STARBASE_SHIP_KINDS) {
    const {modelPath, modelFile} = SHIP_MODEL_DEFINITIONS[kind];
    const {nodes, roles} = asset(modelPath + modelFile);
    const points = shipHardpoints(createDefaultShipDesign(0, kind));
    assert.deepEqual(roles("socket").map(n => n.name), points.map(p => p.name));
    for (const [i, socket] of roles("socket").entries()) {
      const expected = points[i];
      assertTransform(socket, expected.mount);
      assert.equal(socket.extras?.section, expected.section);
      assert.equal(socket.extras?.index, expected.index);
      assert.equal(socket.extras?.size, expected.size);
      const child = nodes[socket.children![0]];
      assert.equal(child.extras?.moduleId, expected.moduleId);
      assert.ok(child.mesh !== undefined);
      if (expected.kind === "weapon") assert.equal(nodes[child.children![0]].extras?.role, "emitter");
    }
    if (kind !== "defensePlatform") assert.ok(roles("exhaust").length);
  }
});

test("station exports preserve every berth, dock and pivot at each upgrade", () => {
  for (const level of STARBASE_LEVEL_ORDER) {
    const {modelPath, modelFile} = STARBASE_MODEL_DEFINITIONS[level];
    const def = STARBASE_LEVEL_DEFINITIONS[level];
    const {roles, animation} = asset(modelPath + modelFile);
    assert.equal(roles("berth").length, def.buildingSlots);
    assert.equal(roles("hangar").length, def.buildingSlots);
    assert.equal(roles("projector").length, def.combat.weaponMounts.length);
    assert.ok(animation.channels.some((ch: {target: {path: string}}) => ch.target.path === "rotation"));
  }
});

test("editable libraries cover every equipment and building definition", () => {
  const {roles} = asset("/ships/fittings.glb");
  assert.deepEqual(roles("fitting").map(n => n.extras?.moduleId), Object.keys(SHIP_MODULE_DEFINITIONS));
  const {nodes} = asset("/starbases/facilities.glb");
  assert.deepEqual(nodes.map(n => n.extras?.buildingKind).filter(Boolean), STARBASE_BUILDING_KINDS);
});
