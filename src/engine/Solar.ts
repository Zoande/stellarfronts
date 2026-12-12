import { STAR_TYPES, type StarData } from "../data/StarMap";
import {
  DEFAULT_ORBIT_EPOCH_MS, getPlanetSystemPosition, getPlanetSystemOrbitRadius,
  getPlanetVisualDiameter, getSystemOrbitLayout, SYSTEM_HYPERLANE_EXIT_MARKER_Y,
} from "../data/SystemCoordinates";
import type { PlanetState } from "../data/Economy";
import type { HyperlaneExitPoint } from "../game/GameplayTypes";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { cityCoverage, type Frame } from "./Frame";
import { ORIGIN, smooth, TAU, Vec3, type RGB } from "./math";
import type { SpatialIndex, VisualObject } from "./SpatialIndex";

/** Respect the orbit spacing reserved for each class by the simulation. */
export function solarRadius(star:Pick<StarData,"type">):number {
  const config=STAR_TYPES[star.type];
  switch(config.kind){
    case "red-giant":return 6.05;
    case "pulsar":return .83;
    case "neutron-star":return .72;
    case "black-hole":return 1.32;
    case "brown-dwarf":return config.systemDiameter*.5;
    default:return config.systemDiameter*.575;
  }
}

export function orbitalClock(year:number):number {
  return DEFAULT_ORBIT_EPOCH_MS+(year-GAME_START_YEAR)*GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY;
}

export class Solar {
  private planets:VisualObject[]=[];
  private radii:number[]=[];
  private portals:VisualObject[]=[];

  constructor(private index:SpatialIndex) {}

  update(star:StarData,exits:readonly HyperlaneExitPoint[],year:number):void {
    const layout=getSystemOrbitLayout(star.type);
    const epoch=orbitalClock(year);
    this.index.put("star",star.id,ORIGIN,solarRadius(star));
    this.planets.length=this.radii.length=this.portals.length=0;
    for(const [i,p] of star.system.planets.entries()){
      // Some planets are known out of order. Always defer to the persisted
      // orbit radius and phase rather than spacing them by the visible count.
      const center=getPlanetSystemPosition(p,i,epoch,layout);
      this.radii.push(getPlanetSystemOrbitRadius(p,i,layout));
      this.planets.push(this.index.put("planet",p.id,center,getPlanetVisualDiameter(p)*.5));
    }
    for(const exit of exits){
      this.portals.push(this.index.put("hyperlane",exit.starId,
        {...exit.systemPosition,y:SYSTEM_HYPERLANE_EXIT_MARKER_Y},1.6));
    }
  }

  draw(f:Frame,star:StarData,states:readonly PlanetState[],mix:number,cinematic:boolean):void {
    if(mix<=0)return;
    const c=f.camera;
    const solar=solarRadius(star);
    f.star(ORIGIN,solar,star.type,star.id,mix);
    const tactical=cinematic?0:mix*smooth(10,78,c.radius);
    const orbitColor:RGB=[.178,.396,.61];
    for(const [i,p] of star.system.planets.entries()){
      const {position,radius}=this.planets[i];
      const details=states.find(s=>s.id===p.id);
      const cities=cityCoverage(details?.population??0,details?.isHabited??p.isHabited??false);
      f.planet(position,radius,p.type,p.id,cities,mix);
      const extent=c.extent(position,radius);
      if(extent>0 && extent<11){
        // A small rim glint keeps distant planets readable during the flight.
        f.sprite(position,4.1+extent,[.368,.642,.941],.34*mix*smooth(11,2,extent));
      }
      if(tactical>0){
        f.circle(ORIGIN,this.radii[i],orbitColor,.84,.128*tactical);
        if(cities>0 && extent>0){
          f.sprite(position,Math.max(11,extent*2.7),[.053,.92,.75],.096*tactical);
        }
      }
    }
    const p=c.project(ORIGIN);
    if(p){
      const size=c.focal*solar/p.depth;
      if(size<12)f.sprite(ORIGIN,19,STAR_TYPES[star.type].color,mix*smooth(12,2,size),"star");
    }
    for(const portal of this.portals)this.portal(f,portal,mix,cinematic);
  }

  /** Inclined arcs, ion streaks and a broken ring mark the lane plane without
   * introducing a physical object or changing the server's departure point. */
  private portal(f:Frame,item:VisualObject,alpha:number,cinematic:boolean):void {
    const pos=item.position;
    const px=f.camera.extent(pos,item.radius);
    if(!px)return;
    const dir=new Vec3(pos.x,0,pos.z).normalized();
    const right=new Vec3(dir.z,0,-dir.x);
    const up=new Vec3(0,1,0);
    const aqua:RGB=[.069,.531,1],pale:RGB=[.34,.919,1];
    const t=f.time*.4+Number(item.id);
    f.sprite(pos,Math.max(10,px*2.3),aqua,alpha*.245);
    f.sprite(pos,Math.max(15,px*2.5),pale,alpha*.59,"jump");
    if(!cinematic){
      const foot=pos.subtract(up.scale(pos.y));
      f.circle(foot,1.57,aqua,.83,alpha*.35,true);
      f.line(foot,pos,aqua,1,alpha*.387);
    }
    if(px<4)return;
    const count=Math.floor(Math.min(96,18+px));
    const at=(theta:number)=>right.scale(Math.cos(theta)*1.227).add(up.scale(Math.sin(theta)*1.227));
    for(let i=0;i<count;i++){
      const a=i/count*TAU;
      const power=Math.sin(a*3+t);
      const edge=at(a);
      if(power>.01){
        f.line(pos.add(edge),pos.add(at((i+1)/count*TAU)),aqua,1.14,alpha*power,.84);
      }
      if(i%3===0){
        const phase=(i*.2791+f.time*.59)%1;
        const tail=pos.add(edge.scale(1-phase*.71)).add(dir.scale(phase*3));
        f.line(tail,tail.add(dir.scale(.46)),pale,.871,alpha*.51*Math.sin(phase*Math.PI),.721);
      }
    }
  }
}
