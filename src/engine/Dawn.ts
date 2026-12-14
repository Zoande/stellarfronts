import type { NebulaRegion } from "../data/Nebula";
import { PlanetType, StarType } from "../data/StarMap";
import type { StarbaseShipKind } from "../data/Starbase";
import { Frame } from "./Frame";
import { Pose, Vec3 } from "./math";
import { SystemAssetRegistry } from "./SystemAssetRegistry";

const veil:NebulaRegion={id:37,kind:"standard",centerX:0,centerZ:0,radiusWorld:0,starIds:[]};
const plume:NebulaRegion={...veil,id:13,kind:"stellarNursery"};

/** A dawn patrol in orbit, rendered with the same materials, socket layouts
 * and stellar physics as the playable universe. No asset network requests. */
export class Dawn {
  private registry=new SystemAssetRegistry();
  private flagship={
    ...this.registry.defaultDesign("cruiser"),
    weaponModuleIds:["weapon_gauss_large","weapon_plasma_projector_medium","weapon_railgun_medium",
      "weapon_phase_laser_small","weapon_gauss_large","weapon_plasma_projector_medium","weapon_railgun_medium","weapon_phase_laser_small"],
  };

  draw=(frame:Frame):void=>{
    const c=frame.camera;
    const t=frame.time;
    const vertical=c.width<=900 || c.width/c.height<1;
    c.alpha=-Math.PI*.5+.039*Math.sin(t*.046);
    c.beta=1.178+.026*Math.cos(t*.063);
    c.radius=13.8;
    c.target=new Vec3();
    c.update(c.width,c.height);
    const stage=(x:number,y:number,d:number)=>c.eye.add(c.forward.scale(d))
      .add(c.right.scale((x-.5)*d*c.width/c.focal)).add(c.up.scale((.5-y)*d*c.height/c.focal));
    const fit=vertical?Math.min(.83,c.width/c.height):Math.min(1.2,c.width/c.height*.635);
    const sun=stage(vertical?.744:.529,vertical?.194:.239,176);
    frame.star(sun,6.17,StarType.K,313);
    frame.sunPower=3.92;
    frame.sprite(sun,c.height*.294,[1,.386,.088],.531);
    frame.sprite(sun,c.height*.511,[1,.49,.229],.279,"jump");
    frame.planet(stage(vertical?.391:.296,1.242,79),46.917,PlanetType.Grassland,"aurelia-421",.809);
    frame.planet(stage(vertical?.114:.272,vertical?.107:.139,126),2.15,PlanetType.Barren,"vesper");
    frame.clouds.push({center:stage(.18,.353,149),region:veil,radius:103,alpha:.407});
    frame.clouds.push({center:stage(.722,.142,196),region:plume,radius:98,alpha:.341});

    const dock=stage(vertical?.612:.48,vertical?.277:.406,46);
    const station=this.registry.station("starhold",1);
    const pose=Pose.at(dock,.581*fit).yaw(.618+t*.018).roll(.216);
    this.registry.drawStation(frame,station,pose,{
      buildings:["shipyard",null,"listeningStation","solarArray",null,"logisticsDepot"],
    });
    const ship=(kind:StarbaseShipKind,x:number,y:number,depth:number,scale:number,phase:number,hero=false)=>{
      const drift=.016*Math.sin(t*.171+phase);
      const center=stage(x+drift,y+.0091*Math.cos(t*.137+phase),depth+.528*Math.sin(t*.136+phase));
      const root=Pose.at(center,scale*fit).yaw(1.024+.113*Math.sin(t*.14+phase*.15))
        .pitch(-.092+.048*Math.sin(t*.159+phase)).roll(-.237+.137*Math.sin(t*.163+phase));
      if(hero){
        frame.shadowFocus={center,radius:4.153*fit};
        frame.light(root.move(-5,5,-4).position,[.173,.491,1],11*fit,1.29);
      }
      this.registry.drawShip(frame,this.registry.ship(kind,hero?2:1,hero?this.flagship:null),root,
        {phase,paint:[.013,.42,.531],thrust:hero?1.073:.81});
    };
    ship("cruiser",vertical?.348:.208,vertical?.232:.362,12,.387,1.82,true);
    ship("destroyer",vertical?.382:.361,vertical?.147:.232,21,.319,4.87);
    ship("corvette",vertical?.291:.334,vertical?.291:.501,16,.174,4.06);
    ship("corvette",vertical?.546:.372,vertical?.179:.435,24,.181,1.15);
  };

  dispose():void { this.registry.dispose(); }
}
