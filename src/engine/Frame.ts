import type { NebulaRegion } from "../data/Nebula";
import { PlanetType, StarType, STAR_TYPES } from "../data/StarMap";
import type { TerritoryField } from "./Territory";
import type { Aperture } from "./Hyperlane";
import type { ShieldWave } from "./Shield";
import { Camera } from "./Camera";
import { prominences } from "./StellarAtmosphere";
import { clamp, hashString, mix, Point, Pose, RGB, TAU, Vec3 } from "./math";
import type { Model } from "./models/Geometry";

export interface GraphicsSettings {
  detail: 0 | 1 | 2 | 3;
  resolution: number;
  adaptive: boolean;
  bloom: boolean;
  shadows: boolean;
  motion: boolean;
}

export const GRAPHICS = {
  Low:    { detail: 0, resolution: .78, adaptive: true, bloom: false, shadows: false, motion: true },
  Medium: { detail: 1, resolution: 1, adaptive: true, bloom: true, shadows: false, motion: true },
  High:   { detail: 2, resolution: 1.25, adaptive: true, bloom: true, shadows: true, motion: true },
  Ultra:  { detail: 3, resolution: 2, adaptive: false, bloom: true, shadows: true, motion: true },
} as const satisfies Record<string, GraphicsSettings>;

export interface Body {
  center: Point;
  radius: number;
  type: PlanetType | StarType;
  seed: number;
  cities: number;
  ring: number;
  alpha: number;
}
export interface StarSprite {
  center: Point;
  color: RGB;
  size: number;
  power: number;
  style: "star" | "glow" | "reticle" | "shock" | "spark" | "jump" | "shield" | "flare";
}
/** Finite plume in world space. Length is expressed in port radii. */
export interface Exhaust {
  style: "exhaust";
  center: Point;
  size: number;
  direction: Point;
  power: number;
  length: number;
  phase: number;
  boosted: boolean;
}
export interface Stroke {
  a: Point; b: Point; width: number; color: RGB; opacity: number; glow: number;
}
export interface ModelInstance {
  model: Model; pose: Pose; paint: RGB; damage: number; highlight: number;
}
export interface GalaxyLayer {
  // Galaxy world coordinates -> active view coordinates.
  origin: Point;
  scale: number;
  opacity: number;
  exposure: number;
  core: boolean;
  territory?: TerritoryField;
}
export interface NebulaVolume {
  region: NebulaRegion;
  center: Point;
  radius: number;
  alpha: number;
}

export const DEFAULT_PAINT: RGB = [.015, .42, .47];

/** Transient draw list shared by the live universe, shipyard and login scene.
 * Positions are in a single camera space. World sizes and CSS px stay explicit. */
export class Frame {
  time = 0;
  delta = 0;
  readonly camera = new Camera();
  settings: GraphicsSettings = { ...GRAPHICS.High };
  sun: Point = new Vec3(-30, 12, 4);
  sunColor: RGB = [1, .83, .67];
  sunPower = 2.45;
  sunRadius = 0;
  backgroundStars = true;
  studio = false;
  /** Output pixels per CSS pixel for an explicit image capture. Zero in play. */
  captureScale = 0;
  get photograph():boolean { return this.captureScale > 0; }
  galaxy?: GalaxyLayer;
  /** Observer on the disk, in galaxy units. Independent of territory and intel. */
  horizon?: { x: number; z: number; mix: number; core: boolean };
  environment?: NebulaRegion;
  environmentMix = 0;
  shadowFocus?: { center: Point; radius: number };
  readonly bodies: Body[] = [];
  /** Authorized planets, including off-screen bodies that can cast a shadow. */
  readonly worlds: Body[] = [];
  readonly shields: ShieldWave[] = [];
  readonly apertures: Aperture[] = [];
  readonly sprites: (StarSprite | Exhaust)[] = [];
  readonly lines: Stroke[] = [];
  readonly instances: ModelInstance[] = [];
  readonly clouds: NebulaVolume[] = [];
  readonly lights: { center: Point; color: RGB; radius: number; power: number }[] = [];

  begin(delta: number, time: number): void {
    this.time = time;
    this.captureScale = 0;
    this.delta = delta;
    this.galaxy = this.horizon = this.environment = this.shadowFocus = undefined;
    this.environmentMix = 0;
    this.sunRadius = 0;
    this.worlds.length = this.bodies.length = this.sprites.length = this.lines.length = 0;
    this.apertures.length = this.shields.length = this.instances.length = this.clouds.length = this.lights.length = 0;
  }

  light(center: Point, color: RGB, radius: number, power = 1): void {
    if (this.lights.length < 8) this.lights.push({ center, color, radius, power });
  }

  star(center: Point, radius: number, type: StarType, id: number, alpha = 1): void {
    const config = STAR_TYPES[type];
    this.sun = center;
    this.sunRadius = radius;
    this.sunColor = config.color;
    this.sunPower = type === StarType.BlackHole ? 1.45 : 2.55;
    const seed = config.kind === "main-sequence" || config.kind === "red-giant" || config.kind === "brown-dwarf"
      ? hashString(type + id) : id;
    const star:Body = { center, radius, type, seed, cities: 0, ring: 0, alpha };
    this.bodies.push(star);
    const px = this.camera.extent(center, radius * 9) / 9;
    if (px > 0 && type !== StarType.BlackHole) {
      this.sprite(center, Math.max(px * 5, 9), config.color, alpha * .46, "flare");
      prominences(this,star,px);
    }
  }

  planet(center: Point, radius: number, type: PlanetType, id: string, cities = 0, alpha = 1, rings?: number): void {
    const seed = hashString(id);
    const giant = type === PlanetType.Gaseous || type === PlanetType.Methane;
    const ring = rings ?? (giant && seed % 3 !== 0 ? 1.78 + (seed % 7) * .075 : 0);
    if (alpha <= 0) return;
    const planet = { center, radius, type, seed, cities: clamp(cities), ring, alpha };
    this.worlds.push(planet);
    if (this.camera.extent(center, radius * Math.max(ring, 1.15))) this.bodies.push(planet);
  }

  model(model: Model, pose: Pose, paint: RGB = DEFAULT_PAINT, damage = 0, highlight = 0): void {
    this.instances.push({ model, pose, paint, damage, highlight });
  }

  /** Sizes are half-extents in CSS pixels. */
  sprite(center: Point, size: number, color: RGB, power = 1, style: StarSprite["style"] = "glow"): void {
    if (power > .0001 && size > .1) this.sprites.push({ center, size, color, power, style });
  }

  line(a: Point, b: Point, color: RGB, width = 1, opacity = 1, glow = 0): void {
    if (opacity > .001) this.lines.push({ a, b, color, width, opacity, glow });
  }

  circle(center: Point, radius: number, color: RGB, width = 1, opacity = 1, dash = false): void {
    if (opacity < .001) return;
    const pixels = this.camera.extent(center, radius);
    if (!pixels) return;
    const count = 2 * Math.ceil(clamp(Math.sqrt(pixels) * 3, 18, 192));
    let last = new Vec3(center.x + radius, center.y, center.z);
    for (let i = 1; i <= count; i++) {
      const t = TAU * i / count;
      const next = new Vec3(center.x + Math.cos(t) * radius, center.y, center.z + Math.sin(t) * radius);
      if (!dash || i % 2) this.line(last, next, color, width, opacity);
      last = next;
    }
  }
}

/** Map a population to a visible footprint, even for newly founded colonies. */
export function cityCoverage(population: number, habited: boolean): number {
  return habited ? mix(.1, 1, clamp(Math.log10(Math.max(1, population) / 10000) / 6)) : 0;
}
