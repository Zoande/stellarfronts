import { HudBounds, type LabelBox as Box } from "./shared/HudBounds";
import type { StarData } from "../data/StarMap";
import { NEBULA_DEFINITIONS, type NebulaRegion } from "../data/Nebula";
import type { Flight } from "../engine/Flight";
import { clamp, smooth, type RGB } from "../engine/math";
import { getClientIntelField } from "../game/ClientIntelligence";
import type { EmpireSystemRelation } from "../game/EmpireDisplayColors";

export interface GalaxyShipIcon {
  fleetIds:string[];
  x:number;
  z:number;
  color:RGB;
  moving:boolean;
  selected?:boolean;
  starId?:number;
}

export type GalaxyIconClickType = "ship" | "starbase" | "habitedPlanet";
interface LabelState {
  stars:StarData[];
  nebulae:NebulaRegion[];
  known:Set<number>|null;
  hover:number;
  stations:Set<number>;
  inhabited:Set<number>;
  fleets:GalaxyShipIcon[];
  relation:(id:number)=>EmpireSystemRelation;
}
type Target=Box & {starId?:number; icon?:GalaxyIconClickType; fleetIds?:string[]};
const ink="#030d18";
const palette:Record<EmpireSystemRelation,string>={
  own:"#6af4ce",foreign:"#c3cee0",hostile:"#ff796f",unowned:"#aad5ed",
};

function color(rgb:RGB):string {
  return "rgb("+rgb.map(c=>Math.round(51+clamp(c)*204)).join(" ")+")";
}

// Keep the readable text layer independent of the 3D resolution, directly
// above the canvas. The hit list always describes the last painted frame.
export class GalaxyLabels {
  private surface=document.createElement("canvas");
  private ctx=this.surface.getContext("2d")!;
  private targets:Target[]=[];
  private boxes:Box[]=[];
  private hud=new HudBounds();
  private width=0;
  private height=0;

  constructor(canvas:HTMLCanvasElement) {
    this.surface.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2";
    this.surface.className="galaxyLabels";
    this.surface.setAttribute("aria-hidden","true");
    canvas.after(this.surface);
  }

  hide():void {
    this.surface.hidden=true;
    this.targets.length=0;
  }

  hit(x:number,y:number):Target|undefined {
    return this.targets.find(b=>Math.abs(x-b.x)<=b.w*.5&&Math.abs(y-b.y)<=b.h*.5);
  }

  private free(b:Box):boolean {
    if(b.x<b.w*.5+3||b.y<b.h*.5+3||b.x>this.width-b.w*.5-3||b.y>this.height-b.h*.5-3)return false;
    return !this.boxes.some(a=>Math.abs(b.x-a.x)<(b.w+a.w)*.5+2&&Math.abs(b.y-a.y)<(b.h+a.h)*.5+2);
  }

  private covered(b:Box):boolean {
    return this.hud.boxes.some(a=>Math.abs(b.x-a.x)*2<b.w+a.w && Math.abs(b.y-a.y)*2<b.h+a.h);
  }

  private backdrop(box:Box,accent:string):void {
    const {x,y,w,h}=box;
    const g=this.ctx;
    g.beginPath();
    g.roundRect(x-w*.5,y-h*.5,w,h,4);
    g.fillStyle="#04101ded";
    g.fill();
    g.lineWidth=.8;
    g.strokeStyle=accent+"9e";
    g.stroke();
  }

