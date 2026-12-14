import { getShipModuleDefinition, type ShipDesign } from "../data/ShipDesigns";
import { SHIP_MODEL_DEFINITIONS, STARBASE_MODEL_DEFINITIONS } from "../data/Starbase";
import { normalizeSystemStarbasePosition, type SystemPosition } from "../data/SystemCoordinates";
import type { ServerFleet, ServerShip, ServerStarbase, ServerStarbaseSummary } from "../game/GameProtocol";
import { getLayeredFleetFormationOffset, getFleetTacticalRadius } from "../game/tacticalFormation";
import type { SystemViewStore } from "../scenes/system/SystemViewStore";
import { DEFAULT_PAINT, type Frame } from "./Frame";
import { clamp, hashString, mix, Pose, smooth, TAU, Vec3, type RGB } from "./math";
import type { SpatialIndex, VisualObject } from "./SpatialIndex";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import type { ShieldSurface } from "./Shield";
import { stationActivity } from "./StationActivity";
import { SystemAssetRegistry, type ShipSource } from "./SystemAssetRegistry";

export interface FleetPlacement {
  id:string;
  position:SystemPosition;
  tacticalRadius:number;
}

interface PoseSample {
  position:Vec3;
  time:number;
}

interface Vehicle {
  ship:ServerShip;
  design?:ShipDesign;
  fleet:ServerFleet;
  heading:number;
  bearing:number;
  position:Vec3;
  diameter:number;
  offset:Vec3;
  phase:number;
  roll:number;
  thrust:number;
  paint:RGB;
  trail:PoseSample[];
  source?:ShipSource;
  pose?:Pose;
}

const wrap=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle));
const wear=(unit:ServerShip)=>unit.maxHull>0?clamp(1-unit.hull/unit.maxHull):0;

export class FleetLayer {
  private details=new Map<string,ServerStarbase>();
  private vehicles=new Map<string,Vehicle>();
  private actors=new Map<string,Vehicle[]>();
  private designs=new Map<string,ShipDesign>();
  private paints=new Map<number,RGB>();
  private contacts=new Map<string,Vec3>();
  private strongestShadow=0;

  constructor(
    private index:SpatialIndex,
    private assets:SystemAssetRegistry,
    private store:SystemViewStore,
  ){this.refresh();}

  setStation(id:string,base:ServerStarbase|null):void {
    if(base)this.details.set(id,base);
    else this.details.delete(id);
  }

  stationDetail(id:string):ServerStarbase|undefined { return this.details.get(id); }

  private paint(id:number):RGB {
    return this.paints.get(id)??DEFAULT_PAINT;
  }

  /** Reconcile membership on payload changes. Continuous transforms, banking
   * and the trail history belong to the stable server ship ID. */
  refresh():void {
    this.paints=new Map(this.store.getFactions().map(f=>[f.id,f.color]));
    this.designs=new Map(this.store.getShipDesigns().map(d=>[d.id,d]));
    const live=new Map<string,Vehicle>();
    this.actors.clear();
    for(const fleet of this.store.getFleets()){
      if(fleet.phase==="jumpingHyperlane"||fleet.phase==="missingInAction"||fleet.combatStatus==="destroyed")continue;
      const ships=this.store.getShipsForFleet(fleet.id);
      const group:Vehicle[]=[];
      for(const ship of ships){
        // A redacted unit has unknown health represented by zero maxima.
        if(ship.maxHull>0&&ship.hull<=0)continue;
        const def=SHIP_MODEL_DEFINITIONS[ship.shipKind];
        if(!def)continue;
        const diameter=ships.length>1?def.tacticalTargetSize:def.systemTargetSize;
        const offset=ships.length===1?new Vec3():Vec3.from(getLayeredFleetFormationOffset(fleet.shipIds,ship.id));
        const old=this.vehicles.get(ship.id);
        const phase=(hashString(ship.id)%10403)/10403*TAU;
        const vehicle:Vehicle={
          ship,design:ship.designId?this.designs.get(ship.designId):undefined,fleet,diameter,offset,phase,
          paint:this.paint(ship.ownerId),heading:old?.heading??Math.PI*.79,bearing:old?.bearing??0,
          position:old?.position??new Vec3(NaN,0,0),roll:old?.roll??0,thrust:old?.thrust??0,trail:old?.trail??[],
        };
        live.set(ship.id,vehicle);
        group.push(vehicle);
      }
      this.actors.set(fleet.id,group);
    }
    this.vehicles=live;
    for(const id of this.details.keys())if(!this.store.getStarbaseById(id))this.details.delete(id);
  }

