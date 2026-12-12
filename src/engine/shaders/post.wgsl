// Four downsample/upsample passes produce a wide scattering kernel with a
// bright core. Only the first pass extracts scene-linear highlights.
@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var linearClamp: sampler;
@group(1) @binding(2) var bloom: texture_2d<f32>;
@group(1) @binding(3) var depthTex: texture_depth_2d;
struct Full {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn postVertex(@builtin(vertex_index) i: u32) -> Full {
  let uv = vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Full(vec4f(uv*2.-1.,0.,1.),vec2f(uv.x,1.-uv.y));
}
fn sampleAt(uv: vec2f) -> vec3f {
  return textureSampleLevel(source,linearClamp,uv,0.).rgb;
}
fn tent(uv: vec2f, size: f32) -> vec3f {
  let dx = vec2f(size,0.)/vec2f(textureDimensions(source));
  let dy = vec2f(0.,size)/vec2f(textureDimensions(source));
  var c = sampleAt(uv)*4.;
  c += (sampleAt(uv+dx)+sampleAt(uv-dx)+sampleAt(uv+dy)+sampleAt(uv-dy))*2.;
  c += sampleAt(uv+dx+dy)+sampleAt(uv+dx-dy)+sampleAt(uv-dx+dy)+sampleAt(uv-dx-dy);
  return c/16.;
}
@fragment fn bright(input: Full) -> @location(0) vec4f {
  let c = tent(input.uv,1.);
  let power = max(max(c.x,c.y),c.z);
  return vec4f(min(vec3f(5.),c)*smoothstep(.34,1.38,power),1.);
}
@fragment fn down(input: Full) -> @location(0) vec4f {
  return vec4f(tent(input.uv,1.27),1.);
}
@fragment fn up(input: Full) -> @location(0) vec4f {
  return vec4f(tent(input.uv,1.22)*.76,0.);
}
fn filmic(color: vec3f) -> vec3f {
  let x = max(color,vec3f(.0));
  let numerator = x*(2.51*x+.03);
  let denominator = x*(2.43*x+.59)+.14;
  return pow(saturate(numerator/denominator),vec3f(1./2.2));
}
fn eyeDepth(pixel: vec2i) -> f32 {
  let d = textureLoad(depthTex,clamp(pixel,vec2i(0),vec2i(g.screen.xy)-1),0);
  return g.forward.w/max(d,1e-10);
}
// Depth-aware short range occlusion. Reject silhouette discontinuities.
fn contact(pixel: vec2i) -> f32 {
  let z = eyeDepth(pixel);
  if (z>1000.) { return 1.; }
  let scale = g.screen.y/(2.*g.up.w*z);
  var sum = 0.;
  var v = vec2f(1.,.34);
  for (var k=0; k<8; k++) {
    let r = 1.7 + f32(k)*.89;
    let difference = (z-eyeDepth(pixel+vec2i(v*r)))*scale;
    sum += smoothstep(.49*r,2.1*r,difference)*(1.-smoothstep(2.*r,7.*r,difference));
    v = vec2f(-.737*v.x-.6755*v.y,.6755*v.x-.737*v.y);
  }
  return 1.-sum*.071;
}
// Directional antialiasing on high-contrast edges. Measure perceptual
// contrast, filter radiance along the edge, and guard against thin highlights.
fn luminance(c:vec3f) -> f32 {
  let l = dot(c,vec3f(.22,.685,.095));
  return sqrt(l/(.23+l));
}
fn antialias(uv:vec2f,center:vec3f) -> vec3f {
  let px = 1./vec2f(textureDimensions(source));
  let a = luminance(sampleAt(uv+px*vec2f(-1,-1)));
  let b = luminance(sampleAt(uv+px*vec2f(1,-1)));
  let c = luminance(sampleAt(uv+px*vec2f(-1,1)));
  let d = luminance(sampleAt(uv+px));
  let m = luminance(center);
  let lo = min(m,min(min(a,b),min(c,d)));
  let hi = max(m,max(max(a,b),max(c,d)));
  if (hi-lo < max(.056,hi*.154)) { return center; }
  let dir = vec2f((c+d)-(a+b),(a+c)-(b+d));
  let span = clamp(dir/(.03125*(a+b+c+d)+.008+min(abs(dir.x),abs(dir.y))),vec2f(-6),vec2f(6))*px;
  let inner = .5*(sampleAt(uv-span/6.)+sampleAt(uv+span/6.));
  let outer = .5*inner+.25*(sampleAt(uv-.5*span)+sampleAt(uv+.5*span));
  let v = luminance(outer);
  let filtered = select(outer,inner,v<lo||v>hi);
  return mix(center,filtered,.83);
}
@fragment fn compose(input: Full) -> @location(0) vec4f {
  let uv = input.uv;
  var c = sampleAt(uv);
  if (g.screen.w>=1. && g.shadowOrigin.w>0.) { c = antialias(uv,c); }
  if (g.screen.w>=2. && g.shadowOrigin.w>0.) { c *= contact(vec2i(uv*g.screen.xy)); }
  if (g.effects.x>.5) {
    c += textureSampleLevel(bloom,linearClamp,uv,0.).rgb*.124;
  }
  c *= 1.-.27*dot(uv-.5,uv-.5);
  let grain = (hash2(input.pos.xy*.71)-.5)/255.;
  return vec4f(filmic(c)+grain,1.);
}
