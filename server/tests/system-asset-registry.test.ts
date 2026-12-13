import assert from "node:assert/strict";
import test from "node:test";
import {
  createDefaultShipDesign, getShipDesignLayout, SHIP_MODULE_DEFINITIONS, SHIP_WEAPON_SECTION_MODULES,
} from "../../src/data/ShipDesigns";
import {
  createStarbaseBuildingQueueItem, createStarbaseShipQueueItem,
  STARBASE_BUILDING_KINDS, STARBASE_LEVEL_DEFINITIONS, STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS,
} from "../../src/data/Starbase";
import type { ServerStarbase } from "../../src/game/GameProtocol";
import { stationActivity } from "../../src/engine/StationActivity";
import { Frame } from "../../src/engine/Frame";
import { fitSocket } from "../../src/engine/Framing";
import { Pose, Vec3 } from "../../src/engine/math";
import { VERTEX_STRIDE, type Model } from "../../src/engine/models/Geometry";
import { shipHardpoints } from "../../src/engine/models/Loadout";
import { SystemAssetRegistry } from "../../src/engine/SystemAssetRegistry";

function validate(model:Model) {
  const count=model.vertices.length/VERTEX_STRIDE;
  assert.ok(Number.isInteger(count) && count>0,model.name);
  assert.ok(model.vertices.every(Number.isFinite),model.name);
  assert.ok(model.indices.length>0&&model.indices.length%3===0,model.name);
  assert.ok(model.indices.every(index=>index<count),model.name);
  assert.ok(model.radius>0,model.name);
}

test("system asset registry shares geometry across scales, paints and edits",()=>{
  const registry=new SystemAssetRegistry();
  const frame=new Frame();
  const design=createDefaultShipDesign(0,"constructionShip");
  const source=registry.ship(design.shipKind,2,design);
  const a=registry.shipPose(source,new Pose(),1.02);
  const b=registry.shipPose(source,new Pose(),.82);
  registry.drawShip(frame,source,a,{paint:[1,0,0]});
  registry.drawShip(frame,registry.ship(design.shipKind,2),b,{paint:[0,1,0]});
  const hulls=frame.instances.filter(item=>item.model===source.hull.body);
  assert.equal(hulls.length,2);
  assert.ok(Math.abs(hulls[0].pose.scale*source.hull.body.radius*2-1.02)<1e-6);
  assert.ok(Math.abs(hulls[1].pose.scale*source.hull.body.radius*2-.82)<1e-6);
  assert.notDeepEqual(hulls[0].paint,hulls[1].paint);
  design.utilityModuleIds[0]="";
  const changed=registry.ship(design.shipKind,2,design);
  assert.strictEqual(changed.hull,source.hull);
  assert.ok(source.parts[0].component);
  assert.equal(changed.parts[0].component,undefined);
  assert.equal(changed.parts[1].point.name,source.parts[1].point.name);
  registry.dispose();
  assert.notStrictEqual(registry.ship(design.shipKind,2).hull,source.hull);
});

test("all hulls, modules, facilities and starbase tiers have indexed geometry at every detail level",()=>{
  const registry=new SystemAssetRegistry();
  for(const detail of [0,1,2] as const){
    const hullNames=new Set<string>();
    for(const kind of STARBASE_SHIP_KINDS){
      const shape=registry.ship(kind,detail);
      hullNames.add(shape.hull.body.name);
      validate(shape.hull.body);
      if(shape.sockets)validate(shape.sockets);
      for(const joint of shape.hull.moving)validate(joint.model);
      if(detail>0)assert.ok(shape.parts.every(p=>p.component),kind);
      if(kind!=="defensePlatform")assert.ok(shape.hull.ports.length>0);
    }
    assert.equal(hullNames.size,9);
    for(const part of Object.values(SHIP_MODULE_DEFINITIONS)){
      const component=registry.equipment(part.id,detail);
      validate(component.model);
      assert.equal(!!component.emitter,part.slotType==="weapon");
    }
    for(const building of STARBASE_BUILDING_KINDS){
      const facility=registry.facility(building,detail);
      validate(facility.body);
      for(const joint of facility.moving)validate(joint.model);
    }
    for(const level of STARBASE_LEVEL_ORDER){
      const asset=registry.station(level,detail);
      const def=STARBASE_LEVEL_DEFINITIONS[level];
      validate(asset.body);
      assert.equal(asset.berths.length,def.buildingSlots);
      assert.equal(asset.hangars.length,def.buildingSlots);
      assert.equal(asset.projectors.length,def.combat.weaponMounts.length);
      const frame=new Frame();
      registry.drawStation(frame,asset,new Pose(),{
        buildings:STARBASE_BUILDING_KINDS,construction:{slot:1,fraction:.4,building:"shipyard"},
        shipyards:[{slot:1,kind:"corvette",fraction:.3}],progress:.8,
      });
      assert.ok(frame.instances.length>0);
      assert.ok(frame.lines.length>0);
    }
  }
});

