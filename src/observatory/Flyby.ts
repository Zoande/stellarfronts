import { GALAXY_MAP } from "../data/GalaxyMap";
import type { StarData } from "../data/StarMap";
import { GALAXY_SCALE, SYSTEM_OVERVIEW, type Flight, type Subject } from "../engine/Flight";
import { clamp, hashString, mix, ORIGIN, smooth, Vec3 } from "../engine/math";
import { bodyAxis, bodySeed } from "../engine/StellarAtmosphere";

const distance = (from:number,to:number,t:number) => Math.exp(mix(Math.log(from),Math.log(to),t));
const { startAlpha, startBeta } = GALAXY_MAP.camera;
// The two routes share their handoffs to and from the galaxy camera.
const ARRIVAL = 6.45;
const DEPARTURE = 32;
const SYSTEM_FRAMING = .706;
export const TOUR_SECONDS = 38;
export type Tour = "patrol" | "rings";
export type Leg = "map" | "arrival" | "docks" | "patrol" | "planet" | "rings" | "departure";

/** Guide the live camera with the same zoom, tracking and orbit controls
 * that the player uses. No camera edits, prerecorded frames or asset loads.
 * Time is local so a hidden tab or a slow frame can't skip a destination. */
export class Flyby {
  private elapsed = 0;
  private alpha = startAlpha;
  private beta = startBeta;
  private recentered = 0;
  private readonly ringAxis?:Vec3;

  constructor(private flight:Flight, readonly star:StarData, route:Tour="patrol") {
    if(route==="rings")this.ringAxis=bodyAxis(bodySeed(hashString(star.system.planets[0].id)));
    flight.overview();
  }

  private aim(range:number):void {
    const {flight,star}=this;
    const c=flight.camera;
    const location=c.project(flight.galaxyPoint(star.x,star.z));
    flight.zoom(Math.log(range/flight.goalRadius),location?.x??c.width/2,location?.y??c.height/2,star);
  }

  step(dt:number,port?:Subject,planet?:Subject,patrol?:Subject):Leg|null {
    const {flight}=this;
    const t=this.elapsed+=dt;
    if(t<.78)return "map";
    if(t>=TOUR_SECONDS){
      flight.overview();
      return null;
    }
    const ease=(from:number,to:number)=>smooth(from,to,t);
    const rise=flight.systemRadius*SYSTEM_FRAMING;
    if(t<ARRIVAL){
      this.aim(distance(flight.overviewRadius,rise,ease(.78,ARRIVAL)));
    }else if(t>=DEPARTURE){
      flight.release();
      this.aim(distance(rise,flight.overviewRadius,ease(DEPARTURE,37.59)));
      if(!flight.star){
        // Ease the map back under the eye in the current camera basis.
        const portion=ease(35.55,37.94);
        const delta=(this.recentered-portion)*GALAXY_SCALE/flight.camera.radius;
        const {x,z}=flight.camera.right;
        flight.pan((x*this.star.x+z*this.star.z)*delta,(x*this.star.z-z*this.star.x)*delta);
        this.recentered=portion;
      }
    }

    return this.ringAxis ? this.rings(t,this.ringAxis,planet) : this.patrol(t,port,planet,patrol);
  }

