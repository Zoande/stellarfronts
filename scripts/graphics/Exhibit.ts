import type { NebulaKind, NebulaRegion } from "../../src/data/Nebula";
import { PlanetType, StarType } from "../../src/data/StarMap";
import type { StarbaseBuildingKind } from "../../src/data/Starbase";
import type { Frame } from "../../src/engine/Frame";
import { clamp, hashString, mix, ORIGIN, Pose, randomStream, TAU, Vec3 } from "../../src/engine/math";
import { SystemAssetRegistry, type ShipSource } from "../../src/engine/SystemAssetRegistry";
import type { Station } from "../../src/engine/models/Stations";
import { fieldShape, shieldImpact, type ShieldSurface } from "../../src/engine/Shield";
import { fitModel } from "../../src/engine/Framing";
import { catalogueDesign, paints, type Entry } from "./catalogue";
import { RingOrbit } from "./RingOrbit";

const installations: StarbaseBuildingKind[] = [
  "listeningStation","shipyard","solarArray","hydroponicsBay","researchAnnex",
  "alloyAssemblyDock","orbitalFabricator","mineralHarvester","logisticsDepot",
];
export const MID_TRANSIT = 54;
const identity = new Pose();
const simulation = {kind: "cruiser", fraction: .62} as const;
const gas = (kind: PlanetType) => kind === PlanetType.Gaseous || kind === PlanetType.Methane;
function cloud(kind:NebulaKind,id:number):NebulaRegion {
  return {id,kind,centerX:0,centerZ:0,radiusWorld:1,starIds:[]};
}
const veil = cloud("standard",37);
const nursery = cloud("stellarNursery",13);

/** The same rig draws the interactive object, its thumbnail and a clean
 * screenshot. The selected asset remains centred on the orbit pivot. */
export class Exhibit {
  private registry = new SystemAssetRegistry();
  private selected?: Entry;
  private ship?: ShipSource;
  private station?: Station;
  private region?: NebulaRegion;
  private ringOrbit?: RingOrbit;
  private knots: Vec3[] = [];
  private azimuth = 0;
  private tilt = 0;
  private magnification = 1;
  private first = true;
  private field?:ShieldSurface;
  private impact?:Vec3;
  private start?:number;
  private option = 0;
  transit = MID_TRANSIT;
  paint = 0;
  rotating = false;
  cinematic = false;
  thumbnail = false;

  show(entry:Entry,option=0,paint=0):void {
    const changed = this.selected !== entry;
    if (!changed && option === this.option) {
      this.paint=paint;
      return;
    }
    this.transit=MID_TRANSIT;
    this.impact=this.field=this.start=undefined;
    const wasInRing = !!this.ringOrbit;
    this.ringOrbit = entry.section==="planets" && option===4 && gas(entry.kind) ? new RingOrbit(entry.kind) : undefined;
    this.selected=entry;
    this.option=option;
    this.paint=paint;
    this.ship=this.station=undefined;
    this.region=undefined;
    if (entry.section==="ships") {
      this.ship=this.registry.ship(entry.kind,2,catalogueDesign(entry.kind,option));
    } else if (entry.section==="stations") {
      this.station=this.registry.station(entry.kind,2);
    } else if (entry.section==="nebulae") {
      const seed=hashString(entry.kind)%1088;
      this.region=cloud(entry.kind,seed);
      const rng=randomStream(seed);
      this.knots=Array.from({length:47},()=>{
        const a=rng()*TAU,r=Math.sqrt(rng())*.869;
        return new Vec3(r*Math.cos(a),(rng()-.5)*.49,r*Math.sin(a));
      });
    }
    if(changed || wasInRing || this.ringOrbit)this.reset();
  }

  reset():void {
    this.first=true;
    this.start=this.impact=undefined;
    this.magnification=1;
    this.transit=MID_TRANSIT;
    if(this.ringOrbit){
      this.azimuth=0;
      this.tilt=Math.PI*.5;
      return;
    }
    this.azimuth=this.ship?2.54:this.station?1.961:-Math.PI*.5;
    this.tilt=this.ship?.891:this.station?1.08:this.region?.901:1.381;
    if(this.selected?.kind===StarType.BlackHole)this.tilt=1.443;
  }

  rotate(x:number,y:number):void {
    this.azimuth+=x;
    this.tilt=clamp(this.tilt+y,.077,Math.PI-.077);
  }

