import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { TILE_HEIGHT, TILE_WIDTH } from "../../src/data/CelestialAtlas";
import { celestialArt } from "../../src/ui/CelestialArt";
import { NEBULA_KINDS } from "../../src/data/Nebula";
import { getShipDesignLayout, getShipModulesForComponentSlot } from "../../src/data/ShipDesigns";
import { SHIP_MODEL_DEFINITIONS, STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS, STARBASE_MODEL_DEFINITIONS } from "../../src/data/Starbase";
import { PlanetType, StarType } from "../../src/data/StarMap";
import { getPlanetSystemPosition, getPlanetVisualDiameter, getSystemOrbitLayout, getSystemStarbasePosition, DEFAULT_ORBIT_EPOCH_MS } from "../../src/data/SystemCoordinates";
import { Flight } from "../../src/engine/Flight";
import { Flyby, TOUR_SECONDS, type Leg } from "../../src/observatory/Flyby";
import { Frame } from "../../src/engine/Frame";
import { VERTEX_STRIDE } from "../../src/engine/models/Geometry";
import { Vec3, hashString } from "../../src/engine/math";
import { solarRadius } from "../../src/engine/Solar";
import { bodyAxis, bodySeed } from "../../src/engine/StellarAtmosphere";
import { catalogue, catalogueDesign, paints, type Section } from "../../src/observatory/catalogue";
import { Exhibit } from "../../src/observatory/Exhibit";
import { crossing, surveyExits } from "../../src/observatory/Passage";
import { LANDMARKS, RING_SYSTEM, patrolPose, surveyGalaxy } from "../../src/observatory/Survey";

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
    assert.equal(width, TILE_WIDTH * kinds.length);
    assert.equal(height, TILE_HEIGHT);
  }
});

