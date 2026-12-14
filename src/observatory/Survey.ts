import { GALAXY_MAP } from "../data/GalaxyMap";
import { buildHyperlanePairs } from "../data/Hyperlanes";
import { connectNebulaeWithHyperlanes, generateNebulae, NEBULA_KINDS } from "../data/Nebula";
import { SHIP_HULL_DEFINITIONS } from "../data/ShipDesigns";
import {
  SHIP_MODEL_DEFINITIONS, STARBASE_BUILDING_KINDS, STARBASE_LEVEL_DEFINITIONS,
  STARBASE_LEVEL_ORDER, STARBASE_MODEL_DEFINITIONS, type StarbaseLevel, type StarbaseShipKind,
} from "../data/Starbase";
import { generateStarMap, PlanetType, StarType, type StarData } from "../data/StarMap";
import { getSystemStarbasePosition, SYSTEM_FLEET_Y } from "../data/SystemCoordinates";
import type { Frame } from "../engine/Frame";
import { GalacticMap } from "../engine/GalacticMap";
import { clamp, Pose, smooth, Vec3, type Point } from "../engine/math";
import { Solar, solarRadius } from "../engine/Solar";
import { SpatialIndex, type VisualObject } from "../engine/SpatialIndex";
import type { StationStyle } from "../engine/SystemAssetRegistry";
import { Universe } from "../engine/Universe";
import { GAME_DAYS_PER_YEAR, GAME_START_YEAR, REAL_MS_PER_GAME_DAY } from "../game/GameTime";
import { getCanvasPoint } from "../scenes/shared/pointerMath";
import { Passage, surveyExits } from "./Passage";
import { Flyby, type Leg, type Tour } from "./Flyby";
import { paints } from "./catalogue";

/** A separate, deterministic miniature match. No authentication, server
 * connections, player data, save files, or alternate rendering path. */
export function surveyGalaxy():GalacticMap {
  const {width,height,minStarSpacing,shape}=GALAXY_MAP;
  const seed=79;
  const stars=generateStarMap(width,height,364,seed,minStarSpacing,shape);
  for(const s of stars)for(const p of s.system.planets){
    p.isHabited=p.type===PlanetType.Grassland||p.type===PlanetType.Jungle;
  }
  const clouds=generateNebulae(stars,seed,{count:NEBULA_KINDS.length});
  for(const [i,cloud] of clouds.entries()){
    cloud.kind=NEBULA_KINDS[(i+6)%NEBULA_KINDS.length];
  }
  const links=buildHyperlanePairs(stars,width,height,shape,seed);
  return new GalacticMap(stars,connectNebulaeWithHyperlanes(links,clouds,stars),clouds);
}

// A few stops on the tour. Every other star also has a flyable system.
export const RING_SYSTEM=323;
export const LANDMARKS=[124,64,82,RING_SYSTEM];
export interface Stop { key:string; name:string; type:string; }
export interface Location {
  system?:StarData;
  stops:Stop[];
}
const label=(s:StarData)=>s.type.length===1?"Class "+s.type:s.type;
const escorts:StarbaseShipKind[]=["cruiser","corvette","destroyer","scienceShip"];

/** Elapsed time is relative to the tour so every replay follows the same
 * moving formation, including when a pilot takes over mid-flight. */
export function patrolPose(starId:number,i:number,time:number):Pose {
  const a=starId*.173+time*.034-.12*i;
  const r=22+(i===0?0:i%2?1.88:-1.88);
  const center=new Vec3(Math.cos(a)*r,SYSTEM_FLEET_Y+i*.27,Math.sin(a)*r);
  return Pose.facing(center,new Vec3(-Math.sin(a),0,Math.cos(a))).roll(.089);
}

class SurveyOrbit {
  private index=new SpatialIndex();
  private solar=new Solar(this.index);
  private level:StarbaseLevel;
  private stationSize:number;
  private patrol:Pose[]=[];
  private hoverKey?:string;
  private names=new Map<string,string>();
  private base=getSystemStarbasePosition();
  readonly stops:Stop[];

