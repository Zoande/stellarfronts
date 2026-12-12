import { GALAXY_MAP } from "../data/GalaxyMap";
import type { StarData } from "../data/StarMap";
import { Camera } from "./Camera";
import { clamp, mix, smooth, Vec3, type Point } from "./math";

/** A galaxy unit spans 14 system units. Each local zero is an exact change
 * of origin, with no change of lens, projection, direction or eye position. */
export const GALAXY_SCALE = 14;
export const PREFETCH_RADIUS = 154 * GALAXY_SCALE;
export const LEAVE_RADIUS = 91 * GALAXY_SCALE;
export const ENTER_RADIUS = 61 * GALAXY_SCALE;
export const SYSTEM_OVERVIEW = 135;
export const LAYER_START = 74 * GALAXY_SCALE;
export const LAYER_END = 24 * GALAXY_SCALE;
const MAX_RADIUS = GALAXY_MAP.camera.maxRadius * GALAXY_SCALE;
const MIN_FREE_RADIUS = 41 * GALAXY_SCALE;
export interface Subject {
  id: string;
  radius: number;
  position: () => Point | null;
}

export interface FlightCallbacks {
  prefetch: (star: StarData) => void;
  enter: (star: StarData) => void;
  leave: (star: StarData) => void;
}

function galaxyPoint(star: StarData):Vec3 {
  return new Vec3(star.x*GALAXY_SCALE,0,star.z*GALAXY_SCALE);
}

export class Flight {
  readonly camera: Camera;
  private origin=new Vec3();
  private destination=new Vec3();
  private desiredRadius:number;
  private azimuth:number;
  private tilt:number;
  private candidate: StarData|null=null;
  private aimX=Infinity;
  private aimY=Infinity;
  private warmed: number|null=null;
  private anchor: StarData|null=null;
  private subject:Subject|null=null;
  private previousPosition:Vec3|null=null;
  private shake=0;
  private approachAngle=0;
  private turned=false;
  private elapsed=0;
  private returning=false;
  private threshold=.38;
  private returnTarget=new Vec3();
  private returnRadius:number;

  constructor(camera:Camera,private callbacks: FlightCallbacks) {
    this.camera=camera;
    const cfg=GALAXY_MAP.camera;
    camera.radius=this.desiredRadius=this.returnRadius=cfg.startRadius*GALAXY_SCALE;
    camera.alpha=this.azimuth=cfg.startAlpha;
    camera.beta=this.tilt=cfg.startBeta;
  }

  get star():StarData|null { return this.anchor; }
  get approaching():StarData|null { return this.candidate; }
  get tracking():string|null { return this.subject?.id??null; }
  get goalRadius():number { return this.desiredRadius; }
  get galaxyOrigin():Vec3 { return this.origin.scale(-1); }
  get galaxyRadius():number { return this.camera.radius/GALAXY_SCALE; }
  get systemMix():number { return this.anchor ? smooth(LAYER_START,LAYER_END,this.camera.radius) : 0; }

  galaxyPoint(x:number,z:number,y=0):Vec3 {
    return new Vec3(x*GALAXY_SCALE-this.origin.x,y*GALAXY_SCALE,z*GALAXY_SCALE-this.origin.z);
  }
  get galaxyTarget():Vec3 { return this.camera.target.add(this.origin).scale(1/GALAXY_SCALE); }

  /** Render the same point in a new local basis without rounding the world
   * coordinates to floats. GPU-facing positions are later camera-relative. */
  private rebase(star:StarData|null):void {
    const next=star?galaxyPoint(star):new Vec3();
    const delta=this.origin.subtract(next);
    this.camera.target=this.camera.target.add(delta);
    this.destination=this.destination.add(delta);
    this.origin=next;
    this.anchor=star;
    this.camera.update(this.camera.width,this.camera.height);
  }

  private aim(star:StarData):void {
    if(this.candidate?.id===star.id)return;
    this.candidate=star;
    this.warmed=null;
    this.returnTarget=this.camera.target.add(this.origin);
    this.returnRadius=Math.max(this.camera.radius,LEAVE_RADIUS*1.6);
  }

