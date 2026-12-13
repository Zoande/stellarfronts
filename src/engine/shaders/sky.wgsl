@group(0) @binding(3) var frontier: texture_2d<f32>;

fn territory(dir: vec3f) -> vec3f {
  if (g.effects.w<.5 || abs(dir.y)<.001) { return vec3f(0); }
  let d=g.galaxy.y/dir.y;
  let uv=(dir*d-g.galaxy.xyz).xz/(vec2f(textureDimensions(frontier))*g.galaxy.w)+.5;
  if (d<0. || any(uv<=vec2f(0)) || any(uv>=vec2f(1))) { return vec3f(0); }
  let t=textureSampleLevel(frontier,repeatLinear,uv,0.);
  let dist=(t.a-.5)*18.;
  let width=clamp(d*2.*g.up.w/(g.galaxy.w*g.viewport.y),.1,2.1);
  let edge=1.-smoothstep(.31*width,.94*width+.19,abs(dist));
  let glow=.119*exp(-abs(dist)/(width*1.42+.45));
  let fill=.048*smoothstep(-width,width,dist);
  return t.rgb*t.rgb*(.62*edge+glow+fill)*g.dust.x;
}

struct Cloud {
  center: vec4f,
  color: vec4f,
  accent: vec4f,
  info: vec4f,
}
@group(1) @binding(0) var<storage, read> clouds: array<Cloud>;

@vertex fn skyVertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.,0.,1.);
}
@fragment fn skyFragment(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let dir = screenRay(p.xy);
  return vec4f(deepSpace(dir),1.);
}
@fragment fn galaxyFragment(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let dir = screenRay(p.xy);
  return vec4f(deepSpace(dir)+spiral(dir)+territory(dir),1.);
}

struct CloudOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) index: u32,
  @location(1) uv: vec2f,
}
@vertex fn cloudVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> CloudOut {
  let c = clouds[index].center;
  let p = project(c.xyz);
  var uv = quad(i);
  if (p.w > 1.2*c.w) {
    let halfSize = c.w*(1./vec2f(g.right.w,g.up.w) + abs(p.xy/p.w)) / (p.w-c.w);
    uv = clamp(p.xy/p.w + uv*halfSize,vec2f(-1),vec2f(1));
  }
  return CloudOut(vec4f(uv, 0., 1.), index, uv);
}

// Evaluate fine wisps along the chord. Sampling the spherical boundary
// instead would expose a visible outline as the camera passes through.
fn dustLanes(middle: vec3f, offset: vec3f) -> vec2f {
  let turbulence = noise3(middle*5.+offset).xyz-.5;
  let billow = middle*6.37+offset+turbulence*.81;
  let curtain = fbm(billow);
  let fold = detailNoise(billow*2.61+curtain*1.262);
  let vein = exp(-abs(fold+curtain*.223)*21.);
  let shadow = smoothstep(.084,.576,curtain+fold*.333);
  let extinction = (.73+.56*vein+.78*fold)*(1.-shadow*.906);
  let scatter = smoothstep(.072,.38,curtain+.51*fold);
  return vec2f(max(0.,extinction),scatter*.0148);
}

