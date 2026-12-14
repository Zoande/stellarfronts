import type { StarData } from "../data/StarMap";
import { Controls } from "./Controls";
import { Flight, LEAVE_RADIUS, type FlightCallbacks, type Subject } from "./Flight";
import type { Frame } from "./Frame";
import { ORIGIN } from "./math";
import { drawSun, solarRadius } from "./Solar";
import type { VisualObject } from "./SpatialIndex";
import { SystemAssetRegistry } from "./SystemAssetRegistry";
import { Viewport } from "./Viewport";

interface Layer {
  draw(f:Frame,cinematic:boolean):void;
  hover(ev:PointerEvent|null):void;
  click(ev:PointerEvent):void;
  escape():void;
  dispose():void;
}
interface MapLayer extends Layer {
  readonly guided?:boolean;
  destination(x:number,y:number):StarData|null;
  tick(dt:number):void;
}
interface LocalLayer extends Layer {
  prepare(f:Frame):readonly VisualObject[];
  subject(x:number,y:number):Subject|null;
  focus():void;
}

interface Navigation extends FlightCallbacks {
  abandon:()=>void;
}

/** One canvas, one frame loop and one camera from map to orbit. The local
 * layer can arrive asynchronously while the galaxy continues to animate. */
export class Universe {
  readonly assets=new SystemAssetRegistry();
  readonly view:Viewport;
  readonly flight:Flight;
  private controls:Controls;
  private map?:MapLayer;
  private local?:LocalLayer;
  private navigation?:Navigation;
  private hidden=false;
  private focused=false;
  private debug?:HTMLElement;
  private returns=new Set<()=>void>();
  private disposed=false;
  private hover?:{x:number;y:number};

  constructor(readonly canvas:HTMLCanvasElement) {
    this.view=new Viewport(canvas);
    this.assets.stream();
    this.flight=new Flight(this.view.frame.camera,{
      prefetch:star=>this.navigation?.prefetch(star),
      enter:star=>{
        this.map?.hover(null);
        this.navigation?.enter(star);
      },
      leave:star=>{
        this.setSystem(undefined);
        this.navigation?.leave(star);
        this.releaseReturns();
      },
    });
    this.controls=new Controls(canvas,{
      zoom:(delta,x,y)=>{
        const flight=this.flight;
        const star=flight.star?null:this.map?.destination(x,y);
        const hit=flight.star && delta<0?this.local?.subject(x,y)??this.sunAt(x,y):null;
        flight.zoom(delta,x,y,star,hit);
        this.abandon();
      },
      pan:(dx,dy)=>{
        this.flight.pan(dx,dy);
        this.abandon();
      },
      trackMode:()=>this.flight.tracking ? (this.hidden?"frame":"orbit") : null,
      look:(yaw,pitch)=>this.flight.look(yaw,pitch),
      rotate:(dx,dy)=>this.flight.rotate(dx,dy),
      hover:ev=>{
        this.hover=ev?{x:ev.clientX,y:ev.clientY}:undefined;
        this.interactive()?.hover(this.hidden?null:ev);
      },
      click:ev=>{
        if(this.hidden || ev.button===0 && ev.detail>=2){
          this.focus(ev);
          return;
        }
        this.interactive()?.click(ev);
      },
      key:ev=>{
        if(ev.code==="KeyC" || this.hidden&&ev.code==="Escape"){
          this.setCinematic(!this.hidden);
        }else if(this.hidden && (ev.code==="Digit0" || ev.code==="Numpad0")){
          this.flight.centerLens();
        }else if(ev.code==="KeyF"){
          this.focus(this.hover);
        }else if(ev.code==="Escape"){
          const layer=this.interactive();
          if(layer)layer.escape();
          else this.flight.exit();
        }else if(ev.code==="Home"&&this.flight.star){
          this.flight.visit(this.flight.star);
        }else return;
        ev.preventDefault();
      },
    });
    canvas.addEventListener("dblclick",this.doubleClick);
  }

  get cinematic():boolean { return this.hidden; }

  setRenderDebugEnabled(enabled: boolean): void {
    if (!enabled) {
      this.debug?.remove();
      this.debug = undefined;
    } else if (!this.debug) {
      this.debug = document.createElement("output");
      this.debug.className = "systemRenderStats";
      (document.getElementById("spaceHudRoot") ?? document.body).append(this.debug);
    }
  }

  focusSelection():void {
    this.local?.focus();
  }

  private abandon():void {
    if(!this.flight.star&&!this.flight.approaching)this.navigation?.abandon();
  }

