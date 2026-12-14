/** Deterministic GLB writer for our indexed, flat-material models. The game
 * uses the source geometry directly. These files are editable counterparts. */
import * as kit from "../src/engine/models/Geometry";
import type { Alloy, Model } from "../src/engine/models/Geometry";
import type { Assembly, Joint } from "../src/engine/models/Kit";
import { DEFAULT_PAINT } from "../src/engine/Frame";
import { Pose, type Point, tint } from "../src/engine/math";

type Json = Record<string, unknown>;
interface Node {
  name: string;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  children?: number[];
  mesh?: number;
  extras?: Json;
}

const stride = kit.VERTEX_STRIDE;
const padded = (length: number) => (length + 3) & ~3;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const position = (v: Point) => [v.x, v.y, -v.z];
const palette = new Map<string, string>();
for (const [name, value] of Object.entries(kit)) {
  if (typeof value !== "object" || !("color" in value)) continue;
  const {color, metal, emission, paint} = value as Alloy;
  palette.set([...color, metal, emission, paint].map(round).join(","), name);
}

/** Change both bases of the transform with diag(1,1,-1). The resulting
 * matrix is a proper rotation so a child can be animated independently. */
function quaternion(p: Pose): number[] {
  const xx = p.x.x, yx = p.x.y, zx = -p.x.z;
  const xy = p.y.x, yy = p.y.y, zy = -p.y.z;
  const xz = -p.z.x, yz = -p.z.y, zz = p.z.z;
  const trace = xx + yy + zz;
  let q: number[];
  if (trace > 0) q = [zy - yz, xz - zx, yx - xy, 1 + trace];
  else if (xx > yy && xx > zz) q = [1 + xx - yy - zz, xy + yx, xz + zx, zy - yz];
  else if (yy > zz) q = [yx + xy, 1 + yy - xx - zz, yz + zy, xz - zx];
  else q = [zx + xz, zy + yz, 1 + zz - xx - yy, yx - xy];
  const length = Math.hypot(...q);
  return q.map(n => n / length);
}

export class Glb {
  private bytes = 0;
  private binary: Buffer[] = [];
  private views: Json[] = [];
  private accessors: Json[] = [];
  private roots: number[] = [];
  private nodes: Node[] = [];
  private meshes: Json[] = [];
  private materials: Json[] = [];
  private channels: Json[] = [];
  private samplers: Json[] = [];
  private timings?: number;
  private meshByModel = new Map<Model, number>();
  private materialIds = new Map<string, number>();
  private emissive = false;

  constructor(private name: string) {}

  node(name: string, parent?: number, pose = new Pose(), model?: Model, extras?: Json): number {
    const node: Node = {name, extras};
    if (pose.position.length()) node.translation = position(pose.position);
    if (pose.scale !== 1) node.scale = [pose.scale, pose.scale, pose.scale];
    const q = quaternion(pose);
    if (Math.abs(q[3]) < 1) node.rotation = q;
    if (model) node.mesh = this.mesh(model);
    const id = this.nodes.push(node) - 1;
    if (parent === undefined) this.roots.push(id);
    else (this.nodes[parent].children ??= []).push(id);
    return id;
  }

  assembly(parent: number, asset: Assembly): void {
    this.node(asset.body.name, parent, undefined, asset.body);
    for (const [i, port] of asset.ports.entries()) {
      this.node("exhaust." + (i + 1), parent, Pose.at(port.position), undefined, {
        role: "exhaust", radius: port.radius,
      });
    }
    for (const joint of asset.moving) this.animate(parent, joint);
  }

  /** Sample the exact game transforms at 12 Hz. glTF interpolates the
   * intermediate positions and unit quaternions on the animation timeline. */
  private animate(parent: number, joint: Joint): void {
    const samples = 361;
    const time = (i: number) => i / 12;
    this.timings ??= this.accessor(Float32Array.from({ length: samples }, (_, i) => time(i)), 1, undefined, true);
    const name = joint.model.name;
    const pivot = this.node(name + ".pivot", parent, joint.mount);
    const object = this.node(name, pivot, joint.motion(0), joint.model);
    const translations: number[] = [], rotations: number[] = [];
    let last: number[] | undefined;
    for (let i = 0; i < samples; i++) {
      const pose = joint.motion(time(i));
      let q = quaternion(pose);
      // q and -q represent the same pose. Do not interpolate the long arc.
      if (last && last.reduce((acc, v, j) => acc + v * q[j], 0) < 0) q = q.map(n => -n);
      rotations.push(...q);
      translations.push(...position(pose.position));
      last = q;
    }
    const add = (path: string, data: number[], width: number) => {
      if (data.every((v, i) => Math.abs(v - data[i % width]) < 1e-8)) return;
      const output = this.accessor(new Float32Array(data), width);
      const sampler = this.samplers.push({input: this.timings, output, interpolation: "LINEAR"}) - 1;
      this.channels.push({sampler, target: {node: object, path}});
    };
    add("rotation", rotations, 4);
    add("translation", translations, 3);
  }

