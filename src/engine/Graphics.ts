import { GRAPHICS, type GraphicsSettings } from "./Frame";
import { clamp } from "./math";

export type Preset=keyof typeof GRAPHICS;
const STORAGE="stellarfronts.graphics.v1";
const defaults:GraphicsSettings={...GRAPHICS.High,
  motion:typeof matchMedia==="undefined" || !matchMedia("(prefers-reduced-motion: reduce)").matches,
};

function sanitize(input:Partial<GraphicsSettings>):GraphicsSettings {
  const valid=(key:keyof GraphicsSettings)=>typeof input[key]==="boolean"?Boolean(input[key]):Boolean(defaults[key]);
  return {
    detail:Number.isInteger(input.detail)?clamp(input.detail!,0,3) as GraphicsSettings["detail"]:defaults.detail,
    resolution:Number.isFinite(input.resolution)?clamp(input.resolution!,.5,2):defaults.resolution,
    bloom:valid("bloom"),adaptive:valid("adaptive"),motion:valid("motion"),shadows:valid("shadows"),
  };
}

function read():GraphicsSettings {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE)??"{}") as Partial<GraphicsSettings>);
  } catch { return {...defaults}; }
}

export const graphics=read();
const changed=new EventTarget();
export function setGraphics(patch:Partial<GraphicsSettings>):void {
  Object.assign(graphics,sanitize({...graphics,...patch}));
  try { localStorage.setItem(STORAGE,JSON.stringify(graphics)); } catch { /* Ephemeral storage is fine. */ }
  changed.dispatchEvent(new Event("change"));
}
export function onGraphicsChanged(callback:()=>void):()=>void {
  changed.addEventListener("change",callback);
  return ()=>changed.removeEventListener("change",callback);
}
export function presetOf(settings=graphics):Preset|"Custom" {
  return (Object.keys(GRAPHICS) as Preset[]).find(key=> {
    const fixed=GRAPHICS[key];
    return (Object.keys(fixed) as (keyof GraphicsSettings)[]).every(k=>k==="motion" || fixed[k]===settings[k]);
  })??"Custom";
}

/** Decouple the drawing buffer from the logical projection. Only change
 * scales after a sustained run of slow/fast frames, never mid resize. */
export class Resolution {
  private timer=0;
  private intervals=0;
  private boost=0;
  private factor=1;
  reset():void { this.factor=1; this.timer=this.intervals=this.boost=0; }

  sample(dt:number,settings:GraphicsSettings):number {
    if(!settings.adaptive){
      this.reset();
      return settings.resolution;
    }
    if(dt>.0001) {
      this.timer+=Math.min(.6,dt);
      this.intervals++;
    }
    if(this.timer>=1.65 && this.intervals>=5) {
      const ms=this.timer*1000/this.intervals;
      this.timer=this.intervals=0;
      if(ms>23.5){
        this.factor=Math.max(.46,this.factor-(ms>41?.175:.095));
        this.boost=0;
      }else if(ms<17.45){
        if(++this.boost>=3){
          this.boost=0;
          this.factor=Math.min(this.factor+.063,1);
        }
      }else this.boost=0;
    }
    return Math.max(.5,settings.resolution*this.factor);
  }
}
