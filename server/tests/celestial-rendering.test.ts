import assert from "node:assert/strict";
import test from "node:test";
import { PlanetType, StarType } from "../../src/data/StarMap";
import { Frame, cityCoverage } from "../../src/engine/Frame";
import { MAX_WORLDS, SCENE_FLOATS, hasConjunction } from "../../src/engine/OrbitalLight";
import { packBodies, packUniforms } from "../../src/engine/InstanceData";
import { ORIGIN, Vec3 } from "../../src/engine/math";
import { bodyAxis, bodySeed } from "../../src/engine/StellarAtmosphere";

function camera(radius:number):Frame {
  const f=new Frame();
  f.camera.radius=radius;
  f.camera.update(1024,640);
  f.begin(.016,3);
  return f;
}

test("prominences move with the photosphere, stay attached to the star and cull at map scale",()=>{
  const f=camera(4);
  const generate=(time:number)=>{
    f.begin(.016,time);
    f.star(ORIGIN,1,StarType.MRedGiant,54);
    return f.lines.map(l=>Vec3.from(l.a));
  };
  const initial=generate(0);
  assert.ok(initial.length>30);
  assert.deepEqual(initial,generate(0));
  const later=generate(3);
  assert.notDeepEqual(initial,later);
  for(const p of later)assert.ok(p.length()>.98&&p.length()<1.6);
  assert.ok(later.some(p=>p.length()<1));
  assert.ok(later.some(p=>p.length()>1.1));
  f.camera.radius=170;
  f.camera.update(1024,640);
  assert.equal(generate(0).length,0);
  const low=camera(4);
  low.settings.detail=0;
  low.star(ORIGIN,1,StarType.K,2);
  assert.equal(low.lines.length,0);
});

test("stellar and planetary render IDs and axes are stable independent of catalogue order",()=>{
  const codes=new Set<number>();
  for(const kind of [...Object.values(StarType),...Object.values(PlanetType)]){
    const f=camera(6);
    const star=Object.values(StarType).some(t=>t===kind);
    if(star)f.star(ORIGIN,1,kind as StarType,19);
    else f.planet(ORIGIN,1,kind as PlanetType,"sample-planet");
    const buffer=new Float32Array(20);
    const order:boolean[]=[];
    packBodies(f,buffer,order);
    assert.deepEqual(order,[star]);
    assert.ok(buffer.every(Number.isFinite));
    const seed=bodySeed(f.bodies[0].seed);
    assert.ok(Math.abs(buffer[5]-seed)<1e-5);
    assert.ok(Math.abs(bodyAxis(seed).length()-1)<1e-6);
    bodyAxis(seed).tuple().forEach((value,i)=>assert.ok(Math.abs(buffer[12+i]-value)<1e-6));
    assert.equal(buffer[4]<0,star);
    codes.add(buffer[4]);
  }
  assert.equal(codes.size,Object.values(StarType).length+Object.values(PlanetType).length);
});

test("city light intensity respects settlement visibility and scales with population",()=>{
  assert.equal(cityCoverage(1e10,false),0);
  assert.ok(cityCoverage(0,true)>0);
  assert.ok(cityCoverage(1e8,true)>cityCoverage(1e5,true));
  assert.equal(cityCoverage(1e12,true),1);
});

test("off-screen worlds contribute to eclipses until the frame or visibility ends",()=>{
  const f=camera(4);
  const facing=f.camera.eye.normalized();
  const data=new Float32Array(SCENE_FLOATS);
  const sample=()=>{
    packUniforms(data,f,f.camera.width,f.camera.height);
    return [...data.slice(128,131)];
  };
  f.star(facing.scale(24),2,StarType.G,0);
  f.planet(ORIGIN,1,PlanetType.Grassland,"receiver");
  assert.deepEqual(sample(),[2,1,0]);
  f.planet(facing.scale(8),.9,PlanetType.Barren,"hidden",0,0);
  assert.deepEqual(sample(),[2,1,0]);
  f.planet(facing.scale(8),.9,PlanetType.Barren,"umbra-46",0,.5);
  assert.deepEqual(sample(),[2,2,1]);
  assert.deepEqual(f.bodies.map(body=>body.type),[StarType.G,PlanetType.Grassland]);
  assert.equal(data[147],.5);
  f.begin(.016,4);
  assert.deepEqual(sample(),[0,0,0]);
  assert.equal(f.worlds.length,0);
  f.star(facing.scale(24),2,StarType.G,0);
  assert.deepEqual(sample(),[2,0,0]);
  for(let i=0; i<MAX_WORLDS+2; i++)f.planet(facing.scale(10+i),.1,PlanetType.Arid,"other-"+i);
  assert.deepEqual(sample(),[2,MAX_WORLDS,1]);
  assert.ok(data.every(Number.isFinite));
});

test("the eclipse broad phase includes the ring edge and rejects worlds beyond the star",()=>{
  const f=camera(5);
  const sun=new Vec3(0,0,24);
  f.planet(ORIGIN,1,PlanetType.Methane,"receiver",0,1,2.1);
  const check=(x:number,z:number,r=.8)=>{
    f.worlds.length=1;
    f.planet(new Vec3(x,0,z),.2,PlanetType.Barren,"test");
    return hasConjunction(f.worlds,sun,r);
  };
  assert.ok(check(0,6));
  assert.ok(check(1.85,6));
  assert.ok(!check(2.42,6));
  assert.ok(!check(0,32));
  assert.ok(!check(0,6,0));
  f.worlds[0].ring=0;
  assert.ok(!check(1.85,6));
});
