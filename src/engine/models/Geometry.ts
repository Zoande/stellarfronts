import { Point, Pose, RGB, TAU, Vec3 } from "../math";

export interface Alloy {
  color: RGB;
  metal: number;
  emission: number;
  paint: number;
}

export const alloy = (color: RGB, metal = .42, emission = 0, paint = 0): Alloy =>
  ({ color, metal, emission, paint });

export const ceramic = alloy([.793,.751,.662], .27);
export const porcelain = alloy([.955,.906,.808], .23);
export const coolGray = alloy([.395,.426,.448], .62);
export const steel = alloy([.125,.155,.184], .75);
export const hull = alloy([.05,.069,.089], .64);
export const carbon = alloy([.018,.025,.038], .38);
export const recess = alloy([.006,.009,.014], .23);
export const copper = alloy([.654,.221,.067], .67);
export const bronze = alloy([.265,.117,.052], .76);
export const brass = alloy([.817,.458,.177], .78);
export const paint = alloy([1,1,1], .32, 0, 1);
export const windowLight = alloy([1,.506,.128], .12, 2.45);
export const whiteLight = alloy([.77,.954,1], .05, 2.4);
export const drive = alloy([.078,.601,1], .1, 4.65);
export const beacon = alloy([1,.045,.009], .04, 4.);
export const marking = alloy([.961,.427,.042], .36);
export const glass = alloy([.009,.12,.19], .72, .11);
export const channel = alloy([1,1,1], .23, .95, .85);

export const VERTEX_STRIDE = 12;
export const v = (x: number,y: number,z: number): Vec3 => new Vec3(x,y,z);

export interface Model {
  name: string;
  vertices: Float32Array;
  indices: Uint32Array;
  radius: number;
}
export type Vertex = readonly [number, number, number];
export type Polygon = readonly (readonly [number, number])[];

/** Offline-style modelling tools with a shared vertex pool. All authored
 * solids have real thickness and flat normals on their chamfers. */
export class Geometry {
  constructor(
    public pose = new Pose(),
    private data: number[] = [],
    private indices: number[] = [],
  ) {}
  at(x = 0,y = 0,z = 0): Geometry { return new Geometry(this.pose.move(x,y,z), this.data, this.indices); }
  yaw(a: number): Geometry { return new Geometry(this.pose.yaw(a), this.data, this.indices); }
  pitch(a: number): Geometry { return new Geometry(this.pose.pitch(a), this.data, this.indices); }
  roll(a: number): Geometry { return new Geometry(this.pose.roll(a), this.data, this.indices); }
  scale(k: number): Geometry { return new Geometry(this.pose.scaled(k), this.data, this.indices); }
  place(pose: Pose): Geometry { return new Geometry(this.pose.compose(pose), this.data, this.indices); }

  private vertex(p: Vec3, n: Vec3, m: Alloy): number {
    const index = this.data.length/VERTEX_STRIDE;
    this.data.push(p.x,p.y,p.z,n.x,n.y,n.z, ...m.color, m.metal,m.emission,m.paint);
    return index;
  }

  face(points: readonly Point[], material: Alloy, reference?: Point): void {
    const p = points.map(a => this.pose.apply(a));
    const normal = p[1].subtract(p[0]).cross(p[2].subtract(p[0])).normalized();
    if (normal.length() < .001) return;
    if (reference && normal.dot(p[0].subtract(this.pose.apply(reference))) < 0) {
      normal.x *= -1; normal.y *= -1; normal.z *= -1;
      p.reverse();
    }
    const start = this.data.length/VERTEX_STRIDE;
    for (const pt of p) this.vertex(pt,normal,material);
    for (let i=1;i<p.length-1;i++) this.indices.push(start,start+i,start+i+1);
  }

  /** Connect successive convex cross sections, with optional band materials. */
  loft(rings: Vec3[][], material: Alloy, bands?: Alloy[], caps = true): void {
    const last = rings.length-1;
    const count = rings[0].length;
    const center = rings[0].concat(rings[last]).reduce((a,p)=>a.add(p),new Vec3()).scale(.5/count);
    if (caps) {
      this.face(rings[0],material,center);
      this.face(rings[last],material,center);
    }
    for (let j=0;j<last;j++) {
      const a = rings[j], b = rings[j+1];
      for (let i=0;i<count;i++) {
        const k = (i+1)%count;
        this.face([a[i],a[k],b[k],b[i]],bands?.[j] ?? material,center);
      }
    }
  }

  /** Convex footprint extruded along +Y. */
  plate(shape: Polygon, bottom: number, top: number, material: Alloy, bevel = 0, side = material): void {
    const xs=shape.map(p=>p[0]), zs=shape.map(p=>p[1]);
    const cx=xs.reduce((a,b)=>a+b)/xs.length, cz=zs.reduce((a,b)=>a+b)/zs.length;
    const sx=Math.max(.001,Math.max(...xs)-Math.min(...xs)), sz=Math.max(.001,Math.max(...zs)-Math.min(...zs));
    const edge = Math.min(bevel,(top-bottom)*.45,sx*.33,sz*.33);
    const section = (y:number, inset:number) => shape.map(([x,z])=>v(x-(x-cx)*inset*2/sx,y,z-(z-cz)*inset*2/sz));
    if (edge>.00001) {
      this.loft([section(bottom,edge),section(bottom+edge,0),section(top-edge,0),section(top,edge)],material,[material,side,material]);
    } else {
      this.loft([section(bottom,0),section(top,0)],material,[side]);
    }
  }

