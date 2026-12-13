import { createDefaultShipDesign, type ShipDesign } from "../data/ShipDesigns";
import { createFacility } from "./models/Facilities";
import { createStation, type Station } from "./models/Stations";
import type { StarbaseBuildingKind, StarbaseLevel, StarbaseShipKind } from "../data/Starbase";
import { DEFAULT_PAINT, type Frame } from "./Frame";
import { clamp, Pose, type RGB, Vec3 } from "./math";
import { createHull, DECKS } from "./models/Hulls";
import { distantHull } from "./models/Profiles";
import { createDecks, createEquipment, type Equipment } from "./models/Equipment";
import { selected, shipHardpoints, type Hardpoint, type SlotSelection } from "./models/Loadout";
import type { Assembly, Detail } from "./models/Kit";
import type { Model } from "./models/Geometry";

export interface ShipSource {
  kind: StarbaseShipKind;
  hull: Assembly;
  sockets?: Model;
  parts: { point: Hardpoint; component?: Equipment }[];
  detail: Detail;
}
export interface VehicleStyle {
  paint?: RGB;
  damage?: number;
  selected?: SlotSelection;
  thrust?: number;
  boosted?: boolean;
  phase?: number;
  /** Cosmetic yaw relative to the bow, in radians. */
  bearing?: number;
  highlight?: number;
}

export interface Yard {
  slot: number;
  kind: StarbaseShipKind;
  fraction: number;
  design?: ShipDesign;
}

export interface StationStyle extends VehicleStyle {
  selectedBerth?: number;
  buildings?: readonly (StarbaseBuildingKind | null)[];
  progress?: number;
  construction?: { slot?: number; fraction: number; building?: StarbaseBuildingKind };
  shipyards?: readonly Yard[];
}

export function detailFor(pixels:number,quality:number):Detail {
  if (pixels<20 || (quality===0 && pixels<64)) return 0;
  if (pixels<(quality>2 ? 64 : quality>1 ? 93 : 146)) return 1;
  return 2;
}

export function drawAssembly(frame:Frame,asset:Assembly,pose:Pose,paint:RGB,damage=0,highlight=0,phase=0):void {
  frame.model(asset.body,pose,paint,damage,highlight);
  for(const joint of asset.moving){
    const t=frame.settings.motion?frame.time+phase:0;
    frame.model(joint.model,pose.compose(joint.mount).compose(joint.motion(t)),paint,damage,highlight);
  }
}

/** Cache geometry by actual source, never by unit ID, faction or world size.
 * A bounded list retains assembled layouts for common designs. Switching out
 * one component only changes the list of references and its transform. */
export class SystemAssetRegistry {
  private readonly stations=new Map<string,Station>();
  private readonly facilities=new Map<string,Assembly>();
  private readonly hulls=new Map<string,Assembly>();
  private readonly parts=new Map<string,Equipment>();
  private readonly decks=new Map<string,Model>();
  private readonly profiles=new Map<StarbaseShipKind,ShipSource>();
  private readonly defaults=new Map<StarbaseShipKind,ShipDesign>();
  private readonly designs=new Map<string,ShipSource>();

  defaultDesign(kind:StarbaseShipKind):ShipDesign {
    let source=this.defaults.get(kind);
    if(!source){
      source=createDefaultShipDesign(0,kind);
      this.defaults.set(kind,source);
    }
    return source;
  }

  equipment(moduleId:string,detail:Detail):Equipment {
    const key=moduleId+detail;
    let asset=this.parts.get(key);
    if(!asset){
      asset=createEquipment(moduleId,detail);
      this.parts.set(key,asset);
    }
    return asset;
  }

  distantShip(kind:StarbaseShipKind):ShipSource {
    let source=this.profiles.get(kind);
    if(!source){
      const reference=this.ship(kind,0);
      source={kind,detail:0,hull:distantHull(kind,reference.hull),parts:[]};
      this.profiles.set(kind,source);
    }
    return source;
  }

