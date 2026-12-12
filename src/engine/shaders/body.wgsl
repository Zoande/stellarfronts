struct Body {
  center: vec4f, // camera-relative center and radius
  data: vec4f,   // type, seed, settlement intensity, opacity
  tint: vec4f,   // stellar or atmospheric tint and outer ring radius
  axis: vec4f,   // rotation axis, sidereal spin
  bounds: vec4f, // clip-space rectangle
}
@group(1) @binding(0) var<storage, read> bodies: array<Body>;
struct BodyOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) index: u32,
}
struct SpherePixel {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}
@vertex fn bodyVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> BodyOut {
  let rect = bodies[index].bounds;
  return BodyOut(vec4f(rect.xy+quad(i)*rect.zw,0.,1.),index);
}
fn rotateWorld(v: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let z = normalize(cross(vec3f(1,0,0),axis));
  let x = cross(axis,z);
  let u = rotate(vec2f(dot(v,x),dot(v,z)),angle);
  return vec3f(u.x,dot(v,axis),u.y);
}
fn sphereDepth(distance: f32, ray: vec3f) -> f32 {
  return sat(g.forward.w / max(.000001,distance * dot(ray,g.forward.xyz)));
}
fn fadeBody(c: vec4f, distance: f32, ray: vec3f, b: Body) -> SpherePixel {
  return SpherePixel(c*b.data.w, sphereDepth(distance*b.center.w,ray));
}
fn frequencyScale(b: Body) -> f32 {
  return b.center.w * g.screen.y / max(.00001,2. * g.up.w * length(b.center.xyz));
}
