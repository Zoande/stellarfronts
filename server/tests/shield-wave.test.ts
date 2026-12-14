import assert from "node:assert/strict";
import test from "node:test";
import type { ServerCombatContact, ServerCombatProjectile, SystemDetailPayload } from "../../src/game/GameProtocol";
import { BattleEffects } from "../../src/engine/BattleEffects";
import { FleetLayer } from "../../src/engine/FleetLayer";
import { Frame } from "../../src/engine/Frame";
import { Pose, Vec3 } from "../../src/engine/math";
import { VERTEX_STRIDE } from "../../src/engine/models/Geometry";
import { fieldShape, FIELD_FLOATS, packShields, shieldImpact } from "../../src/engine/Shield";
import { SpatialIndex } from "../../src/engine/SpatialIndex";
import { SystemAssetRegistry } from "../../src/engine/SystemAssetRegistry";
import { catalogue } from "../../scripts/graphics/catalogue";
import { Exhibit } from "../../scripts/graphics/Exhibit";
import { SystemViewStore } from "../../src/scenes/system/SystemViewStore";

test("ship and station shield volumes contain each fitted assembly and project within the viewer",()=>{
  const ex=new Exhibit(),f=new Frame(),v=new Vec3();
  for(const entry of [...catalogue.ships,...catalogue.stations]){
    assert.ok(entry.section==="ships"||entry.section==="stations");
    const [a,b,c]=fieldShape[entry.kind];
    const variant=entry.options.indexOf("Shield");
    assert.ok(variant>=0);
    for(const [w,h,t,yaw] of [[1152,677,1.31,.1],[390,814,4.36,.71],[883,382,13,-1.34]]){
      f.begin(.033,t);
      f.camera.update(w,h);
      ex.show(entry,variant);
      ex.reset();
      ex.rotate(yaw,-.12);
      ex.draw(f);
      assert.equal(f.shields.length,1,entry.kind);
      const shell=f.shields[0];
      const size=shell.radius/Math.max(a,b,c);
      const max=new Vec3();
      let far=0;
      for(const {model,pose} of f.instances){
        const {vertices}=model;
        for(let i=0;i<vertices.length;i+=VERTEX_STRIDE){
          v.x=vertices[i];v.y=vertices[i+1];v.z=vertices[i+2];
          const p=pose.apply(v);
          const radius=(p.x/a)**2+(p.y/b)**2+(p.z/c)**2;
          if(radius>far){
            far=radius;
            Object.assign(max,p);
          }
        }
      }
      assert.ok(Math.sqrt(far)<=size,entry.kind+" exceeded its field by "+(Math.sqrt(far)/size-1)+" at "+max.tuple());
      for(let j=0;j<288;j++){
        const phi=j*2.39996323;
        const y=j/144-1;
        const d=Math.sqrt(1-y*y);
        const point=new Vec3(a*d*Math.cos(phi),b*y,c*d*Math.sin(phi)).scale(size);
        const p=f.camera.project(point);
        assert.ok(p);
        assert.ok(Math.abs(p.x/w-(w>h?.615:.5))<=(w>h?.298:.43)+.0001,entry.kind);
        assert.ok(Math.abs(p.y/h-(w>h?.444:.386))<=(w>h?h<480?.278:.316:.203)+.0001,entry.kind);
      }
    }
  }
  ex.dispose();
});

test("taps generate a pulse at the actual surface under the pointer, and release it on a view change",()=>{
  const ex=new Exhibit(),f=new Frame();
  const entry=catalogue.ships[2];
  ex.show(entry,3);
  f.begin(.033,11);
  f.camera.update(1056,594);
  ex.draw(f);
  assert.equal(ex.pulse(f,1,1),false);
  assert.ok(ex.pulse(f,711,284));
  f.begin(.033,11.06);
  ex.draw(f);
  const flash=f.sprites.find(v=>v.style==="jump");
  assert.ok(flash);
  const point=f.camera.project(flash.center);
  assert.ok(point && Math.hypot(point.x-711,point.y-284)<.001);
  assert.ok(f.shields[0].phase<.04);
  const before=f.shields[0].normal;
  ex.rotate(.87,.41);
  f.begin(.033,11.21);
  ex.draw(f);
  assert.ok(Vec3.distance(f.shields[0].normal,before)<.00001);
  ex.show(entry,0);
  assert.equal(ex.pulse(f,711,284),false);
  f.begin(.033,11.31);
  ex.draw(f);
  assert.equal(f.shields.length,0);
  ex.dispose();
});

