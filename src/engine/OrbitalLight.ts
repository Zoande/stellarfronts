import type { Body } from "./Frame";
import { Vec3, type Point } from "./math";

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
    for(const body of worlds){
      if(body===receiver)continue;
      const delta=Vec3.from(body.center).subtract(receiver.center);
      const along=delta.dot(path)/lengthSq;
      if(along<=0 || along>=1)continue;
      const width=body.radius+edge*(1-along)+radius*along;
      const lateralSq=delta.dot(delta)-along*along*lengthSq;
      if(lateralSq<=width*width)return true;
    }
  }
  return false;
}
