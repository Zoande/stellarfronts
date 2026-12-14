import { PlanetType, StarType } from "../../src/data/StarMap";
import type { Frame } from "../../src/engine/Frame";
import { clamp, hashString, mix, ORIGIN, Vec3 } from "../../src/engine/math";
import { bodyAxis, bodySeed } from "../../src/engine/StellarAtmosphere";

/** Fraction of one planet radius, with fine control near the ring plane. */
export function ringHeight(altitude: number): number {
  const offset = clamp((altitude - 50) / 50, -1, 1);
  return offset * (.086 + .34 * Math.abs(offset));
}

/** Place the eye in the same inclined plane as the renderer. Aiming along
 * the limb keeps the curve of the ring visible on both sides of a transit. */
export class RingOrbit {
  private readonly axis: Vec3;
  private readonly west: Vec3;
  private readonly south: Vec3;
  private readonly id: string;
  private longitude = 0;
  private slope = 0;
  private height = 0;
  private distance = 1.6;

  constructor(private readonly kind: PlanetType) {
    this.id = "survey-"+kind;
    this.axis = bodyAxis(bodySeed(hashString(this.id)));
    this.west = this.axis.cross(new Vec3(0,0,-1)).normalized();
    this.south = this.west.cross(this.axis);
  }

  draw(f: Frame, longitude: number, tilt: number, zoom: number, altitude: number, k: number): void {
    const c = f.camera;
    const ice = this.kind===PlanetType.Methane;
    this.height = mix(this.height,ringHeight(altitude),k);
    this.longitude = mix(this.longitude,longitude+(ice?.32:1.08),k);
    this.slope = mix(this.slope,Math.PI*.5-tilt,k);
    // Compress the near end so the whole zoom range stays above the atmosphere.
    const offset = zoom - 1;
    this.distance = mix(this.distance,(ice ? 1.634 : 1.6) + offset * (.564 + .047 * offset),k);

    const r = this.distance;
    const radial = this.south.scale(Math.cos(this.longitude)).add(this.west.scale(Math.sin(this.longitude)));
    const east = radial.cross(this.axis);
    const eye = radial.scale(r).add(this.axis.scale(this.height));
    const portrait = clamp((c.height/c.width-.68)*1.3);
    const angle = Math.asin(1/r)+mix(ice?.043:.134,.018,portrait);
    const dip = clamp(this.slope+.045+.098*portrait+this.height/r,-1.24,1.24);
    const look = radial.scale(-Math.cos(angle)).subtract(east.scale(Math.sin(angle)));
    const forward = look.scale(Math.cos(dip)).subtract(this.axis.scale(Math.sin(dip)));
    c.radius = r;
    c.target = eye.add(forward.scale(r));
    c.alpha = Math.atan2(-forward.z,-forward.x);
    c.beta = Math.acos(clamp(-forward.y,-1,1));
    c.update(c.width,c.height);

    // Keep each sun fixed in space when the user orbits the world.
    f.studio = false;
    f.planet(ORIGIN,1,this.kind,this.id,0,1,1.938);
    if (ice) f.star(new Vec3(-16.5,6.5,-12.1),.68,StarType.G,278);
    else f.star(new Vec3(4.68,7.03,20),.78,StarType.K,572);
  }
}