  private drawFleet(flight:Flight,icon:GalaxyShipIcon,opacity:number):void {
    const p=flight.camera.project(flight.galaxyPoint(icon.x,icon.z));
    if(!p||p.x<-40||p.y<-40||p.x>this.width+40||p.y>this.height+40)return;
    const count=icon.fleetIds.length;
    const w=count>1?33:22;
    const yOffset=icon.moving?0:19;
    const box:Target={x:p.x,y:p.y-yOffset,w,h:20,icon:"ship",starId:icon.starId,fleetIds:icon.fleetIds};
    let free=this.free(box);
    if(!free&&!icon.moving){
      for(const [dx,dy] of [[22,-14],[-22,-14],[24,3],[-24,3]]){
        const moved={...box,x:p.x+dx,y:p.y+dy};
        if(this.free(moved)){Object.assign(box,moved);free=true;break;}
      }
    }
    if(!free){
      const x=this.hud.inset(box.x,box.y,w,box.h,this.width,4);
      if(Math.abs(x-box.x)<36+w*.5&&this.free({...box,x}))box.x=x;
      else if(this.covered(box))return;
    }
    const g=this.ctx;
    const accent=color(icon.color);
    g.save();
    g.translate(box.x,box.y);
    g.globalAlpha=opacity;
    if(icon.selected){
      g.shadowColor="#ffba59";
      g.shadowBlur=10;
    }
    g.fillStyle=ink;
    g.strokeStyle=icon.selected?"#ffcd70":accent;
    g.lineWidth=icon.selected?1.8:1;
    g.beginPath();
    g.roundRect(-w*.5,-9,w,18,4);
    g.fill();
    g.stroke();
    g.shadowBlur=0;
    g.translate(count>1?-6:0,0);
    g.beginPath();
    g.moveTo(0,-6);
    g.lineTo(6,5);
    g.lineTo(0,2.4);
    g.lineTo(-6,5);
    g.closePath();
    g.fillStyle=accent;
    g.fill();
    if(count>1){
      g.fillStyle="#f5fbff";
      g.font="bold 10px system-ui";
      g.fillText(String(count),12,0,13);
    }
    g.restore();
    this.targets.unshift(box);
    this.boxes.push(box);
  }

  private drawIcon(kind:"starbase"|"habitedPlanet",starId:number,x:number,y:number,accent:string):void {
    const g=this.ctx;
    g.save();
    g.translate(x,y);
    g.lineWidth=1.38;
    g.strokeStyle=g.fillStyle=accent;
    g.beginPath();
    if(kind==="starbase"){
      for(let i=0;i<6;i++)g.lineTo(Math.sin(i*Math.PI/3)*6,-Math.cos(i*Math.PI/3)*6);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.arc(0,0,2.1,0,2*Math.PI);
      g.fill();
    }else{
      g.arc(0,0,4.7,0,2*Math.PI);
      g.fill();
      g.beginPath();
      g.ellipse(0,0,7.1,1.81,-.43,0,Math.PI*2);
      g.stroke();
    }
    g.restore();
    this.targets.push({x,y,w:19,h:22,starId,icon:kind});
  }