test("deck sockets remain aligned to section, size and slot index through refits",()=>{
  const registry=new SystemAssetRegistry();
  for(const section of SHIP_WEAPON_SECTION_MODULES)for(const kind of section.shipKinds){
    const draft=createDefaultShipDesign(1,kind);
    const previous=registry.ship(kind,2,draft);
    for(let i=0;i<draft.weaponSectionModuleIds.length;i++){
      draft.weaponSectionModuleIds[i]=section.id;
      draft.defenseSectionModuleIds[i]=section.pairedDefenseSectionModuleId!;
      const {weaponSlots,defenseSlots,utilitySlots}=getShipDesignLayout(draft);
      const sockets=shipHardpoints(draft);
      const weapons=sockets.filter(p=>p.kind==="weapon");
      assert.deepEqual(weapons.map(p=>p.size),weaponSlots.map(w=>w.size));
      assert.equal(defenseSlots.length,sockets.filter(p=>p.kind==="defense").length);
      assert.equal(utilitySlots.length,sockets.filter(p=>p.kind==="utility").length);
      assert.equal(new Set(sockets.map(p=>p.name)).size,sockets.length);
      assert.equal(new Set(sockets.map(p=>p.mount.position.tuple().join(","))).size,sockets.length);
      const updated=registry.ship(kind,2,draft);
      assert.strictEqual(previous.hull,updated.hull);
      for(const [index,socket] of weapons.entries()){
        assert.equal(index,socket.index);
        assert.ok(socket.mount.scale>0);
        const point=registry.shipEmitter(updated,new Pose(),socket.index);
        assert.ok(Number.isFinite(Vec3.distance(point,new Vec3())));
      }
    }
  }
});

// Cast a ray from directly above a mounting point in its local frame.
// A centre sample catches sockets that are detached or hidden in the hull,
// including side fittings attached to inclined and inverted surfaces.
function heightAtMount(model:Model,mount:Pose):number {
  const {indices,vertices}=model;
  const position=mount.position;
  // All station seats face up. Sample them in asset space to avoid
  // re-projecting an entire city for every probe of every pad.
  const upright=mount.y.y===1;
  const local=upright?vertices:new Float64Array(vertices.length/VERTEX_STRIDE*3);
  const stride=upright?VERTEX_STRIDE:3;
  const x0=upright?position.x:0,z0=upright?position.z:0;
  if(!upright)for(let i=0,j=0;i<vertices.length;i+=VERTEX_STRIDE,j+=3) {
    const x=vertices[i]-position.x,y=vertices[i+1]-position.y,z=vertices[i+2]-position.z;
    local[j]=x*mount.x.x+y*mount.x.y+z*mount.x.z;
    local[j+1]=x*mount.y.x+y*mount.y.y+z*mount.y.z;
    local[j+2]=x*mount.z.x+y*mount.z.y+z*mount.z.z;
  }
  let height=-Infinity;
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i]*stride,b=indices[i+1]*stride,c=indices[i+2]*stride;
    const ax=local[a]-x0,bx=local[b]-x0,cx=local[c]-x0;
    if(Math.min(ax,bx,cx)>.00001||Math.max(ax,bx,cx)<-.00001)continue;
    const az=local[a+2]-z0,bz=local[b+2]-z0,cz=local[c+2]-z0;
    const det=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
    if(Math.abs(det)<1e-12)continue;
    const u=((cz-bz)*cx+(bx-cx)*cz)/det;
    const v=((az-cz)*cx+(cx-ax)*cz)/det;
    if(u<-.00001||v<-.00001||u+v>1.00001)continue;
    height=Math.max(height,local[a+1]*u+local[b+1]*v+local[c+1]*(1-u-v));
  }
  return (height-(upright?position.y:0))/mount.scale;
}

