import { GALAXY_MAP } from "../data/GalaxyMap";
import type { StarData } from "../data/StarMap";
import { Camera } from "./Camera";
import { FocusPath, type Surface } from "./FocusPath";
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
const GALAXY_OVERVIEW = GALAXY_MAP.camera.startRadius * GALAXY_SCALE;
const APPROACH_LIMIT = 12;
// Fraction of the pointer offset to retain at a particular map scale.
// Log distance gives an even turn as the visible span changes exponentially.
function offsetAt(r:number):number {
  return smooth(Math.log(ENTER_RADIUS),Math.log(PREFETCH_RADIUS*1.28),Math.log(r));
}

/** Fit wide views to the short edge without moving the thresholds that
 * pick up individual stars. The inverse resize restores the original zoom. */
function refit(radius:number, near:number, before:number, after:number, far=Infinity):number {
  if(radius<=near || radius>=far || before===after)return radius;
  if(radius<=before)return mix(near,after,(radius-near)/(before-near));
  if(!Number.isFinite(far))return radius*after/before;
  return mix(after,far,(radius-before)/(far-before));
}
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
  private lastZoom=-Infinity;
  private arriving=false;
  private galaxyFit=1;
  private systemFit=1;
  private warmed: number|null=null;
  private anchor: StarData|null=null;
  private subject:Subject|null=null;
  private previousPosition:Vec3|null=null;
  private transfer?:FocusPath;
  private lift=0;
  private orbiting=false;
  private contact?:{key?:string;eye:Vec3};
  private shake=0;
  private approachAngle=0;
  private turned=false;
  private elapsed=0;
  private enteredAt=0;
  private detailsAt=0;
  private returning=false;
  private lens?:{ yaw:number; pitch:number; desiredYaw:number; desiredPitch:number };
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
  get overviewRadius():number { return GALAXY_OVERVIEW*this.galaxyFit; }
  get systemRadius():number { return SYSTEM_OVERVIEW*this.systemFit; }
  get goalRadius():number { return this.desiredRadius; }
  get galaxyOrigin():Vec3 { return this.origin.scale(-1); }
  get galaxyRadius():number { return this.camera.radius/GALAXY_SCALE; }
  get systemMix():number {
    if(!this.anchor)return 0;
    // A very slow wheel can cross the entry threshold when the eye is
    // already inside the transition. A free map pan can start even closer.
    // Rebase at zero local opacity and ease into the distance curve.
    return this.appearance(this.enteredAt);
  }
  private appearance(since:number):number {
    return smooth(LAYER_START,LAYER_END,this.camera.radius)*smooth(0,.24,this.elapsed-since);
  }

  /** A delayed subscription can land with the star already at full intensity.
   * Keep the ongoing flight and bring in only the newly supplied content. */
  detailsArrived():void { this.detailsAt=this.elapsed; }
  get detailMix():number {
    return this.anchor?this.appearance(this.detailsAt):0;
  }

  galaxyPoint(x:number,z:number,y=0):Vec3 {
    return new Vec3(x*GALAXY_SCALE-this.origin.x,y*GALAXY_SCALE,z*GALAXY_SCALE-this.origin.z);
  }
  get galaxyTarget():Vec3 { return this.camera.target.add(this.origin).scale(1/GALAXY_SCALE); }

  private fit(width:number,height:number):void {
    const aspect=height/Math.max(1,width);
    const galaxy=clamp(1.59*aspect,1,6);
    const system=clamp(aspect,1,2.25);
    if(this.galaxyFit===galaxy && this.systemFit===system)return;
    const mapRadius=(r:number)=>refit(r,LEAVE_RADIUS*1.6,GALAXY_OVERVIEW*this.galaxyFit,GALAXY_OVERVIEW*galaxy);
    const localRadius=(r:number)=>{
      // Framed subjects use the short edge of the viewport, including when
      // turning a phone after focus. Preserve the limit at the hull surface.
      if(this.subject){
        const full=Math.min(this.threshold*2,SYSTEM_OVERVIEW);
        if(r<=full*this.systemFit)return refit(r,this.threshold,full*this.systemFit,full*system);
      }
      return refit(r,this.subject?0:38,SYSTEM_OVERVIEW*this.systemFit,SYSTEM_OVERVIEW*system,LAYER_END);
    };
    this.returnRadius=mapRadius(this.returnRadius);
    this.camera.radius=localRadius(mapRadius(this.camera.radius));
    this.desiredRadius=localRadius(mapRadius(this.desiredRadius));
    this.galaxyFit=galaxy;
    this.systemFit=system;
  }

  /** Render the same point in a new local basis without rounding the world
   * coordinates to floats. GPU-facing positions are later camera-relative. */
  private rebase(star:StarData|null):void {
    const next=star?galaxyPoint(star):new Vec3();
    const delta=this.origin.subtract(next);
    this.camera.target=this.camera.target.add(delta);
    this.destination=this.destination.add(delta);
    this.origin=next;
    this.anchor=star;
    this.lift=0;
    this.contact=undefined;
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
    this.enteredAt=this.detailsAt=this.elapsed;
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
  visit(star:StarData,radius=this.systemRadius):void {
    this.release();
    this.lastZoom=-Infinity;
    if(this.anchor?.id!==star.id){
      if(this.anchor)this.leave();
      this.aim(star);
      this.enter();
      // Access may have been withdrawn synchronously by the stream.
      if(!this.anchor)return;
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

  /** Reframe the whole map, including the original elevation and azimuth. */
  overview():void {
    this.release();
    this.candidate=null;
    this.warmed=null;
    this.desiredRadius=this.overviewRadius;
    this.destination=this.origin.scale(-1);
    this.azimuth=GALAXY_MAP.camera.startAlpha;
    this.tilt=GALAXY_MAP.camera.startBeta;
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
    this.centerLens();
    this.arriving=false;
    // Changing the range of an existing lock must not swallow the movement
    // since the previous frame, even when UI code builds a fresh handle.
    const change=this.subject?.id!==subject.id;
    if(change)this.previousPosition=Vec3.from(p);
    this.subject=subject;
    this.destination=Vec3.from(p);
    this.threshold=Math.max(.086,subject.radius*1.53);
    this.desiredRadius=clamp(distance===undefined?this.desiredRadius:distance*this.systemFit,this.threshold,LEAVE_RADIUS);
    if(change){
      this.orbiting=false;
      const c=this.camera;
      // Direct refocus only. Wheel gestures retain their continuous response.
      this.transfer=distance!==undefined && c.radius<=LAYER_END
        ? FocusPath.between(c,p,this.desiredRadius,this.lift) : undefined;
    }
    this.aimX=this.aimY=Infinity;
  }

  get reframed():boolean { return !!(this.lens?.desiredYaw || this.lens?.desiredPitch); }

  /** Frame a shot while following a moving subject. The offset is
   * relative to the orbit, so turning around the subject preserves it. */
  look(dx:number,dy:number):void {
    if(!this.subject)return;
    const lens=this.lens ??= {yaw:0,pitch:0,desiredYaw:0,desiredPitch:0};
    lens.desiredYaw=clamp(lens.desiredYaw+dx,-1.23,1.23);
    lens.desiredPitch=clamp(lens.desiredPitch+dy,-1.08,1.08);
  }

  centerLens():void {
    if(this.lens)this.lens.desiredYaw=this.lens.desiredPitch=0;
  }

  release():void {
    this.centerLens();
    this.orbiting=false;
    this.transfer=undefined;
    this.subject=null;
    this.arriving=false;
    this.previousPosition=null;
    this.threshold=.38;
  }

  /** Delta is logarithmic so the same gesture moves the same fraction of
   * screen space at every scale. Negative values travel toward the subject. */
  zoom(delta:number,x:number,y:number,star?:StarData|null,hit?:Subject|null):void {
    if(!Number.isFinite(delta)||delta===0)return;
    this.orbiting=false;
    this.transfer=undefined;
    this.returning=false;
    const c=this.camera;
    const inbound=delta<0;
    const old=this.desiredRadius;
    let next=clamp(old*Math.exp(delta),.086,MAX_RADIUS*this.galaxyFit);
    const moved=Math.hypot(x-this.aimX,y-this.aimY);
    const sameGesture=this.elapsed-this.lastZoom<.34 && moved<28;
    this.lastZoom=this.elapsed;
    if(!this.anchor){
      const previous=this.candidate;
      if(inbound && (!this.candidate || moved>41)){
        if(star)this.aim(star);
        else this.candidate=null;
        this.aimX=x;
        this.aimY=y;
      }
      if(!this.candidate)next=Math.max(next,MIN_FREE_RADIUS);
      else {
        if(next<PREFETCH_RADIUS)this.warm();
        next=Math.max(next,APPROACH_LIMIT);
      }
      const pivot=this.candidate?galaxyPoint(this.candidate):c.ground(x,y);
      if(inbound&&pivot){
        // Apply just the portion of the turn crossed by this gesture.
        // Re-applying the full attraction on each wheel event makes a
        // high-frequency trackpad recenter much faster than a wheel.
        const before=this.candidate===previous?offsetAt(old):1;
        const retain=this.candidate?offsetAt(next)/Math.max(.000001,before):1;
        this.destination=Vec3.lerp(this.destination,pivot,1-next/old*retain);
      }
      if(!inbound && next>PREFETCH_RADIUS)this.candidate=null;
      this.desiredRadius=next;
      if(inbound && this.candidate && next<ENTER_RADIUS){
        this.arriving=true;
        this.enter();
      }
      return;
    }

    // Wheel events can arrive many frames ahead of the eye. Keep a
    // continuous gesture on its original target as other bodies cross it.
    if(!sameGesture || !inbound)this.arriving=false;
    if(inbound && !this.subject && (c.radius>LAYER_END || this.arriving)){
      this.desiredRadius=Math.max(next,APPROACH_LIMIT);
      return;
    }
    if(inbound && hit && c.radius<=LAYER_END && (!this.subject || !sameGesture) && hit.id!==this.subject?.id){
      this.track(hit);
      this.aimX=x;
      this.aimY=y;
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
    const c=this.camera;
    this.orbiting=!!this.anchor && !this.transfer && Math.abs(c.radius-this.desiredRadius)<c.radius*.005
      && Vec3.distance(c.target,this.destination)<c.radius*.005;
    this.azimuth+=dx+this.approachAngle*this.detailMix;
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

  update(dt:number,width:number,height:number,bodies:readonly Surface[]=[]):void {
    const c=this.camera;
    this.fit(width,height);
    this.elapsed+=dt;
    const response=1-Math.exp(-11*dt);
    if(this.subject){
      const current=this.subject.position();
      if(current){
        if(this.previousPosition&&!this.transfer)c.target=c.target.add(Vec3.from(current).subtract(this.previousPosition));
        this.destination=this.previousPosition=Vec3.from(current);
      }else this.release();
    }

    if(this.transfer){
      this.lift=this.transfer.advance(c,dt,this.destination,this.desiredRadius,bodies);
      if(this.transfer.finished)this.transfer=undefined;
    }else{
      // Approach the aim point proportionally to distance travelled. This
      // keeps an off-axis star under the cursor through very large zoom steps.
      const delta=this.desiredRadius-c.radius;
      const newRadius=Math.abs(delta)<.00001?this.desiredRadius:Math.exp(mix(Math.log(c.radius),Math.log(this.desiredRadius),response));
      const travel=delta<-.001?clamp((newRadius-c.radius)/delta):response;
      c.target=Vec3.lerp(c.target,this.destination,Math.max(response,travel));
      c.radius=newRadius;
      this.lift=Math.abs(this.lift)<1e-6?0:this.lift*(1-response);
    }
    if(!this.anchor||this.desiredRadius>LEAVE_RADIUS)this.tilt=Math.min(this.tilt,GALAXY_MAP.camera.maxBeta);
    this.shake*=Math.exp(-5.4*dt);
    c.alpha=mix(c.alpha,this.azimuth+this.approachAngle*this.detailMix+this.shake*Math.sin(this.elapsed*71),response);
    c.beta=mix(c.beta,this.tilt+this.shake*Math.cos(this.elapsed*85),response);
    if(this.anchor && this.desiredRadius>LEAVE_RADIUS && c.radius>=LEAVE_RADIUS)this.leave();
    if(!this.anchor&&this.returning&&this.camera.radius>=LEAVE_RADIUS){
      this.candidate=null;
      this.returning=false;
    }
    c.update(width,height);
    if(this.lift)c.lift(this.lift*c.radius);
    const contact=this.contact;
    this.contact=undefined;
    if(this.anchor)for(const body of bodies){
      const previous=!this.transfer&&contact?.key===body.key?contact?.eye:undefined;
      if(c.clearSurface(body.position,body.radius,this.orbiting,previous,dt)){
        this.contact={key:body.key,eye:c.eye};
      }
    }
    const lens=this.lens;
    if(lens){
      const k=1-Math.exp(-19*dt);
      lens.yaw=mix(lens.yaw,lens.desiredYaw,k);
      lens.pitch=mix(lens.pitch,lens.desiredPitch,k);
      if(!lens.desiredPitch && !lens.desiredYaw && Math.abs(lens.pitch)+Math.abs(lens.yaw)<1e-6){
        this.lens=undefined;
      }else c.turn(lens.yaw,lens.pitch);
    }
  }
}
