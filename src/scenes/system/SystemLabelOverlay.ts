import { HudBounds, type LabelBox as Rect } from "../shared/HudBounds";
import type { Camera } from "../../engine/Camera";
import type { VisualObject } from "../../engine/SpatialIndex";
import { clamp } from "../../engine/math";
import type { StarbaseLevel, StarbaseShipKind } from "../../data/Starbase";
import { modelArt } from "../../ui/ModelArt";
import "./orbital-labels.css";

export interface SystemLabelOverlayItem {
  object:VisualObject;
  text:string;
  detail?:string;
  portrait?:StarbaseShipKind|StarbaseLevel;
  accent?:string;
  priority:number;
  onClick?:(event:MouseEvent)=>void;
}

interface Label {
  element:HTMLButtonElement;
  art:HTMLElement;
  title:HTMLElement;
  detail:HTMLElement;
  line:SVGLineElement;
  item:SystemLabelOverlayItem;
  rect?:Rect;
  width:number;
}

function overlaps(a:Rect,b:Rect):boolean {
  return Math.abs(a.x-b.x)*2<a.w+b.w+7 && Math.abs(a.y-b.y)*2<a.h+b.h+6;
}

/** Visible buttons retain keyboard focus. Pointer hit tests use the same
 * rectangles on the canvas so a label can never swallow a wheel or pinch. */
export class SystemLabelOverlay {
  private root=document.createElement("div");
  private svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  private nodes=new Map<string,Label>();
  private placed:Label[]=[];
  private hud=new HudBounds();
  private measure=document.createElement("canvas").getContext("2d")!;

  constructor(parent:HTMLElement=document.getElementById("spaceHudRoot")??document.body){
    this.root.className="systemLabelOverlay";
    this.svg.setAttribute("aria-hidden","true");
    this.root.append(this.svg);
    parent.append(this.root);
  }

  private node(item:SystemLabelOverlayItem):Label {
    const {role,key}=item.object;
    let label=this.nodes.get(key);
    if(!label){
      const element=document.createElement("button");
      element.type="button";
      element.className="systemLabelNode "+role;
      element.dataset.object=key;
      const title=document.createElement("strong"),detail=document.createElement("small");
      const art=document.createElement("span");
      art.className="systemLabelArt";
      art.setAttribute("aria-hidden","true");
      element.append(art,title,detail);
      const line=document.createElementNS(this.svg.namespaceURI!,"line") as SVGLineElement;
      this.svg.append(line);
      this.root.append(element);
      label={element,art,title,detail,line,item,width:0};
      this.nodes.set(key,label);
    }
    const {element,line,title,detail,art}=label;
    const change=!label.width || label.item.portrait!==item.portrait;
    if(change){
      element.classList.toggle("illustrated",!!item.portrait);
      art.style.cssText=item.portrait?modelArt(item.portrait):"";
    }
    if(change || title.textContent!==item.text || detail.textContent!==(item.detail??"")){
      title.textContent=item.text;
      detail.textContent=item.detail??"";
      this.measure.font="600 12px 'Trebuchet MS', sans-serif";
      const tw=this.measure.measureText(item.text).width;
      this.measure.font="10px 'Trebuchet MS', sans-serif";
      const content=Math.ceil(Math.max(tw,this.measure.measureText(item.detail??"").width));
      label.width=clamp(content,24,136)+(item.portrait?63:38);
      element.style.width=label.width+"px";
    }
    if(!element.style.getPropertyValue("--label-accent") || label.item.accent!==item.accent){
      const accent=item.accent??"#9fd8fa";
      element.style.setProperty("--label-accent",accent);
      line.setAttribute("stroke",accent);
    }
    element.tabIndex=item.onClick?0:-1;
    element.onclick=item.onClick??null;
    label.item=item;
    return label;
  }

  draw(c:Camera,items:SystemLabelOverlayItem[],opacity:number,hover?:string):void {
    this.placed.length=0;
    this.root.hidden=opacity<.035;
    if(this.root.hidden)return;
    this.root.style.opacity=opacity.toFixed(2);
    const live=new Set(items.map(item=>item.object.key));
    for(const [key,n] of this.nodes){
      if(live.has(key))continue;
      n.element.remove();
      n.line.remove();
      this.nodes.delete(key);
    }
    const margin=7;
    const occupied:Rect[]=[...this.hud.boxes];
    const candidates=items.sort((a,b)=>b.priority-a.priority).map(item=>{
      const obj=item.object;
      const p=c.project(obj.position);
      const radius=p?clamp(obj.radius*c.focal/p.depth,3,c.height*.42):0;
      if(p)occupied.push({x:p.x,y:p.y,w:2*radius,h:2*radius});
      return {p,radius,item};
    });
    for(const {item,radius,p} of candidates){
      const n=this.node(item);
      const {element,line}=n;
      n.rect=undefined;
      const w=n.width,h=item.detail||item.portrait?34:22;
      const hot=item.object.key===hover;
      if(p && p.x>=0&&p.x<=c.width&&p.y>=0&&p.y<=c.height && radius<c.height*.284){
        const above=item.object.role==="fleet"||item.object.role==="starbase";
        const dx=radius+13+w*.5;
        const dy=(above?-1:1)*(radius+11+h*.5);
        // Several ships can be staged at the same coordinates. At narrow
        // widths let them stack above and below a nearby orbiting body.
        const row=Math.sign(dy)*(h+8);
        const slots=[[0,dy],[0,-dy],[dx,0],[-dx,0],[dx,dy],[-dx,dy],[dx,-dy],[-dx,-dy],
          [0,dy+row],[0,-dy-row]];
        if(above)slots.push([0,dy+2*row],[0,-dy-2*row]);
        for(const [x,y] of slots){
          // Slide the top and bottom positions in from a viewport edge.
          // Keep the leader line anchored to the object after the slide.
          const cx=x===0?this.hud.inset(p.x,p.y+y,w,h,c.width,margin):p.x+x;
          const rect={x:Math.round(cx),y:Math.round(p.y+y),w,h};
          if(rect.x-w*.5<margin || rect.x+w*.5>c.width-margin || rect.y-h*.5<margin || rect.y+h*.5>c.height-margin)continue;
          if(occupied.some(other=>overlaps(rect,other)))continue;
          n.rect=rect;
          occupied.push(rect);
          this.placed.push(n);
          element.style.transform="translate3d("+Math.round(rect.x-w*.5)+"px,"+Math.round(rect.y-h*.5)+"px,0)";
          element.classList.toggle("hot",hot);
          const vx=rect.x-p.x,vy=rect.y-p.y;
          const k=Math.min((radius+3)/Math.hypot(vx,vy),1);
          const q=1-Math.min(w*.5/(Math.abs(vx)||.001),h*.5/(Math.abs(vy)||.001));
          line.setAttribute("x1",String(p.x+k*vx));
          line.setAttribute("y1",String(p.y+k*vy));
          line.setAttribute("x2",String(p.x+q*vx));
          line.setAttribute("y2",String(p.y+q*vy));
          break;
        }
      }
      element.hidden=!n.rect;
      line.style.display=n.rect?"":"none";
    }
  }

  hit(x:number,y:number):SystemLabelOverlayItem|undefined {
    if(this.root.hidden)return;
    return this.placed.find(({rect:r})=>r&&2*Math.abs(r.x-x)<r.w&&2*Math.abs(r.y-y)<r.h)?.item;
  }

  hide():void { this.root.hidden=true; }
  dispose():void {
    this.hud.dispose();
    this.root.remove();
    this.nodes.clear();
    this.placed.length=0;
  }
}
