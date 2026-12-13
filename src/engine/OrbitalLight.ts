import type { Body } from "./Frame";
import { clamp, Vec3, type Point } from "./math";

// The generator currently produces up to five original planets. Reserve
// space for late-game worlds without depending on which disks are on screen.
export const MAX_WORLDS=16;
export const SCENE_FLOATS=132+MAX_WORLDS*8;

/** Conservative test for overlap of a planet and the cone of light from
 * the complete stellar disk to any point on the receiver (including rings).
 * Most systems can skip per-pixel penumbra calculations altogether. */
export function hasConjunction(worlds:readonly Body[],sun:Point,radius:number):boolean {
  if(worlds.length<2 || !radius)return false;
  for(const receiver of worlds){
    const path=Vec3.from(sun).subtract(receiver.center);
    const lengthSq=path.dot(path);
    if(lengthSq<1e-10)continue;
    const edge=receiver.radius*Math.max(1.13,receiver.ring);
    // The convex hull of two balls is their linear sweep. Find the
    // minimum squared separation minus squared combined radii along it.
    // Orthogonal projection alone can miss grazing rays of a giant star.
    const slope=radius-edge;
    const curve=lengthSq-slope*slope;
    for(const body of worlds){
      if(body===receiver)continue;
      const delta=Vec3.from(body.center).subtract(receiver.center);
      const width=edge+body.radius;
      const offset=delta.dot(path)+width*slope;
      const t=curve>0?clamp(offset/curve):Number(slope>0);
      if(delta.dot(delta)-width*width<=t*(2*offset-t*curve))return true;
    }
  }
  return false;
}

/** Visible fraction of the stellar disk at the camera. Scale the optical
 * flare once per frame, even when the off-axis sprite extends well beyond
 * a planet's depth-tested silhouette. See transmission() in orbit.wgsl. */
export function stellarVisibility(eye:Point,sun:Point,radius:number,worlds:readonly Body[]):number {
  if(!worlds.length || !radius)return 1;
  const path=Vec3.from(sun).subtract(eye);
  const lengthSq=path.dot(path);
  if(lengthSq<1e-10)return 1;
  let visibility=1;
  for(const world of worlds){
    const delta=Vec3.from(world.center).subtract(eye);
    const t=delta.dot(path)/lengthSq;
    if(t<=0 || t>=1)continue;
    const s=radius*t,r=world.radius;
    const lateralSq=Math.max(0,delta.dot(delta)-t*t*lengthSq);
    if(lateralSq>=(s+r)**2)continue;
    let covered=Math.min(1,(r/s)**2);
    if(lateralSq>(r-s)**2){
      const d=Math.sqrt(lateralSq);
      const x=clamp((lateralSq+s*s-r*r)/(2*d),-s,s);
      const y=Math.sqrt(Math.max(0,s*s-x*x));
      const overlap=s*s*Math.acos(x/s)+r*r*Math.acos(clamp((d-x)/r,-1,1))-d*y;
      covered=clamp(overlap/(Math.PI*s*s));
    }
    visibility=Math.min(visibility,1-world.alpha*covered);
  }
  return visibility;
}
