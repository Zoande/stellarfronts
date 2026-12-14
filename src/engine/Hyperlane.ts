import type { ServerFleet } from "../game/GameProtocol";
import { GAME_DAYS_PER_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import type { Frame } from "./Frame";
import type { VisualObject } from "./SpatialIndex";
import { clamp, smooth, TAU, Vec3, type RGB } from "./math";

export interface Transit {
  strength:number;
  arriving:boolean;
  boosted:boolean;
}

export interface Aperture {
  center:Vec3;
  direction:Vec3;
  radius:number;
  opacity:number;
  seed:number;
  transit?:Transit;
}

const secondsPerYear=GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY/1000;
const blue:RGB=[.047,.521,1];
const violet:RGB=[.541,.112,1];
const ice:RGB=[.356,.989,1];
const sunrise:RGB=[1,.514,.133];

/** Age in simulation seconds from the crossing of the local end. */
export function transitStrength(arriving:boolean,age:number):number {
  return arriving?(age<0?0:1-smooth(0,4.2,age)):
    smooth(-5.4,0,age)*(1-smooth(.06,.68,age));
}

/** Read only the movement plans in the current perspective. A lost contact,
 * a new subscription or an idle fleet near a gate is not proof of a jump.
 * One envelope per exit keeps a large formation from overexposing it. */
export function laneTraffic(starId:number,year:number,fleets:readonly ServerFleet[]):Map<number,Transit>|undefined {
  let activity:Map<number,Transit>|undefined;
  for(const fleet of fleets){
    if(fleet.currentStarId!==starId || !fleet.movementPlan ||
      fleet.phase==="missingInAction" || fleet.combatStatus==="destroyed")continue;
    for(const segment of fleet.movementPlan.segments){
      if(segment.kind!=="hyperlane")continue;
      const arriving=segment.toStarId===starId;
      if(!arriving && segment.fromStarId!==starId)continue;
      const at=arriving?segment.endYear:segment.startYear;
      const age=(year-at)*secondsPerYear;
      // Light builds toward departure and dissipates after arrival. There is
      // no advance signal for vessels outside the system.
      const strength=transitStrength(arriving,age);
      if(!(strength>.002))continue;
      const exit=arriving?segment.fromStarId:segment.toStarId;
      activity??=new Map();
      if((activity.get(exit)?.strength??0)>=strength)continue;
      activity.set(exit,{strength,arriving,boosted:!!fleet.darkMatterBoostActive});
    }
  }
  return activity;
}

export function drawAperture(f:Frame,item:VisualObject,alpha:number,cinematic:boolean,transit?:Transit):void {
  const pos=item.position;
  const px=f.camera.extent(pos,item.radius*1.6)/1.6;
  if(!px || alpha<.001)return;
  const forward=new Vec3(pos.x,0,pos.z).normalized();
  if(!forward.length())return;
  const axis=new Vec3(forward.z,0,-forward.x);
  const charge=transit?.strength??0;
  const cold=transit?.boosted?violet:blue;
  const hot=transit?.arriving?sunrise:ice;
  const seed=(Number(item.id)*2.39996)%TAU;
  const t=f.settings.motion?f.time:0;
  const power=alpha*(.73+.077*Math.sin(seed+t*1.746)+charge*.64);
  f.sprite(pos,Math.max(9,px*1.915),cold,power*.097);
  f.sprite(pos,Math.max(14,px*2.32),hot,power*(.188+.367*charge),"jump");
  if(!cinematic){
    const foot=new Vec3(pos.x,0,pos.z);
    f.circle(foot,item.radius,cold,.83,alpha*.29,true);
    f.line(foot,pos,cold,1,alpha*.31);
  }
  if(px<4)return;
  const radius=item.radius*(.855+.19*charge);
  f.apertures.push({center:pos,radius,direction:forward,opacity:alpha*smooth(4,8,px),seed,transit});
  if(charge>0 && px>8)f.light(pos,cold,item.radius*(2.5+charge),alpha*charge*3.1);
  // Particle paths bend into the throat, then fan out on the far side.
  // Their world-space positions keep them behind intervening ships.
  if(px<10 || !f.settings.motion)return;
  const count=Math.floor(clamp(px*.41,6,16+f.settings.detail*8));
  for(let i=0;i<count;i++){
    const a=seed+i*2.39996+t*.22;
    const u=(t*(.289+charge*.541)+i*.38196)%1;
    const span=(.92+1.79*charge)*radius*(transit?.arriving?-1:1);
    const at=(s:number)=>{
      const h=2*s-1;
      const r=radius*(.29+h*h*.52+.21*Math.sin(i*7.71));
      const angle=a+s*.981;
      return pos.add(axis.scale(r*Math.cos(angle))).add(new Vec3(0,r*Math.sin(angle),0)).add(forward.scale(span*h));
    };
    const heat=Math.sin(u*Math.PI)**2*(.205+charge*.389);
    f.line(at(u),at(u+.034+charge*.038),i%4?cold:hot,.81+charge*.59,alpha*heat,1.31);
  }
}

export const APERTURE_FLOATS=12;
export const APERTURE_LAYERS=3;
export function packApertures(f:Frame,data:Float32Array):void {
  const eye=f.camera.eye;
  f.apertures.forEach(({center,radius,direction,opacity,seed,transit},i)=>{
    data.set([center.x-eye.x,center.y-eye.y,center.z-eye.z,radius,
      direction.x,direction.y,direction.z,opacity,
      seed,transit?.strength??0,+(transit?.arriving??false),+(transit?.boosted??false)],i*APERTURE_FLOATS);
  });
}
