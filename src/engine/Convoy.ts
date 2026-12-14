import type { NebulaRegion } from "../data/Nebula";
import { PlanetType, StarType } from "../data/StarMap";
import type { StarbaseShipKind } from "../data/Starbase";
import type { Frame } from "./Frame";
import { clamp, Pose, Vec3 } from "./math";
import { SystemAssetRegistry } from "./SystemAssetRegistry";

const veil:NebulaRegion = {
  id:37, kind:"standard", centerX:0, centerZ:0, radiusWorld:1, starIds:[],
};

/** Low orbit over an ice giant. The home card has a narrow section of
 * clear sky on the left on desktop and at the bottom on portrait phones. */
export class Convoy {
  private registry = new SystemAssetRegistry();

  draw = (f:Frame):void => {
    const c=f.camera,t=f.time;
    // Matches the stacked copy below 493px in Home.css, even with a long game name.
    const narrow=c.width<=464;
    c.alpha=-Math.PI*.5+.053*Math.sin(t*.073);
    c.beta=1.09+.041*Math.cos(t*.081);
    c.target=new Vec3();
    c.radius=12;
    c.update(c.width,c.height);
    const stage=(x:number,y:number,d:number)=>c.eye.add(c.forward.scale(d))
      .add(c.right.scale((x-.5)*d*c.width/c.focal)).add(c.up.scale((.5-y)*d*c.height/c.focal));
    const sun=stage(narrow?.212:.55,narrow?.178:.236,243);
    f.star(sun,6.32,StarType.K,814);
    f.sunPower=3.54;
    f.sprite(sun,c.height*.31,[1,.483,.243],.622);
    f.sprite(sun,c.height*.5,[1,.613,.348],.299,"jump");
    f.clouds.push({center:stage(.6,.44,188),radius:136,region:veil,alpha:.471});
    f.planet(stage(narrow?.893:1.04,narrow?1.121:1.287,87),53.83,PlanetType.Methane,"survey-Methane",0,1,1.781);
    f.planet(stage(narrow?.947:.953,.089,101),2.36,PlanetType.Barren,"vesper");

    const ship=(kind:StarbaseShipKind,x:number,y:number,d:number,width:number,phase:number,hero=false)=>{
      const u=x+Math.sin(.113*t+phase)*.021;
      const v=y+Math.cos(.158*t+phase)*.024;
      const center=stage(u,v,d+.43*Math.sin(.126*t+phase));
      const size=d*width*Math.min(c.width,c.height*2.52)/c.focal;
      const yaw=-2.141+Math.cos(.123*t+phase)*.13;
      const turn=Pose.at(center).yaw(yaw).pitch(-.112+Math.sin(.147*t+phase)*.072)
        .roll(.091+Math.sin(.146*t+phase)*.171);
      const source=this.registry.ship(kind,hero?2:1);
      const root=this.registry.shipPose(source,turn,size);
      if(hero){
        f.shadowFocus={center,radius:size*.582};
        f.light(center.add(c.up.scale(size*.439)).add(c.right.scale(-.304*size)),
          [.901,.88,1],size*1.441,1.72);
      }
      this.registry.drawShip(f,source,root,{paint:[.017,.428,.534],phase,
        thrust:clamp(.992+Math.sin(.741*t+phase)*.076)});
    };
    ship("battleship",narrow?.546:.716,narrow?.307:.476,12,narrow?.648:.428,.853,true);
    ship("corvette",narrow?.44:.695,narrow?.087:.134,21,narrow?.214:.137,2.44);
    ship("destroyer",narrow?.19:.516,narrow?.451:.79,22,narrow?.245:.151,3.98);
  };

  dispose():void { this.registry.dispose(); }
}