  ship(kind:StarbaseShipKind,detail:Detail,loadout?:ShipDesign|null):ShipSource {
    const design=loadout?.shipKind===kind ? loadout : this.defaultDesign(kind);
    const key=kind+detail;
    let hull=this.hulls.get(key);
    if(!hull){
      hull=createHull(kind,detail);
      this.hulls.set(key,hull);
    }
    const deckKey=key+"|"+design.weaponSectionModuleIds.join(",");
    const variant=detail===0?key:[deckKey,design.defenseSectionModuleIds,design.weaponModuleIds,
      design.defenseModuleIds,design.utilityModuleIds].join("|");
    let source=this.designs.get(variant);
    if(!source){
      const points=detail>0?shipHardpoints(design):[];
      let sockets=this.decks.get(deckKey);
      if(detail>0&&!sockets){
        sockets=createDecks(kind,points,detail);
        if(this.decks.size>=96)this.decks.delete(this.decks.keys().next().value!);
        this.decks.set(deckKey,sockets);
      }
      source={kind,hull,sockets,detail,parts:points.map(point=>({
        point,component:point.moduleId?this.equipment(point.moduleId,detail):undefined,
      }))};
      if(this.designs.size>=256)this.designs.delete(this.designs.keys().next().value!);
      this.designs.set(variant,source);
    }
    return source;
  }

  /** Size is the desired diameter in the caller's coordinates. */
  shipPose(source:ShipSource,pose:Pose,size:number):Pose {
    return pose.scaled(size/(source.hull.body.radius*2));
  }

  drawShip(frame:Frame,source:ShipSource,pose:Pose,style:VehicleStyle={}):void {
    const {paint=DEFAULT_PAINT,damage=0,selected:slot,phase=0,thrust=0,highlight=0}=style;
    drawAssembly(frame,source.hull,pose,paint,damage,highlight,phase);
    if(source.sockets)frame.model(source.sockets,pose,paint,damage,highlight);
    for(const {point,component} of source.parts){
      const isSelected=selected(point,slot);
      const mount=pose.compose(point.mount);
      const pivot=point.kind==="weapon" && style.bearing ? mount.yaw(style.bearing):mount;
      if(component)frame.model(component.model,pivot,paint,damage,isSelected?.89:highlight);
      if(isSelected){
        const center=pivot.move(0,.38,0).position;
        const radius=frame.camera.extent(center,pivot.scale);
        frame.sprite(center,Math.max(14,radius),[.044,.752,1],1.2,"reticle");
        frame.sprite(center,Math.max(11,radius*1.6),[.029,.469,1],.86);
      }
    }
    if(!source.detail && !thrust)return;
    const power=clamp(thrust,0,1.8);
    const axis=pose.z.scale(-1);
    const boosted=!!style.boosted;
    const glow:RGB=boosted?[.418,.09,1]:[.048,.441,1];
    const clock=frame.settings.motion?frame.time:0;
    for(const port of source.hull.ports){
      const origin=pose.apply(port.position);
      const size=port.radius*pose.scale;
      const offset=phase+port.position.x*1.93+port.position.y;
      const ripple=frame.settings.motion?Math.sin(clock*19+offset)*.046+Math.sin(clock*7.1+offset)*.026:0;
      const length=(.81+4.96*power)*(1+ripple);
      const px=frame.camera.extent(origin,size*(length+1))/(length+1);
      if(px<.2)continue;
      const near=px>.92 && power>.076;
      frame.sprite(origin,px*3.1+1,glow,(near?.443+.23*power:.647+.58*power)*(1+ripple));
      if(near){
        frame.sprites.push({style:"exhaust",center:origin,size,direction:axis,power,length,phase:offset,boosted});
      }
    }
  }

  /** Position for launching an effect from the exact fitted projector. */
  shipEmitter(source:ShipSource,pose:Pose,index:number,bearing=0):Vec3 {
    const mount=source.parts.find(p=>p.point.kind==="weapon" && p.point.index===index);
    if(!mount?.component?.emitter){
      const deck=DECKS[source.kind][0];
      return deck?pose.compose(deck.anchor).move(0,.4,0).position:pose.position;
    }
    return pose.compose(mount.point.mount).yaw(bearing).apply(mount.component.emitter);
  }

  station(level:StarbaseLevel,detail:Detail):Station {
    const key=level+detail;
    let asset=this.stations.get(key);
    if(!asset){
      asset=createStation(level,detail);
      this.stations.set(key,asset);
    }
    return asset;
  }

  facility(kind:StarbaseBuildingKind,detail:Detail):Assembly {
    const key=kind+detail;
    let asset=this.facilities.get(key);
    if(!asset){
      asset=createFacility(kind,detail);
      this.facilities.set(key,asset);
    }
    return asset;
  }

