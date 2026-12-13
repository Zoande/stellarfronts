import type { TerritoryField } from "./Territory";

// All uniforms used by the static sky, including deepSpace(), spiral() and
// territory(). Use the exact f32 values seen in the shaders. In particular,
// camera translation changes the projection of the disk, but leaves the
// very distant sky unchanged from orbit. Time and local lights stay live.
const inputs=[
  0,1,2,3,4,5,6,7,8,9,10, // camera directions and lens
  12,13,16,17,18,19,       // render and CSS size, stars and studio
  28,29,30,31,32,33,       // map origin, scale, opacity and core
  35,39,43,63,             // environment seed and mix, exposure and borders
];

export type SkyMode="direct"|"record"|"reuse";

/** Belongs to one set of render targets. Never carry images between
 * viewports, resizes or devices. Moving cameras stay on the one-pass path. */
export class SkyState {
  private previous=new Float32Array(inputs.length);
  private field?:TerritoryField;
  private version=-1;
  private repeats=0;

  next(u:Float32Array,field?:TerritoryField):SkyMode {
    // Limit the optional HDR copy to 32 MiB. The plain studio gradient is
    // cheaper to draw in place and the designer generally has a moving view.
    if(u[12]*u[13]>4194304 || u[19]){
      this.repeats=0;
      this.field=undefined;
      return "direct";
    }
    const version=field?.version??-1;
    let same=this.field===field && this.version===version;
    for(let i=0;i<inputs.length;i++){
      const n=u[inputs[i]];
      if(n!==this.previous[i])same=false;
      this.previous[i]=n;
    }
    this.version=version;
    this.field=field;
    this.repeats=same?this.repeats+1:1;
    if(this.repeats<3)return "direct";
    return this.repeats===3?"record":"reuse";
  }
}
