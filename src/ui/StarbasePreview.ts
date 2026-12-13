import {
  getNextStarbaseLevel, STARBASE_BUILDING_DEFINITIONS, STARBASE_LEVEL_DEFINITIONS, STARBASE_LEVEL_ORDER,
  type StarbaseBuildingKind, type StarbaseLevel,
} from "../data/Starbase";
import type { Frame } from "../engine/Frame";
import { Pose, Vec3 } from "../engine/math";
import type { Station } from "../engine/models/Stations";
import { stationActivity } from "../engine/StationActivity";
import { SystemAssetRegistry, type StationStyle } from "../engine/SystemAssetRegistry";
import { Viewport } from "../engine/Viewport";
import { getCanvasPoint } from "../scenes/shared/pointerMath";
import { InspectionOrbit } from "./InspectionOrbit";
import type { StarbasePanelData } from "./StarbasePanel";
import "./starbase-preview.css";

const IDENTITY=new Pose();

/** A persistent canvas. Hovering a proposal makes a local copy of the slot
 * list and never changes the received station or sends a build command. */
export class StarbasePreview {
  private registry=new SystemAssetRegistry();
  private canvas:HTMLCanvasElement;
  private view:Viewport;
  private orbit:InspectionOrbit;
  private model?:Station;
  private level:StarbaseLevel="outpost";
  private id?:string;
  private next=false;
  private live:StationStyle={};
  private style:StationStyle={};
  private selected?:number;
  private hover?:number;
  private proposal?:StarbaseBuildingKind;
  private power?:string;

  constructor(private host:HTMLElement,select:(slot:number)=>void){
    host.innerHTML=`
      <canvas class="sbPreviewCanvas" aria-label="Station view. Drag to rotate, scroll to zoom, or select a berth."></canvas>
      <div class="sbPreviewLegend">
        <small data-sb-stamp></small>
        <strong data-sb-frame></strong>
        <span data-sb-readout></span>
        <button type="button" data-sb-compare></button>
      </div>
      <div class="sbViewTools">
        <button type="button" data-sb-reset aria-label="Reset station view" title="Reset view (0)">↺</button>
        <button type="button" data-sb-inspect aria-expanded="false">Inspect</button>
      </div>
      <span class="sbPreviewHint">Drag to rotate · Scroll to zoom</span>
      <output class="sbBerthLabel" hidden></output>`;
    this.canvas=this.get("canvas");
    this.view=new Viewport(this.canvas,"preview");
    this.orbit=new InspectionOrbit(this.canvas,1.996,1.06,{
      hover:event=>{
        const over=event?this.pick(event):undefined;
        this.canvas.style.cursor=over===undefined?"grab":"pointer";
        this.highlight(over);
      },
      click:event=>{
        if(event.button!==0||this.next)return;
        const slot=this.pick(event);
        if(slot!==undefined)select(slot);
      },
    });
    this.get("[data-sb-compare]").addEventListener("click",()=>this.compare());
    this.get("[data-sb-inspect]").addEventListener("click",()=>this.expand(!this.expanded));
    this.get("[data-sb-reset]").addEventListener("click",()=>this.orbit.adjust("reset"));
    void this.view.init().then(()=>this.view.start(this.draw));
  }

  private get<T extends HTMLElement=HTMLElement>(selector:string):T {
    return this.host.querySelector<T>(selector)!;
  }

  private get expanded():boolean { return !!this.host.parentElement?.classList.contains("sbExpanded"); }

  expand(open:boolean):void {
    this.host.parentElement?.classList.toggle("sbExpanded",open);
    const button=this.get("[data-sb-inspect]");
    button.textContent=open?"Back to station":"Inspect";
    button.setAttribute("aria-expanded",String(open));
  }

  back():boolean {
    if(this.expanded)this.expand(false);
    else if(this.next)this.compare();
    else return false;
    return true;
  }

  compare():void {
    this.next=!this.next && !!getNextStarbaseLevel(this.level);
    this.hover=this.proposal=undefined;
    this.rebuild();
  }