test("installed equipment seats against the physical hull or its matching deck",()=>{
  const registry=new SystemAssetRegistry();
  for(const detail of [1,2] as const)for(const kind of STARBASE_SHIP_KINDS){
    const ship=registry.ship(kind,detail);
    for(const {point} of ship.parts) {
      const rail=point.kind==="utility";
      const surface=heightAtMount(rail?ship.hull.body:ship.sockets!,point.mount);
      // A utility shoe reaches down .458 units. Components on the
      // shared decks sit directly against a rail or on a pivot plate.
      assert.ok(surface>=(rail?-.458:-.16)&&surface<=.12,
        `${kind} detail ${detail} ${point.name} sits at ${surface}`);
    }
  }
});

test("the fitting close-up keeps every compatible model in frame and clears the hull",()=>{
  const registry=new SystemAssetRegistry();
  const camera=new Frame().camera;
  const seen=new Set<string>();
  const issues=new Set<string>();
  for(const kind of STARBASE_SHIP_KINDS){
    const base=createDefaultShipDesign(0,kind);
    const options=SHIP_WEAPON_SECTION_MODULES.filter(section=>section.shipKinds.includes(kind));
    for(const section of [undefined,...options]){
      const design=section?{...base,
        weaponSectionModuleIds:base.weaponSectionModuleIds.map(()=>section.id),
        defenseSectionModuleIds:base.defenseSectionModuleIds.map(()=>section.pairedDefenseSectionModuleId!),
      }:base;
      const ship=registry.ship(kind,2,design);
      for(const {point} of ship.parts){
        const {center,alpha,beta,radius}=fitSocket(point);
        const label=kind+" "+point.name;
        const key=label+" "+center.tuple().join(",")+" "+radius;
        if(seen.has(key))continue;
        seen.add(key);
        camera.target=center;
        camera.alpha=alpha;
        camera.beta=beta;
        camera.radius=radius*3.1;
        camera.update(360,168);
        const ray=new Pose(center,camera.right,camera.forward.scale(-1),camera.up,point.mount.scale);
        assert.ok(ray.y.dot(point.mount.y)>.68);
        for(const model of [ship.hull.body,ship.sockets!]){
          if(heightAtMount(model,ray)>.05)issues.add(label+" obscured by "+model.name);
        }
        // Keep the entire swappable part in the middle square. Narrower
        // layouts increase the viewing distance as the aspect ratio changes.
        for(const mod of Object.values(SHIP_MODULE_DEFINITIONS)){
          if(mod.slotType!==point.kind || mod.weaponSize!==point.size ||
             mod.shipKinds&&!mod.shipKinds.includes(kind))continue;
          const v=registry.equipment(mod.id,2).model.vertices;
          for(let i=0;i<v.length;i+=VERTEX_STRIDE){
            const p=camera.project(point.mount.apply(new Vec3(v[i],v[i+1],v[i+2])));
            if(!p||Math.abs(p.x-180)>79||Math.abs(p.y-84)>79){
              issues.add(label+" crops "+mod.id);
              break;
            }
          }
        }
      }
    }
  }
  assert.deepEqual([...issues],[]);
  registry.dispose();
});

test("engine plumes start on clear ports and follow a ship through turns and boosts",()=>{
  const registry=new SystemAssetRegistry();
  const frame=new Frame();
  frame.camera.radius=18;
  frame.camera.update(1024,728);
  const pose=new Pose().yaw(.821).pitch(-.33).roll(.48).scaled(.826);
  for(const kind of STARBASE_SHIP_KINDS){
    const ship=registry.ship(kind,2);
    const ports=ship.hull.ports;
    for(const {position,radius} of ports){
      const throat=Pose.at(position,radius).pitch(-Math.PI/2);
      for(const [x,z] of [[0,0],[.55,0],[-.55,0],[0,.55],[0,-.55]]){
        const h=heightAtMount(ship.hull.body,throat.move(x,0,z));
        assert.ok(h>-.11 && h<.05,`${kind} port at ${position.tuple()} obstructed at ${h}`);
      }
    }
    const draw=(thrust:number,boosted=false)=>{
      frame.begin(.016,5);
      registry.drawShip(frame,ship,pose,{thrust,boosted});
      assert.ok(frame.sprites.length<=ports.length*2);
      return frame.sprites.filter(s=>s.style==="exhaust");
    };
    assert.equal(draw(0).length,0);
    const cruise=draw(.74),boost=draw(1.7,true);
    assert.equal(cruise.length,ports.length);
    assert.equal(boost.length,ports.length);
    for(const [i,p] of ports.entries()){
      assert.deepEqual(cruise[i].center,pose.apply(p.position));
      assert.ok(Math.abs(pose.z.dot(cruise[i].direction)+1)<.00001);
      assert.ok(boost[i].boosted && !cruise[i].boosted);
      assert.ok(boost[i].length>cruise[i].length);
    }
  }
});