  update(f:Frame,placements:readonly FleetPlacement[]):void {
    this.contacts.clear();
    for(const fleet of placements){
      const o=this.index.put("fleet",fleet.id,fleet.position,fleet.tacticalRadius||getFleetTacticalRadius(1));
      this.contacts.set(fleet.id,o.position);
    }
    for(const b of this.store.getStarbases()){
      const center=normalizeSystemStarbasePosition(b.systemPosition);
      const diameter=STARBASE_MODEL_DEFINITIONS[b.level].targetSize;
      const growth=b.status==="building"?.49+.51*clamp(b.buildProgress):1;
      const o=this.index.put("starbase",b.id,center,diameter*.5*growth);
      this.contacts.set(b.id,o.position);
    }
    for(const v of this.vehicles.values()){
      const center=this.contacts.get(v.fleet.id);
      if(!center)continue;
      const previous=v.position;
      const next=center.add(v.offset);
      const d=next.subtract(previous);
      const distance=d.length();
      const snap=!Number.isFinite(distance)||distance>6;
      const chasing=!!(v.fleet.movementPlan||v.fleet.orbitTargetPlanetId||v.fleet.stationaryPlanetId);
      const k=1-Math.exp(-11*f.delta);
      v.position=chasing||snap?next:Vec3.lerp(previous,next,k);
      const motion=v.position.subtract(previous);
      const speed=snap?0:motion.length()/Math.max(.0001,f.delta);
      const aim=v.fleet.currentTargetId?this.contacts.get(v.fleet.currentTargetId):null;
      const target=aim?.subtract(v.position);
      let turn=0;
      if(speed>.015 || target){
        const delta=speed>.015?motion:target!;
        if(Math.hypot(delta.x,delta.z)>.00001){
          turn=wrap(Math.atan2(delta.x,delta.z)-v.heading);
          v.heading+=turn*(1-Math.exp(-7.1*f.delta));
        }
      }
      const bearing=target?wrap(Math.atan2(target.x,target.z)-v.heading):0;
      v.bearing+=wrap(bearing-v.bearing)*k;
      const enabled=!v.ship.disabled&&!v.ship.subsystemState?.engineDisabled;
      v.roll=mix(v.roll,f.settings.motion?clamp(-turn*.56,-.334,.334):0,k);
      v.thrust=mix(v.thrust,enabled?clamp(.19+Math.sqrt(speed)*.71,0,v.fleet.darkMatterBoostActive?1.8:1.04):0,k);
      if(snap||!enabled)v.trail.length=0;
      this.index.put("ship",v.ship.id,v.position,v.diameter*.5,v.fleet.id);
      v.source=v.pose=undefined;
    }
  }

  /** The tactical envelope leaves room for neighbours and is much larger
   * than a lone hull. Keep fleet selection but frame its actual visible ship. */
  inspectionTarget(object:VisualObject):VisualObject {
    if(object.role!=="fleet")return object;
    const group=this.actors.get(object.id);
    if(group?.length!==1 || group[0].fleet.shipIds.length!==1)return object;
    return this.index.get("ship",group[0].ship.id)??object;
  }

  center(id:string):Vec3|undefined {
    return this.vehicles.get(id)?.position??this.contacts.get(id);
  }