  box(x: number,y: number,z: number, width: number,height: number,length: number, material: Alloy, bevel = 0): void {
    const w=width*.5,h=height*.5,d=length*.5;
    const m=Math.min(w*.82,d*.82,bevel);
    const shape: Polygon = m>0 ? [
      [x-w+m,z-d],[x+w-m,z-d],[x+w,z-d+m],[x+w,z+d-m],
      [x+w-m,z+d],[x-w+m,z+d],[x-w,z+d-m],[x-w,z-d+m],
    ] : [[x-w,z-d],[x+w,z-d],[x+w,z+d],[x-w,z+d]];
    this.plate(shape,y-h,y+h,material,bevel);
  }

  /** Rings of eight vertices along Z. Each station is z, center y, half
   * width, half height, optional x offset, optional chamfer ratio. */
  hull(stations: readonly (readonly [number, number, number, number, number?, number?])[],
    material: Alloy, bands?: Alloy[]): void {
    const rings = stations.map(([z,y,w,h,x=0,c=.31]) => [
      v(x-w*(1-c),y+h,z),v(x+w*(1-c),y+h,z),v(x+w,y+h*(1-c),z),v(x+w,y-h*(1-c),z),
      v(x+w*(1-c),y-h,z),v(x-w*(1-c),y-h,z),v(x-w,y-h*(1-c),z),v(x-w,y+h*(1-c),z),
    ]);
    this.loft(rings,material,bands);
  }

  cylinder(x: number,y: number,z: number, r0: number, height: number, material: Alloy, sides = 16, r1 = r0): void {
    const ring = (radius:number,dy:number) => Array.from({length:sides},(_,i) => {
      const a = TAU*i/sides;
      return v(x+radius*Math.sin(a),y+dy,z+radius*Math.cos(a));
    });
    this.loft([ring(r0,-height*.5),ring(r1,height*.5)],material);
  }

  /** A closed annular sector with independently shaded inner and outer walls. */
  ring(radius: number,width: number,height: number,material: Alloy, steps=48,
    from=0,to=TAU,side=material): void {
    const cross = (a: number) => {
      const u = Math.sin(a), w = Math.cos(a);
      const inner=radius-width*.5,outer=radius+width*.5;
      return [v(inner*u,-height*.5,inner*w),v(outer*u,-height*.5,outer*w),
        v(outer*u,height*.5,outer*w),v(inner*u,height*.5,inner*w)];
    };
    let a = cross(from);
    for (let i=1;i<=steps;i++) {
      const b = cross(from+(to-from)*i/steps);
      const center = a[0].add(b[2]).scale(.5);
      if (i===1 && to-from<TAU-.0001) this.face(a,material,center);
      if (i===steps && to-from<TAU-.0001) this.face(b,material,center);
      for (let j=0;j<4;j++) {
        const k=(j+1)%4;
        this.face([a[j],a[k],b[k],b[j]],j%2 ? side : material,center);
      }
      a = b;
    }
  }

  beam(a: Vertex,b: Vertex, width: number,material: Alloy, depth=width): void {
    const delta = v(...b).subtract(v(...a));
    const middle = v(...a).add(delta.scale(.5));
    const sub = this.place(Pose.facing(middle,delta));
    sub.box(0,0,0,width,depth,delta.length(),material);
  }

  ellipsoid(x: number,y: number,z: number,rx: number,ry: number,rz: number,material: Alloy, sides=18, bands=10): void {
    const start = this.data.length/VERTEX_STRIDE;
    for (let j=0;j<=bands;j++) for (let i=0;i<sides;i++) {
      const angle = TAU*i/sides, phi = Math.PI*j/bands;
      const n = v(Math.sin(angle)*Math.sin(phi),Math.cos(phi),Math.cos(angle)*Math.sin(phi));
      this.vertex(this.pose.apply(v(x+rx*n.x,y+ry*n.y,z+rz*n.z)),this.pose.rotate(v(n.x/rx,n.y/ry,n.z/rz).normalized()),material);
      if (j>0) {
        const a = start+(j-1)*sides+i, b = start+(j-1)*sides+(i+1)%sides;
        this.indices.push(a,a+sides,b,b,a+sides,b+sides);
      }
    }
  }

  finish(name: string): Model {
    let radiusSq = 0;
    for (let i=0;i<this.data.length;i+=VERTEX_STRIDE) {
      radiusSq = Math.max(radiusSq,this.data[i]**2+this.data[i+1]**2+this.data[i+2]**2);
    }
    if (!radiusSq || !isFinite(radiusSq)) throw new Error(`Invalid geometry for ${name}`);
    return { name, vertices:new Float32Array(this.data), indices:new Uint32Array(this.indices), radius:Math.sqrt(radiusSq) };
  }
}
