import type { StarbaseBuildingKind, StarbaseLevel, StarbaseShipKind } from "../../data/Starbase";
import { Pose, Vec3 } from "../math";
import type { Model } from "./Geometry";
import type { Hardpoint } from "./Loadout";
import type { Assembly, Detail } from "./Kit";
import { Joint } from "./Joint";
import { createHull } from "./Hulls";
import { createStation, type Station } from "./Stations";
import { createFacility } from "./Facilities";
import { createDecks, createEquipment, type Equipment } from "./Equipment";

// Send only the recipe for a reusable mesh. No universe, unit or player
// objects need to leave the render thread.
export type ModelRequest = {key:string; detail:Detail} & (
  | {type:"station"; level:StarbaseLevel}
  | {type:"hull"; kind:StarbaseShipKind}
  | {type:"facility"; kind:StarbaseBuildingKind}
  | {type:"component"; id:string}
  | {type:"deck"; kind:StarbaseShipKind; points:Hardpoint[]}
);

export type ModelResult = {key:string} & (
  | {type:"station"; asset:Station}
  | {type:"hull"|"facility"; asset:Assembly}
  | {type:"component"; asset:Equipment}
  | {type:"deck"; asset:Model}
);

export function buildModel(request:ModelRequest):ModelResult {
  const {key,type,detail}=request;
  switch(type){
    case "station":return {key,type,asset:createStation(request.level,detail)};
    case "hull":return {key,type,asset:createHull(request.kind,detail)};
    case "facility":return {key,type,asset:createFacility(request.kind,detail)};
    case "component":return {key,type,asset:createEquipment(request.id,detail)};
    case "deck":return {key,type,asset:createDecks(request.kind,request.points,detail)};
  }
}

export function meshBuffers(result:ModelResult):Transferable[] {
  const meshes=result.type==="deck"?[result.asset]
    :result.type==="component"?[result.asset.model]
    :[result.asset.body,...result.asset.moving.map(j=>j.model)];
  return meshes.flatMap(m=>[m.vertices.buffer,m.indices.buffer]);
}

function pose(p:Pose):Pose {
  return new Pose(Vec3.from(p.position),Vec3.from(p.x),Vec3.from(p.y),Vec3.from(p.z),p.scale);
}

/** Structured cloning transfers the typed arrays intact and strips class
 * prototypes. Rebuild only the few small transforms, never vertex data. */
export function restoreRig(result:ModelResult):void {
  if(result.type==="deck")return;
  if(result.type==="component"){
    const e=result.asset;
    if(e.emitter)e.emitter=Vec3.from(e.emitter);
    return;
  }
  if(result.type==="station"){
    const s=result.asset;
    s.berths=s.berths.map(pose);
    s.hangars=s.hangars.map(pose);
    s.projectors=s.projectors.map(pose);
  }
  const a=result.asset;
  a.moving=a.moving.map(j=>new Joint(j.model,pose(j.mount),j.action));
  for(const port of a.ports)port.position=Vec3.from(port.position);
}
