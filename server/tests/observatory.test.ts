import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NEBULA_KINDS } from "../../src/data/Nebula";
import { getShipDesignLayout, getShipModulesForComponentSlot } from "../../src/data/ShipDesigns";
import { STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS } from "../../src/data/Starbase";
import { PlanetType, StarType } from "../../src/data/StarMap";
import { Frame } from "../../src/engine/Frame";
import { catalogue, catalogueDesign, paints, type Section } from "../../src/observatory/catalogue";
import { Exhibit } from "../../src/observatory/Exhibit";
import { LANDMARKS, surveyGalaxy } from "../../src/observatory/Survey";

test("the Observatory covers every game asset once and ships a matching strip of thumbnails", () => {
  const sources = {
    ships: STARBASE_SHIP_KINDS, stations: STARBASE_LEVEL_ORDER, planets: Object.values(PlanetType),
    stars: Object.values(StarType), nebulae: NEBULA_KINDS,
  };
  for (const section of Object.keys(sources) as Section[]) {
    const kinds = catalogue[section].map(e => e.kind);
    assert.deepEqual(kinds.slice().sort(), [...sources[section]].sort());
    const strip = readFileSync(new URL("../../public/observatory/" + section + ".webp", import.meta.url));
    const header = strip.toString("ascii", 8, 16);
    assert.match(header, /^WEBPVP8[X ]$/);
    const extended = header.endsWith("X");
    const width = extended ? strip.readUIntLE(24, 3) + 1 : strip.readUInt16LE(26) & 0x3fff;
    const height = extended ? strip.readUIntLE(27, 3) + 1 : strip.readUInt16LE(28) & 0x3fff;
    assert.equal(width, 216 * kinds.length);
    assert.equal(height, 122);
  }
});

test("refits use actual designer slots, and empty sockets preserve the default section layout", () => {
  for (const kind of STARBASE_SHIP_KINDS) {
    const original = catalogueDesign(kind, 0);
    const refit = catalogueDesign(kind, 1);
    const empty = catalogueDesign(kind, 2);
    assert.notDeepEqual(original, refit, kind);
    assert.deepEqual(getShipDesignLayout(empty), getShipDesignLayout(original));
    const layout = getShipDesignLayout(refit);
    for (const role of ["weapon", "defense", "utility"] as const) {
      const field = `${role}ModuleIds` as const;
      const slots = layout[`${role}Slots`];
      assert.equal(refit[field].length, slots.length);
      assert.ok(empty[field].every(id => id === ""));
      slots.forEach((slot, i) => {
        assert.ok(getShipModulesForComponentSlot(kind, slot).some(m => m.id === refit[field][i]), kind);
      });
    }
  }
});

test("switching between subjects, variants and canvas shapes keeps the model in view", () => {
  const exhibit = new Exhibit();
  const f = new Frame();
  for (const entries of Object.values(catalogue)) {
    for (const item of entries) {
      for (const option of item.options.keys()) {
        exhibit.show(item, option, option % paints.length);
        for (const [width, height] of [[1366, 768], [375, 812]]) {
          f.begin(.033, 3.5);
          f.camera.update(width, height);
          exhibit.reset();
          exhibit.draw(f);
          const origin = f.camera.project({x: 0, y: 0, z: 0});
          assert.ok(origin && origin.x > 0 && origin.y > 0 && origin.x < width && origin.y < height);
          if (item.section === "ships" || item.section === "stations") assert.ok(f.instances.length);
          else if (item.section === "nebulae") assert.equal(f.clouds[0].region.kind, item.kind);
          else assert.equal(f.bodies[0].type, item.kind);
          assert.ok(Number.isFinite(f.camera.radius) && f.camera.radius > 0);
        }
      }
    }
  }
  exhibit.dispose();
});

test("free flight uses a deterministic connected map with every nebula and the featured destinations",()=>{
  const first=surveyGalaxy();
  assert.deepEqual(first.stars,surveyGalaxy().stars);
  assert.deepEqual(first.nebulae.map(c=>c.kind).sort(),[...NEBULA_KINDS].sort());
  assert.deepEqual(LANDMARKS.map(id=>first.stars[id].type),[
    StarType.G,StarType.BlackHole,StarType.Pulsar,StarType.MRedGiant,
  ]);
  assert.ok(first.stars[LANDMARKS[0]].system.planets.some(p=>p.isHabited));
  const graph=first.stars.map(()=>new Set<number>());
  for(const [a,b] of first.lanes) {
    graph[a].add(b);
    graph[b].add(a);
  }
  const reached=new Set([0]);
  for(const i of reached)for(const neighbor of graph[i])reached.add(neighbor);
  assert.equal(reached.size,first.stars.length);
});