test("every station berth and equipment pad is attached and clear of the skyline",()=>{
  const registry=new SystemAssetRegistry();
  for(const detail of [1,2] as const)for(const level of STARBASE_LEVEL_ORDER){
    const station=registry.station(level,detail);
    for(const [role,mounts] of [["berth",station.berths],["pad",station.projectors]] as const){
      for(const [i,mount] of mounts.entries()){
        for(const [x,z] of [[0,0],[-.21,0],[.21,0],[0,.21],[0,-.21]]){
          const h=heightAtMount(station.body,mount.move(x,0,z));
          assert.ok(h>=-.13 && h<=.066,
            `${level} detail ${detail} ${role} ${i} at (${x}, ${z}) sits at ${h}`);
        }
      }
    }
  }
});

test("construction follows the authorized station, berth order and concurrent shipyard capacity",()=>{
  const design=createDefaultShipDesign(0,"corvette");
  const station={
    id:"orbital",level:"starbase",hull:900,maxHull:1200,status:"online",
    buildingSlots:["shipyard",null,"shipyard",null,null,null,null,null,null],
    constructionQueue:[createStarbaseBuildingQueueItem("researchAnnex",1)],
    shipQueue:[
      createStarbaseShipQueueItem("corvette",{targetDesignId:design.id,totalDays:100,remainingDays:30}),
      createStarbaseShipQueueItem("cruiser"),
      createStarbaseShipQueueItem("scienceShip"),
    ],
  } as ServerStarbase;
  const resolve=(id:string)=>id===design.id?design:undefined;
  const status=stationActivity(station,station,resolve);
  assert.equal(status.damage,.25);
  assert.deepEqual(status.construction,{slot:1,building:"researchAnnex",fraction:0});
  assert.deepEqual(status.shipyards?.map(s=>[s.slot,s.kind,s.fraction]),[[0,"corvette",.7],[2,"cruiser",0]]);
  assert.equal(status.shipyards?.[0].design,design);
  const registry=new SystemAssetRegistry();
  const frame=new Frame();
  registry.drawStation(frame,registry.station(station.level,2),new Pose(),{...status,selectedBerth:1});
  assert.ok(frame.lights.length>0);
  for(const kind of ["corvette","cruiser"] as const){
    const hull=registry.ship(kind,1).hull;
    assert.ok(frame.instances.some(i=>i.model===hull.body));
  }
  assert.equal(stationActivity(station,undefined,resolve).buildings,undefined);
  assert.equal(stationActivity({...station,id:"foreign"},station,resolve).shipyards,undefined);
  const old=stationActivity({...station,level:"outpost"},station,resolve);
  assert.equal(old.shipyards?.length,1);
  // Even if newer slots reach the renderer first, the earlier model is safe.
  registry.drawStation(frame,registry.station("outpost",1),new Pose(),status);
});

test("distant ships stay inside the matching hull sphere and keep every drive anchor",()=>{
  const registry=new SystemAssetRegistry();
  for(const kind of STARBASE_SHIP_KINDS){
    const original=registry.ship(kind,0);
    const profile=registry.distantShip(kind);
    assert.strictEqual(profile,registry.distantShip(kind));
    assert.strictEqual(profile.hull.ports,original.hull.ports);
    const model=profile.hull.body;
    validate(model);
    assert.equal(model.radius,original.hull.body.radius);
    assert.ok(model.indices.length/3<=240,kind);
    const v=model.vertices;
    let painted=false;
    for(let i=0;i<v.length;i+=VERTEX_STRIDE){
      assert.ok(Math.hypot(v[i],v[i+1],v[i+2])<=model.radius,kind);
      if(v[i+11]>0)painted=true;
    }
    assert.ok(painted,kind);
    const frame=new Frame();
    registry.drawShip(frame,profile,new Pose());
    assert.equal(frame.instances.length,1,kind);
  }
  const old=registry.distantShip("corvette");
  registry.dispose();
  assert.notStrictEqual(old,registry.distantShip("corvette"));
});
