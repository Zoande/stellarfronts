/// <reference types="@webgpu/types" />
import common from "./shaders/common.wgsl?raw";
import space from "./shaders/space.wgsl?raw";
import disk from "./shaders/disk.wgsl?raw";
import sky from "./shaders/sky.wgsl?raw";
import body from "./shaders/body.wgsl?raw";
import orbit from "./shaders/orbit.wgsl?raw";
import planet from "./shaders/planet.wgsl?raw";
import ring from "./shaders/ring.wgsl?raw";
import debris from "./shaders/debris.wgsl?raw";
import star from "./shaders/star.wgsl?raw";
import model from "./shaders/model.wgsl?raw";
import aperture from "./shaders/aperture.wgsl?raw";
import shield from "./shaders/shield.wgsl?raw";
import primitives from "./shaders/primitives.wgsl?raw";
import post from "./shaders/post.wgsl?raw";
import { VERTEX_STRIDE } from "./models/Geometry";
import { randomStream } from "./math";

export const HDR: GPUTextureFormat = "rgba16float";
export const DEPTH: GPUTextureFormat = "depth32float";
export const COLOR_USAGE = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;

const blend: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
};
const opaque: GPUDepthStencilState = { format: DEPTH, depthWriteEnabled: true, depthCompare: "greater-equal" };
const transparent = { ...opaque, depthWriteEnabled: false };
const vertexLayout: GPUVertexBufferLayout = {
  arrayStride: VERTEX_STRIDE * 4,
  attributes: Array.from({ length: 4 }, (_, i) => ({ shaderLocation: i, format: "float32x3", offset: i * 12 })),
};

