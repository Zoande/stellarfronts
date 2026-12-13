import { GALAXY_MAP } from "../data/GalaxyMap";
import type { StarData } from "../data/StarMap";
import { GALAXY_SCALE, SYSTEM_OVERVIEW, type Flight, type Subject } from "../engine/Flight";
import { mix, ORIGIN, smooth, Vec3 } from "../engine/math";

const distance = (from:number,to:number,t:number) => Math.exp(mix(Math.log(from),Math.log(to),t));
const { startAlpha, startBeta } = GALAXY_MAP.camera;
export const TOUR_SECONDS = 38;
export type Leg = "map" | "arrival" | "docks" | "patrol" | "planet" | "departure";

/** Guide the live camera with the same zoom, tracking and orbit controls
 * that the player uses. No camera edits, prerecorded frames or asset loads.
 * Time is local so a hidden tab or a slow frame can't skip a destination. */
export class Flyby {
  private elapsed = 0;
  private alpha = startAlpha;
  private beta = startBeta;
  private recentered = 0;

  constructor(private flight:Flight, private star:StarData) {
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
    const rise=flight.systemRadius*.706;
    if(t<6.45){
      this.aim(distance(flight.overviewRadius,rise,ease(.78,6.45)));
    }else if(t<32){
      const dock=port?.position(),world=planet?.position(),leader=patrol?.position();
      if(!dock||!world||!leader||!port||!planet||!patrol)return null;
      const berth=port.radius*3.03;
      const escort=patrol.radius*2.85;
      const orbit=planet.radius*3.62;
      const wide=SYSTEM_OVERVIEW*.706;
      const range=t<11?distance(wide,berth,ease(6.45,9.52)):
        t<13.75?distance(berth,43,ease(11,13.75)):
        t<19.84?distance(43,escort,ease(13.75,17.35)):
        t<23?distance(escort,47,ease(19.84,23)):
        t<28?distance(47,orbit,ease(23,26.35)):
        distance(orbit,wide,ease(28,32));

      // Keep the pivot outside the solar disk on the cross-system leg.
      const close=Vec3.lerp(ORIGIN,dock,ease(6.45,8.52));
      const formation=Vec3.lerp(close,leader,ease(11.45,15.47));
      const transfer=Vec3.lerp(formation,world,ease(20.92,24.71));
      const center=Vec3.lerp(transfer,ORIGIN,ease(29.24,32));
      const pivot={id:"flyby",radius:.1,position:()=>center};
      flight.track(t>=8.52&&t<11.45?port:t>=15.47&&t<20.92?patrol:
        t>=24.71&&t<29.24?planet:pivot,range);
    }else{
      flight.release();
      this.aim(distance(rise,flight.overviewRadius,ease(32,37.59)));
      if(!flight.star){
        // Ease the map back under the eye in the current camera basis.
        const portion=ease(35.55,37.94);
        const delta=(this.recentered-portion)*GALAXY_SCALE/flight.camera.radius;
        const {x,z}=flight.camera.right;
        flight.pan((x*this.star.x+z*this.star.z)*delta,(x*this.star.z-z*this.star.x)*delta);
        this.recentered=portion;
      }
    }

    const alpha=startAlpha-.94*ease(2.4,7.83)+2.33*ease(8.05,17.55)
      +1.02*ease(16.24,21.73)+.55*ease(21.3,25.84)
      -1.87*ease(25.57,30.51)-1.09*ease(30.51,36.72);
    const beta=startBeta+.348*ease(5.85,10.32)-.231*ease(10.43,13.82)
      +.499*ease(13.82,19.73)-.517*ease(19.73,23.1)
      +.481*ease(23.1,27.36)-.58*ease(27.36,34.9);
    flight.rotate(alpha-this.alpha,beta-this.beta);
    this.alpha=alpha;
    this.beta=beta;
    return t<2.6?"map":t<7.2?"arrival":t<13.1?"docks":t<22?"patrol":t<30?"planet":"departure";
  }

  stop():void {
    if(this.flight.tracking==="flyby")this.flight.release();
  }
}