  constructor(private survey:Survey,private star:StarData,private passage:Passage) {
    this.level=STARBASE_LEVEL_ORDER[star.id===LANDMARKS[0]?3:star.id%STARBASE_LEVEL_ORDER.length];
    this.stationSize=STARBASE_MODEL_DEFINITIONS[this.level].targetSize*.5;
    const station=STARBASE_LEVEL_DEFINITIONS[this.level].label;
    this.stops=[
      {key:"star:"+star.id,name:star.name,type:label(star)},
      {key:"starbase:port",name:station,type:"Orbital docks"},
      {key:"ship:0",name:SHIP_HULL_DEFINITIONS[escorts[0]].baseClassName,type:"Patrol leader"},
      ...passage.exits.slice(0,1).map(exit=>({key:"hyperlane:"+exit.starId,name:exit.name,type:"Hyperlane to"})),
      ...star.system.planets.map(p=>({key:"planet:"+p.id,name:p.name,type:p.type})),
    ];
    for(const s of this.stops)this.names.set(s.key,s.name);
    for(const exit of passage.exits)this.names.set("hyperlane:"+exit.starId,"To "+exit.name);
    escorts.forEach((kind,i)=>this.names.set("ship:"+i,SHIP_HULL_DEFINITIONS[kind].baseClassName));
    this.survey.universe.flight.frameStation(this.base,this.stationSize+solarRadius(star)+.8);
  }

  prepare(f:Frame) {
    this.index.clear();
    const year=GAME_START_YEAR+(f.time-this.survey.orbitEpoch)*1000/(GAME_DAYS_PER_YEAR*REAL_MS_PER_GAME_DAY);
    // The automatic route keeps tactical exits out of the shot.
    const bodies=this.solar.update(this.star,this.survey.guided?[]:this.passage.exits,year);
    this.index.put("starbase","port",this.base,this.stationSize);
    for(const [i,kind] of escorts.entries()){
      const pose=this.patrol[i]=patrolPose(this.star.id,i,f.time-this.survey.orbitEpoch);
      this.index.put("ship",i,pose.position,SHIP_MODEL_DEFINITIONS[kind].systemTargetSize*.5);
    }
    return bodies;
  }

  draw(f:Frame,hidden:boolean):void {
    const {assets,flight}=this.survey.universe;
    const mix=flight.detailMix;
    const traffic=this.passage.draw(f,assets,flight.tracking);
    this.solar.draw(f,this.star,[],mix,hidden,traffic);
    if(mix<=0)return;
    const paint=paints[this.star.id%paints.length].rgb;
    const formation=smooth(.08,.84,mix);
    let largest=18;
    const marker=hidden?undefined:this.index.objects.get(this.hoverKey??"");
    for(const o of this.index.objects.values()){
      if(o.role!=="starbase"&&o.role!=="ship")continue;
      const pixels=f.camera.extent(o.position,o.radius);
      if(!pixels)continue;
      if(pixels<4)f.sprite(o.position,6,paint,mix*.81,"star");
      if(pixels<.76||formation<.01)continue;
      const style={paint,highlight:o===marker?.19:0};
      if(o.role==="starbase"){
        const port:StationStyle={
          ...style,buildings:STARBASE_BUILDING_KINDS,shipyards:[{slot:1,kind:"corvette",fraction:.72}],
        };
        const base=assets.flightStation(this.level,pixels,f.settings.detail,port,f.captureScale);
        assets.drawStation(f,base,Pose.at(o.position,o.radius*formation/base.radius),port);
      }else{
        const i=Number(o.id);
        const ship=assets.flightShip(escorts[i],pixels,f.settings.detail,undefined,f.captureScale);
        const pose=assets.shipPose(ship,this.patrol[i],o.radius*2*formation);
        assets.drawShip(f,ship,pose,{...style,thrust:.97,phase:i});
      }
      if(pixels>largest){
        largest=pixels;
        f.shadowFocus={center:o.position,radius:o.radius*1.15};
      }
    }
    if(marker&&this.index.visible(f.camera,marker)){
      const radius=f.camera.extent(marker.position,marker.radius);
      if(radius<86)f.sprite(marker.position,Math.max(14,radius*1.25),[.47,.94,1],.86,"reticle");
      this.survey.mark(f,marker.position,this.names.get(marker.key)??"",Math.max(15,radius*1.13));
    }
  }