// Trace a bounded volume in region coordinates at every zoom level. A star
// inside the cloud therefore sees the same ridges and gaps as on approach.
fn traceCloud(input: CloudOut, includeDust: bool) -> vec4f {
  let cloud = clouds[input.index];
  let shape = vec3f(1.,1.72,1.);
  let eye = -cloud.center.xyz/cloud.center.w * shape;
  // Interpolate clip coordinates so this ray remains independent of the
  // volume buffer's size, including for odd render dimensions.
  let dir = normalize(direction(input.uv)*shape);
  let b = dot(-eye,dir);
  let disc = 1. - dot(cross(eye,dir),cross(eye,dir));
  if (disc < 0.) { discard; }
  let start = max(b-sqrt(disc),0.);
  let stop = b+sqrt(disc);
  if (stop <= start) { discard; }

  let steps = 5+3*i32(g.screen.w);
  let dt = (stop-start)/f32(steps);
  let key = cloud.accent.w;
  let seed = cloud.info.x;
  let jitter = hash2(input.pos.xy);
  let energized = key == 3. || key == 6.;
  let lamp = normalize(vec3f(-.54,.59,.22));
  var result = vec3f(0);
  var transmission = 1.;
  let drift = g.screen.z*.006;
  let offset = vec3f(seed,3.,drift);
  let pulse = pow(sat(sin(g.screen.z*1.63+seed)*.5+.5),9.);
  let shear = normalize(vec3f(.64*sin(seed),1.,.51*cos(seed*1.32)));
  for (var i = 0; i < steps; i++) {
    let x = eye + dir*(start+(f32(i)+.427+.146*jitter)*dt);
    // Large eddies pull apart the envelope. Fade all the way to zero
    // inside the intersection bound, including along grazing rays.
    let breeze = noise3(x*2.176+offset).xyz-.5;
    let envelope = 1.-smoothstep(.42,.979,dot(x,x));
    let distorted = x+breeze*.639;
    let band = dot(shear,distorted);
    let distance = dot(distorted,distorted)+.76*band*band;
    let mass = envelope*sat(1.21-distance*1.45+.84*breeze.y);
    if (mass<=.00001) { continue; }
    let p = (x+shear*.421*band)*2.87 + offset;
    let warp = noise3(p*1.55).xyz-.5;
    let q = p+warp*.49+breeze*.69;
    let val = fbm(q);
    let strand = abs(val-.163+.253*breeze.x+.13*warp.y);
    let thread = exp(-strand*28.);
    let density = sat(.106*mass+.25+val*1.57+.435*breeze.z);
    let mist = mass*(density+.122*thread);
    let facing = sat(.48+1.22*(val-field(q+lamp*.26)*.65));
    let bright = smoothstep(-.21,.294,breeze.z+.374*val+.51*warp.z);
    var hue = mix(cloud.color.rgb,cloud.accent.rgb,bright);
    hue = hue*hue;
    let dust = smoothstep(.193,.47,val+warp.x*.22);
    var radiance = (.074+.499*facing+.203*thread)*hue*(1.-.938*dust);
    if (key == 2.) { radiance *= .466; }
    if (key == 5.) {
      let knot = sat(val*3.93+breeze.y*.61-.61);
      radiance += mix(vec3f(1.,.411,.18),vec3f(.311,.566,1.),bright)*sq(knot)*1.367;
    }
    if (energized) {
      let discharge = abs(val+.05*field(q*8.)+.16*warp.z);
      radiance += cloud.accent.xyz*exp(-discharge*95.)*(.46+3.1*pulse);
    }
    let alpha = 1.-exp(-mist*dt*3.47);
    result += transmission*alpha*radiance;
    transmission *= 1.-alpha;
  }
  if (transmission>.99998) { discard; }
  if (includeDust) {
    let details = dustLanes(eye+dir*mix(start,stop,.577),offset);
    result = result*details.x+(1.-transmission)*cloud.accent.rgb*details.y;
  }
  return vec4f(max(vec3f(0),result),1.-transmission)*cloud.color.w;
}
@fragment fn cloudFragment(input: CloudOut) -> @location(0) vec4f {
  return traceCloud(input,true);
}
@fragment fn volumeFragment(input: CloudOut) -> @location(0) vec4f {
  return traceCloud(input,g.screen.w<2.);
}

@group(2) @binding(0) var mist: texture_2d<f32>;
@group(2) @binding(1) var clampMist: sampler;

// Reconstruct premultiplied scatter. On High, resolve the fine filaments
// at native resolution. Only the slower volumetric integral is downsampled.
// Weight overlapping regions by chord length so there is no abrupt seam.
@fragment fn integrateVolume(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let gas = textureSampleLevel(mist,clampMist,pixel.xy/g.screen.xy,0.);
  if (g.screen.w<2. || gas.a<.0001) { return gas; }
  let shape = vec3f(1.,1.72,1.);
  let dir = normalize(screenRay(pixel.xy)*shape);
  var sum = vec3f(0.);
  var weight = 0.;
  for (var i=0u; i<u32(g.sunlight.w); i++) {
    let cloud = clouds[i];
    let eye = -cloud.center.xyz/cloud.center.w * shape;
    let b = dot(-eye,dir);
    let side = cross(eye,dir);
    let h = sqrt(max(0.,1.-dot(side,side)));
    let start = max(0.,b-h);
    let stop = b+h;
    if (stop<=start || cloud.color.w<=0.) { continue; }
    let middle = eye+dir*mix(start,stop,.577);
    let details = dustLanes(middle,vec3f(cloud.info.x,3.,g.screen.z*.006));
    let opacity = sq(stop-start)*cloud.color.w;
    sum += opacity*(gas.rgb*details.x+gas.a*cloud.accent.rgb*details.y);
    weight += opacity;
  }
  if (weight<.00001) { return gas; }
  return vec4f(sum/weight,gas.a);
}
