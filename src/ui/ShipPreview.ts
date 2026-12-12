import type { ShipDesign } from "../data/ShipDesigns";
import { getShipModuleDefinition } from "../data/ShipDesigns";
import { Controls } from "../engine/Controls";
import { DEFAULT_PAINT, type Frame } from "../engine/Frame";
import { clamp, mix, Pose, type RGB, Vec3 } from "../engine/math";
import { VERTEX_STRIDE } from "../engine/models/Geometry";
import type { Hardpoint, SlotSelection } from "../engine/models/Loadout";
import { SystemAssetRegistry, type ShipSource } from "../engine/SystemAssetRegistry";
import { Viewport } from "../engine/Viewport";
import { getCanvasPoint } from "../scenes/shared/pointerMath";

/** This canvas survives panel refreshes. The draft can change every frame
 * without starting a second renderer or making an asynchronous asset request. */
export class ShipPreview {
  private readonly canvas=document.createElement("canvas");
  private readonly view=new Viewport(this.canvas,"preview");
  private readonly registry=new SystemAssetRegistry();
  private readonly controls:Controls;
  private observer:ResizeObserver;
  private source?:ShipSource;
  private paint:RGB=DEFAULT_PAINT;
  private selection?:SlotSelection;
  private hover?:Hardpoint;
  private alpha=2.61;
  private beta=.913;
  private zoom=1;
  private angleLocked=false;
  private pose=new Pose();

  constructor(private readonly onSelect:(slot:SlotSelection)=>void){
    this.canvas.className="fmShipPreviewCanvas";
    this.canvas.setAttribute("aria-label","Rotate or zoom the ship. Select a fitting to change it.");
    this.canvas.tabIndex=0;
    this.canvas.style.cursor="grab";
    this.controls=new Controls(this.canvas,{
      rotate:(x,y)=>{
        this.alpha+=x;
        this.beta=clamp(this.beta+y,.056,Math.PI-.071);
      },
      zoom:amount=>this.changeZoom(amount),
      changed:()=>{this.angleLocked=true;},
      hover:event=>{
        this.hover=event?this.pick(event):undefined;
        this.canvas.style.cursor=this.hover?"pointer":"grab";
        this.canvas.title=this.hover?this.describe(this.hover):"Drag to rotate · Scroll to zoom";
      },
      click:event=>{
        if(event.button!==0)return;
        const hit=this.pick(event);
        if(hit)this.onSelect({kind:hit.kind,index:hit.index});
      },
    },true);
    this.canvas.addEventListener("keydown",event=>{
      if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","=","+","-","0"].includes(event.key))return;
      event.stopPropagation();
      event.preventDefault();
      this.angleLocked=true;
      if(event.key==="ArrowLeft")this.alpha+=.159;
      else if(event.key==="ArrowRight")this.alpha-=.159;
      else if(event.key==="ArrowUp")this.beta=Math.max(.056,this.beta-.159);
      else if(event.key==="ArrowDown")this.beta=Math.min(Math.PI-.071,this.beta+.159);
      else this.adjust(event.key==="0"?"reset":event.key==="-"?"out":"in");
    });
    this.observer=new ResizeObserver(()=>this.fit());
    void this.view.init().then(()=>this.view.start(this.draw));
  }

  mount(host:HTMLElement,design:ShipDesign,paint:RGB|undefined,selection?:SlotSelection):void {
    this.observer.disconnect();
    if(this.canvas.parentElement!==host)host.prepend(this.canvas);
    this.observer.observe(host);
    this.paint=paint??DEFAULT_PAINT;
    this.show(design,selection);
    this.fit();
  }

  show(design:ShipDesign,selection?:SlotSelection):void {
    if(this.source?.kind!==design.shipKind)this.adjust("reset");
    this.source=this.registry.ship(design.shipKind,2,design);
    this.selection=selection;
    this.hover=undefined;
    this.canvas.dataset.hull=design.shipKind;
    this.canvas.dataset.fittings=this.source.parts.map(p=>p.point.moduleId??"_").join(",");
  }

  adjust(action:string):void {
    if(action==="reset"){
      this.alpha=2.61;
      this.beta=.913;
      this.zoom=1;
      this.angleLocked=false;
    }else this.changeZoom(action==="in"?-.228:.228);
  }

