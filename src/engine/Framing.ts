import type { Frame } from "./Frame";
import { Pose, Vec3 } from "./math";
import type { Hardpoint } from "./models/Loadout";
import { type Model, VERTEX_STRIDE } from "./models/Geometry";
import type { Assembly } from "./models/Kit";
import type { Station } from "./models/Stations";
import type { ShipSource, StationStyle, SystemAssetRegistry } from "./SystemAssetRegistry";

export interface SocketView {
  center:Vec3;
  radius:number;
  alpha:number;
  beta:number;
}

/** Frame the socket using its local up axis, including sloping rails and
 * the ventral platform mount. A swap must leave the lens completely still. */
export function fitSocket({mount,kind}:Hardpoint):SocketView {
  const offset=kind==="weapon"?.327:kind==="defense"?.171:.414;
  const center=mount.move(0,offset,kind==="weapon"?.137:0).position;
  const side=Math.sign(mount.x.dot(mount.position)) || -1;
  const eye=mount.rotate(new Vec3(.672*side,1,.432)).normalized();
  return {
    center,radius:mount.scale*(kind==="weapon"?.92:kind==="defense"?.828:.968),
    alpha:Math.atan2(eye.z,eye.x),beta:Math.acos(eye.y),
  };
}

export type Inspectable = ShipSource | {
  station: Station;
  registry: SystemAssetRegistry;
  style: StationStyle;
};
interface Region {
  centerX: number;
  centerY: number;
  halfWidth: number;
  halfHeight: number;
}
const defaultRegion:Region = {centerX:.5, centerY:.5, halfWidth:.438, halfHeight:.414};
const identity = new Pose();

// Precompute small, conservative local boxes. Unlike taking every Nth
// vertex this preserves narrow fins and aerials regardless of vertex order.
// Identical geometry and repeated fittings share this cache.
const bounds = new WeakMap<Model, Float32Array>();
function boxes(model:Model):Float32Array {
  const cached = bounds.get(model);
  if (cached) return cached;
  const {vertices, radius} = model;
  const n = vertices.length > 2000 * VERTEX_STRIDE ? 10 : 5;
  const cell = (value:number) => Math.min(n-1, Math.max(0, Math.floor((value/radius+1)*n*.5)));
  const bins = new Float32Array(6*n*n*n).fill(Infinity);
  for (let i=0; i<vertices.length; i+=VERTEX_STRIDE) {
    const index = cell(vertices[i]) + n*(cell(vertices[i+1]) + n*cell(vertices[i+2]));
    const b = index*6;
    for (let j=0; j<3; j++) {
      bins[b+j] = Math.min(bins[b+j], vertices[i+j]);
      bins[b+j+3] = Math.min(bins[b+j+3], -vertices[i+j]);
    }
  }
  let write = 0;
  for (let i=0; i<bins.length; i+=6) {
    if (bins[i] === Infinity) continue;
    for (let j=0; j<3; j++) bins[write++] = bins[i+j];
    for (let j=3; j<6; j++) bins[write++] = -bins[i+j];
  }
  const compact = bins.slice(0,write);
  bounds.set(model,compact);
  return compact;
}

function support(points:Float32Array,pose:Pose,axis:Vec3):number {
  const x = axis.dot(pose.x), y = axis.dot(pose.y), z = axis.dot(pose.z);
  const a = x>0?3:0, b = y>0?4:1, c = z>0?5:2;
  let high = -Infinity;
  for (let i=0; i<points.length; i+=6) {
    high = Math.max(high, points[i+a]*x + points[i+b]*y + points[i+c]*z);
  }
  return high*pose.scale + axis.dot(pose.position);
}

/** Minimum camera distance for the complete assembly inside a screen
 * rectangle. Each edge of the rectangle defines a plane. Its offset from
 * screen centre matters when the model shares the canvas with the HUD. */
export function fitModel(f:Frame,asset:Inspectable,region:Region=defaultRegion,
  shield?:readonly [number,number,number]):number {
  const c = f.camera;
  const {centerX,centerY,halfWidth,halfHeight} = region;
  const horizontal = c.right.scale(c.focal/(c.width*halfWidth))
    .add(c.forward.scale((.5-centerX)/halfWidth));
  const vertical = c.up.scale(c.focal/(c.height*halfHeight))
    .add(c.forward.scale((centerY-.5)/halfHeight));
  const planes = [horizontal, horizontal.scale(-1), vertical, vertical.scale(-1)]
    .map(v=>v.subtract(c.forward));
  let distance = 0;
  if(shield){
    // Exact ellipsoid support along each projected edge of the safe area.
    const radius="hull" in asset?asset.hull.body.radius:asset.station.radius;
    const [x,y,z]=shield;
    for(const axis of planes){
      distance=Math.max(distance,radius*Math.hypot(axis.x*x,axis.y*y,axis.z*z));
    }
  }
  const include = (model:Model, pose:Pose)=>{
    const points = boxes(model);
    for(const axis of planes) distance = Math.max(distance,support(points,pose,axis));
  };
  const includeAssembly = (assembly:Assembly,pose:Pose,phase=0)=>{
    include(assembly.body,pose);
    const clock=f.settings.motion?f.time+phase:0;
    for (const joint of assembly.moving) {
      include(joint.model,pose.compose(joint.mount).compose(joint.motion(clock)));
    }
  };
  if ("hull" in asset) {
    includeAssembly(asset.hull,identity);
    if(asset.sockets)include(asset.sockets,identity);
    for(const {point,component} of asset.parts)if(component)include(component.model,point.mount);
  } else {
    const {station,registry,style} = asset;
    includeAssembly(station,identity,style.phase);
    for(const [index,mount] of station.berths.entries()) {
      const proposed = style.construction?.slot===index ? style.construction.building : undefined;
      const module = proposed ?? style.buildings?.[index];
      if (module) includeAssembly(registry.facility(module,station.detail),mount,(style.phase??0)+index);
    }
    const projector=registry.equipment("weapon_laser_cannon_medium",station.detail);
    for(const mount of station.projectors)include(projector.model,mount);
  }
  return distance;
}
