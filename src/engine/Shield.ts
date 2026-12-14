import type { StarbaseLevel, StarbaseShipKind } from "../data/Starbase";
import type { Frame } from "./Frame";
import { clamp, Pose, smooth, Vec3 } from "./math";

// Ellipsoid half axes relative to each hull's authored radius. Include
// the moving joints and equipment above the deck, even on a broadside.
export const fieldShape:Record<StarbaseShipKind|StarbaseLevel,readonly [number,number,number]>={
  corvette:[1.026,.524,1.31],
  destroyer:[.682,.658,1.184],
  cruiser:[1.036,.742,1.174],
  battleship:[.713,.749,1.236],
  defensePlatform:[1.113,.675,1.113],
  scienceShip:[.785,.843,1.24],
  armyShip:[.76,.779,1.241],
  constructionShip:[.862,.787,1.345],
  colonizationShip:[.701,.71,1.195],
  outpost:[1.127,1.178,.974],
  starbase:[1.168,1.298,1.168],
  starhold:[1.216,1.196,1.216],
  starFortress:[1.159,.982,1.159],
};

export interface ShieldSurface {
  /** The scale is the unit's world-space radius. */
  pose:Pose;
  kind:keyof typeof fieldShape;
}

export interface ShieldWave {
  center:Vec3;
  radius:number;
  x:Vec3;
  y:Vec3;
  z:Vec3;
  normal:Vec3;
  phase:number;
  energy:number;
  cells:number;
}

export const FIELD_FLOATS=20;
export const SHIELD_PULSE:[number,number,number]=[.047,.486,1];

/** Return the actual point lit on the surface. The same transform is used
 * for the shell, reflection on the model, and the end of the incoming ray. */
export function shieldImpact(f:Frame,surface:ShieldSurface,from:Vec3,phase:number,power:number):Vec3 {
  const {kind,pose}=surface;
  const [a,b,c]=fieldShape[kind];
  const center=pose.position;
  const radius=pose.scale*Math.max(a,b,c);
  const x=pose.x.scale(1/(pose.scale*a));
  const y=pose.y.scale(1/(pose.scale*b));
  const z=pose.z.scale(1/(pose.scale*c));
  const path=from.subtract(center);
  const local=new Vec3(path.dot(x),path.dot(y),path.dot(z));
  const length=local.length();
  const normal=length>.00001?local.scale(1/length):new Vec3(0,0,1);
  const point=length>.00001?center.add(path.scale(1/length)):pose.move(0,0,c).position;
  const px=f.camera.extent(center,radius);
  if(!px||power<=.001||phase>=1)return point;

  // Simultaneous hits on one hull share the surface. Bound the total
  // additive light, particularly during synchronized volleys.
  let previous=0;
  for(const wave of f.shields){
    if(wave.center.x===center.x && wave.center.y===center.y && wave.center.z===center.z)previous+=wave.energy;
  }
  const energy=Math.min(1.48-previous,power*(1-smooth(.09,1,phase)));
  if(energy<.004)return point;
  const quality=f.settings.detail;
  const limit=[5,10,16,24][quality];
  if(px>=[22,14,9,7][quality] && f.shields.length<limit){
    const cells=kind==="starFortress"||kind==="starhold"?17:10;
    f.shields.push({x,y,z,center,radius,normal,cells,energy,phase:f.settings.motion?phase:.23});
  }else{
    f.sprite(center,Math.min(96,Math.max(7,px*1.17)),SHIELD_PULSE,energy*.84,"shield");
  }
  const flare=energy*(1-smooth(0,.49,phase));
  f.light(point,SHIELD_PULSE,radius*1.64,(energy+flare)*1.69);
  f.sprite(point,clamp(px*.74,8,105),SHIELD_PULSE,flare*.923);
  f.sprite(point,clamp(px*.496,7,67),[.537,.912,1],flare*1.78,"jump");
  return point;
}

export function packShields(f:Frame,data:Float32Array):void {
  const eye=f.camera.eye;
  for(let i=0;i<f.shields.length;i++){
    const {center,radius,x,y,z,normal,phase,energy,cells}=f.shields[i];
    data.set([center.x-eye.x,center.y-eye.y,center.z-eye.z,radius,
      x.x,x.y,x.z,phase,y.x,y.y,y.z,energy,z.x,z.y,z.z,cells,normal.x,normal.y,normal.z,0],i*FIELD_FLOATS);
  }
}