  private changeZoom(amount:number):void {
    this.zoom=clamp(this.zoom*Math.exp(amount),.349,2.1);
  }

  private describe(slot:Hardpoint):string {
    const label=getShipModuleDefinition(slot.moduleId)?.label??"Empty socket";
    return label+" · "+slot.kind+" "+(slot.index+1);
  }

  private pick(event:PointerEvent):Hardpoint|undefined {
    const pos=getCanvasPoint(this.canvas,event);
    if(!pos||!this.source)return;
    const c=this.view.frame.camera;
    let best:Hardpoint|undefined;
    let distance=Infinity;
    for(const {point} of this.source.parts){
      const socket=this.pose.compose(point.mount);
      const center=socket.move(0,.35,0).position;
      if(socket.y.dot(c.eye.subtract(center))<-.05)continue;
      const p=c.project(center);
      if(!p)continue;
      const radius=Math.max(9,socket.scale*c.focal/p.depth*.597);
      const d=Math.hypot(pos.canvasX-p.x,pos.canvasY-p.y);
      if(d<radius&&d<distance){
        best=point;
        distance=d;
      }
    }
    return best;
  }

  private fit():void {
    const host=this.canvas.parentElement;
    if(!host)return;
    const top=host.querySelector<HTMLElement>(".fmPreviewTopBands");
    const bottom=host.querySelector<HTMLElement>(".fmPreviewPalette, .fmPreviewBottomBands");
    const palette=host.querySelector<HTMLElement>(".fmPreviewPalette");
    const start=top?top.offsetHeight+top.offsetTop:0;
    const end=(palette??bottom)?.offsetTop??host.clientHeight;
    this.canvas.style.top=start+"px";
    this.canvas.style.height=Math.max(120,end-start)+"px";
  }

  private draw=(frame:Frame):void=>{
    const source=this.source;
    if(!source)return;
    frame.studio=true;
    frame.sun=new Vec3(8,12,8);
    frame.sunColor=[1,.837,.688];
    frame.sunPower=2.21;
    const c=frame.camera;
    if(!this.angleLocked&&!this.hover&&!this.selection&&frame.settings.motion)this.alpha+=frame.delta*.091;
    const k=1-Math.exp(-14*frame.delta);
    c.alpha=c.radius===1?this.alpha:mix(c.alpha,this.alpha,k);
    c.beta=c.radius===1?this.beta:mix(c.beta,this.beta,k);
    c.update(c.width,c.height);
    // Measure both axes so long hulls fill the space between the equipment
    // bands even when an open palette makes the viewport very wide.
    const {vertices,radius:bound}=source.hull.body;
    const step=VERTEX_STRIDE*Math.ceil(vertices.length/(VERTEX_STRIDE*850));
    const kx=c.focal/(c.width*.439),ky=c.focal/(c.height*.41);
    let distance=bound*1.35;
    for(let i=0;i<vertices.length;i+=step){
      const p=new Vec3(vertices[i],vertices[i+1],vertices[i+2]);
      const span=Math.max(Math.abs(c.right.dot(p))*kx,Math.abs(c.up.dot(p))*ky);
      distance=Math.max(distance,span-c.forward.dot(p));
    }
    const radius=distance*this.zoom;
    c.radius=c.radius===1?radius:mix(c.radius,radius,k);
    c.update(c.width,c.height);
    frame.shadowFocus={center:this.pose.position,radius:source.hull.body.radius*1.04};
    const selected=this.hover??this.selection;
    this.registry.drawShip(frame,source,this.pose,{paint:this.paint,selected});
    if(selected){
      const point=source.parts.find(p=>p.point.index===selected.index&&p.point.kind===selected.kind)?.point;
      if(point){
        const position=this.pose.compose(point.mount).move(0,.719,0).position;
        frame.light(position,[.021,.651,1],point.mount.scale*1.956,1.197);
      }
    }
  };

  dispose():void {
    this.observer.disconnect();
    this.controls.dispose();
    this.view.dispose();
    this.registry.dispose();
    this.canvas.remove();
  }
}