  /** Resolve the struck unit from this frame's visible formation. Older
   * contacts describe only a fleet. In that case prefer the one matching
   * recent shield timestamp, or leave the flash at the fleet position. */
  shieldSurface(actor:string,at:number,shipId?:string): (ShieldSurface & {id:string})|undefined {
    const group=this.actors.get(actor);
    if(group){
      let v:Vehicle|undefined;
      if(shipId)v=this.vehicles.get(shipId);
      else if(group.length===1)v=group[0];
      else{
        let best=12000;
        for(const candidate of group){
          const year=candidate.ship.lastShieldDamageAtYear;
          if(year==null)continue;
          const dt=Math.abs(year-at)*GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY;
          if(dt===best)v=undefined;
          else if(dt<best){best=dt;v=candidate;}
        }
      }
      if(!v||v.fleet.id!==actor||!this.index.get("ship",v.ship.id))return;
      return {id:v.ship.id,kind:v.ship.shipKind,pose:Pose.at(v.position,v.diameter*.5).yaw(v.heading).roll(v.roll)};
    }
    const base=this.store.getStarbaseById(actor);
    const item=this.index.get("starbase",actor);
    if(base && item)return {id:actor,kind:base.level,pose:Pose.at(item.position,item.radius)};
  }

  /** Bind a gameplay visual effect to a mounted component when the server
   * supplied enough information. Distant ships can use their hull's deck. */
  emitter(actor:string,shipId:string|null|undefined,fx:string,seed:number):Vec3|undefined {
    const group=this.actors.get(actor);
    const v=(shipId?this.vehicles.get(shipId):undefined)??(group?.length?group[seed%group.length]:undefined);
    if(v?.source && v.pose){
      const matches=v.source.parts.filter(({point})=>{
        if(point.kind!=="weapon"||!point.moduleId)return false;
        const mount=getShipModuleDefinition(point.moduleId)?.weaponMount;
        return mount && (fx===(mount.id??mount.kind)||fx===mount.attackClass);
      });
      const slot=matches.length?matches[seed%matches.length].point.index:0;
      return this.assets.shipEmitter(v.source,v.pose,slot,v.bearing);
    }
    if(v)return v.position;
    const base=this.store.getStarbaseById(actor);
    const item=this.index.get("starbase",actor);
    if(base && item){
      const station=this.assets.flightStation(base.level,7,0,{});
      if(station.projectors.length){
        return Pose.at(item.position,item.radius/station.radius).compose(station.projectors[seed%station.projectors.length]).position;
      }
    }
    return this.center(actor);
  }

  draw(f:Frame,alpha:number,selection:ReadonlySet<string>,highlight:string|undefined,cinematic:boolean):void {
    if(alpha<=.001)return;
    this.strongestShadow=0;
    // Keep silhouettes attached to their actual orbits while resolving
    // them from distant signal lights, just as in free flight.
    const formation=smooth(.08,.84,alpha);
    for(const b of this.store.getStarbases())this.drawStation(f,b,alpha,formation,highlight,cinematic);
    for(const v of this.vehicles.values()){
      const item=this.index.get("ship",v.ship.id);
      if(!item)continue;
      const px=f.camera.extent(item.position,item.radius);
      if(!px)continue;
      const anchor=selection.has(v.fleet.id);
      const active=!cinematic&&(anchor||item.key===highlight);
      const damage=wear(v.ship);
      const fire=v.ship.disabled||damage>.56;
      const light:RGB=fire?[1,.184,.042]:v.paint;
      if(px<4){
        f.sprite(item.position,Math.max(3,px*2.7),light,alpha*(active?.71:.344),"glow");
      }
      if(formation<.01||px<.46)continue;
      const source=v.source=this.assets.flightShip(v.ship.shipKind,px,f.settings.detail,v.design,f.captureScale);
      const pose=v.pose=this.assets.shipPose(source,Pose.at(item.position).yaw(v.heading).roll(v.roll),v.diameter*formation);
      this.assets.drawShip(f,source,pose,{
        paint:v.paint,damage,phase:v.phase,thrust:v.thrust,boosted:v.fleet.darkMatterBoostActive,
        // Fade the tactical wash before it masks the livery or damage.
        highlight:active?.258*(1-smooth(12,66,px)):0,bearing:v.bearing,
      });
      this.shadow(f,item,px);
      if(px>1.92&&source.hull.ports.length)this.trail(f,v,pose,source);
      if(fire&&px>6)this.sparks(f,v,px);
    }
  }

