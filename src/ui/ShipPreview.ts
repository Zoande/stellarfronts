import type { ShipDesign } from "../data/ShipDesigns";
import { getShipModuleDefinition } from "../data/ShipDesigns";
import { fitSocket } from "../engine/Framing";
import { InspectionOrbit } from "./InspectionOrbit";
import { DEFAULT_PAINT, type Frame } from "../engine/Frame";
import { Pose, type RGB, Vec3 } from "../engine/math";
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
  private readonly orbit:InspectionOrbit;
  private observer:ResizeObserver;
  private source?:ShipSource;
  private paint:RGB=DEFAULT_PAINT;
  private selection?:SlotSelection;
  private hover?:Hardpoint;
  private pinned?:Hardpoint;
  private toggle?:HTMLButtonElement;
  private readout?:HTMLElement;
  private wide=false;
  private pose=new Pose();

  constructor(private readonly onSelect:(slot:SlotSelection)=>void){
    this.canvas.className="fmShipPreviewCanvas";
    this.canvas.setAttribute("aria-label","Rotate or zoom the ship. Select a fitting to change it.");
    this.orbit=new InspectionOrbit(this.canvas,2.61,.913,{
      reset:()=>{
        if(this.pinned)this.wide=true;
        this.syncView();
      },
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
    });
    this.observer=new ResizeObserver(()=>this.fit());
    void this.view.init().then(()=>this.view.start(this.draw));
  }

  mount(host:HTMLElement,design:ShipDesign,paint:RGB|undefined,selection?:SlotSelection):void {
    this.observer.disconnect();
    if(this.canvas.parentElement!==host)host.prepend(this.canvas);
    this.observer.observe(host);
    this.paint=paint??DEFAULT_PAINT;
    this.toggle=host.querySelector<HTMLButtonElement>("[data-fm-fitting-view]")??undefined;
    this.readout=host.querySelector<HTMLElement>("[data-fm-fitting-name]")??undefined;
    this.show(design,selection);
    const slot=this.selectedPoint(selection);
    const changed=slot?.name!==this.pinned?.name;
    this.pinned=slot;
    if(changed){
      if(!slot)this.wide=false;
      this.orbit.inspect(this.view.frame,slot&&!this.wide?fitSocket(slot):undefined);
    }
    if(this.toggle)this.toggle.onclick=()=>{
      if(!this.pinned)return;
      this.wide=!this.wide;
      this.orbit.inspect(this.view.frame,this.wide?undefined:fitSocket(this.pinned));
      this.syncView();
    };
    this.syncView();
    this.describeFitting();
    this.fit();
  }

  private selectedPoint(selection?:SlotSelection):Hardpoint|undefined {
    if(!selection)return;
    return this.source?.parts.find(({point})=>point.kind===selection.kind && point.index===selection.index)?.point;
  }

  private syncView():void {
    const active=this.orbit.inspecting;
    this.canvas.dataset.inspecting=active?this.pinned?.name??"":"";
    if(this.toggle){
      this.toggle.hidden=!this.pinned;
      this.toggle.textContent=active?"Whole ship":"Inspect slot";
      this.toggle.title=active?"Return to the previous angle and zoom":"Center the selected fitting";
    }
  }

  show(design:ShipDesign,selection?:SlotSelection):void {
    if(this.source?.kind!==design.shipKind)this.adjust("reset");
    this.source=this.registry.ship(design.shipKind,2,design);
    this.selection=selection;
    this.hover=undefined;
    this.canvas.dataset.hull=design.shipKind;
    this.canvas.dataset.fittings=this.source.parts.map(p=>p.point.moduleId??"_").join(",");
    this.describeFitting();
  }

  private describeFitting():void {
    const point=this.selectedPoint(this.pinned);
    if(this.readout && point){
      const label=getShipModuleDefinition(point.moduleId)?.label??"Empty socket";
      this.readout.textContent="Slot "+(point.index+1)+" · "+label;
      this.readout.title=this.readout.textContent;
    }
  }

  adjust(action:string):void {
    this.orbit.adjust(action);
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
    this.orbit.step(frame,source,!this.hover&&!this.selection);
    const focus=this.orbit.inspecting?this.pinned:undefined;
    frame.shadowFocus=focus?{center:focus.mount.position,radius:focus.mount.scale*3.93}:
      {center:this.pose.position,radius:source.hull.body.radius*1.04};
    const selected=this.hover??this.selection;
    const point=this.selectedPoint(selected);
    // Leave the actual material and small surface details unobscured in
    // the close-up. The reticle is useful at a distance or on empty rails.
    const close=!!focus&&point?.name===focus.name&&!!point.moduleId;
    this.registry.drawShip(frame,source,this.pose,{paint:this.paint,selected:close?undefined:selected});
    if(point){
      const position=this.pose.compose(point.mount).move(0,.719,0).position;
      frame.light(position,[.021,.651,1],point.mount.scale*1.956,close?.43:1.197);
    }
  };

  dispose():void {
    this.observer.disconnect();
    this.orbit.dispose();
    this.view.dispose();
    this.registry.dispose();
    this.canvas.remove();
  }
}
