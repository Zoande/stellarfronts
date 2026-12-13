import assert from "node:assert/strict";
import test from "node:test";
import { PlanetType, StarType } from "../../src/data/StarMap";
import { Frame, cityCoverage } from "../../src/engine/Frame";
import { packBodies } from "../../src/engine/InstanceData";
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
