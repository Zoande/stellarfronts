import type { NebulaRegion } from "../data/Nebula";
import { STAR_TYPES, StarType, type StarData } from "../data/StarMap";
import { GALAXY_SCALE, type Flight } from "./Flight";
import type { Frame } from "./Frame";
import { clamp, mix, smooth, tint, Vec3, type RGB } from "./math";
import { Territory } from "./Territory";

const unexplored:RGB=[.26,.43,.58];
const lane:RGB=[.18,.44,.69];
const destination:RGB=[.16,.975,.76];
const gold:RGB=[1,.75,.291];

export interface MapState {
  visible:Set<number>|null;
  known:Set<number>|null;
  hover?:number;
  targets?:ReadonlySet<number>;
  lanes?:boolean;
  core?:boolean;
  ownership?:boolean;
  stars?:boolean;
  cinematic?:boolean;
}

/** The map has no private copy of simulation data. Newly discovered systems
 * and routes use the geometry and intelligence supplied by the match. */
export class GalacticMap {
  private territory?:Territory;
  private regions=new Map<number,NebulaRegion>();
  private points:Vec3[]=[];
  constructor(
    readonly stars:StarData[],
    readonly lanes:ReadonlyArray<readonly [number,number]>,
    readonly nebulae:NebulaRegion[],
  ){
    for(const region of nebulae){
      for(const id of region.starIds)this.regions.set(id,region);
    }
  }

  updateOwnership(owners:number[],colors:RGB[],known:Set<number>|null):void {
    const ids=known?owners.map((owner,id)=>known.has(id)?owner:-1):owners;
    if(!this.territory && ids.every(id=>id<0))return;
    this.territory??=new Territory(this.stars,this.lanes);
    this.territory.update(ids,colors);
  }

  /** Pointer tolerance stays in CSS pixels, independent of resolution.
   * Deliberately do not fall through an unknown signal to a known one. */
  nearest(flight:Flight,x:number,y:number,tolerance:number):StarData|null {
    let best:StarData|null=null;
    let distance=tolerance*tolerance;
    for(const star of this.stars){
      const p=flight.camera.project(flight.galaxyPoint(star.x,star.z));
      if(!p)continue;
      const d=(p.x-x)**2+(p.y-y)**2;
      if(d<distance) {
        best=star;
        distance=d;
      }
    }
    return best;
  }

  draw(f:Frame,flight:Flight,state:MapState):void {
    const anchor=flight.star;
    const c=f.camera;
    const system=flight.systemMix;
    const map=1-system;
    if(anchor && system>0)f.horizon={x:anchor.x,z:anchor.z,mix:system,core:state.core!==false};
    const region=anchor?this.regions.get(anchor.id):undefined;
    if(region){
      f.environment=region;
      f.environmentMix=system;
    }
    // Even at the closest planetary altitude the region enclosing the
    // observer is traced in galaxy coordinates. The view looks out through
    // the same volume flown through on approach.
    for(const cloud of this.nebulae){
      const local=cloud===region;
      if(!local && map<=0)continue;
      const center=flight.galaxyPoint(cloud.centerX,cloud.centerZ);
      const radius=cloud.radiusWorld*1.38*GALAXY_SCALE;
      if(!c.extent(center,radius))continue;
      const alpha=local?mix(1,.79,system):map;
      f.clouds.push({center,radius,region:cloud,alpha});
    }
    if(!map)return;
    const tactical=!state.cinematic;
    const scale=GALAXY_SCALE;
    // Leave contrast for signals, paths and labels as they come into view.
    const exposure=mix(tactical?.28:.49,tactical?.64:1,smooth(93,787,flight.galaxyRadius));
    f.galaxy={origin:flight.galaxyOrigin,scale,opacity:map,exposure,core:state.core!==false,
      territory:tactical && state.ownership!==false?this.territory:undefined};
    const zoom=smooth(1210,156,flight.galaxyRadius);
    const known=state.known,current=state.visible;
    const chosen=flight.approaching?.id;
    const positions=this.points;
    const origin=flight.galaxyOrigin;
    for(const s of this.stars){
      const pos=positions[s.id]??=new Vec3();
      pos.x=s.x*scale+origin.x;
      pos.z=s.z*scale+origin.z;
    }
    if(tactical && state.lanes!==false){
      for(const [a,b] of this.lanes){
        const dimA=known&&!known.has(a),dimB=known&&!known.has(b);
        if(dimA&&dimB)continue;
        const p=positions[a],q=positions[b];
        if(!p||!q)continue;
        const distance=Vec3.distance(p,q);
        if(distance<.001 || !c.extent(Vec3.lerp(p,q,.5),distance*.52))continue;
        const cut=clamp(2.45*scale/distance,.018,.213);
        const focus=state.hover===a||state.hover===b;
        const opacity=map*(focus?.78:dimA||dimB?.094:mix(.154,.224,zoom));
        f.line(Vec3.lerp(p,q,cut),Vec3.lerp(q,p,cut),focus?destination:lane,
          focus?1.36:mix(.88,1.18,zoom),opacity,.25);
      }
    }
    if(state.stars===false)return;
    for(const star of this.stars){
      const id=star.id;
      const point=positions[id];
      const p=c.project(point);
      if(!p || p.x< -66 || p.y< -66 || p.x>c.width+66 || p.y>c.height+66)continue;
      const active=tactical && state.hover===id;
      const inbound=tactical && chosen===id;
      const target=tactical && state.targets?.has(id);
      const mapped=!known||known.has(id);
      const present=!current||current.has(id);
      const cfg=STAR_TYPES[star.type];
      const rich=mapped?star.color.map(v=>v*v) as [number,number,number]:unexplored;
      const color=present?rich:tint(rich,unexplored,mapped?.32:1);
      const pulse=1+Math.sin(f.time*star.galaxyPulseFrequency+id*17.73)*star.galaxyPulseAmplitude*.75;
      const energy=pulse*(mapped?(present?1.13:.78):.39)*map;
      const brightness=mapped?mix(.86,1.19,clamp(star.luminosity*.45)):.78;
      const size=mix(10.47,23.2,zoom)*clamp(Math.sqrt(c.radius/p.depth),.84,1.48)*
        (mapped?clamp(cfg.galaxyCoreScale,.73,1.23):.83)*(active||inbound?1.26:target?1.13:1);
      if(mapped && star.type===StarType.BlackHole){
        f.sprite(point,size*.416,[1,.474,.211],energy,"shock");
        f.sprite(point,size,[.41,.241,.75],energy*.21);
      }else{
        f.sprite(point,size,color,energy*brightness,"star");
        if(mapped && (star.luminosity>1.17||active)){
          f.sprite(point,size*cfg.galaxyHaloScale*1.35,color,energy*.021*brightness);
        }
        if(mapped && star.type===StarType.Pulsar){
          f.sprite(point,size*1.97,color,energy*.391,"spark");
        }
      }
      if(tactical && (target||active||inbound)){
        f.sprite(point,active||inbound?18:12.5,target?destination:gold,
          map*(active||inbound?1:.59),"reticle");
      }
    }
  }
}
