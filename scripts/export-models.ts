import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SHIP_HULL_DEFINITIONS, SHIP_MODULE_DEFINITIONS } from "../src/data/ShipDesigns";
import {
  SHIP_MODEL_DEFINITIONS, STARBASE_BUILDING_KINDS, STARBASE_LEVEL_ORDER,
  STARBASE_MODEL_DEFINITIONS, STARBASE_SHIP_KINDS,
} from "../src/data/Starbase";
import { Pose } from "../src/engine/math";
import type { Equipment } from "../src/engine/models/Equipment";
import { SystemAssetRegistry } from "../src/engine/SystemAssetRegistry";
import { Glb } from "./glb";

const registry = new SystemAssetRegistry();
const check = process.argv.includes("--check");
let total = 0;
const stale: string[] = [];

function save(filename: string, document: Glb): void {
  const path = join("public", filename);
  const bytes = document.finish();
  total += bytes.length;
  if (check) {
    if (!bytes.equals(readFileSync(path))) stale.push(path);
  } else {
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, bytes);
  }
  console.log((bytes.length / 1024).toFixed(1).padStart(7), "KiB", path);
}

function attach(glb: Glb, parent: number, fitting: Equipment, id: string): void {
  const model = glb.node(id, parent, undefined, fitting.model, {role: "fitting", moduleId: id});
  if (fitting.emitter) {
    glb.node("emitter", model, Pose.at(fitting.emitter), undefined, {role: "emitter"});
  }
}

for (const kind of STARBASE_SHIP_KINDS) {
  const {modelPath, modelFile} = SHIP_MODEL_DEFINITIONS[kind];
  const info = SHIP_HULL_DEFINITIONS[kind];
  const ship = registry.ship(kind, 2);
  const glb = new Glb(info.label);
  const root = glb.node(info.label, undefined, undefined, undefined, {shipKind: kind});
  glb.assembly(root, ship.hull);
  if (ship.sockets) glb.node("Decks", root, undefined, ship.sockets);
  for (const {point, component} of ship.parts) {
    const {name, mount, kind, section, index, size, moduleId} = point;
    const socket = glb.node(name, root, mount, undefined, {role: "socket", kind, section, index, size});
    if (component && moduleId) attach(glb, socket, component, moduleId);
  }
  save(modelPath + modelFile, glb);
}

for (const level of STARBASE_LEVEL_ORDER) {
  const {modelPath, modelFile} = STARBASE_MODEL_DEFINITIONS[level];
  const station = registry.station(level, 2);
  const glb = new Glb(level);
  const root = glb.node(level, undefined, undefined, undefined, {level});
  glb.assembly(root, station);
  for (const [i, mount] of station.berths.entries()) {
    glb.node("berth." + (i + 1), root, mount, undefined, {role: "berth", index: i});
    glb.node("hangar." + (i + 1), root, station.hangars[i], undefined, {role: "hangar", index: i});
  }
  for (const [i, mount] of station.projectors.entries()) {
    const socket = glb.node("projector." + (i + 1), root, mount, undefined, {role: "projector", index: i});
    const id = "weapon_laser_cannon_medium";
    attach(glb, socket, registry.equipment(id, 2), id);
  }
  save(modelPath + modelFile, glb);
}

// The library nodes separate the gallery arrangement from the fitting origin.
// Parent the individual model to a corresponding socket with identity TRS.
const fittings = new Glb("Fittings");
for (const [i, part] of Object.values(SHIP_MODULE_DEFINITIONS).entries()) {
  const point = new Pose().move((i % 7 - 3) * 2.4, 0, (3 - Math.floor(i / 7)) * 2.4);
  const parent = fittings.node(part.label, undefined, point, undefined, {
    moduleId: part.id, kind: part.slotType, size: part.weaponSize,
  });
  attach(fittings, parent, registry.equipment(part.id, 2), part.id);
}
save("/ships/fittings.glb", fittings);

const facilities = new Glb("Facilities");
for (const [i, kind] of STARBASE_BUILDING_KINDS.entries()) {
  const point = new Pose().move((i % 3 - 1) * 4.2, 0, (1 - Math.floor(i / 3)) * 4.2);
  const parent = facilities.node(kind, undefined, point, undefined, {buildingKind: kind});
  const group = facilities.node(kind + ".model", parent);
  facilities.assembly(group, registry.facility(kind, 2));
}
save("/starbases/facilities.glb", facilities);
registry.dispose();

if (stale.length) {
  console.error("Regenerate models with npm run models:export", stale);
  process.exitCode = 1;
}
console.log((total / 1024 ** 2).toFixed(2), "MiB total");