function makeNoise(device: GPUDevice): GPUTexture {
  const size = 64;
  const volume = device.createTexture({
    label: "Seamless volume noise",
    dimension: "3d", size: [size,size,size], format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const random = randomStream(831843);
  const bytes = new Uint8Array(size ** 3 * 4);
  for (let i=0;i<bytes.length;i++) bytes[i] = random()*256;
  device.queue.writeTexture({ texture: volume },bytes,{ bytesPerRow: size*4,rowsPerImage: size },[size,size,size]);
  return volume;
}

async function shader(device: GPUDevice, name: string, ...fragments: string[]): Promise<GPUShaderModule> {
  const code = [common,...fragments].join("\n");
  const module = device.createShaderModule({ label: name, code });
  const report = await module.getCompilationInfo();
  const errors = report.messages.filter(m=>m.type==="error");
  if (errors.length) {
    throw new Error(`${name} WGSL compilation failed\n${errors.map(m=>`${m.lineNum}:${m.linePos} ${m.message}`).join("\n")}`);
  }
  return module;
}

async function compile(device: GPUDevice, format: GPUTextureFormat) {
  const planetSections=64;
  const [cosmos, solar, worlds, surfaces, icons, tonemap] = await Promise.all([
    shader(device,"Sky",space,disk,sky), shader(device,"Stars",space,body,star),
    shader(device,"Planets",body,orbit,`const planetSections = ${planetSections}u;`,planet,ring,debris), shader(device,"Materials",orbit,model),
    shader(device,"Overlay",primitives,shield,aperture), shader(device,"Optics",post),
  ]);
  const fragment = GPUShaderStage.FRAGMENT;
  const both = GPUShaderStage.VERTEX | fragment;
  const global = device.createBindGroupLayout({ label:"Camera and lighting", entries: [
    { binding:0, visibility:both, buffer:{ type:"uniform" } },
    { binding:1, visibility:fragment, texture:{ viewDimension:"3d" } },
    { binding:2, visibility:fragment, sampler:{} },
    { binding:3, visibility:fragment, texture:{} },
    { binding:4, visibility:fragment, texture:{} },
  ] });
  const storage = device.createBindGroupLayout({ label:"Instance stream", entries:[
    { binding:0, visibility:both, buffer:{ type:"read-only-storage" } },
  ] });
  const shadows = device.createBindGroupLayout({ label:"Shadow sampler", entries:[
    { binding:0, visibility:fragment, texture:{ sampleType:"depth" } },
    { binding:1, visibility:fragment, sampler:{ type:"comparison" } },
  ] });
  const filter = device.createBindGroupLayout({ label:"Filtered colour", entries:[
    { binding:0, visibility:fragment, texture:{} },{ binding:1, visibility:fragment, sampler:{} },
  ] });
  const output = device.createBindGroupLayout({ label:"Composite inputs", entries:[
    { binding:0, visibility:fragment, texture:{} },{ binding:1, visibility:fragment, sampler:{} },
    { binding:2, visibility:fragment, texture:{} },{ binding:3, visibility:fragment, texture:{ sampleType:"depth" } },
  ] });

  const base = device.createPipelineLayout({ bindGroupLayouts:[global] });
  const stream = device.createPipelineLayout({ bindGroupLayouts:[global,storage] });
  const lit = device.createPipelineLayout({ bindGroupLayouts:[global,storage,shadows] });
  const blur = device.createPipelineLayout({ bindGroupLayouts:[global,filter] });
  const cloudsAndDust = device.createPipelineLayout({ bindGroupLayouts:[global,storage,filter] });
  const compose = device.createPipelineLayout({ bindGroupLayouts:[global,output] });
  const pipeline = (layout:GPUPipelineLayout, module: GPUShaderModule, vs:string, fs:string,
    depthStencil?:GPUDepthStencilState, alpha=false, target:GPUTextureFormat=HDR) => device.createRenderPipelineAsync({
    label: fs, layout,
    vertex:{ module, entryPoint:vs, buffers: module===surfaces ? [vertexLayout] : [] },
    fragment:{ module, entryPoint:fs, targets:[{ format:target, blend:alpha ? blend : undefined }] },
    depthStencil,
  });
  const [background,galaxy,paintDisk,diskMip,paintHorizon,clouds,volume,integrateVolume,stars,planets,atmospheres,farRings,rings,debrisLayer,mesh,shadow,strokes,sprites,shields,apertures,bright,down,up,final] = await Promise.all([
    pipeline(base,cosmos,"skyVertex","skyFragment",transparent),
    pipeline(blur,cosmos,"skyVertex","galaxyFragment",transparent),
    pipeline(base,cosmos,"diskVertex","paintDisk",undefined,false,"rgba8unorm"),
    pipeline(blur,cosmos,"diskVertex","diskMip",undefined,false,"rgba8unorm"),
    pipeline(blur,cosmos,"diskVertex","paintHorizon",undefined,false,"rgba8unorm"),
    pipeline(stream,cosmos,"cloudVertex","cloudFragment",transparent,true),
    pipeline(stream,cosmos,"cloudVertex","volumeFragment",undefined,true),
    pipeline(cloudsAndDust,cosmos,"skyVertex","integrateVolume",transparent,true),
    pipeline(stream,solar,"bodyVertex","starFragment",opaque,true),
    pipeline(stream,worlds,"planetVertex","planetFragment",opaque,true),
    pipeline(stream,worlds,"atmosphereVertex","atmosphereFragment",transparent,true),
    pipeline(stream,worlds,"bodyVertex","farRingFragment",transparent,true),
    pipeline(stream,worlds,"bodyVertex","ringFragment",transparent,true),
    pipeline(stream,worlds,"debrisVertex","debrisFragment",opaque,true),
    pipeline(lit,surfaces,"modelVertex","modelFragment",opaque),
    device.createRenderPipelineAsync({
      label:"Local directional shadows", layout:stream,
      vertex:{ module:surfaces,entryPoint:"shadowVertex",buffers:[vertexLayout] },
      depthStencil:{ format:DEPTH,depthWriteEnabled:true,depthCompare:"less",depthBias:1,depthBiasSlopeScale:1.75 },
    }),
    pipeline(stream,icons,"strokeVertex","strokeFragment",transparent,true),
    pipeline(stream,icons,"spriteVertex","spriteFragment",transparent,true),
    pipeline(stream,icons,"shieldVertex","shieldFragment",transparent,true),
    pipeline(stream,icons,"apertureVertex","apertureFragment",transparent,true),
    pipeline(blur,tonemap,"postVertex","bright"),
    pipeline(blur,tonemap,"postVertex","down"),
    pipeline(blur,tonemap,"postVertex","up",undefined,true),
    pipeline(compose,tonemap,"postVertex","compose",undefined,false,format),
  ]);
  const linear: GPUSamplerDescriptor = { magFilter:"linear", minFilter:"linear" };
  return {
    global, storage, shadows, filter, output, planetSections,
    background, galaxy, paintDisk, diskMip, paintHorizon, clouds, volume, integrateVolume, stars, planets, atmospheres, farRings, rings, debris:debrisLayer, mesh, shadow, strokes, sprites, shields, apertures, bright, down, up, final,
    device, format, noise:makeNoise(device),
    clamp:device.createSampler(linear),
    trilinear:device.createSampler({...linear,mipmapFilter:"linear"}),
    comparison:device.createSampler({ ...linear, compare:"less-equal" }),
    repeat:device.createSampler({ ...linear, addressModeU:"repeat",addressModeV:"repeat",addressModeW:"repeat" }),
  };
}
export type Pipelines = Awaited<ReturnType<typeof compile>>;

// The game, designer preview and login share compiled pipelines and one device.
// A device loss invalidates the promise before any view attempts restoration.
let shared: Promise<Pipelines | null> | undefined;
export function getPipelines(): Promise<Pipelines | null> {
  if (!shared) {
    const invalidate = () => { if (shared === request) shared = undefined; };
    const request: Promise<Pipelines | null> = (async () => {
      const gpu=navigator.gpu as GPU|undefined;
      if(!gpu)return null;
      const adapter = await gpu.requestAdapter({ powerPreference:"high-performance" });
      if (!adapter) return null;
      const device = await adapter.requestDevice({ label:"StellarFronts" });
      void device.lost.then(invalidate);
      device.addEventListener("uncapturederror",event=>console.error("StellarFronts WebGPU",event.error.message));
      return compile(device,gpu.getPreferredCanvasFormat());
    })();
    shared = request;
    // A driver restart can temporarily report that no adapters exist.
    // Keep a successful compile, but allow another attempt after a miss.
    void request.then(p => { if (!p) invalidate(); }, invalidate);
  }
  return shared;
}