  private warm():void {
    if(!this.candidate || this.warmed===this.candidate.id)return;
    this.warmed=this.candidate.id;
    this.callbacks.prefetch(this.candidate);
  }

  private enter():void {
    const star=this.candidate;
    if(!star || this.anchor?.id===star.id)return;
    this.warm();
    this.approachAngle=0;
    this.turned=false;
    this.rebase(star);
    this.destination=new Vec3();
    this.callbacks.enter(star);
  }

  private leave():void {
    const old=this.anchor;
    this.release();
    this.candidate=null;
    this.warmed=null;
    this.rebase(null);
    this.approachAngle=0;
    if(old)this.callbacks.leave(old);
  }

  /** Direct UI navigation uses the same flight path as a continuous zoom. */
  visit(star:StarData,radius=SYSTEM_OVERVIEW):void {
    this.release();
    if(this.anchor?.id!==star.id){
      if(this.anchor)this.leave();
      this.aim(star);
      this.enter();
    }
    this.returning=false;
    this.destination=new Vec3();
    this.desiredRadius=radius;
    this.tilt=clamp(this.tilt,.311,1.228);
  }

  exit():void {
    if(!this.anchor&&!this.candidate)return;
    this.release();
    this.desiredRadius=this.returnRadius;
    this.destination=this.returnTarget.subtract(this.origin);
    this.returning=true;
  }

  /** Drop an unauthorized or unavailable destination without waiting for
   * another input. Also used if visibility changes during a flight. */
  cancel():void {
    this.exit();
    this.leave();
  }

  track(subject:Subject,distance?:number):void {
    if(!this.anchor)return;
    const p=subject.position();
    if(!p)return;
    this.subject=subject;
    this.previousPosition=Vec3.from(p);
    this.destination=Vec3.from(p);
    this.threshold=Math.max(.086,subject.radius*1.53);
    this.desiredRadius=clamp(distance??this.desiredRadius,this.threshold,LEAVE_RADIUS);
  }

  release():void {
    this.subject=null;
    this.previousPosition=null;
    this.threshold=.38;
  }

  /** Delta is logarithmic so the same gesture moves the same fraction of
   * screen space at every scale. Negative values travel toward the subject. */
  zoom(delta:number,x:number,y:number,star?:StarData|null,hit?:Subject|null):void {
    if(!Number.isFinite(delta)||delta===0)return;
    this.returning=false;
    const c=this.camera;
    const inbound=delta<0;
    const old=this.desiredRadius;
    let next=clamp(old*Math.exp(delta),.086,MAX_RADIUS);
    if(!this.anchor){
      if(inbound && (!this.candidate || Math.hypot(x-this.aimX,y-this.aimY)>41)){
        if(star)this.aim(star);
        else this.candidate=null;
        this.aimX=x;
        this.aimY=y;
      }
      if(!this.candidate)next=Math.max(next,MIN_FREE_RADIUS);
      else {
        if(next<PREFETCH_RADIUS)this.warm();
        next=Math.max(next,12);
      }
      const pivot=this.candidate?galaxyPoint(this.candidate):c.ground(x,y);
      if(inbound&&pivot){
        const attraction=this.candidate?smooth(PREFETCH_RADIUS,ENTER_RADIUS,next):0;
        this.destination=Vec3.lerp(this.destination,pivot,1-(next/old)*(1-attraction));
      }
      if(!inbound && next>PREFETCH_RADIUS)this.candidate=null;
      this.desiredRadius=next;
      if(inbound && this.candidate && next<ENTER_RADIUS)this.enter();
      return;
    }

    if(inbound && hit && c.radius<410 && hit.id!==this.subject?.id){
      this.track(hit);
    }
    if(this.subject){
      next=Math.max(next,this.threshold);
      if(!inbound && next>Math.max(31,this.subject.radius*9))this.release();
    }else if(inbound && c.radius<LAYER_END){
      const pivot=c.ground(x,y,this.destination.y);
      if(pivot && Vec3.distance(pivot,c.target)<c.radius*1.8){
        this.destination=Vec3.lerp(this.destination,pivot,clamp(1-next/old));
      }
    }
    if(!inbound && next>119){
      this.destination=this.destination.scale(1-smooth(119,LAYER_END,next));
    }
    this.desiredRadius=Math.max(this.threshold,next);
  }