  private at(ev:PointerEvent):VisualObject|null {
    const point=getCanvasPoint(this.survey.universe.canvas,ev);
    return point?this.index.pick(this.survey.universe.flight.camera,point.canvasX,point.canvasY,12):null;
  }
  get firstPlanet() {
    const planet=this.star.system.planets[0];
    return planet?this.target("planet:"+planet.id):undefined;
  }
  target(key:string) {
    const o=this.index.objects.get(key);
    return o?this.index.subject(o):undefined;
  }
  subject(x:number,y:number) {
    const o=this.index.pick(this.survey.universe.flight.camera,x,y,13);
    return o?this.index.subject(o):null;
  }
  hover(ev:PointerEvent|null):void { this.hoverKey=ev?this.at(ev)?.key:undefined; }
  click(ev:PointerEvent):void {
    if(ev.button!==0)return;
    const o=this.at(ev);
    if(o)this.focus(o.key);
  }
  focus(key=this.hoverKey):void {
    const o=key&&this.index.objects.get(key);
    if(!o)return;
    const {flight}=this.survey.universe;
    if(o.role==="hyperlane"){
      // Approach the illuminated side, even if the current view is edge-on.
      const a=Math.atan2(-o.position.z,-o.position.x)+.549-flight.camera.alpha;
      flight.rotate(Math.atan2(Math.sin(a),Math.cos(a)),1.28-flight.camera.beta);
    }
    const range=o.role==="star"&&this.star.type===StarType.BlackHole?9.5:o.role==="hyperlane"?4.61:3.85;
    flight.track(this.index.subject(o),o.radius*range);
    this.hoverKey=undefined;
  }
  escape():void {
    const {flight}=this.survey.universe;
    if(flight.tracking)flight.visit(this.star);
    else flight.exit();
  }
  dispose():void { this.index.clear(); }
}

export class Survey {
  readonly universe:Universe;
  private map=surveyGalaxy();
  private orbit?:SurveyOrbit;
  private pointed?:StarData;
  private marked=false;
  // Start each requested tour at the same orbital phase. Keep that epoch
  // if the pilot takes over so the planets continue without a jump.
  orbitEpoch=0;
  private flyby?:Flyby;
  private leg:Leg|null=null;
  private interrupt?:AbortController;
  get destinationStar():StarData|undefined { return this.flyby?.star; }
  get guided():boolean { return !!this.flyby; }
  readonly galaxy:Location={stops:LANDMARKS.map(id=>{
    const star=this.map.stars[id];
    return {key:String(star.id),name:star.name,type:label(star)};
  })};
  constructor(canvas:HTMLCanvasElement,private marker:HTMLElement,private notify:(where:Location)=>void,
    private onLeg?:(leg:Leg|null)=>void){
    this.universe=new Universe(canvas);
  }

  async start():Promise<void> {
    const {universe}=this;
    await universe.view.init();
    if(universe.view.isDisposed)return;
    this.notify(this.galaxy);
    universe.start(this,{
      prefetch:()=>{},
      enter:star=>{
        this.orbit=new SurveyOrbit(this,star,new Passage(surveyExits(this.map,star)));
        universe.setSystem(this.orbit);
        this.notify({system:star,stops:this.orbit.stops});
      },
      leave:()=>{
        this.orbit=undefined;
        this.notify(this.galaxy);
      },
      abandon:()=>{},
    });
  }