  zoom(amount:number):void {
    this.magnification=clamp(this.magnification*Math.exp(amount),.196,2.4);
  }

  /** Intersect the actual field under the pointer. The point remains
   * attached to this model as the viewer orbits it. */
  pulse(f:Frame,x:number,y:number):boolean {
    if(!this.field)return false;
    const {pose,kind}=this.field;
    const [a,b,c]=fieldShape[kind];
    const eye=f.camera.eye, ray=f.camera.ray(x,y);
    const local=(v:Vec3)=>new Vec3(v.x/a,v.y/b,v.z/c);
    const start=local(eye);
    const direction=local(ray);
    const mid=-direction.dot(start)/direction.dot(direction);
    const nearest=start.add(direction.scale(mid));
    const disc=pose.scale**2-nearest.dot(nearest);
    if(disc<0)return false;
    const extent=Math.sqrt(disc/direction.dot(direction));
    const distance=mid>extent?mid-extent:mid+extent;
    if(distance<=0)return false;
    this.impact=eye.add(ray.scale(distance));
    this.start=f.time;
    return true;
  }

  draw=(f:Frame):void=>{
    const item=this.selected;
    if(!item)return;
    const c=f.camera;
    const small=this.thumbnail;
    // Exercise narrow and landscape framing in renderer tests.
    const short=c.height<480 && c.width/c.height>=1.13;
    const wide=short || c.width>=820 && c.width/c.height>=1.13;
    const clean=this.cinematic||small;
    const centerX=clean?.5:wide?.615:.5;
    const centerY=clean?.5:wide?.444:.386;
    const halfWidth=clean?.433:wide?.298:.43;
    const halfHeight=clean?.404:short?.278:wide?.316:.203;
    const scale=Math.min(halfHeight*c.height,halfWidth*c.width);
    const k=this.first?1:1-Math.exp(-13*f.delta);
    if(this.rotating && !small)this.azimuth+=f.delta*(this.ship||this.station?.089:.039);
    if(this.ringOrbit){
      this.ringOrbit.draw(f,this.azimuth,this.tilt,this.magnification,this.transit,k);
      this.first=false;
      return;
    }
    c.alpha=mix(c.alpha,this.azimuth,k);
    c.beta=mix(c.beta,this.tilt,k);
    c.update(c.width,c.height);
    let distance=1,minimum=1.21;
    const model=this.ship?.hull.body??this.station?.body;
    const buildings=this.station && this.option!==2?installations.slice(0,this.station.berths.length):[];
    if(model){
      const field=this.option===3 && (item.section==="ships"||item.section==="stations")?item.kind:undefined;
      this.field=field?{kind:field,pose:identity.scaled(this.station?.radius??model.radius)}:undefined;
      const subject=this.ship??{station:this.station!,registry:this.registry,style:{buildings}};
      distance=fitModel(f,subject,{centerX,centerY,halfWidth,halfHeight},field?fieldShape[field]:undefined);
      minimum=model.radius*.795;
    }else if(item.section==="planets"){
      const ring=gas(item.kind);
      distance=Math.hypot(1,c.focal/scale*(ring?1.33:1.082));
      if(ring)distance=Math.max(distance,c.focal*2.013/(c.width*halfWidth));
      // Leave space for the foreground satellite in the default view.
      if(this.option===3)distance=Math.max(distance*1.078,2.01+c.focal*1.082/(c.width*halfWidth));
    }else if(item.section==="stars"){
      const reach=item.kind===StarType.BlackHole?3.72:item.kind===StarType.Pulsar?6.86:
        item.kind===StarType.NeutronStar?3.53:1.324;
      distance=Math.hypot(1,c.focal/scale*reach*(this.option?.491:1));
    }else if(item.section==="nebulae"){
      distance=this.option?.337:Math.hypot(.779,c.focal/scale*.806);
      minimum=.06;
    }
    c.radius=mix(c.radius,Math.max(minimum,distance*this.magnification),k);
    const offset=c.right.scale((.5-centerX)*c.width/c.focal)
      .add(c.up.scale((centerY-.5)*c.height/c.focal));
    c.target=offset.scale(c.radius);
    c.update(c.width,c.height);
    this.first=false;

    f.studio=small&&!!model;
    f.sunColor=[1,.808,.65];
    f.sunPower=2.57;
    const stage=(x:number,y:number,d:number)=>c.eye.add(c.forward.scale(d))
      .add(c.right.scale((x-.5)*d*c.width/c.focal)).add(c.up.scale((.5-y)*d*c.height/c.focal));
    if(this.ship||this.station){
      const size=model!.radius;
      f.sun=c.up.scale(size*4.8).subtract(c.right.scale(size*3.47)).subtract(c.forward.scale(size*2.59));
      f.sunPower=2.62;
      f.sunColor=[1,.702,.459];
      f.shadowFocus={center:ORIGIN,radius:size*1.131};
      f.light(c.right.scale(size*.89).add(c.up.scale(size*.432)),[.146,.494,1],size*1.91,.934);
      if(!small){
        f.clouds.push({center:stage(.795,.284,201),region:veil,radius:103,alpha:.594});
        f.clouds.push({center:stage(.345,.563,191),region:nursery,radius:106,alpha:.327});
        const bottom=wide?1.407:1.258;
        f.planet(stage(.791,bottom,144),77.731,PlanetType.Grassland,"aurelia-421",.92);
        f.planet(stage(wide?.368:.188,wide?.24:.237,176),4.213,PlanetType.Barren,"vesper");
      }
      const paint=paints[this.paint].rgb;
      if(this.ship){
        this.registry.drawShip(f,this.ship,identity,{paint,thrust:small?.21:.874});
      }else if(this.station){
        const construction=this.option===1;
        this.registry.drawStation(f,this.station,identity,{
          paint,buildings,
          construction:construction?{slot:0,building:"listeningStation",fraction:.44+.28*Math.sin(f.time*.31)}:undefined,
          shipyards:construction?[{...simulation,slot:1}]:[],
        });
      }
      if(this.field){
        this.start??=f.time-.353;
        const phase=f.settings.motion?((f.time-this.start)%2.18)/2.18:.21;
        shieldImpact(f,this.field,this.impact??new Vec3(-.263,.29,.94),phase,.87);
      }
    }else if(item.section==="planets"){
      const phase=[gas(item.kind)?.971:.717,1.729,2.736][this.option]??.717;
      const elevation=item.kind===PlanetType.Methane?.375:item.kind===PlanetType.Gaseous?.693:.27;
      f.sun=new Vec3(-Math.sin(phase),elevation,-Math.cos(phase)).scale(22);
      f.sunColor=[1,.872,.73];
      f.sunPower=2.39;
      const settled=item.kind===PlanetType.Grassland||item.kind===PlanetType.Jungle||item.kind===PlanetType.Tundra;
      const id=item.kind===PlanetType.Grassland?"star-6-planet-1":"survey-"+item.kind;
      f.planet(ORIGIN,1,item.kind,id,settled?.934:0,1,gas(item.kind)?1.938:0);
      // The eclipse test stages this alignment. In a game the same
      // shader uses the actual star and the known orbiting worlds.
      if(this.option===3){
        const ring=gas(item.kind);
        const angle=ring?.345:.456;
        const sun=new Vec3(-Math.sin(angle),ring?.221:.28,-Math.cos(angle)).normalized();
        f.sun=sun.scale(22);
        f.sunRadius=ring?1.65:2.31;
        const side=sun.cross(new Vec3(0,1,0)).normalized();
        const inclination=side.cross(sun).scale(ring?-.19:-.04);
        const radial=sun.scale(ring?2.54:2.1).add(inclination);
        const theta=(clamp(this.transit,0,100)-50)*.019;
        const satellite=radial.scale(Math.cos(theta)).add(side.scale(radial.length()*Math.sin(theta)));
        f.planet(satellite,ring?.309:.243,PlanetType.Barren,"umbra-46");
      }
      if(!small)f.clouds.push({center:stage(.865,.461,40),region:veil,radius:24,alpha:.338});
    }else if(item.section==="stars"){
      f.star(ORIGIN,1,item.kind,12);
    }else if(this.region){
      f.environment=this.region;
      f.environmentMix=.39;
      f.clouds.push({center:ORIGIN,radius:1,region:this.region,alpha:1});
      for(const [i,p] of this.knots.entries()){
        const warm=i%3===0;
        const light=warm?[1,.637,.319] as const:[.434,.725,1] as const;
        const extent=c.extent(p,.034);
        if(!extent)continue;
        f.sprite(p,clamp(extent*1.59,4,34),light,.94,"star");
        if(i%6===0)f.sprite(p,clamp(extent*6,7,89),light,.112);
      }
    }
  };

  dispose():void { this.registry.dispose(); }
}
