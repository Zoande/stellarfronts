import assert from "node:assert/strict";
import test from "node:test";
import { getHyperlaneExitSystemPosition, SYSTEM_FLEET_Y } from "../../src/data/SystemCoordinates";
import { generateStarMap } from "../../src/data/StarMap";
import { Frame } from "../../src/engine/Frame";
import { APERTURE_FLOATS, laneTraffic, packApertures, transitStrength } from "../../src/engine/Hyperlane";
import { Solar } from "../../src/engine/Solar";
import { SpatialIndex } from "../../src/engine/SpatialIndex";
import { Vec3 } from "../../src/engine/math";
import type { ServerFleet } from "../../src/game/GameProtocol";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";

const now=2101;
const year=(seconds:number)=>now+seconds*1000/(GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY);
const gate=getHyperlaneExitSystemPosition({dx:0,dz:1});
function route(here:number,start:number=0):ServerFleet {
  return {
    id:"1",currentStarId:here,phase:"movingSystem",combatStatus:"idle",darkMatterBoostActive:true,
    movementPlan:{segments:[{
      kind:"hyperlane",fromStarId:0,toStarId:8,from:gate,to:{...gate,z:-gate.z},
      startYear:year(start),endYear:year(start+100),
    }]},
  } as ServerFleet;
}

test("the departure builds on the near side and no arrival is announced before crossing",()=>{
  const source=route(0),dest=route(8);
  assert.equal(laneTraffic(0,year(-6),[source]),undefined);
  assert.ok(laneTraffic(0,year(-2),[source])!.get(8)!.strength>.5);
  assert.deepEqual(laneTraffic(0,now,[source])!.get(8),{strength:1,arriving:false,boosted:true});
  assert.equal(laneTraffic(0,year(1),[source]),undefined);
  assert.equal(laneTraffic(8,year(99.9),[dest]),undefined);
  assert.deepEqual(laneTraffic(8,year(100),[dest])!.get(0),{strength:1,arriving:true,boosted:true});
  assert.equal(laneTraffic(8,year(105),[dest]),undefined);
  assert.equal(laneTraffic(0,year(100),[dest]),undefined);
  assert.equal(transitStrength(true,2.1),.5);
});

test("traffic needs a visible route and simultaneous crossings share a single light",()=>{
  const fleet=route(0);
  assert.equal(laneTraffic(0,now,[]),undefined);
  assert.equal(laneTraffic(0,now,[{...fleet,movementPlan:null}]),undefined);
  assert.equal(laneTraffic(0,now,[{...fleet,phase:"missingInAction"}]),undefined);
  assert.equal(laneTraffic(0,now,[{...fleet,combatStatus:"destroyed"}]),undefined);
  assert.equal(laneTraffic(0,now,[route(11)]),undefined);
  const convoy=[route(0,2),fleet,route(0,3)];
  const activity=laneTraffic(0,now,convoy)!;
  assert.equal(activity.size,1);
  assert.equal(activity.get(8)?.strength,1);
});

test("the aperture, rendered light, marker, and movement plan share one world position",()=>{
  const index=new SpatialIndex();
  const solar=new Solar(index);
  const star=generateStarMap(300,300,3,5483,29)[0];
  const frame=new Frame();
  const c=frame.camera;
  c.target=Vec3.from(gate);
  c.alpha=-Math.PI*.5;
  c.beta=Math.PI*.5;
  c.radius=7;
  c.update(800,520);
  const traffic=laneTraffic(0,now,[route(0)]);
  const draw=()=>{
    frame.begin(1/60,4);
    index.clear();
    solar.update(star,[{starId:8,dx:0,dz:1,name:"Across",systemPosition:gate}],now);
    solar.draw(frame,star,[],1,true,traffic);
  };
  draw();
  const {center,direction,opacity}=frame.apertures[0];
  assert.equal(center.y,SYSTEM_FLEET_Y);
  assert.deepEqual(center,Vec3.from(gate));
  assert.deepEqual(center,index.get("hyperlane",8)?.position);
  assert.deepEqual(frame.lights[0].center,center);
  assert.deepEqual(direction,new Vec3(0,0,1));
  assert.equal(opacity,1);
  assert.ok(frame.lines.length>0);
  const data=new Float32Array(APERTURE_FLOATS);
  packApertures(frame,data);
  assert.equal(data[2],7);
  assert.deepEqual(Array.from(data.slice(-3)),[1,0,1]);
  frame.settings.motion=false;
  draw();
  assert.equal(frame.lines.length,0);
  assert.equal(frame.apertures.length,1);
  c.alpha=Math.PI*.5;
  c.target=new Vec3();
  c.update(800,520);
  draw();
  assert.equal(frame.apertures.length,0);
  assert.equal(frame.lights.length,0);
});
