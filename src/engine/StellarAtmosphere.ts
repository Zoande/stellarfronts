import { StarType } from "../data/StarMap";
import type { Body, Frame } from "./Frame";
import { clamp, randomStream, RIGHT, smooth, TAU, Vec3, type RGB } from "./math";

/** Match the coordinate system of rotateWorld in body.wgsl. Keeping the
 * axis on the CPU lets the feet of each arch turn with the photosphere. */
export function bodySeed(seed:number):number {
  return (seed%65521)/1057.1;
}

export function bodyAxis(seed:number):Vec3 {
  return new Vec3(.43*Math.sin(seed*17.81+.38),1,.31*Math.cos(seed*9.17-2.78)).normalized();
}

const colours:Partial<Record<StarType,RGB>>={
  [StarType.MRedGiant]:[1,.17,.029],
  [StarType.M]:[1,.099,.034],
  [StarType.K]:[1,.315,.035],
  [StarType.G]:[1,.493,.091],
  [StarType.F]:[1,.724,.357],
  [StarType.A]:[.529,.731,1],
  [StarType.B]:[.193,.477,1],
};

/** Fine filaments have actual three-dimensional paths. The ordinary depth
 * test hides far-side plasma, even when the camera orbits around the sun. */
export function prominences(f:Frame,star:Body,pixels:number):void {
  const type=star.type as StarType;
  const color=colours[type];
  if(!color || pixels<31 || f.settings.detail===0 || star.alpha<.1)return;
  if(!f.camera.extent(star.center,star.radius*1.6))return;
  const giant=type===StarType.MRedGiant;
  const seed=bodySeed(star.seed);
  const axis=bodyAxis(seed);
  const z=RIGHT.cross(axis).normalized();
  const x=axis.cross(z);
  const time=f.time;
  const angle=seed*2.35+time*.021;
  const rng=randomStream(star.seed^0x233d74fa);
  const eye=f.camera.eye.subtract(star.center).normalized();
  const center=Vec3.from(star.center);
  const energy=star.alpha*smooth(31,95,pixels);
  const count=giant?16:12;
  const strands=f.settings.detail===1?2:f.settings.detail===2?3:5;
  for(let i=0;i<count;i++){
    const a=TAU*(i+rng()*.7)/count-angle;
    const elevation=(rng()-.5)*1.79;
    const outward=x.scale(Math.cos(a)*Math.cos(elevation))
      .add(z.scale(Math.sin(a)*Math.cos(elevation))).add(axis.scale(Math.sin(elevation)));
    const east=axis.cross(outward).normalized();
    const north=east.cross(outward);
    const turn=rng()*Math.PI;
    const along=east.scale(Math.cos(turn)).add(north.scale(Math.sin(turn)));
    const across=outward.cross(along);
    const size=(.082+.209*rng()**2)*(giant?1.38:1);
    const key=rng()*TAU;
    const shear=(rng()-.5)*.84;
    const period=.138+rng()*.192;
    const rise=.68+.32*Math.sin(time*period+key);
    const baseWidth=size*.777;
    const height=size*(.81+.32*rise);
    const active=energy*(.44+.56*rise)*smooth(-.76,-.25,outward.dot(eye));
    if(active<.005 || pixels*size<2.1)continue;
    const segments=Math.ceil(clamp(pixels*size*.76,13,51));
    const width=clamp(.0048*pixels,.67,2.38);
    for(let k=0;k<strands;k++){
      const layer=k/(strands-1);
      const phase=k*3.615+key;
      let previous:Vec3|undefined;
      for(let j=0;j<=segments;j++){
        const s=j/segments;
        const t=Math.PI*s;
        const lift=Math.sin(t);
        const ripple=.67*Math.sin(4.*t+phase+time*.713)+.21*Math.sin(13.*t+key-time*1.77);
        const span=baseWidth*(Math.cos(t)*(1-.23*layer)+lift*shear+.035*ripple);
        const curl=size*lift*(.29*Math.sin(t*1.21+key)+.089*Math.sin(phase+t*4.-time*.35));
        const arch=height*lift*(1.-layer*.35+.058*ripple);
        const radial=Math.sqrt(Math.max(.01,1-span*span-curl*curl))-.004+arch;
        const p=outward.scale(radial).add(along.scale(span)).add(across.scale(curl));
        const point=center.add(p.scale(star.radius));
        if(previous){
          const surge=1.+.29*Math.sin(t*6.+phase-time*2.);
          const root=1.28*Math.exp(-lift*5.7);
          const glow=active*surge*(.496-.177*layer)*(.75+root);
          f.line(previous,point,color,width*(1.16-.46*layer+root*.26),glow,1);
          if(k===0)f.line(previous,point,color,width*3.38,glow*.108,1);
          if(lift>.19 && j%2===0){
            const extent=clamp(pixels*size*(.32+.061*ripple),1.9,54);
            const intensity=glow*.26*(.73+ripple)*smooth(.19,.62,lift);
            f.sprite(point,extent,color,intensity);
          }
        }
        previous=point;
      }
    }
  }
}