  private interactive():Layer|undefined {
    if(!this.flight.star)return this.map;
    return this.flight.detailMix>.4?this.local:undefined;
  }

  private sunAt(x:number,y:number):Subject|null {
    const star=this.flight.star;
    if(!star)return null;
    const radius=solarRadius(star);
    if(!this.flight.camera.sphereHit(x,y,ORIGIN,radius,10))return null;
    return {id:"star:"+star.id,radius,position:()=>ORIGIN};
  }

  private doubleClick=(event:MouseEvent):void=>{
    if(event.button===0 && this.local && this.flight.detailMix>.5)this.focus(event);
  };

  private focus(at?:{clientX:number;clientY:number}|{x:number;y:number}):void {
    const rect=this.canvas.getBoundingClientRect();
    let x=this.canvas.clientWidth*.5,y=this.canvas.clientHeight*.5;
    if(at && rect.width && rect.height){
      x=(("clientX" in at?at.clientX:at.x)-rect.left)*this.canvas.clientWidth/rect.width;
      y=(("clientY" in at?at.clientY:at.y)-rect.top)*this.canvas.clientHeight/rect.height;
    }
    if(!this.flight.star){
      const star=this.map?.destination(x,y);
      if(star)this.flight.visit(star);
      return;
    }
    const hit=this.local?.subject(x,y)??this.sunAt(x,y);
    if(hit)this.flight.track(hit,hit.radius*3.86);
    else this.local?.focus();
  }

  setCinematic(hidden:boolean):void {
    this.hidden=hidden;
    if(!hidden)this.flight.centerLens();
    this.interactive()?.hover(null);
    document.body.classList.toggle("sf-cinematic",hidden);
    this.canvas.dataset.cinematic=String(hidden);
  }

  start(map:MapLayer,navigation:Navigation):void {
    this.map=map;
    this.navigation=navigation;
    this.view.start(this.draw);
  }

  setSystem(layer?:LocalLayer):void {
    if(this.local===layer)return;
    this.local?.dispose();
    this.local=layer;
    if(layer)this.flight.detailsArrived();
    if(this.disposed)layer?.dispose();
  }

  private releaseReturns():void {
    for(const done of this.returns)done();
    this.returns.clear();
  }

  toMap():Promise<void> {
    this.flight.exit();
    if(!this.flight.star||this.disposed)return Promise.resolve();
    return new Promise(resolve=>this.returns.add(resolve));
  }

  private draw=(f:Frame):void=>{
    const map=this.map;
    if(!map)return;
    if(!map.guided)this.controls.step(f.delta);
    map.tick(f.delta);
    const bodies=this.local?.prepare(f);
    const flight=this.flight;
    flight.update(f.delta,f.camera.width,f.camera.height,bodies);
    if(this.returns.size && flight.goalRadius<=LEAVE_RADIUS)this.releaseReturns();
    const cinematic=this.hidden||f.photograph;
    const star=flight.star;
    if(star&&!bodies)f.camera.clearSurface(ORIGIN,solarRadius(star));
    map.draw(f,cinematic);
    if(star){
      drawSun(f,star,flight.systemMix);
      this.local?.draw(f,cinematic);
    }
    if (this.debug) {
      const v = this.view;
      this.debug.hidden = this.hidden;
      this.debug.textContent = `${v.name}  ·  ${v.fps.toFixed(0)} fps  ·  ${Math.round(v.scale * 100)}%  ·  ${v.stats.calls} draws  ·  ${v.stats.triangles.toLocaleString()} triangles`;
    }
    const state=star?this.local&&flight.detailMix>=.99?"system":"approach":"galaxy";
    if(this.canvas.dataset.view!==state)this.canvas.dataset.view=state;
    const id=star?String(star.id):"";
    if(this.canvas.dataset.system!==id)this.canvas.dataset.system=id;
    if(this.canvas.hasAttribute("data-reframed")!==flight.reframed)this.canvas.toggleAttribute("data-reframed",flight.reframed);
    if(this.focused!==!!flight.tracking){
      this.focused=!!flight.tracking;
      this.canvas.dataset.tracking=String(this.focused);
    }
  };

  dispose():void {
    this.disposed=true;
    this.canvas.removeEventListener("dblclick",this.doubleClick);
    this.controls.dispose();
    this.debug?.remove();
    this.setCinematic(false);
    this.releaseReturns();
    this.local?.dispose();
    this.map?.dispose();
    this.local=this.map=this.navigation=undefined;
    this.assets.dispose();
    this.view.dispose();
  }
}
