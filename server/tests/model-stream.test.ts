import assert from "node:assert/strict";
import test from "node:test";
import { STARBASE_LEVEL_ORDER } from "../../src/data/Starbase";
import { createDefaultShipDesign } from "../../src/data/ShipDesigns";
import { Frame } from "../../src/engine/Frame";
import { Pose } from "../../src/engine/math";
import { VERTEX_STRIDE } from "../../src/engine/models/Geometry";
import { shipHardpoints } from "../../src/engine/models/Loadout";
import { ModelQueue } from "../../src/engine/models/ModelQueue";
import { buildModel, meshBuffers, restoreRig, type ModelRequest, type ModelResult } from "../../src/engine/models/ModelWork";
import { SystemAssetRegistry } from "../../src/engine/SystemAssetRegistry";

test("mesh buffer transfer preserves every vertex and revives ports, mounts and animation",()=>{
  const points=shipHardpoints(createDefaultShipDesign(0,"corvette"));
  const requests:ModelRequest[]=[
    {type:"hull",key:"constructor",kind:"constructionShip",detail:1},
    {type:"facility",key:"control",kind:"listeningStation",detail:1},
    {type:"component",key:"projector",id:"weapon_laser_cannon_medium",detail:1},
    {type:"deck",key:"sockets",kind:"corvette",points,detail:1},
    {type:"station",key:"hub",level:"starbase",detail:0},
  ];
  for(const request of requests){
    const original=buildModel(request);
    const outgoing=buildModel(structuredClone(request));
    const transfer=meshBuffers(outgoing);
    const received=structuredClone(outgoing,{transfer});
    for(const buffer of transfer)assert.equal((buffer as ArrayBuffer).byteLength,0);
    restoreRig(received);
    assert.deepEqual(received,original);
    if(received.type==="hull"){
      assert.equal(received.asset.moving.length,6);
      for(const joint of received.asset.moving){
        assert.ok(joint.mount.compose(joint.motion(3)).position.length()>0);
      }
    }
  }
});

class MockWorker {
  static instance:MockWorker;
  messages:ModelRequest[]=[];
  terminated=false;
  onmessage?:(event:{data:ModelResult})=>void;
  onerror?:()=>void;
  constructor(){MockWorker.instance=this;}
  postMessage(job:ModelRequest){this.messages.push(job);}
  terminate(){this.terminated=true;}
  deliver(index:number){this.onmessage?.({data:structuredClone(buildModel(this.messages[index]))});}
}

function withWorker(callback:()=>void){
  const before=Object.getOwnPropertyDescriptor(globalThis,"Worker");
  Object.defineProperty(globalThis,"Worker",{value:MockWorker,configurable:true});
  try { callback(); }
  finally {
    if(before)Object.defineProperty(globalThis,"Worker",before);
    else Reflect.deleteProperty(globalThis,"Worker");
  }
}

test("queued meshes deduplicate, promote on approach and cannot arrive after disposal",()=>{
  withWorker(()=>{
    const received:string[]=[];
    const queue=new ModelQueue(result=>received.push(result.key));
    const worker=MockWorker.instance;
    const job:ModelRequest={type:"hull",kind:"corvette",key:"A",detail:0};
    queue.request(job,0);
    queue.request(job,0);
    queue.request({...job,key:"B"},1);
    queue.request({...job,key:"C"},0);
    queue.request({...job,key:"C"},2);
    assert.equal(queue.pending,3);
    assert.equal(worker.messages.length,1);
    worker.deliver(0);
    assert.deepEqual(received,["A"]);
    assert.equal(worker.messages[1].key,"C");
    queue.dispose();
    worker.deliver(1);
    assert.deepEqual(received,["A"]);
    assert.equal(queue.pending,0);
    assert.ok(worker.terminated);
  });
});

test("saving a close-up before the worker replies resolves the actual fittings and facilities",()=>{
  withWorker(()=>{
    const assets=new SystemAssetRegistry();
    assets.stream();
    try {
      const frame=new Frame();
      const style={
        buildings:["shipyard","solarArray","hydroponicsBay"] as const,
        shipyards:[{slot:0,kind:"corvette" as const,fraction:.74}],
      };
      const design=createDefaultShipDesign(0,"destroyer");
      const draw=(captureScale:number)=>{
        frame.begin(1/60,4);
        frame.captureScale=captureScale;
        const ship=assets.flightShip("destroyer",55,2,design,frame.captureScale);
        const port=assets.flightStation("starbase",55,2,style,frame.captureScale);
        assets.drawShip(frame,ship,new Pose());
        assets.drawStation(frame,port,new Pose(),style);
        return {ship,port,models:new Set(frame.instances.map(i=>i.model))};
      };
      const entering=draw(0);
      assert.equal(entering.ship.detail,0);
      assert.equal(entering.port.detail,0);
      const photo=draw(2);
      assert.equal(photo.ship.detail,2);
      assert.equal(photo.port.detail,2);
      assert.ok(photo.ship.parts.length>0);
      for(const {component} of photo.ship.parts){
        if(component)assert.ok(photo.models.has(component.model));
      }
      for(const building of style.buildings)assert.ok(photo.models.has(assets.facility(building,2).body));
      assert.ok(photo.models.has(assets.ship("corvette",1).hull.body));
      assert.equal(draw(1).ship.detail,1);
      assert.strictEqual(draw(2).ship,photo.ship);
      assert.equal(MockWorker.instance.messages.length,1,"no worker response required");
      frame.begin(1/60,4.1);
      assert.equal(frame.photograph,false);
      assert.equal(frame.captureScale,0);
      assert.ok(assets.streaming);
    } finally {
      assets.dispose();
    }
  });
});

test("cold approach uses the tier's profile and recovers if the worker goes away",t=>{
  withWorker(()=>{
    const registry=new SystemAssetRegistry();
    t.after(()=>registry.dispose());
    registry.stream();
    const frame=new Frame();
    const style={buildings:["shipyard","solarArray"] as const};
    const early=STARBASE_LEVEL_ORDER.map(level=>{
      const coarse=registry.flightStation(level,120,2,style);
      assert.equal(coarse.detail,0);
      assert.ok(coarse.body.indices.length/3<1000);
      assert.ok(coarse.body.radius<=coarse.radius,level+" profile escapes its tracking sphere");
      let illuminated=false,painted=false;
      const vertices=coarse.body.vertices;
      for(let i=0;i<vertices.length;i+=VERTEX_STRIDE){
        illuminated ||= vertices[i+10]>0;
        painted ||= vertices[i+11]>0;
      }
      assert.ok(illuminated && painted,level+" needs lighting and faction paint before the first transfer");
      registry.drawStation(frame,coarse,new Pose(),style);
      return coarse;
    });
    const ship=registry.flightShip("cruiser",120,2);
    assert.ok(ship.hull.body.indices.length/3<240);
    const worker=MockWorker.instance;
    // The highest-priority cold request for the cruiser restores its
    // real engine ports as soon as the first-tier hull has been received.
    for(let i=0;i<5;i++)worker.deliver(i);
    const ready=registry.flightShip("cruiser",4,2);
    assert.ok(ready.hull.ports.length);
    assert.strictEqual(ready.hull.ports,registry.ship("cruiser",0).hull.ports);
    worker.onerror?.();
    assert.equal(registry.streaming,false);
    assert.equal(registry.pending,0);
    for(const p of early){
      const real=registry.flightStation(p.level,10,2,style);
      assert.equal(p.radius,real.radius);
      assert.notEqual(real.body,p.body);
    }
    assert.equal(registry.flightShip("cruiser",120,2).detail,2);
  });
});
