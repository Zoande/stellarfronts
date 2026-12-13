import type { Camera } from "./Camera";
import type { Subject } from "./Flight";
import { Vec3, type Point } from "./math";

export type Role="star"|"planet"|"ship"|"fleet"|"starbase"|"hyperlane";
export interface VisualObject {
  readonly key:string;
  readonly role:Role;
  readonly id:string;
  readonly fleetId?:string;
  position:Vec3;
  radius:number;
}

/** All interaction uses the exact same moving anchors as the draw calls.
 * A tracking handle looks up its key on each frame and expires with the
 * visible object. It never keeps drawing a removed ship from an old payload. */
export class SpatialIndex {
  private readonly items=new Map<string,VisualObject>();
  private readonly disks=new Map<string,VisualObject>();

  get objects():ReadonlyMap<string,VisualObject> { return this.items; }

  clear():void {
    this.items.clear();
    this.disks.clear();
  }

  put(role:Role,id:string|number,p:Point,radius:number,fleetId?:string):VisualObject {
    const key=role+":"+id;
    const item={key,id:String(id),role,position:Vec3.from(p),radius,fleetId};
    this.items.set(key,item);
    if(role==="star"||role==="planet")this.disks.set(key,item);
    return item;
  }

  get(role:Role,id:string|number):VisualObject|undefined {
    return this.objects.get(role+":"+id);
  }

  subject(object:VisualObject):Subject {
    const {key,radius}=object;
    return {id:key,radius,position:()=>this.objects.get(key)?.position??null};
  }

  pick(c:Camera,x:number,y:number,minPixels=9):VisualObject|null {
    let best:VisualObject|null=null;
    let score=Infinity;
    for(const obj of this.objects.values()){
      if(obj.role==="fleet")continue;
      const p=c.project(obj.position);
      if(!p)continue;
      const gap=Math.hypot(p.x-x,p.y-y);
      const px=c.focal*obj.radius/p.depth;
      if(gap>Math.max(minPixels,px*1.6))continue;
      const hit=c.sphereHit(x,y,obj.position,obj.radius,minPixels);
      if(hit===null)continue;
      // Prefer a real surface to the generous pointer affordance of a
      // neighbouring object. Then pick the frontmost surface.
      const distance=gap>px?1e6+gap-px:hit;
      if(distance<score){
        score=distance;
        best=obj;
      }
    }
    return best;
  }

  /** Reject labels projected through opaque celestial disks. */
  visible(c:Camera,object:VisualObject):boolean {
    const p=c.project(object.position);
    if(!p)return false;
    const depth=Vec3.distance(c.eye,object.position)-object.radius*.61;
    for(const other of this.disks.values()){
      if(other===object)continue;
      const d=c.sphereHit(p.x,p.y,other.position,other.radius);
      if(d!==null && d<depth)return false;
    }
    return true;
  }
}
