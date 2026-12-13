import { Controls } from "../engine/Controls";
import type { Frame } from "../engine/Frame";
import { clamp, mix, ORIGIN, Vec3 } from "../engine/math";
import { VERTEX_STRIDE, type Model } from "../engine/models/Geometry";

interface Picks {
  hover?:(event:PointerEvent|null)=>void;
  click?:(event:PointerEvent)=>void;
}

interface Focus {
  center:Vec3;
  radius:number;
}

/** Measure both axes so long hulls and thin orbital rings fill a wide
 * viewport. Sample directly from vertex memory, without per-frame arrays. */
export function fitModel(f:Frame,model:Model,halfWidth=.438,halfHeight=.414):number {
  const c=f.camera;
  const {vertices,radius}=model;
  const step=VERTEX_STRIDE*Math.ceil(vertices.length/(VERTEX_STRIDE*1000));
  const kx=c.focal/(c.width*halfWidth),ky=c.focal/(c.height*halfHeight);
  let distance=radius*1.35;
  const p=new Vec3();
  for(let i=0;i<vertices.length;i+=step){
    p.x=vertices[i]; p.y=vertices[i+1]; p.z=vertices[i+2];
    const span=Math.max(Math.abs(c.right.dot(p))*kx,Math.abs(c.up.dot(p))*ky);
    distance=Math.max(distance,span-c.forward.dot(p));
  }
  return distance;
}

/** Shared turntable for station management and the ship designer. */
export class InspectionOrbit {
  private alpha:number;
  private beta:number;
  private zoom=1;
  private manual=false;
  private first=true;
  private controls:Controls;

  constructor(
    private canvas:HTMLCanvasElement,
    private initialAlpha:number,
    private initialBeta:number,
    picks:Picks,
  ){
    this.alpha=initialAlpha;
    this.beta=initialBeta;
    canvas.tabIndex=0;
    canvas.style.cursor="grab";
    this.controls=new Controls(canvas,{
      ...picks,
      rotate:(x,y)=>this.rotate(x,y),
      zoom:amount=>this.changeZoom(amount),
      changed:()=>{this.manual=true;},
    },true);
    canvas.addEventListener("keydown",this.key);
  }

  private key=(event:KeyboardEvent):void=>{
    if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","=","+","-","0"].includes(event.key))return;
    event.stopPropagation();
    event.preventDefault();
    if(event.key==="ArrowLeft")this.rotate(.159,0);
    else if(event.key==="ArrowRight")this.rotate(-.159,0);
    else if(event.key==="ArrowUp")this.rotate(0,-.159);
    else if(event.key==="ArrowDown")this.rotate(0,.159);
    else this.adjust(event.key==="0"?"reset":event.key==="-"?"out":"in");
  };

  private rotate(x:number,y:number):void {
    this.manual=true;
    this.alpha+=x;
    this.beta=clamp(this.beta+y,.056,Math.PI-.071);
  }

  private changeZoom(amount:number):void {
    this.manual=true;
    this.zoom=clamp(this.zoom*Math.exp(amount),.349,2.1);
  }

  adjust(action:string):void {
    if(action==="reset"){
      this.alpha=this.initialAlpha;
      this.beta=this.initialBeta;
      this.zoom=1;
      this.manual=false;
    }else this.changeZoom(action==="in"?-.228:.228);
  }

  face(point:Vec3):void {
    this.alpha=Math.atan2(point.z,point.x)+.43;
    this.beta=.866;
    this.zoom=1;
    this.manual=true;
  }

  step(frame:Frame,model:Model,spin:boolean,focus?:Focus):void {
    const c=frame.camera;
    if(!this.manual && spin && frame.settings.motion)this.alpha+=frame.delta*.091;
    const k=this.first?1:1-Math.exp(-14*frame.delta);
    const gap=this.alpha-c.alpha;
    c.alpha+=Math.atan2(Math.sin(gap),Math.cos(gap))*k;
    c.beta=mix(c.beta,this.beta,k);
    c.target=Vec3.lerp(c.target,focus?.center??ORIGIN,k);
    c.update(c.width,c.height);
    const distance=focus?focus.radius*Math.max(1,c.height/c.width)*3.1:fitModel(frame,model);
    c.radius=mix(c.radius,distance*this.zoom,k);
    c.update(c.width,c.height);
    this.first=false;
  }

  dispose():void {
    this.canvas.removeEventListener("keydown",this.key);
    this.controls.dispose();
  }
}