  draw(flight:Flight,s:LabelState):void {
    const c=flight.camera;
    this.width=c.width;
    this.height=c.height;
    const scale=Math.min(2,window.devicePixelRatio||1);
    const w=Math.round(c.width*scale),h=Math.round(c.height*scale);
    if(w!==this.surface.width||h!==this.surface.height){
      this.surface.width=w;
      this.surface.height=h;
    }
    this.surface.hidden=false;
    const g=this.ctx;
    g.setTransform(scale,0,0,scale,0,0);
    g.clearRect(0,0,this.width,this.height);
    g.textAlign="center";
    g.textBaseline="middle";
    g.lineJoin="round";
    this.targets.length=this.boxes.length=0;
    const opacity=smooth(47,98,flight.galaxyRadius);
    const near=smooth(627,294,flight.galaxyRadius);
    const medium=smooth(913,481,flight.galaxyRadius);
    if(opacity<.01)return;
    this.boxes.push(...this.hud.boxes);
    const items=[];
    for(const star of s.stars){
      const id=star.id;
      if(s.known&&!s.known.has(id))continue;
      const p=c.project(flight.galaxyPoint(star.x,star.z));
      if(!p||p.x<0||p.y<0||p.x>this.width||p.y>this.height)continue;
      const focus=s.hover===id||flight.approaching?.id===id;
      const base=s.stations.has(id),colony=s.inhabited.has(id);
      const priority=focus?4:colony?3:base?2:1;
      this.boxes.push({x:p.x,y:p.y,w:7,h:7});
      if(priority===1&&near===0)continue;
      items.push({star,id,p,priority,base,colony,focus});
    }
    // Reserve room for interactive fleet markers before fitting text.
    for(const icon of s.fleets)this.drawFleet(flight,icon,opacity);
    items.sort((a,b)=>b.priority-a.priority || a.id-b.id);
    for(const {star,id,p,base,colony,focus} of items){
      const accent=palette[s.relation(id)];
      const signal=getClientIntelField<string>("star",id,"name");
      const stale=signal.status==="stale";
      const text=signal.status==="unknown"?star.name:String(signal.value);
      const symbols=Number(base)+Number(colony);
      const showName=focus||(symbols?medium>.07:near>.07);
      const fontSize=focus?13:12;
      g.font=(symbols||focus?"600 ":"500 ")+fontSize+"px 'Rajdhani', 'Trebuchet MS', sans-serif";
      const tw=showName?Math.min(132,g.measureText(text).width+9):0;
      const fullWidth=tw+symbols*19+(symbols?4:0);
      if(!fullWidth)continue;
      const height=symbols?21:17;
      const box:Target={x:p.x,y:p.y+20,w:fullWidth,h:height,starId:id};
      const found=[[0,21],[0,-21],[fullWidth*.5+12,0],[-fullWidth*.5-12,0]].some(([x,y])=>{
        box.x=p.x+x;
        box.y=p.y+y;
        return this.free(box);
      });
      if(!found){
        if(!symbols)continue;
        // A compact marker keeps starbases and colonies actionable at the
        // widest zoom even if their full nameplate does not fit.
        box.w=symbols*19+3;
        box.y=p.y+19;
        box.x=this.hud.inset(p.x,box.y,box.w,height,this.width,4);
        if(Math.abs(box.x-p.x)>36+box.w*.5 || this.covered(box) || (!this.free(box)&&!focus&&flight.galaxyRadius>480))continue;
      }
      this.boxes.push(box);
      g.globalAlpha=opacity*(focus||symbols?1:near);
      if(symbols)this.backdrop(box,accent);
      if(base)this.drawIcon("starbase",id,box.x-box.w*.5+11.5,box.y,accent);
      if(colony)this.drawIcon("habitedPlanet",id,box.x+box.w*.5-11.5,box.y,accent);
      if(tw&&found){
        const x=box.x+(Number(base)-Number(colony))*9.5;
        g.lineWidth=3.6;
        g.strokeStyle="#020918c2";
        g.strokeText(text,x,box.y+1,tw-6);
        g.fillStyle=stale?"#9eacbe":focus?"#ffdf9a":symbols?"#effaff":"#dce9f6";
        g.fillText(text,x,box.y+1,tw-6);
      }
      this.targets.push(box);
    }
    if(medium>0){
      g.font="600 10px 'Trebuchet MS', sans-serif";
      for(const cloud of s.nebulae){
        const p=c.project(flight.galaxyPoint(cloud.centerX,cloud.centerZ));
        if(!p)continue;
        const def=NEBULA_DEFINITIONS[cloud.kind];
        const text=def.label.toUpperCase().split("").join(" ");
        const box={x:p.x,y:p.y,w:g.measureText(text).width+24,h:17};
        if(!this.free(box))continue;
        g.globalAlpha=opacity*medium*.94;
        g.strokeStyle=ink;
        g.lineWidth=3;
        g.strokeText(text,p.x,p.y);
        g.fillStyle=color(def.accentColor);
        g.fillText(text,p.x,p.y);
        this.boxes.push(box);
      }
    }
  }

  dispose():void {
    this.hud.dispose();
    this.surface.remove();
    this.targets.length=this.boxes.length=0;
  }
}