  startTour(route:Tour="patrol"):void {
    if(this.guided||this.universe.view.isDisposed||this.universe.flight.star)return;
    const {canvas,flight}=this.universe;
    this.pointed=undefined;
    this.orbitEpoch=this.universe.view.frame.time;
    const id=route==="rings"?RING_SYSTEM:LANDMARKS[0];
    this.flyby=new Flyby(flight,this.map.stars[id],route);
    this.leg="map";
    this.onLeg?.(this.leg);
    this.universe.setCinematic(true);
    this.interrupt=new AbortController();
    const options={signal:this.interrupt.signal,capture:true};
    // A gesture at the horizon takes over the same offset lens and keeps
    // cinematic controls available. Exiting explicitly still restores the HUD.
    const cancel=()=>this.endTour(flight.reframed);
    canvas.addEventListener("pointerdown",cancel,options);
    canvas.addEventListener("wheel",cancel,options);
    window.addEventListener("keydown",event=>{
      if(event.metaKey||event.ctrlKey||event.altKey)return;
      if(event.code==="Escape"||event.code==="KeyC"){
        event.preventDefault();
        this.endTour();
        return;
      }
      if(!["Digit0","Numpad0","KeyF","Home","KeyW","KeyS","KeyA","KeyD","KeyQ","KeyE","Minus","Equal"].includes(event.code))return;
      cancel();
    },options);
  }

  endTour(keepFrame=false):void {
    if(!this.flyby)return;
    this.interrupt?.abort();
    this.flyby.stop();
    this.flyby=undefined;
    if(!keepFrame)this.universe.setCinematic(false);
    this.leg=null;
    this.onLeg?.(this.leg);
  }

  mark(f:Frame,center:Point,name:string,offset:number):void {
    const p=f.camera.project(center);
    if(!p||p.x<0||p.x>=f.camera.width||p.y<0||p.y+offset>f.camera.height-28)return;
    const x=clamp(p.x,70,f.camera.width-70);
    this.marker.hidden=false;
    this.marker.style.left=x.toFixed(1)+"px";
    this.marker.style.top=(p.y+offset).toFixed(1)+"px";
    if(this.marker.textContent!==name)this.marker.textContent=name;
    this.marked=true;
  }

  go(stop:Stop):void {
    if(this.orbit)this.orbit.focus(stop.key);
    else {
      const star=this.map.stars[Number(stop.key)];
      if(star)this.universe.flight.visit(star);
    }
  }

  destination(x:number,y:number) {
    return this.map.nearest(this.universe.flight,x,y,28);
  }
  hover(ev:PointerEvent|null):void {
    const point=ev&&getCanvasPoint(this.universe.canvas,ev);
    this.pointed=point?this.destination(point.canvasX,point.canvasY)??undefined:undefined;
  }
  click(ev:PointerEvent):void {
    if(ev.button!==0)return;
    this.hover(ev);
    if(this.pointed)this.universe.flight.visit(this.pointed);
  }
  escape():void { this.universe.flight.exit(); }

  tick(dt:number):void {
    if(this.flyby){
      const orbit=this.orbit;
      const leg=this.flyby.step(dt,orbit?.target("starbase:port"),orbit?.firstPlanet,orbit?.target("ship:0"));
      if(!leg)this.endTour();
      else if(leg!==this.leg){
        this.leg=leg;
        this.onLeg?.(leg);
      }
    }
    if(this.marked){
      this.marker.hidden=true;
      this.marked=false;
    }
  }

  draw(f:Frame,hidden:boolean):void {
    const {flight}=this.universe;
    const target=flight.star?undefined:flight.approaching??this.pointed;
    this.map.draw(f,flight,{visible:null,known:null,hover:target?.id,cinematic:hidden});
    if(target&&!hidden)this.mark(f,flight.galaxyPoint(target.x,target.z),target.name+" · "+label(target),18);
  }

  // Universe owns the layers' lifetime. Disposing this map never tears down
  // the parent viewport from within its own disposal path.
  dispose():void {
    this.interrupt?.abort();
    this.flyby=undefined;
    this.marker.hidden=true;
  }
}
