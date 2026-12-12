/** Left-handed Y-up coordinates match the simulation. Keep world math in JS
 * doubles and subtract the eye before sending positions to the GPU. */
export interface Point { x: number; y: number; z: number }
export type RGB = readonly [number, number, number];
export const TAU = 2 * Math.PI;
export const clamp = (x: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export function tint(a: RGB, b: RGB, t: number): RGB {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}
export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function randomStream(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export class Vec3 implements Point {
  constructor(public x = 0, public y = 0, public z = 0) {}
  static from(a: Point): Vec3 { return new Vec3(a.x, a.y, a.z); }
  static distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
  static lerp(a: Point, b: Point, t: number): Vec3 {
    return new Vec3(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t));
  }
  clone(): Vec3 { return Vec3.from(this); }
  add(b: Point): Vec3 { return new Vec3(this.x + b.x, this.y + b.y, this.z + b.z); }
  subtract(b: Point): Vec3 { return new Vec3(this.x - b.x, this.y - b.y, this.z - b.z); }
  scale(k: number): Vec3 { return new Vec3(this.x * k, this.y * k, this.z * k); }
  dot(b: Point): number { return this.x * b.x + this.y * b.y + this.z * b.z; }
  cross(b: Point): Vec3 {
    return new Vec3(this.y * b.z - this.z * b.y, this.z * b.x - this.x * b.z, this.x * b.y - this.y * b.x);
  }
  length(): number { return Math.hypot(this.x, this.y, this.z); }
  normalized(): Vec3 { return this.scale(1 / (this.length() || 1)); }
  tuple(): [number, number, number] { return [this.x, this.y, this.z]; }
}

export const ORIGIN = new Vec3();
export const UP = new Vec3(0, 1, 0);
export const RIGHT = new Vec3(1, 0, 0);
export const FORWARD = new Vec3(0, 0, 1);

/** Orthonormal frame and uniform scale. Used both by the procedural model
 * tools and by runtime attachments, so moving parts share the same pivots. */
export class Pose {
  constructor(
    public position = new Vec3(),
    public x = RIGHT,
    public y = UP,
    public z = FORWARD,
    public scale = 1,
  ) {}
  static at(point: Point, scale = 1): Pose {
    return new Pose(Vec3.from(point), RIGHT, UP, FORWARD, scale);
  }
  static facing(origin: Point, direction: Vec3, up = UP): Pose {
    const z = direction.normalized();
    const x = (Math.abs(up.dot(z)) > .999 ? RIGHT : up).cross(z).normalized();
    return new Pose(Vec3.from(origin), x, z.cross(x), z);
  }
  rotate(p: Point): Vec3 {
    return new Vec3(
      this.x.x * p.x + this.y.x * p.y + this.z.x * p.z,
      this.x.y * p.x + this.y.y * p.y + this.z.y * p.z,
      this.x.z * p.x + this.y.z * p.y + this.z.z * p.z,
    );
  }
  apply(p: Point): Vec3 { return this.position.add(this.rotate(p).scale(this.scale)); }
  move(x: number, y: number, z: number): Pose {
    return new Pose(this.apply({ x, y, z }), this.x, this.y, this.z, this.scale);
  }
  scaled(k: number): Pose { return new Pose(this.position, this.x, this.y, this.z, this.scale * k); }
  compose(p: Pose): Pose {
    return new Pose(this.apply(p.position), this.rotate(p.x), this.rotate(p.y), this.rotate(p.z), this.scale * p.scale);
  }
  yaw(angle: number): Pose {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new Pose(this.position, this.x.scale(c).subtract(this.z.scale(s)), this.y, this.z.scale(c).add(this.x.scale(s)), this.scale);
  }
  pitch(angle: number): Pose {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new Pose(this.position, this.x, this.y.scale(c).add(this.z.scale(s)), this.z.scale(c).subtract(this.y.scale(s)), this.scale);
  }
  roll(angle: number): Pose {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new Pose(this.position, this.x.scale(c).add(this.y.scale(s)), this.y.scale(c).subtract(this.x.scale(s)), this.z, this.scale);
  }
}