  private shadow(f:Frame,item:VisualObject,px:number):void {
    if(!f.settings.shadows||px<12||px<this.strongestShadow)return;
    const c=f.camera;
    const p=c.project(item.position);
    if(!p||Math.hypot(p.x-c.width*.5,p.y-c.height*.5)>Math.max(px*.87,c.height*.594))return;
    this.strongestShadow=px;
    f.shadowFocus={center:item.position,radius:item.radius*1.14};
  }

  private drawStation(f:Frame,b:ServerStarbaseSummary,alpha:number,formation:number,highlight:string|undefined,cinematic:boolean):void {
    const o=this.index.get("starbase",b.id);
    if(!o)return;
    const px=f.camera.extent(o.position,o.radius*1.22)/1.22;
    if(!px)return;
    if(formation<.01){
      f.sprite(o.position,Math.max(4,px),this.paint(b.ownerId),alpha);
      return;
    }
    const style=stationActivity(b,this.details.get(b.id),id=>this.designs.get(id));
    const model=this.assets.flightStation(b.level,px,f.settings.detail,style,f.captureScale);
    style.paint=this.paint(b.ownerId);
    style.highlight=!cinematic&&highlight===o.key?.18*(1-smooth(24,92,px)):0;
    this.assets.drawStation(f,model,Pose.at(o.position,o.radius*formation/model.radius),style);
    this.shadow(f,o,px);
  }

  private trail(f:Frame,v:Vehicle,pose:Pose,source:ShipSource):void {
    const points=v.trail;
    if(!f.settings.motion){points.length=0;return;}
    const boosted=v.fleet.darkMatterBoostActive;
    const tint:RGB=boosted?[.516,.109,.995]:[.048,.441,1];
    const ports=source.hull.ports;
    const local=ports.reduce((sum,p)=>sum.add(p.position),new Vec3()).scale(1/ports.length);
    const tip=pose.apply(local);
    const now=f.time;
    const life=boosted?1.85:1.34;
    while(points.length && (now-points[0].time>life||points.length>32))points.shift();
    const last=points.at(-1);
    if(last && Vec3.distance(tip,last.position)>v.diameter*3.2)points.length=0;
    if(v.thrust>.249 && (!last||now-last.time>=.046&&Vec3.distance(last.position,tip)>.013)){
      points.push({position:tip,time:now});
    }
    for(let i=1;i<points.length;i++){
      const point=points[i];
      const power=clamp(1-(now-point.time)/life);
      f.line(points[i-1].position,point.position,tint,.31+power*1.47,power**2*.63,1.19);
    }
    if(points.length && v.thrust>.249)f.line(points.at(-1)!.position,tip,tint,1.49,.61,1.17);
  }

  private sparks(f:Frame,v:Vehicle,px:number):void {
    if(!f.settings.motion || !v.pose)return;
    const heat:RGB=[1,.189,.018];
    const center=v.pose.move(.46,.51,-1.23).position;
    const power=.36+.26*Math.cos(f.time*17+v.phase);
    f.sprite(center,Math.min(49,px*.31),heat,power);
    for(let i=0;i<5;i++){
      const t=(f.time*1.357+i*.419+v.phase)%1;
      const dir=new Vec3(Math.sin(i*2.9)*.26,.19,-.37).scale(v.diameter*t);
      const p=center.add(dir);
      f.line(p,p.add(dir.scale(.114)),heat,.82,(1-t)**2*1.47,.81);
    }
  }
}