  private material(v: Float32Array, start: number): number {
    const values = Array.from(v.subarray(start + 6, start + stride), round);
    const key = values.join(",");
    const existing = this.materialIds.get(key);
    if (existing !== undefined) return existing;
    const [r, g, b, metal, emission, paint] = values;
    const color = tint([r, g, b], DEFAULT_PAINT, paint).map(round);
    const mat: Json = {
      name: palette.get(key) ?? "alloy." + (this.materials.length + 1),
      pbrMetallicRoughness: {
        baseColorFactor: [...color, 1], metallicFactor: metal,
        roughnessFactor: round(.52 - .29 * metal),
      },
      extras: {paintMask: paint},
    };
    if (emission > 0) {
      mat.emissiveFactor = color.map(n => round(n * Math.min(1, emission)));
      if (emission > 1) {
        this.emissive = true;
        mat.extensions = {KHR_materials_emissive_strength: {emissiveStrength: emission}};
      }
    }
    const id = this.materials.push(mat) - 1;
    this.materialIds.set(key, id);
    return id;
  }

  private mesh(model: Model): number {
    const existing = this.meshByModel.get(model);
    if (existing !== undefined) return existing;
    const {vertices: v, indices} = model;
    const faces = new Map<number, number[]>();
    const material = new Int32Array(v.length / stride).fill(-1);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (material[a] < 0) material[a] = this.material(v, a * stride);
      const id = material[a];
      if (!faces.has(id)) faces.set(id, []);
      // Reflect local Z and restore the outward winding.
      faces.get(id)!.push(a, c, b);
    }
    const primitives = [];
    for (const [id, group] of faces) {
      const xyz: number[] = [], normals: number[] = [], triangles: number[] = [];
      const remap = new Map<number, number>();
      for (const index of group) {
        let local = remap.get(index);
        if (local === undefined) {
          local = remap.size;
          remap.set(index, local);
          const j = index * stride;
          xyz.push(v[j], v[j + 1], -v[j + 2]);
          normals.push(v[j + 3], v[j + 4], -v[j + 5]);
        }
        triangles.push(local);
      }
      const vertex = this.accessor(new Float32Array(xyz), 3, 34962, true);
      const normal = this.accessor(new Float32Array(normals), 3, 34962);
      const Index = remap.size <= 65535 ? Uint16Array : Uint32Array;
      primitives.push({
        material: id, attributes: {POSITION: vertex, NORMAL: normal},
        indices: this.accessor(new Index(triangles), 1, 34963),
      });
    }
    const mesh = this.meshes.push({name: model.name, primitives}) - 1;
    this.meshByModel.set(model, mesh);
    return mesh;
  }

  private accessor(data: Float32Array | Uint16Array | Uint32Array, width: number, target?: number, bounds = false): number {
    const length = data.byteLength;
    const view = this.views.push({buffer: 0, byteOffset: this.bytes, byteLength: length, target}) - 1;
    this.binary.push(Buffer.from(data.buffer, data.byteOffset, length));
    if (padded(length) !== length) this.binary.push(Buffer.alloc(padded(length) - length));
    this.bytes += padded(length);
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125;
    const type = width === 1 ? "SCALAR" : "VEC" + width;
    const accessor: Json = {bufferView: view, componentType, type, count: data.length / width};
    if (bounds) {
      const min = Array(width).fill(Infinity), max = Array(width).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        min[i % width] = Math.min(min[i % width], data[i]);
        max[i % width] = Math.max(max[i % width], data[i]);
      }
      accessor.min = min;
      accessor.max = max;
    }
    return this.accessors.push(accessor) - 1;
  }

  finish(): Buffer {
    const doc = {
      asset: {version: "2.0", generator: "StellarFronts"},
      scene: 0, scenes: [{name: this.name, nodes: this.roots}],
      extensionsUsed: this.emissive ? ["KHR_materials_emissive_strength"] : undefined,
      nodes: this.nodes, materials: this.materials, meshes: this.meshes,
      accessors: this.accessors, bufferViews: this.views, buffers: [{byteLength: this.bytes}],
      animations: this.channels.length ? [{name: "Operations", channels: this.channels, samplers: this.samplers}] : undefined,
    };
    const json = Buffer.from(JSON.stringify(doc));
    const header = Buffer.alloc(20, 32);
    header.write("glTF");
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(28 + padded(json.length) + this.bytes, 8);
    header.writeUInt32LE(padded(json.length), 12);
    header.write("JSON", 16);
    const bin = Buffer.alloc(8);
    bin.writeUInt32LE(this.bytes, 0);
    bin.write("BIN", 4);
    return Buffer.concat([header, json, Buffer.alloc(padded(json.length) - json.length, 32), bin, ...this.binary]);
  }
}