  drawStation(frame:Frame,asset:Station,pose:Pose,style:StationStyle={}):void {
    const {paint=DEFAULT_PAINT,damage=0,highlight=0,phase=0,progress=1,buildings=[],construction,shipyards=[]}=style;
    const clock=frame.settings.motion?frame.time+phase:0;
    const amber:RGB=[1,.314,.048],blue:RGB=[.091,.616,1];
    drawAssembly(frame,asset,pose,paint,damage,highlight,phase);
    if(asset.detail>0){
      const battery=this.equipment("weapon_laser_cannon_medium",asset.detail);
      for(const socket of asset.projectors){
        frame.model(battery.model,pose.compose(socket),paint,damage);
      }
    }
    asset.berths.forEach((mount,index)=>{
      const socket=pose.compose(mount);
      const selected=index===style.selectedBerth;
      const project=construction?.slot===index?construction:null;
      const module=project?.building??buildings[index];
      if(module && (asset.detail>0 || module==="solarArray" || module==="shipyard")){
        const shape=this.facility(module,asset.detail);
        const scale=project?.building ? (.29+.71*clamp(project.fraction)):1;
        drawAssembly(frame,shape,socket.scaled(scale),paint,damage,selected?.91:0,phase+index);
      }
      if(selected){
        const center=socket.move(0,module?.641:.19,0).position;
        const radius=frame.camera.extent(center,socket.scale);
        frame.sprite(center,Math.max(15,radius*1.41),blue,1.3,"reticle");
        frame.light(center,blue,socket.scale*1.9,1.49);
      }
      const strobe=clamp(Math.sin(clock*2.35+index*2.5)*7-5);
      if(strobe>0&&asset.detail>0){
        frame.sprite(socket.move(.46,.748,-.447).position,6,[1,.043,.005],strobe*1.41);
      }
      if(project)this.workLights(frame,socket,1.14,clock,project.fraction);
    });

    if(progress<1 || construction?.slot===undefined && construction){
      this.workLights(frame,pose,asset.radius*.813,clock,progress<1?progress:construction!.fraction);
    }
    if(!asset.detail)return;
    for(const shipyard of shipyards){
      const mount=asset.berths[shipyard.slot];
      if(!mount || buildings[shipyard.slot]!=="shipyard")continue;
      const berth=pose.compose(mount).move(0,.587,.816);
      const source=this.ship(shipyard.kind,asset.detail===2?1:0,shipyard.design);
      const size=1.36*(.38+.62*shipyard.fraction);
      this.drawShip(frame,source,this.shipPose(source,berth,size),{paint});
      this.workLights(frame,berth,.956,clock,shipyard.fraction);
    }
    if(asset.detail===2&&progress>=1&&frame.settings.motion){
      // Service craft leave the bays, bank around the rim, then fall below it.
      for(let i=0;i<asset.hangars.length;i++){
        const origin=pose.compose(asset.hangars[i]);
        const t=(clock*.041+i*.414)%1;
        const arc=Math.sin(t*Math.PI);
        const path=origin.move(Math.sin(t*5.7)*arc*2.63,arc*.917,arc*2.513);
        const previous=origin.move(Math.sin((t-.028)*5.7)*arc*2.63,arc*.917-.031,arc*2.41);
        const projected=frame.camera.extent(path.position,pose.scale*.084);
        if(projected<.35)continue;
        frame.sprite(path.position,projected*1.661,i%2?blue:amber,.821,"star");
        frame.line(previous.position,path.position,blue,.96,.46,.39);
      }
    }
  }

  private workLights(frame:Frame,pose:Pose,radius:number,clock:number,progress:number):void {
    const r=radius*pose.scale;
    const height=radius*(clamp(progress)-.44)*1.413;
    const center=pose.move(0,height,0).position;
    const blue:RGB=[.047,.611,1];
    frame.circle(center,r,blue,1.2,.53,true);
    const root=pose.move(0,height,0);
    for(let i=0;i<4;i++){
      const drone=root.yaw(clock*.472+i*Math.PI*.5);
      const position=drone.move(0,.135*radius,radius).position;
      const weld=drone.move(.134*radius*Math.sin(clock*1.652+i),0,radius*.577).position;
      const flash=.654+.324*Math.sin(clock*41+i*2.317);
      frame.line(position,weld,blue,.931,.46,1.289);
      frame.sprite(position,10,[1,.397,.05],1.61,"star");
      frame.sprite(weld,14,blue,flash,"spark");
    }
  }

  dispose():void {
    this.stations.clear();
    this.facilities.clear();
    this.hulls.clear();
    this.profiles.clear();
    this.parts.clear();
    this.decks.clear();
    this.defaults.clear();
    this.designs.clear();
  }
}
