import { Pose, TAU } from "../math";
import type { Model } from "./Geometry";

// A motion is data so a complete mesh and its rig can cross the worker
// boundary. The runtime and glTF exporter evaluate the same curves.
export type Motion =
  | ["survey" | "ramp" | "listening" | "solar" | "gantry"]
  | ["grapple", side:number, finger?:number]
  | ["habitat", side:number]
  | ["accelerator", ring:number]
  | ["spin", rate:number];

export class Joint {
  constructor(readonly model:Model, readonly mount:Pose, readonly action:Motion) {}

  motion(t:number):Pose {
    const a=this.action;
    const origin=new Pose();
    switch(a[0]){
      case "survey":return origin.yaw(-.56+Math.sin(t*.23)*.69).pitch(.87+.16*Math.cos(t*.17));
      case "ramp":return origin.pitch(.17+.068*Math.sin(t*.34));
      case "grapple":{
        const pivot=origin.yaw(a[1]*(.087+.089*Math.cos(t*.509)));
        const finger=a[2];
        return finger===undefined?pivot:pivot.move(finger*.278,0,.439)
          .yaw(finger*(.173+.158*Math.cos(t*.641)));
      }
      case "habitat":return origin.yaw(a[1]*(t*.086+.26));
      case "listening":return origin.yaw(.611+Math.sin(.19*t)*1.8).pitch(.883);
      case "solar":return origin.pitch(.44+Math.sin(.137*t)*.397);
      case "gantry":return origin.move(0,0,.641*Math.sin(t*.583));
      case "accelerator":return origin.yaw(t*.417+a[1]*TAU/3).roll(.491+a[1]*.211);
      case "spin":return origin.yaw(t*a[1]);
    }
  }
}