test("rotated shields retain the surface point at large coordinates, bound simultaneous energy and respect detail",()=>{
  const f=new Frame();
  const pose=Pose.at(new Vec3(888123,34,-993926),.77).yaw(.773).roll(.274);
  const surface={pose,kind:"destroyer"} as const;
  const from=pose.move(.62,.119,1.2).position;
  f.camera.target=pose.position;
  f.camera.radius=3.67;
  f.camera.update(1037,661);
  f.settings.motion=false;
  for(let i=0;i<33;i++){
    const p=shieldImpact(f,surface,from,.33,1);
    const v=p.subtract(pose.position);
    const s=f.shields[0];
    assert.ok(Math.abs(Math.hypot(s.x.dot(v),s.y.dot(v),s.z.dot(v))-1)<1e-8);
    assert.ok(v.cross(from.subtract(pose.position)).length()<1e-8);
  }
  assert.equal(f.shields.length,2);
  assert.ok(f.shields.reduce((a,b)=>a+b.energy,0)<=1.481);
  const data=new Float32Array(FIELD_FLOATS*f.shields.length);
  packShields(f,data);
  assert.ok(data.every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(...data.slice(0,3))-f.camera.radius)<1e-6);
  assert.ok(Math.abs(data[7]-.23)<.0001);
  f.begin(.016,33);
  f.camera.radius=150;
  f.camera.update(1037,661);
  shieldImpact(f,surface,from,.1,1);
  assert.equal(f.shields.length,0);
  assert.ok(f.sprites.some(s=>s.style==="shield"));
});

function battle(){
  const target={x:0,y:0,z:0};
  const fleet={id:"target",shipIds:["one","two"],systemPosition:target};
  const ships=fleet.shipIds.map(id=>({id,fleetId:fleet.id,shipKind:"corvette",maxHull:20,hull:20}));
  const base={id:"dock",level:"starFortress",systemPosition:{x:-7,y:4.8,z:0}};
  const payload={fleets:[fleet],ships,starbases:[base],factions:[],shipDesigns:[]} as unknown as SystemDetailPayload;
  const store=new SystemViewStore(payload);
  const assets=new SystemAssetRegistry(),index=new SpatialIndex();
  const layer=new FleetLayer(index,assets,store);
  const effects=new BattleEffects(layer,()=>{});
  const f=new Frame();
  f.camera.radius=8;
  f.camera.update(920,573);
  const step=(delta=.016)=>{
    f.begin(delta,1);
    index.clear();
    layer.update(f,[{id:"target",position:target,tacticalRadius:2}]);
    effects.draw(f,2100,1);
  };
  const contact:ServerCombatContact={
    id:"a",sourceId:"from",sourceKind:"fleet",targetKind:"fleet",targetId:"target",weaponId:"phase",
    sourceOwnerId:1,targetOwnerId:2,year:2100,hit:true,armorDamage:0,hullDamage:0,shieldDamage:30,
    targetDestroyed:false,sourcePosition:{x:3,y:.1,z:0},targetPosition:target,
  };
  const bolt={id:"trail",sourceActorId:"from",targetActorId:"target",targetShipId:"two",sourceMountKey:"phase",
    impactYear:2100,status:"inFlight"} as ServerCombatProjectile;
  return {effects,step,contact,bolt,target,layer,f,payload,store};
}

test("a confirmed contact follows the observed hull across frames and vanishes when visibility is lost",()=>{
  const {effects,step,contact,bolt,target,layer,f,payload,store}=battle();
  effects.sync([], [bolt],2100);
  effects.sync([contact],[],2100);
  step();
  assert.equal(f.shields.length,1);
  const wave=f.shields[0],end=f.lines[0].b;
  assert.deepEqual(wave.center,layer.center("two"));
  assert.notDeepEqual(wave.center,layer.center("target"));
  const v=Vec3.from(end).subtract(wave.center);
  assert.ok(Math.abs(Math.hypot(wave.x.dot(v),wave.y.dot(v),wave.z.dot(v))-1)<.0001);
  target.x=1;
  effects.sync([contact],[],2100);
  step(.065);
  assert.equal(f.shields.length,1);
  assert.ok(f.shields[0].center.x>wave.center.x);
  assert.ok(Vec3.distance(wave.normal,f.shields[0].normal)<1e-5);
  store.applyPayload({...payload,fleets:[],ships:[]});
  layer.refresh();
  step();
  assert.equal(f.shields.length,0);
  assert.equal(f.sprites.length,0);
});

test("expired trails and misses do not create shield hits, stations and recent hulls use the right scale",()=>{
  const {effects,step,contact,bolt,layer,f,payload}=battle();
  effects.sync([], [bolt],2100);
  effects.sync([], [],2100);
  step();
  assert.equal(f.shields.length,0);
  effects.sync([{...contact,id:"miss",hit:false,dodged:true}],[],2100);
  step();
  assert.equal(f.shields.length,0);
  payload.ships[0].lastShieldDamageAtYear=2100;
  layer.refresh();
  effects.sync([contact,{...contact,id:"dock-hit",targetKind:"starbase",targetId:"dock"}],[],2100);
  step();
  assert.equal(f.shields.length,2);
  assert.deepEqual(f.shields[0].center,layer.center("one"));
  assert.ok(f.shields[1].radius>7);
  for(let i=0;i<15;i++)step(.1);
  assert.equal(f.shields.length,0);
});
