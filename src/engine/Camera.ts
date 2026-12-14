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

  /** Change only the rendered pose, never the zoom, aim or orbit angles.
   * For lateral travel lift away from the orbital plane. During rotation,
   * slide along the sight line so crossing the plane never flips the view. */
  clearSurface(center:Point, radius:number, orbit=false, previous?:Vec3, dt=0):boolean {
    const reach=radius*1.08;
    const dx=this.eye.x-center.x, dy=this.eye.y-center.y, dz=this.eye.z-center.z;
    const d2=dx*dx+dy*dy+dz*dz;
    const limit=1.75*reach*reach;
    if(d2>=limit)return false;
    const along=orbit?-(dx*this.forward.x+dy*this.forward.y+dz*this.forward.z):dy;
    const r2=Math.max(0,(d2-along*along)/(reach*reach));

    // Join the sphere at half-height to a tangent quadratic skirt. Its slope
    // falls to zero before the closest allowed orbit around a tracked body.
    const height=reach*(r2<.75?Math.sqrt(1-r2):.5*(1.75-r2)**2);
    // On a circular orbit the sign at entry is constant for either direction
    // of travel. Determine it from the two fixed radii by the cosine rule.
    const side=orbit ? (2*this.radius*along+limit-d2<0?-1:1) : (dy<0?-1:1);
    const gap=height-side*along;
    const ease=height*.14;
    if(gap>-ease){
      const shift=side*(gap>=ease?gap:(gap+ease)**2/(4*ease));
      if(orbit)this.eye=this.eye.subtract(this.forward.scale(shift));
      else this.lift(shift);
    }
    // Changing gestures in contact can put the preferred eye on the far
    // side. Walk the arc in the vertical plane instead of cutting through it.
    if(previous&&!orbit&&dt>0)this.roundSurface(center,reach,previous,dt);
    return true;
  }

  private roundSurface(center:Point,reach:number,previous:Vec3,dt:number):void {
    const axis=new Vec3(this.right.z,0,-this.right.x);
    const old=previous.subtract(center);
    const next=this.eye.subtract(center);
    const from=Math.atan2(old.y,axis.dot(old));
    const to=Math.atan2(next.y,axis.dot(next));
    const delta=Math.atan2(Math.sin(to-from),Math.cos(to-from));
    const step=5*dt*Math.min(1,Vec3.distance(previous,this.target)/reach);
    if(Math.abs(delta)<=step)return;
    const arc=from+Math.sign(delta)*step;
    const r=Math.hypot(axis.dot(next),next.y);
    const point=this.eye.add(axis.scale(r*Math.cos(arc)-axis.dot(next)));
    point.y=center.y+r*Math.sin(arc);
    if(axis.dot(point.subtract(this.target))>this.near){
      this.eye=point;
      this.aim();
    }
  }

  lift(amount:number):void {
    this.eye.y+=amount;
    this.aim();
  }

  private aim():void {
    // The azimuth is unchanged, so the existing lateral axis is still exact.
    this.forward=this.target.subtract(this.eye).normalized();
    this.up=this.forward.cross(this.right);
  }

  /** Turn the lens in the current local frame, after orbit and surface
   * clearance. The eye and tracking pivot remain in place. */
  turn(yaw:number, pitch:number):void {
    const x = Math.cos(yaw), y = Math.sin(yaw);
    const forward = this.forward.scale(x).add(this.right.scale(y));
    this.right = this.right.scale(x).subtract(this.forward.scale(y));
    this.forward = forward.scale(Math.cos(pitch)).add(this.up.scale(Math.sin(pitch)));
    this.up = this.forward.cross(this.right);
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
