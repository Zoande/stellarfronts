import { clamp } from "../../engine/math";

export type LabelBox = {x:number; y:number; w:number; h:number};

const controls = [
  "#spaceHudSidebar", "#spaceHudClock", "#spaceHudResources", "#spaceHudDarkMatter",
  "#spaceHudNotifications", "#spaceHudBottom", ".sfViewDock", ".game-logout-rail",
  ".game-username", ".spaceSelectionPanelContainer",
].join(",");

/** Match the canvas projection in CSS pixels. Only measure when controls
 * change size or a panel joins/leaves the HUD, never on a camera move. */
export class HudBounds {
  readonly boxes:LabelBox[]=[];
  private sizes?:ResizeObserver;
  private panels?:MutationObserver;

  constructor(){
    const root=document.getElementById("spaceHudRoot");
    if(!root)return;
    const measure=()=>{
      this.boxes.length=0;
      for(const node of document.querySelectorAll(controls)){
        const {left,top,width,height}=node.getBoundingClientRect();
        if(width&&height)this.boxes.push({x:left+width/2,y:top+height/2,w:width,h:height});
      }
    };
    const sizes=this.sizes=new ResizeObserver(measure);
    const observe=()=>{
      sizes.disconnect();
      sizes.observe(root);
      for(const el of document.querySelectorAll(controls))sizes.observe(el);
      measure();
    };
    this.panels=new MutationObserver(observe);
    this.panels.observe(root,{childList:true});
    observe();
  }

  /** Slide along a row at a screen edge. Central panels are obstacles,
   * never a reason to move a marker to the other side of the screen. */
  inset(x:number,y:number,w:number,h:number,width:number,margin:number):number {
    let left=0,right=width;
    for(const box of this.boxes){
      if(Math.abs(y-box.y)*2>=h+box.h+6||box.w>width*.45)continue;
      if(box.x-box.w/2<=16)left=Math.max(left,box.x+box.w/2);
      if(box.x+box.w/2>=width-16)right=Math.min(right,box.x-box.w/2);
    }
    const pad=margin+w/2;
    return clamp(x,Math.ceil(left+pad),Math.floor(right-pad));
  }

  dispose():void {
    this.panels?.disconnect();
    this.sizes?.disconnect();
  }
}