test("portrait crops match the rendered worlds and only use recognised types", () => {
  const tiles = new Set<string>();
  for (const section of ["stars","planets"] as const) {
    const kind = section==="stars" ? "star" : "planet";
    for (const [i, entry] of catalogue[section].entries()) {
      const { portrait, banner } = celestialArt(kind, entry.kind);
      const settled = celestialArt(kind, entry.kind, true);
      assert.equal(portrait, settled.portrait);
      for (const path of [banner, settled.banner]) {
        assert.match(path, /^\/textures\/planet-banners\/.+\.webp$/);
        assert.ok(readFileSync(new URL("../../public"+path, import.meta.url)).length > 100);
      }
      assert.ok(!banner.includes("_city"));
      assert.equal(settled.banner.includes("_city"),
        kind==="planet" && entry.kind!==PlanetType.Barren && entry.kind!==PlanetType.Gaseous);
      assert.ok(portrait.includes("/observatory/"+section+".webp"));
      const [width,height,x] = [...portrait.matchAll(/([\d.]+)%/g)].map(m=>Number(m[1])/100);
      const centre = ((width-1)*x+.5)/width;
      assert.ok(Math.abs(centre-(i+.5)/catalogue[section].length) < .00001);
      assert.ok(height>=1 && width>=catalogue[section].length);
      tiles.add(portrait);
    }
    for (const unknown of ["?","toString","", '../../untrusted"']) {
      assert.deepEqual(celestialArt(kind,unknown,true),{portrait:"",banner:""});
    }
  }
  assert.equal(tiles.size,catalogue.stars.length+catalogue.planets.length);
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
          if(item.options[option]==="Rings"){
            // The equatorial view frames the planet’s horizon.
            const hit=(x:number)=>f.camera.sphereHit(width*x,height*.5,new Vec3(),1);
            assert.ok((hit(.86) ?? 0) > 0);
            assert.equal(hit(.18),null);
          }else assert.ok(origin && origin.x > 0 && origin.y > 0 && origin.x < width && origin.y < height);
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

test("ring orbits cross the actual equator, keep the sun fixed and stay above the cloud tops",()=>{
  const ex=new Exhibit(),f=new Frame(),c=f.camera;
  const draw=()=>{
    f.begin(1/60,4);
    c.update(1040,597);
    ex.draw(f);
  };
  const giants=catalogue.planets.filter(e=>e.options.includes("Rings"));
  assert.deepEqual(giants.map(e=>e.kind).sort(),[PlanetType.Gaseous,PlanetType.Methane].sort());
  for(const item of giants) {
    ex.show(item,item.options.indexOf("Rings"));
    draw();
    const axis=bodyAxis(bodySeed(f.bodies[0].seed));
    const sun=f.sun;
    const start=c.eye;
    assert.ok(c.eye.dot(axis)>.004);
    assert.ok(c.eye.length()>1.24 && c.eye.length()<f.bodies[0].ring);
    ex.transit=50;
    ex.rotate(1.3,0);
    for(let i=0;i<100;i++)draw();
    assert.ok(Math.abs(c.eye.dot(axis))<1e-6);
    assert.ok(Vec3.distance(c.eye,start)>1);
    assert.deepEqual(f.sun,sun);
    ex.transit=41;
    for(let i=0;i<100;i++)draw();
    assert.ok(c.eye.dot(axis)<-.01);
    ex.zoom(-4);
    for(let i=0;i<100;i++){
      draw();
      assert.ok(c.eye.length()>1.17);
    }
    const inner=c.eye.length();
    ex.zoom(.1);
    draw();
    assert.ok(c.eye.length()>inner);
    ex.show(item,0);
    draw();
    assert.ok(c.eye.length()>f.bodies[0].ring);
  }
  ex.dispose();
});

test("articulated ships, refits and occupied stations fit around the Observatory controls",()=>{
  const ex=new Exhibit(),f=new Frame(),vertex=new Vec3();
  for(const entry of [...catalogue.ships,...catalogue.stations]){
    for(const [w,h,time,yaw,pitch,variant] of [
      [1280,720,3.5,0,0,0], [390,844,7,.633,.248,1], [880,396,18,-1.23,.823,0],
    ]){
      f.begin(1/60,time);
      const c=f.camera;
      c.update(w,h);
      ex.show(entry,variant);
      ex.reset();
      ex.rotate(yaw,pitch);
      ex.draw(f);
      const horizontal=w>h;
      const centerX=(horizontal?.615:.5)*w,centerY=(horizontal?.444:.386)*h;
      const halfWidth=(horizontal?.298:.43)*w;
      const halfHeight=(horizontal?h<480?.278:.316:.203)*h;
      for(const {model,pose} of f.instances){
        const {vertices}=model;
        let extent=0;
        for(let i=0;i<vertices.length;i+=VERTEX_STRIDE){
          vertex.x=vertices[i];vertex.y=vertices[i+1];vertex.z=vertices[i+2];
          const p=c.project(pose.apply(vertex));
          if(!p)assert.fail(model.name+" crossed the near plane");
          extent=Math.max(extent,Math.abs(p.x-centerX)/halfWidth,Math.abs(p.y-centerY)/halfHeight);
        }
        assert.ok(extent<=1.00001,`${model.name} on ${entry.kind} at ${w} × ${h} exceeded its frame by ${extent-1}`);
      }
    }
  }
  ex.dispose();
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

test("every free-flight exit has a reciprocal lane and the staged transit resets off camera",()=>{
  const map=surveyGalaxy();
  const exits=map.stars.map(star=>surveyExits(map,star));
  assert.equal(exits.flat().length,2*map.lanes.length);
  for(const [id,connections] of exits.entries()){
    assert.ok(connections.length);
    for(const exit of connections){
      const other=exits[exit.starId].find(x=>x.starId===id)!;
      assert.equal(other.dx,-exit.dx);
      assert.equal(other.dz,-exit.dz);
      assert.equal(exit.name,map.stars[exit.starId].name);
      assert.equal(exit.systemPosition.y,other.systemPosition.y);
    }
  }
  assert.equal(crossing(0).size,0);
  assert.equal(crossing(7).size,0);
  const leaving=crossing(4);
  const arriving=crossing(9.3);
  assert.equal(leaving.transit.arriving,false);
  assert.equal(arriving.transit.arriving,true);
  assert.equal(leaving.size,1);
  assert.equal(arriving.size,1);
  assert.ok(Math.abs(leaving.distance-arriving.distance)<.00001);
  assert.deepEqual(leaving,crossing(18));
});

for(const tour of ["patrol","rings"] as const)test(`the ${tour} flight reaches every stop and returns without a cut`,()=>{
  const star=surveyGalaxy().stars[tour==="rings"?RING_SYSTEM:LANDMARKS[0]];
  for(const [w,h,rate,motion] of [
    [1280,720,24,true], [390,844,8,true], [844,390,60,true], [320,568,30,false], [360,880,24,false],
  ] as const){
    const c=new Frame().camera;
    const history:string[]=[];
    const flight=new Flight(c,{
      enter:s=>{history.push("enter "+s.id);flight.frameStation(getSystemStarbasePosition(),10.9);},
      leave:s=>history.push("leave "+s.id),
      prefetch:s=>history.push("warm "+s.id),
    });
    const dt=1/rate;
    flight.update(dt,w,h);
    const route=new Flyby(flight,star,tour);
    const legs=new Set<Leg>();
    let time=0,dock=false,planet=false,patrol=false,finished=false;
    const layout=getSystemOrbitLayout(star.type);
    const port={id:"starbase:port",position:getSystemStarbasePosition,radius:STARBASE_MODEL_DEFINITIONS.starFortress.targetSize*.5};
    const ships=(["cruiser","corvette","destroyer","scienceShip"] as const).map((kind,i)=>({
      id:"ship:"+i,position:()=>patrolPose(star.id,i,time).position,radius:SHIP_MODEL_DEFINITIONS[kind].systemTargetSize*.5,
    }));
    const worlds=star.system.planets.map((p,i)=>({
      id:"planet:"+p.id,radius:getPlanetVisualDiameter(p)*.5,
      position:()=>getPlanetSystemPosition(p,i,DEFAULT_ORBIT_EPOCH_MS+time*1000,layout),
    }));
    const world=worlds[0];
    const axis=bodyAxis(bodySeed(hashString(star.system.planets[0].id)));
    const heights:number[]=[];
    for(let i=0;i<rate*(TOUR_SECONDS+1);i++){
      if(motion)time+=dt;
      if(!finished){
        const leg=route.step(dt,flight.star?port:undefined,flight.star?world:undefined,flight.star?ships[0]:undefined);
        if(leg)legs.add(leg);
        else finished=true;
      }
      const previous=c.radius;
      flight.update(dt,w,h);
      assert.ok(Math.abs(Math.log(c.radius/previous))<2.61*dt,"sudden scale change");
      if(flight.star){
        assert.ok(Vec3.distance(c.eye,port.position())>port.radius);
        assert.ok(c.eye.length()>solarRadius(star));
        if(tour==="rings"&&i/rate>=17.5&&i/rate<=24.5){
          assert.equal(flight.tracking,world.id);
          assert.equal(flight.reframed,true);
          const eye=c.eye.subtract(world.position());
          assert.ok(Math.abs(eye.length()/world.radius-1.56)<.01,"outside the ice band");
          heights.push(eye.dot(axis)/world.radius);
          // Keep the entire photosphere between the side planes, even on a tall phone.
          const depth=-c.eye.dot(c.forward);
          const edge=depth*w*.5-Math.abs(c.eye.dot(c.right))*c.focal;
          assert.ok(edge>solarRadius(star)*Math.hypot(w*.5,c.focal),"cropped red giant");
        }
        for(const target of [...ships,...worlds]){
          assert.ok(Vec3.distance(c.eye,target.position())>target.radius,`clipped ${target.id} at ${i/rate}s on ${w}×${h}`);
        }
        if(flight.tracking===ships[0].id && Vec3.distance(c.target,ships[0].position())<.05)patrol=true;
        if(flight.tracking===port.id && Vec3.distance(c.target,port.position())<.05)dock=true;
        if(flight.tracking===world.id && Vec3.distance(c.target,world.position())<.05)planet=true;
      }
    }
    assert.ok(finished&&planet,JSON.stringify({w,h,finished,dock,planet,patrol,history}));
    assert.equal(flight.reframed,false);
    if(tour==="rings"){
      assert.equal(star.system.planets[0].type,PlanetType.Methane);
      assert.deepEqual([...legs],["map","arrival","planet","rings","departure"]);
      assert.ok(heights[0]>.02 && heights[heights.length-1]<-.02);
      assert.ok(Math.min(...heights.map(Math.abs))<.001);
    }else{
      assert.ok(dock&&patrol);
      assert.deepEqual([...legs],["map","arrival","docks","patrol","planet","departure"]);
    }
    assert.deepEqual(history,["warm "+star.id,"enter "+star.id,"leave "+star.id]);
    assert.equal(flight.tracking,null);
    assert.equal(flight.star,null);
    assert.ok(c.target.length()<.001);
    assert.ok(Math.abs(c.radius-flight.overviewRadius)<.001);
  }
});
