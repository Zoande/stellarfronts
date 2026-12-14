import type { StarData } from "../data/StarMap";
import { getHyperlaneDirection, getSystemHyperlaneExitPosition } from "../data/SystemCoordinates";
import type { Frame } from "../engine/Frame";
import type { GalacticMap } from "../engine/GalacticMap";
import { transitStrength, type Transit } from "../engine/Hyperlane";
import { Pose, smooth, Vec3 } from "../engine/math";
import type { SystemAssetRegistry } from "../engine/SystemAssetRegistry";
import type { HyperlaneExitPoint } from "../game/GameplayTypes";

export function surveyExits(map:GalacticMap,star:StarData):HyperlaneExitPoint[] {
  const exits:HyperlaneExitPoint[]=[];
  for(const [a,b] of map.lanes){
    if(a!==star.id && b!==star.id)continue;
    const target=map.stars[a===star.id?b:a];
    const dir=getHyperlaneDirection(star,target);
    exits.push({starId:target.id,name:target.name,...dir,systemPosition:getSystemHyperlaneExitPosition(star,target)});
  }
  return exits;
}

/** Demonstration traffic only. A matching pair of departures and arrivals
 * loops while a gate is selected. Free flight never reads a player's routes. */
export function crossing(elapsed:number) {
  const t=elapsed%14;
  const arriving=t>=7;
  const age=arriving?t-8.1:t-5.2;
  const transit:Transit={strength:transitStrength(arriving,age),arriving,boosted:false};
  const travel=arriving?age:-age;
  const size=smooth(-.087,.174,travel)*(1-smooth(4.23,5.17,travel));
  return {transit,size,distance:Math.max(-.36,travel*1.59)};
}

export class Passage {
  private focus?:HyperlaneExitPoint;
  private since=0;
  private readonly traffic=new Map<number,Transit>();

  constructor(readonly exits:HyperlaneExitPoint[]){}

  draw(f:Frame,assets:SystemAssetRegistry,tracking:string|null):ReadonlyMap<number,Transit>|undefined {
    const gate=tracking?.startsWith("hyperlane:")?
      this.exits.find(exit=>"hyperlane:"+exit.starId===tracking):undefined;
    if(gate!==this.focus){
      this.focus=gate;
      this.since=f.time;
    }
    if(!gate)return;
    const {transit,size,distance}=crossing(f.settings.motion?f.time-this.since:3.98);
    this.traffic.clear();
    this.traffic.set(gate.starId,transit);
    if(size>.006){
      const axis=new Vec3(gate.dx,0,gate.dz);
      const center=Vec3.from(gate.systemPosition).subtract(axis.scale(distance));
      const px=f.camera.extent(center,.79*size);
      if(px){
        const heading=Pose.facing(center,transit.arriving?axis.scale(-1):axis);
        const kind=transit.arriving?"destroyer":"cruiser";
        const source=assets.flightShip(kind,px,f.settings.detail,undefined,f.captureScale);
        const pose=assets.shipPose(source,heading,1.52*size);
        assets.drawShip(f,source,pose,{thrust:.81,paint:transit.arriving?[.837,.214,.036]:[.044,.57,.721]});
        f.shadowFocus={center,radius:.97};
      }
    }
    return this.traffic;
  }
}