  /** Separate a foreground station and the sun on the initial approach.
   * Ease the correction back out with the map. A manual orbit always wins. */
  frameStation(center:Point,combinedRadius:number):void {
    if(!this.anchor||this.turned||this.subject)return;
    const dx=center.x,dz=center.z;
    const a=Math.atan2(dz,dx)-this.azimuth;
    const error=Math.atan2(Math.sin(a),Math.cos(a));
    const minimum=Math.asin(clamp(combinedRadius/Math.max(1,Math.hypot(dx,dz)),0,.94));
    if(Math.abs(error)<minimum)this.approachAngle=error-Math.sign(error||1)*minimum;
  }

  rotate(dx:number,dy:number):void {
    this.turned=true;
    this.azimuth+=dx+this.approachAngle*this.systemMix;
    this.approachAngle=0;
    this.tilt=clamp(this.tilt+dy,.047,this.anchor?Math.PI-.07:GALAXY_MAP.camera.maxBeta);
  }

  /** Camera-relative displacement in fractions of the orbit radius. */
  pan(dx:number,dy:number):void {
    if(dx===0&&dy===0)return;
    this.release();
    if(!this.anchor){
      this.candidate=null;
      this.warmed=null;
      this.desiredRadius=Math.max(this.desiredRadius,MIN_FREE_RADIUS);
    }
    const right=this.camera.right;
    const forward=new Vec3(-right.z,0,right.x);
    this.destination=this.destination.add(right.scale(dx*this.camera.radius)).add(forward.scale(dy*this.camera.radius));
    const maxX=this.anchor?244:GALAXY_MAP.width*GALAXY_SCALE*.51;
    const maxZ=this.anchor?244:GALAXY_MAP.height*GALAXY_SCALE*.51;
    this.destination.x=clamp(this.destination.x,-maxX,maxX);
    this.destination.z=clamp(this.destination.z,-maxZ,maxZ);
  }

  impulse(amount:number):void { this.shake=Math.min(.008,this.shake+amount); }

  update(dt:number,width:number,height:number):void {
    const c=this.camera;
    this.elapsed+=dt;
    const response=1-Math.exp(-11*dt);
    if(this.subject){
      const current=this.subject.position();
      if(current){
        if(this.previousPosition)c.target=c.target.add(Vec3.from(current).subtract(this.previousPosition));
        this.destination=this.previousPosition=Vec3.from(current);
      }else this.release();
    }

    // Approach the aim point proportionally to distance travelled. This
    // keeps an off-axis star under the cursor through very large zoom steps.
    const delta=this.desiredRadius-c.radius;
    const newRadius=Math.abs(delta)<.00001?this.desiredRadius:Math.exp(mix(Math.log(c.radius),Math.log(this.desiredRadius),response));
    const travel=delta<-.001?clamp((newRadius-c.radius)/delta):response;
    c.target=Vec3.lerp(c.target,this.destination,Math.max(response,travel));
    c.radius=newRadius;
    if(!this.anchor||this.desiredRadius>LEAVE_RADIUS)this.tilt=Math.min(this.tilt,GALAXY_MAP.camera.maxBeta);
    this.shake*=Math.exp(-5.4*dt);
    c.alpha=mix(c.alpha,this.azimuth+this.approachAngle*this.systemMix+this.shake*Math.sin(this.elapsed*71),response);
    c.beta=mix(c.beta,this.tilt+this.shake*Math.cos(this.elapsed*85),response);
    if(this.anchor && this.desiredRadius>LEAVE_RADIUS && c.radius>=LEAVE_RADIUS)this.leave();
    if(!this.anchor&&this.returning&&this.camera.radius>=LEAVE_RADIUS){
      this.candidate=null;
      this.returning=false;
    }
    c.update(width,height);
  }
}
