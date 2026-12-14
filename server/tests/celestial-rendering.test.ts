import assert from "node:assert/strict";
import test from "node:test";
import { PlanetType, StarType } from "../../src/data/StarMap";
import { Frame, cityCoverage } from "../../src/engine/Frame";
import { MAX_WORLDS, SCENE_FLOATS, hasConjunction, stellarVisibility } from "../../src/engine/OrbitalLight";
import { packBodies, packEffects, packUniforms } from "../../src/engine/InstanceData";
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

test("ring passes share packed body order and forget faded or removed planets",()=>{
  const f=camera(8);
  const ahead=(d:number)=>f.camera.eye.add(f.camera.forward.scale(d));
  f.planet(ahead(5),1,PlanetType.Gaseous,"closer",0,1,1.8);
  f.planet(ahead(13),1,PlanetType.Methane,"outer",0,1,2.1);
  f.planet(ahead(11),1,PlanetType.Gaseous,"faded",0,0,1.93);
  f.planet(ahead(4),1,PlanetType.Methane,"bare",0,1,0);
  f.star(ahead(10),1,StarType.G,97);
  const buffer=new Float32Array(20*5);
  const order:boolean[]=[],rings:number[]=[];
  packBodies(f,buffer,order,rings);
  assert.deepEqual(order,[false,true,false,false]);
  assert.deepEqual(rings,[0,2]);
  assert.equal(buffer[rings[0]*20+11],Math.fround(2.1));
  assert.equal(buffer[rings[1]*20+11],Math.fround(1.8));
  f.begin(.016,4);
  packBodies(f,buffer,order,rings);
  assert.deepEqual(rings,[]);
});

test("nearby ring debris is culled on both sides, inside the gap and at low detail",()=>{
  const f=camera(8);
  const buffer=new Float32Array(20);
  const order:boolean[]=[],rings:number[]=[],debris:number[]=[];
  const id="gaseous-a";
  const sample=(offset:number,height:number)=>{
    f.begin(.016,4);
    f.planet(ORIGIN,1,PlanetType.Gaseous,id,0,1,1.93);
    const n=bodyAxis(bodySeed(f.bodies[0].seed));
    const p=n.cross(new Vec3(1,0,0)).normalized().scale(offset).add(n.scale(height));
    const c=f.camera;
    c.target=new Vec3();
    c.radius=p.length();
    c.alpha=Math.atan2(p.z,p.x);
    c.beta=Math.acos(p.y/c.radius);
    c.update(1024,640);
    packBodies(f,buffer,order,rings,debris);
    assert.deepEqual(rings,[0]);
    return debris.length;
  };
  assert.equal(sample(1.59,.18),1);
  assert.equal(sample(1.59,-.18),1);
  assert.equal(sample(1.59,.48),0);
  assert.equal(sample(1.59,-.48),0);
  assert.equal(sample(1.6,0),1);
  assert.equal(sample(2.44,0),0);
  assert.equal(sample(.54,0),0);
  f.settings.detail=0;
  assert.equal(sample(1.6,0),0);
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

test("grazing light from a giant star still reaches a caster outside an axial slice",()=>{
  const f=camera(4);
  f.planet(ORIGIN,1,PlanetType.Arid,"receiver");
  const sun=new Vec3(0,0,12);
  const grazingX=3.65;
  f.planet(new Vec3(grazingX,0,4),.25,PlanetType.Barren,"caster");
  assert.ok(grazingX>.25+1.13*(1-4/12)+7*4/12);
  assert.ok(hasConjunction(f.worlds,sun,7));
  f.worlds[1].center=new Vec3(5,0,4);
  assert.ok(!hasConjunction(f.worlds,sun,7));
});

test("optical flares fade through annular, partial and total eclipses",()=>{
  const f=camera(16);
  f.star(ORIGIN,2,StarType.G,14);
  const middle=f.camera.eye.scale(.5);
  const energy=()=>{
    const sprites=new Float32Array(f.sprites.length*12);
    packEffects(f,sprites,new Float32Array(f.lines.length*12),new Float32Array(0));
    return sprites[7];
  };
  const full=energy();
  assert.ok(full>0);
  const sample=(offset:number,r:number,alpha=1)=>{
    f.worlds.length=0;
    f.planet(middle.add(f.camera.right.scale(offset)),r,PlanetType.Arid,"caster",0,alpha);
    const v=stellarVisibility(f.camera.eye,f.sun,f.sunRadius,f.worlds);
    assert.ok(Math.abs(energy()/full-v)<1e-6);
    return v;
  };
  assert.equal(sample(2.2,1),1);
  assert.equal(sample(0,.5),.75);
  assert.equal(sample(0,1.2),0);
  assert.equal(sample(0,1.2,.25),.75);
  assert.ok(Math.abs(sample(1,1)-(1/3+Math.sqrt(3)/(2*Math.PI)))<1e-8);
  assert.ok(sample(1.99,1)>.999);
  assert.ok(sample(.001,1)<.001);
  f.worlds[0].center=f.camera.eye.scale(-.3);
  assert.equal(energy(),full);
});