  update(data:StarbasePanelData,slot:number|null):void {
    const level=data.starbase?.level??data.summary?.level??"outpost";
    const changed=this.id!==data.id || this.level!==level;
    if(changed){
      this.next=false;
      this.orbit.adjust("reset");
      this.expand(false);
    }
    const selectionChanged=this.selected!==(slot??undefined);
    this.level=level;
    this.id=data.id;
    this.power=data.power;
    this.selected=slot??undefined;
    if(selectionChanged && this.selected!==undefined)this.next=false;
    this.live=stationActivity(data.starbase??data.summary,data.starbase,id=>data.shipDesigns?.find(d=>d.id===id));
    this.live.paint=data.ownerColor;
    this.proposal=this.hover=undefined;
    this.rebuild();
    if(selectionChanged || changed){
      const berth=this.selected!==undefined?this.model?.berths[this.selected]:undefined;
      if(berth)this.orbit.face(berth.position);
      else this.orbit.adjust("reset");
    }
  }

  /** Entering a picker card also works with keyboard focus. */
  highlight(slot?:number,proposal?:StarbaseBuildingKind):void {
    if(slot===this.hover && this.proposal===proposal)return;
    if(proposal && this.next)this.compare();
    this.hover=slot;
    this.proposal=proposal;
    this.refreshStyle();
  }

  private rebuild():void {
    const next=getNextStarbaseLevel(this.level);
    const shown=this.next&&next?next:this.level;
    const def=STARBASE_LEVEL_DEFINITIONS[shown];
    this.model=this.registry.station(shown,2);
    this.canvas.dataset.level=shown;
    this.canvas.dataset.comparing=String(this.next);
    this.host.classList.toggle("sbProposed",this.next);
    const tier=STARBASE_LEVEL_ORDER.indexOf(shown)+1;
    this.get("[data-sb-stamp]").textContent=(this.next?"Upgrade preview":"Station")+"  /  0"+tier;
    this.get("[data-sb-frame]").textContent=def.label;
    this.get("[data-sb-readout]").textContent=def.buildingSlots+" berths"+
      (this.next||!this.power?"":" · "+this.power+" power");
    const button=this.get("[data-sb-compare]");
    button.hidden=!next;
    button.textContent=this.next?"Show current":next?"Preview "+STARBASE_LEVEL_DEFINITIONS[next].label:"";
    button.setAttribute("aria-pressed",String(this.next));
    this.refreshStyle();
  }

  private refreshStyle():void {
    const index=this.hover??(this.next?undefined:this.selected);
    this.style=this.next?{paint:this.live.paint,buildings:this.live.buildings}:{...this.live};
    if(index!==undefined && this.proposal){
      const buildings=[...(this.style.buildings??[])];
      buildings[index]=this.proposal;
      this.style.buildings=buildings;
    }
    this.style.selectedBerth=index;
    const label=this.get(".sbBerthLabel");
    label.hidden=index===undefined;
    if(index!==undefined){
      const building=this.style.buildings?.[index];
      label.textContent=(this.proposal?"Preview · ":"")+"Berth "+(index+1)+" · "+
        (building?STARBASE_BUILDING_DEFINITIONS[building].label:"Vacant");
    }
    this.canvas.dataset.berth=index===undefined?"":String(index);
    this.canvas.dataset.module=this.proposal??"";
  }

  private pick(event:PointerEvent):number|undefined {
    const pointer=getCanvasPoint(this.canvas,event);
    if(!pointer || !this.model)return;
    const c=this.view.frame.camera;
    if(c.eye.y<0)return;
    let best:number|undefined;
    let near=Infinity;
    for(const [index,socket] of this.model.berths.entries()){
      const point=socket.move(0,this.style.buildings?.[index]?.427:0,0).position;
      const hit=c.sphereHit(pointer.canvasX,pointer.canvasY,point,.84*socket.scale,9);
      if(hit!==null && hit<near){
        best=index;
        near=hit;
      }
    }
    return best;
  }

  private draw=(frame:Frame):void=>{
    const station=this.model;
    if(!station)return;
    frame.studio=true;
    frame.sun=new Vec3(17,21,5);
    frame.sunColor=[1,.775,.548];
    frame.sunPower=2.57;
    const berth=!this.next && this.selected!==undefined?station.berths[this.selected]:undefined;
    const focus=berth?{center:berth.move(0,.39,0).position,radius:1.817*berth.scale}:undefined;
    this.orbit.step(frame,{station,registry:this.registry,style:this.style},this.hover===undefined && !focus,focus);
    frame.shadowFocus=focus??{center:IDENTITY.position,radius:station.radius};
    this.registry.drawStation(frame,station,IDENTITY,this.style);
  };

  dispose():void {
    this.orbit.dispose();
    this.view.dispose();
    this.registry.dispose();
    this.host.replaceChildren();
  }
}
