import type { Camera } from "./Camera";
import { clamp, mix, smooth, Vec3, type Point } from "./math";

export interface Surface {
  readonly key?:string;
  readonly position:Point;
  readonly radius:number;
}

/** A short transfer between two distinct subjects. Pull back on long jumps
 * so nearby scenery doesn't streak across the screen at inspection scale. */
export class FocusPath {
  private elapsed=0;
  private start:Vec3;
  private radius:number;
  private rise=0;

  static between(c:Camera, destination:Point, range:number, initialLift:number):FocusPath|undefined {
    const distance=Vec3.distance(c.target,destination);
    const mid=(c.radius+range)*.5;
    const amount=smooth(.12,.58,distance/Math.min(c.radius,mid));
    if(!amount)return;
    return new FocusPath(c,initialLift,amount,.39*Math.max(0,distance-.76*mid));
  }

  private constructor(c:Camera,private initialLift:number,private amount:number,private pullback:number) {
    this.start=c.target.clone();
    this.radius=c.radius;
  }

  get finished():boolean { return this.elapsed>=.7; }

  private weight(t:number):number { return 4*t*(1-t)*this.amount; }

  /** Try the direct path first. Check short chords, rather than points at
   * frame boundaries, so even a small planet on a long hop can bend the path.
   * Planning happens once against visible objects only. No scene queries. */
  private choose(c:Camera, destination:Point, range:number, bodies:readonly Surface[]):void {
    const mid=(this.radius+range)*.5;
    const side=c.forward.y>0?-1:1;
    const out=this.pullback;
    const options=[
      [out,0], [out,.26*side], [out,.54*side],
      [-mid*.28,0], [-mid*.16,.39*side], [out,-.44*side],
      [out,-.87*side], [out,.84*side],
    ];
    let best=-1;
    for(const [pullback,rise] of options){
      let nearest=Infinity;
      let a=this.start.subtract(c.forward.scale(this.radius));
      a.y+=this.initialLift*this.radius;
      for(let i=1;i<=16;i++){
        const t=i/16, w=this.weight(t);
        const r=mix(this.radius,range,t)+pullback*w;
        const b=Vec3.lerp(this.start,destination,t).subtract(c.forward.scale(r));
        b.y+=(rise*w+this.initialLift*(1-t))*r;
        const chord=b.subtract(a);
        const length2=chord.dot(chord)||1;
        for(const body of bodies){
          const offset=Vec3.from(body.position).subtract(a);
          const fraction=clamp(offset.dot(chord)/length2);
          const delta=offset.subtract(chord.scale(fraction));
          nearest=Math.min(nearest,delta.dot(delta)/(body.radius*body.radius));
        }
        if(nearest<=best)break;
        a=b;
      }
      if(nearest>best){
        this.pullback=pullback;
        this.rise=rise;
        best=nearest;
        if(best>2)break; // At least sqrt(2) body radii from every centre.
      }
    }
  }

  advance(c:Camera, dt:number, destination:Point, range:number, bodies:readonly Surface[]):number {
    if(!this.elapsed&&bodies.length)this.choose(c,destination,range,bodies);
    this.elapsed+=dt;
    const t=smooth(0,.7,this.elapsed), w=this.weight(t);
    c.target=Vec3.lerp(this.start,destination,t);
    c.radius=mix(this.radius,range,t)+this.pullback*w;
    return this.rise*w+this.initialLift*(1-t);
  }
}
