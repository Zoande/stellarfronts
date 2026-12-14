// Scene-linear colours. Perspective projection uses an infinite reversed Z
// frustum, so close-ups and distant stars share a depth attachment.
struct Lamp {
  center: vec4f,
  color: vec4f,
}
struct Uniforms {
  right: vec4f,    // camera basis, tan(horizontal fov / 2)
  up: vec4f,       // camera basis, tan(vertical fov / 2)
  forward: vec4f,  // camera basis, near plane
  screen: vec4f,   // render width/height, seconds, quality
  viewport: vec4f, // CSS pixels, background stars, studio
  sun: vec4f,      // camera-relative position, intensity
  sunlight: vec4f,  // sun colour, active nebula volume count
  galaxy: vec4f,   // origin, scale
  dust: vec4f,     // opacity, core, nebula index, seed
  cloud: vec4f,    // color, local blend
  horizon: vec4f,  // observer X, Z, system mix, map exposure
  shadowX: vec4f,
  shadowY: vec4f,
  shadowZ: vec4f,
  shadowOrigin: vec4f,
  effects: vec4f,  // bloom, lamps, reduced motion
  lamps: array<Lamp, 8>,
  orbit: vec4f, // stellar radius, world count, possible conjunction, visible models
  worlds: array<Lamp, 16>,
};
@group(0) @binding(0) var<uniform> g: Uniforms;
@group(0) @binding(1) var noiseMap: texture_3d<f32>;
@group(0) @binding(2) var repeatLinear: sampler;
const pi = 3.14159265359;
const tau = 6.28318530718;
fn sq(x: f32) -> f32 { return x * x; }
fn sat(x: f32) -> f32 { return clamp(x, 0., 1.); }
fn hash2(a: vec2f) -> f32 {
  var p = fract(a.xyx * vec3f(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
fn rotate(p: vec2f, angle: f32) -> vec2f {
  let s = sin(angle);
  let c = cos(angle);
  return vec2f(c*p.x-s*p.y, s*p.x+c*p.y);
}
fn project(p: vec3f) -> vec4f {
  return vec4f(dot(g.right.xyz,p)/g.right.w, dot(g.up.xyz,p)/g.up.w, g.forward.w, dot(g.forward.xyz,p));
}
fn direction(ndc: vec2f) -> vec3f {
  return normalize(g.forward.xyz+g.right.xyz*ndc.x*g.right.w+g.up.xyz*ndc.y*g.up.w);
}
fn screenRay(pixel: vec2f) -> vec3f {
  return direction((pixel/g.screen.xy * 2. - 1.) * vec2f(1,-1));
}
fn quad(i: u32) -> vec2f {
  return array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[i];
}
fn noise3(p: vec3f) -> vec4f {
  return textureSampleLevel(noiseMap, repeatLinear, (p+.5)/64., 0.);
}
fn n(p: vec3f) -> f32 { return noise3(p).x; }
fn field(p: vec3f) -> f32 { return n(p)*2.-1.; }
const twist = mat3x3f(vec3f(.00, .80, .60), vec3f(-.80, .36, -.48), vec3f(-.60, -.48, .64));
fn fbm(p: vec3f) -> f32 {
  let p1 = twist * p * 2.03 + 9.73;
  let p2 = twist * p1 * 2.04 + 8.53;
  let p3 = twist * p2 * 2.01 + 3.19;
  return dot(vec4f(field(p),field(p1),field(p2),field(p3)),vec4f(.57,.29,.145,.0725));
}
fn detailNoise(p: vec3f) -> f32 {
  return fbm(p) + .075 * fbm(twist*p*16.71);
}
fn ridge(p: vec3f) -> f32 {
  return 1. - abs(field(p));
}
fn turbulence(p: vec3f) -> f32 {
  let p1 = twist * p * 2.17 + 7.;
  let p2 = twist * p1 * 2.13;
  let p3 = twist * p2 * 2.09;
  return dot(vec4f(ridge(p),ridge(p1),ridge(p2),ridge(p3)),vec4f(.52,.263,.14,.077));
}
