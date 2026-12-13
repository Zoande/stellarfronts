import { Controls } from "../engine/Controls";
import type { Frame } from "../engine/Frame";
import { clamp, mix, ORIGIN, smooth, Vec3 } from "../engine/math";
import { fitModel, type Inspectable, type SocketView } from "../engine/Framing";

interface Picks {
  hover?:(event:PointerEvent|null)=>void;
  click?:(event:PointerEvent)=>void;
  reset?:()=>void;
}

interface Focus {
  center:Vec3;
  radius:number;
}

/** Shared turntable for station management and the ship designer. */
export class InspectionOrbit {
  private alpha:number;
  private beta:number;
  private zoom=1;
  private manual=false;
  private first=true;
  private controls:Controls;
  private detail?:SocketView;
  private previous?:{alpha:number;beta:number;zoom:number;manual:boolean};
  private transition?:{elapsed:number;center:Vec3;distance:number;lift:number;alpha:number;beta:number};
  private onReset?:()=>void;

  constructor(
    private canvas:HTMLCanvasElement,
    private initialAlpha:number,
    private initialBeta:number,
    picks:Picks,
  ){
    this.onReset=picks.reset;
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

  /** Preserve the whole-ship view while the player compares fittings.
   * Pull clear of the hull between widely separated sockets. */
  inspect(frame:Frame,view?:SocketView):void {
    const old=this.detail;
    if(!view&&!old)return;
    if(view){
      this.previous??={alpha:this.alpha,beta:this.beta,zoom:this.zoom,manual:this.manual};
      this.alpha=view.alpha;
      this.beta=view.beta;
      this.zoom=1;
      this.manual=true;
    }else if(this.previous){
      Object.assign(this,this.previous);
      this.previous=undefined;
    }
    const c=frame.camera;
    const turn=Math.hypot(Math.sin((this.alpha-c.alpha)*.5),Math.sin((this.beta-c.beta)*.5));
    const span=Vec3.distance(c.target,view?.center??ORIGIN);
    const lift=old&&view?span*(.33+turn*.42)+Math.min(view.radius,old.radius)*turn:0;
    this.transition={elapsed:0,center:c.target,distance:c.radius,lift,alpha:c.alpha,beta:c.beta};
    this.detail=view;
  }

  get inspecting():boolean { return !!this.detail; }

  private rotate(x:number,y:number):void {
    this.manual=true;
    this.alpha+=x;
    this.beta=clamp(this.beta+y,.056,Math.PI-.071);
  }

  private changeZoom(amount:number):void {
    this.manual=true;
    this.zoom=clamp(this.zoom*Math.exp(amount),this.detail?.579:.349,2.1);
  }

  adjust(action:string):void {
    if(action==="reset"){
      this.detail=this.previous=this.transition=undefined;
      this.onReset?.();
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

  step(frame:Frame,model:Inspectable,spin:boolean,focus?:Focus):void {
    const c=frame.camera;
    focus??=this.detail;
    if(!this.manual && spin && frame.settings.motion)this.alpha+=frame.delta*.091;
    const path=this.transition;
    if(path)path.elapsed+=frame.delta;
    const k=this.first||!frame.settings.motion?1:path?smooth(0,.39,path.elapsed):1-Math.exp(-14*frame.delta);
    const from=path??c;
    const gap=this.alpha-from.alpha;
    c.alpha=from.alpha+Math.atan2(Math.sin(gap),Math.cos(gap))*k;
    c.beta=mix(from.beta,this.beta,k);
    c.target=Vec3.lerp(path?.center??c.target,focus?.center??ORIGIN,k);
    c.update(c.width,c.height);
    const distance=focus?focus.radius*Math.max(1,c.height/c.width)*3.1:fitModel(frame,model);
    c.radius=mix(path?.distance??c.radius,distance*this.zoom,k)+(path?path.lift*4*k*(1-k):0);
    if(k===1)this.transition=undefined;
    c.update(c.width,c.height);
    this.first=false;
  }

  dispose():void {
    this.canvas.removeEventListener("keydown",this.key);
    this.controls.dispose();
  }
}
