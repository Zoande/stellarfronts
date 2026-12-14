import { getCanvasPoint } from "../scenes/shared/pointerMath";
import { clamp } from "./math";

interface Pointer {
  x:number; y:number; startX:number; startY:number;
  button:number; touch:boolean;
  gesture:"tap"|"drag"|"pinch";
}
interface Handlers {
  zoom:(amount:number,x:number,y:number)=>void;
  rotate:(azimuth:number,tilt:number)=>void;
  pan?:(horizontal:number,vertical:number)=>void;
  trackMode?:()=>"orbit"|"frame"|null;
  look?:(yaw:number,pitch:number)=>void;
  hover?:(event:PointerEvent|null)=>void;
  click?:(event:PointerEvent)=>void;
  key?:(event:KeyboardEvent)=>void;
  changed?:()=>void;
}

function editing(target:EventTarget|null):boolean {
  return target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input,textarea,select,[role=textbox]"));
}

/** One input owner. Clicks fire on release so moving a view never issues a
 * fleet order, including when a second finger turns a press into a pinch. */
export class Controls {
  private pointers=new Map<number,Pointer>();
  private keys=new Set<string>();
  private abort=new AbortController();
  private previousTouch:string;
  private mouse?:{x:number;y:number};
  private lastWheel=-Infinity;
  private oldCursor:string;

  constructor(private canvas:HTMLCanvasElement,private handlers:Handlers,private inspect=false) {
    this.previousTouch=canvas.style.touchAction;
    this.oldCursor=canvas.style.cursor;
    canvas.style.touchAction="none";
    const options={signal:this.abort.signal};
    canvas.addEventListener("pointerdown",this.down,options);
    canvas.addEventListener("pointermove",this.move,options);
    canvas.addEventListener("pointerup",this.up,options);
    canvas.addEventListener("pointercancel",this.cancel,options);
    canvas.addEventListener("lostpointercapture",this.cancel,options);
    canvas.addEventListener("pointerleave",this.leave,options);
    canvas.addEventListener("contextmenu",event=>event.preventDefault(),options);
    canvas.addEventListener("wheel",this.wheel,{...options,passive:false});
    window.addEventListener("blur",this.reset,options);
    if(!inspect){
      window.addEventListener("keydown",event=>{
        if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||editing(event.target))return;
        this.keys.add(event.code);
        if(!event.repeat)this.handlers.key?.(event);
      },options);
      window.addEventListener("keyup",event=>this.keys.delete(event.code),options);
    }
  }

  private wheel=(ev:WheelEvent):void=>{
    const point=getCanvasPoint(this.canvas,ev);
    if(!point)return;
    ev.preventDefault();
    this.handlers.changed?.();
    this.handlers.hover?.(null);
    this.lastWheel=performance.now();
    const scale=ev.deltaMode===1?18:ev.deltaMode===2?this.canvas.clientHeight:1;
    if(ev.shiftKey&&this.handlers.pan){
      this.handlers.pan((ev.deltaX||ev.deltaY)*scale/this.canvas.clientHeight,0);
      return;
    }
    const factor=ev.ctrlKey?.0098:this.inspect?.0018:.0031;
    const delta=clamp((ev.deltaY||ev.deltaZ)*scale*factor,-2.61,2.61);
    this.handlers.zoom(delta,point.canvasX,point.canvasY);
  };

  private down=(ev:PointerEvent):void=>{
    const point=getCanvasPoint(this.canvas,ev);
    if(!point)return;
    this.canvas.setPointerCapture(ev.pointerId);
    this.handlers.changed?.();
    const {canvasX:x,canvasY:y}=point;
    this.pointers.set(ev.pointerId,{x,y,startX:x,startY:y,button:ev.button,touch:ev.pointerType==="touch",gesture:"tap"});
    if(this.pointers.size>1)for(const p of this.pointers.values())p.gesture="pinch";
  };

  private move=(ev:PointerEvent):void=>{
    const point=getCanvasPoint(this.canvas,ev);
    if(!point)return;
    const {canvasX:x,canvasY:y}=point;
    if(ev.pointerType==="mouse")this.mouse={x,y};
    const p=this.pointers.get(ev.pointerId);
    if(!p){
      this.handlers.hover?.(ev);
      return;
    }
    const dx=x-p.x,dy=y-p.y;
    const other=Array.from(this.pointers.values()).find(candidate=>candidate!==p);
    if(p.gesture==="tap" && Math.hypot(x-p.startX,y-p.startY)>(p.touch?9:4))p.gesture="drag";
    // Fingers rarely leave at exactly the same instant. Consume the tail
    // of a pinch without starting a drag or losing the target.
    if(other || p.gesture==="drag"){
      this.handlers.hover?.(null);
      this.handlers.changed?.();
      this.canvas.style.cursor="grabbing";
      const height=Math.max(1,this.canvas.clientHeight);
      const mode=this.handlers.trackMode?.();
      if(other){
        const prev=Math.hypot(p.x-other.x,p.y-other.y);
        const next=Math.hypot(x-other.x,y-other.y);
        if(prev>4&&next>4)this.handlers.zoom(Math.log(prev/next),(x+other.x)/2,(y+other.y)/2);
        // A two-finger gesture has a single zoom pivot. Panning at the
        // same time would clear the chosen star on each touch event.
      }else if(this.inspect || p.button===2 || ev.altKey || p.touch && mode==="orbit"){
        this.handlers.rotate(-dx*.006,-dy*.005);
      }else if(mode==="frame"){
        this.handlers.look?.(-dx*.86/height,dy*.79/height);
      }else{
        this.handlers.pan?.(-dx*.789/height,dy*.789/height);
      }
    }
    p.x=x; p.y=y;
  };

  private up=(ev:PointerEvent):void=>{
    const p=this.pointers.get(ev.pointerId);
    this.cancel(ev);
    if(p?.gesture==="tap" && (ev.button===0||ev.button===2))this.handlers.click?.(ev);
  };

  private cancel=(ev:PointerEvent):void=>{
    this.pointers.delete(ev.pointerId);
    if(!this.pointers.size)this.canvas.style.cursor=this.oldCursor;
  };

  private leave=():void=>{
    this.mouse=undefined;
    this.handlers.hover?.(null);
  };

  private reset=():void=>{
    this.keys.clear();
    this.pointers.clear();
    this.canvas.style.cursor=this.oldCursor;
    this.leave();
  };

  step(dt:number):void {
    if(this.inspect||this.pointers.size||editing(document.activeElement))return;
    const pressed=(code:string)=>Number(this.keys.has(code));
    let right=pressed("KeyD")-pressed("KeyA");
    let forward=pressed("KeyW")-pressed("KeyS");
    const rotate=pressed("KeyQ")-pressed("KeyE");
    const zoom=pressed("Minus")-pressed("Equal");
    if(this.mouse && !this.handlers.trackMode?.() && performance.now()-this.lastWheel>350){
      const edge=11;
      const {x,y}=this.mouse;
      if(x<edge)right-=.414;
      if(x>this.canvas.clientWidth-edge)right+=.414;
      if(y<edge)forward+=.414;
      if(y>this.canvas.clientHeight-edge)forward-=.414;
    }
    if(right||forward)this.handlers.pan?.(right*dt*.487,forward*dt*.487);
    if(rotate)this.handlers.rotate(rotate*dt*1.41,0);
    if(zoom)this.handlers.zoom(zoom*dt*2.35,this.canvas.clientWidth*.5,this.canvas.clientHeight*.5);
  }

  dispose():void {
    this.abort.abort();
    this.reset();
    this.canvas.style.touchAction=this.previousTouch;
  }
}
