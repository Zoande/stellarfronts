import { STAR_TYPES, type StarData } from "../data/StarMap";
import {
  DEFAULT_ORBIT_EPOCH_MS, getPlanetSystemPosition, getPlanetSystemOrbitRadius,
  getPlanetVisualDiameter, getSystemOrbitLayout,
} from "../data/SystemCoordinates";
import type { PlanetState } from "../data/Economy";
import type { HyperlaneExitPoint } from "../game/GameplayTypes";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { cityCoverage, type Frame } from "./Frame";
import { drawAperture, type Transit } from "./Hyperlane";
import { ORIGIN, smooth, type RGB } from "./math";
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

/** Owned by the flight so that a late response never replaces or dims the star. */
export function drawSun(f:Frame,star:StarData,mix:number):void {
  if(mix<=0)return;
  const radius=solarRadius(star);
  f.star(ORIGIN,radius,star.type,star.id,mix);
  const c=f.camera;
  const p=c.project(ORIGIN);
  if(p){
    const size=c.focal*radius/p.depth;
    if(size<12)f.sprite(ORIGIN,19,STAR_TYPES[star.type].color,mix*smooth(12,2,size),"star");
  }
}

export class Solar {
  private bodies:VisualObject[]=[];
  private radii:number[]=[];
  private portals:VisualObject[]=[];

  constructor(private index:SpatialIndex) {}

  update(star:StarData,exits:readonly HyperlaneExitPoint[],year:number):readonly VisualObject[] {
    const layout=getSystemOrbitLayout(star.type);
    const epoch=orbitalClock(year);
    this.bodies.length=this.radii.length=this.portals.length=0;
    this.bodies.push(this.index.put("star",star.id,ORIGIN,solarRadius(star)));
    for(const [i,p] of star.system.planets.entries()){
      // Some planets are known out of order. Always defer to the persisted
      // orbit radius and phase rather than spacing them by the visible count.
      const center=getPlanetSystemPosition(p,i,epoch,layout);
      this.radii.push(getPlanetSystemOrbitRadius(p,i,layout));
      this.bodies.push(this.index.put("planet",p.id,center,getPlanetVisualDiameter(p)*.5));
    }
    for(const exit of exits){
      this.portals.push(this.index.put("hyperlane",exit.starId,exit.systemPosition,1.6));
    }
    return this.bodies;
  }

  draw(f:Frame,star:StarData,states:readonly PlanetState[],mix:number,cinematic:boolean,traffic?:ReadonlyMap<number,Transit>):void {
    if(mix<=0)return;
    const c=f.camera;
    const tactical=cinematic?0:mix*smooth(10,78,c.radius);
    const orbitColor:RGB=[.178,.396,.61];
    for(const [i,p] of star.system.planets.entries()){
      const {position,radius}=this.bodies[i+1]; // The star occupies slot zero.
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
    for(const portal of this.portals)drawAperture(f,portal,mix,cinematic,traffic?.get(Number(portal.id)));
  }
}
