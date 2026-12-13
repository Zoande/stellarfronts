import { clamp, Point, Vec3 } from "./math";

export interface ScreenPoint { x: number; y: number; depth: number }

/** Width, height, input and labels use CSS pixels independent of GPU scaling. */
export class Camera {
  eye = new Vec3();
  right = new Vec3();
  up = new Vec3();
  forward = new Vec3();
  target = new Vec3();
  radius = 1;
  alpha = -Math.PI / 2;
  beta = .84;
  fov = .76;
  width = 1;
  height = 1;
  focal = 1;
  near = .001;

  update(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.focal = this.height / (2 * Math.tan(this.fov * .5));
    const a = this.alpha, b = clamp(this.beta, .001, Math.PI - .001);
    this.forward = new Vec3(-Math.cos(a) * Math.sin(b), -Math.cos(b), -Math.sin(a) * Math.sin(b));
    this.right = new Vec3(-Math.sin(a), 0, Math.cos(a));
    this.up = this.forward.cross(this.right);
    this.eye = this.target.subtract(this.forward.scale(this.radius));
    this.near = clamp(this.radius * .0002, .00001, .1);
  }

  /** Fly above (or below) a solid body during a lateral transfer. Change only
   * the rendered pose, never the zoom, aim point or the player's orbit angles.
   * Bodies share the orbital plane, so lifting the eye clears nearby ones too. */
  clearSurface(center:Point, radius:number):void {
    const reach=radius*1.08;
    const dx=this.eye.x-center.x, dz=this.eye.z-center.z;
    const r2=(dx*dx+dz*dz)/(reach*reach);
    if(r2>=1.75)return;

    // Join the sphere at half-height to a tangent quadratic skirt. Its slope
    // falls to zero before the closest allowed orbit around a tracked body.
    const height=reach*(r2<.75?Math.sqrt(1-r2):.5*(1.75-r2)**2);
    const y=this.eye.y-center.y;
    const gap=height-Math.abs(y);
    const ease=height*.14;
    if(gap<=-ease)return;
    const lift=gap>=ease?gap:(gap+ease)**2/(4*ease);
    this.lift(y<0?-lift:lift);
  }

  lift(amount:number):void {
    this.eye.y+=amount;
    // The azimuth is unchanged, so the existing lateral axis is still exact.
    this.forward=this.target.subtract(this.eye).normalized();
    this.up=this.forward.cross(this.right);
  }

  project(p: Point): ScreenPoint | null {
    const rel = Vec3.from(p).subtract(this.eye);
    const depth = this.forward.dot(rel);
    if (depth < this.near) return null;
    const k = this.focal / depth;
    return { x: this.width * .5 + this.right.dot(rel) * k, y: this.height * .5 - this.up.dot(rel) * k, depth };
  }

  ray(x: number, y: number): Vec3 {
    return this.forward.add(this.right.scale((x - this.width * .5) / this.focal))
      .add(this.up.scale((this.height * .5 - y) / this.focal)).normalized();
  }

  ground(x: number, y: number, planeY = 0): Vec3 | null {
    const dir = this.ray(x, y);
    const distance = (planeY - this.eye.y) / dir.y;
    if (distance < this.near || !Number.isFinite(distance) || distance > this.radius * 30) return null;
    return this.eye.add(dir.scale(distance));
  }

  /** Positive projected half extent in CSS px, or zero when culled. */
  extent(center: Point, radius: number): number {
    const rel = Vec3.from(center).subtract(this.eye);
    const d = this.forward.dot(rel);
    if (d + radius <= this.near) return 0;
    const maxX = this.width * .5 / this.focal, maxY = this.height * .5 / this.focal;
    if (Math.abs(this.right.dot(rel)) > d * maxX + radius * Math.hypot(1, maxX)
      || Math.abs(this.up.dot(rel)) > d * maxY + radius * Math.hypot(1, maxY)) return 0;
    return radius * this.focal / Math.max(d, this.near);
  }

  sphereHit(x: number, y: number, center: Point, radius: number, minPixels = 0): number | null {
    const rel = Vec3.from(center).subtract(this.eye);
    const dir = this.ray(x, y);
    const along = dir.dot(rel);
    const r = Math.max(radius, minPixels * along / this.focal);
    const disc = r * r - rel.cross(dir).dot(rel.cross(dir));
    return along > 0 && disc >= 0 ? Math.max(this.near, along - Math.sqrt(disc)) : null;
  }
}
