import type { StarData } from "../data/StarMap";
import { clamp, type RGB } from "./math";

// One texel per galaxy unit with margin outside the map. Alpha encodes the
// signed distance to a border. Line weight is chosen in screen space later.
export const TERRITORY_WIDTH = 1600;
export const TERRITORY_HEIGHT = 1100;
const width=TERRITORY_WIDTH, height=TERRITORY_HEIGHT;
const size=width*height;
const reach=9;

export interface TerritoryField {
  readonly pixels: Uint8Array<ArrayBuffer>;
  readonly version: number;
}

/** Star systems claim their immediate surroundings. Routes between friendly
 * systems bridge the islands, but can never swallow a foreign star. The
 * runner-up influence matters at shared borders between two empires. */
export class Territory implements TerritoryField {
  readonly pixels=new Uint8Array(size*4);
  private first=new Float32Array(size);
  private second=new Float32Array(size);
  private ids=new Int16Array(size);
  private signature="";
  version=0;

  constructor(private stars:StarData[],private routes:ReadonlyArray<readonly [number,number]>) {}

  update(owners:readonly number[],colors:readonly RGB[]):void {
    const key=owners.join(",")+"|"+colors.join(";");
    if(key===this.signature)return;
    this.signature=key;
    this.version++;
    this.first.fill(-reach);
    this.second.fill(-reach);
    this.ids.fill(-1);

    for(const [a,b] of this.routes){
      const owner=owners[a];
      if(owner>=0 && owner===owners[b] && this.stars[a] && this.stars[b])
        this.stamp(owner,this.stars[a],this.stars[b],15.5);
    }
    for(const s of this.stars){
      const id=owners[s.id]??-1;
      this.stamp(id,s,s,id<0?21:20.8);
    }

    const dest=this.pixels;
    for(let i=0;i<size;i++){
      const id=this.ids[i],j=i*4;
      const color=id>=0?colors[id]:undefined;
      if(!color){
        dest[j]=dest[j+1]=dest[j+2]=dest[j+3]=0;
        continue;
      }
      const border=Math.min(this.first[i],(this.first[i]-this.second[i])*.5);
      dest[j]=clamp(color[0])*255;
      dest[j+1]=clamp(color[1])*255;
      dest[j+2]=clamp(color[2])*255;
      dest[j+3]=clamp(.5+.5*border/reach)*255;
    }
  }

  private stamp(id:number,a:StarData,b:StarData,r:number):void {
    const ax=a.x+width*.5-.5,az=a.z+height*.5-.5;
    const dx=b.x-a.x,dz=b.z-a.z;
    const inv=1/(dx*dx+dz*dz||1);
    const limit=r+reach;
    const x0=Math.max(0,Math.floor(ax+Math.min(0,dx)-limit));
    const x1=Math.min(width-1,Math.ceil(ax+Math.max(0,dx)+limit));
    const z0=Math.max(0,Math.floor(az+Math.min(0,dz)-limit));
    const z1=Math.min(height-1,Math.ceil(az+Math.max(0,dz)+limit));
    for(let z=z0;z<=z1;z++){
      for(let x=x0;x<=x1;x++){
        const along=clamp(((x-ax)*dx+(z-az)*dz)*inv);
        const u=x-ax-along*dx,v=z-az-along*dz;
        const sq=u*u+v*v;
        if(sq>=limit*limit)continue;
        // Unclaimed systems need a clear centre even under a long lane,
        // but exert less influence than an empire near their perimeter.
        const d=r-Math.sqrt(sq)*(id<0?1.64:1);
        const i=z*width+x;
        if(this.ids[i]===id){
          this.first[i]=Math.max(d,this.first[i]);
        }else if(d>this.first[i]){
          this.second[i]=this.first[i];
          this.first[i]=d;
          this.ids[i]=id;
        }else this.second[i]=Math.max(d,this.second[i]);
      }
    }
  }
}