  private patrol(t:number,port?:Subject,planet?:Subject,patrol?:Subject):Leg|null {
    const {flight}=this;
    const ease=(from:number,to:number)=>smooth(from,to,t);
    if(t>=ARRIVAL&&t<DEPARTURE){
      const dock=port?.position(),world=planet?.position(),leader=patrol?.position();
      if(!dock||!world||!leader||!port||!planet||!patrol)return null;
      const berth=port.radius*3.03;
      const escort=patrol.radius*2.85;
      const orbit=planet.radius*3.62;
      const wide=SYSTEM_OVERVIEW*SYSTEM_FRAMING;
      const range=t<11?distance(wide,berth,ease(ARRIVAL,9.52)):
        t<13.75?distance(berth,43,ease(11,13.75)):
        t<19.84?distance(43,escort,ease(13.75,17.35)):
        t<23?distance(escort,47,ease(19.84,23)):
        t<28?distance(47,orbit,ease(23,26.35)):
        distance(orbit,wide,ease(28,DEPARTURE));

      // Keep the pivot outside the solar disk on the cross-system leg.
      const close=Vec3.lerp(ORIGIN,dock,ease(ARRIVAL,8.52));
      const formation=Vec3.lerp(close,leader,ease(11.45,15.47));
      const transfer=Vec3.lerp(formation,world,ease(20.92,24.71));
      const center=Vec3.lerp(transfer,ORIGIN,ease(29.24,DEPARTURE));
      const pivot={id:"flyby",radius:.1,position:()=>center};
      flight.track(t>=8.52&&t<11.45?port:t>=15.47&&t<20.92?patrol:
        t>=24.71&&t<29.24?planet:pivot,range);
    }
    const alpha=startAlpha-.94*ease(2.4,7.83)+2.33*ease(8.05,17.55)
      +1.02*ease(16.24,21.73)+.55*ease(21.3,25.84)
      -1.87*ease(25.57,30.51)-1.09*ease(30.51,36.72);
    const beta=startBeta+.348*ease(5.85,10.32)-.231*ease(10.43,13.82)
      +.499*ease(13.82,19.73)-.517*ease(19.73,23.1)
      +.481*ease(23.1,27.36)-.58*ease(27.36,34.9);
    this.orient(alpha,beta);
    return t<2.6?"map":t<7.2?"arrival":t<13.1?"docks":t<22?"patrol":t<30?"planet":"departure";
  }

  private rings(t:number,axis:Vec3,planet?:Subject):Leg|null {
    const {flight}=this;
    const {width,height}=flight.camera;
    const portrait=clamp((height/width-.68)*1.3);
    const ease=(from:number,to:number)=>smooth(from,to,t);
    const dive=ease(12.4,17);
    const climb=ease(25,31.9);
    const world=planet?.position();
    // Keep the red giant beside the limb even when ambient motion is paused.
    // In a narrow viewport bring the sightline closer to the direction of the star.
    const longitude=world?Math.atan2(world.z,world.x):0;
    const bearing=Math.min(1.12,.707+.328*width/height)+longitude*ease(7.5,12.5)*(1-ease(28,DEPARTURE));

    if(t>=ARRIVAL&&t<DEPARTURE){
      if(!world||!planet)return null;
      const wide=SYSTEM_OVERVIEW*SYSTEM_FRAMING;
      const orbit=planet.radius*4.25;
      // Framing a whole planet uses the short screen edge. Crossing the ice
      // needs the same physical distance from its centre in all orientations.
      const close=planet.radius*1.56*SYSTEM_OVERVIEW/flight.systemRadius;
      const range=t<9.5?distance(wide,51,ease(ARRIVAL,9.5)):
        t<12.4?distance(51,orbit,ease(9.5,12.4)):
        t<25?distance(orbit,close,dive):distance(close,wide,climb);
      const center=Vec3.lerp(ORIGIN,world,ease(ARRIVAL,10.64)*(1-ease(28.3,DEPARTURE)));
      const pivot={id:"flyby",radius:.1,position:()=>center};
      flight.track(t>=10.64&&t<28.3?planet:pivot,range);
      // Follow the growing limb while it fills the narrower phone display.
      const frame=mix(dive,dive*dive,portrait)*(1-ease(25,28.3));
      if(frame)flight.look((.78+.018*portrait)*frame,(-.221+.061*portrait)*frame);
    }

    // Solve dot(eye - world, axis) = 0 for the orbital inclination at this bearing.
    const plane=Math.atan2(axis.y,-axis.x*Math.cos(bearing)-axis.z*Math.sin(bearing));
    const transit=plane-.019*Math.cos(Math.PI*clamp((t-17)/8));
    const alpha=mix(startAlpha,bearing,ease(2,15)*(1-ease(25.5,37.2)));
    const approach=mix(startBeta,.91,ease(4.2,10.45));
    const beta=mix(mix(approach,transit,dive)+.34*ease(25,28.3),startBeta,ease(28.3,34.8));
    this.orient(alpha,beta);
    return t<2.6?"map":t<8?"arrival":t<14?"planet":t<26?"rings":"departure";
  }

  private orient(alpha:number,beta:number):void {
    this.flight.rotate(alpha-this.alpha,beta-this.beta);
    this.alpha=alpha;
    this.beta=beta;
  }

  stop():void {
    if(this.flight.tracking==="flyby")this.flight.release();
  }
}
