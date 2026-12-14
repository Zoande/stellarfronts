// Static emission and extinction live in galaxy coordinates. Wind the field
// around the same four arms as the strategic map. A second, more open spiral
// pulls out spurs between the arms without rearranging a single system.
const diskExtent = 1.18;
const diskRadii = vec2f(750,500);
struct Plane {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn diskVertex(@builtin(vertex_index) i: u32) -> Plane {
  let uv = vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Plane(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0.,1.),uv);
}

@fragment fn paintDisk(input: Plane) -> @location(0) vec4f {
  let p = (input.uv*2.-1.)*diskExtent;
  let r = length(p);
  if (r>1.17) { return vec4f(0); }
  let field0 = fbm(vec3f(p*3.86,1.4));
  let base = rotate(p,-2.16*r+.054*field0);
  let warp = noise3(vec3f(base*11.,4.7)).rgb-.5;
  let loose = fbm(vec3f(base*6.86,.8)+warp*.51);
  let k = vec3f(rotate(p,-4.59*r),.8);
  let ridge0 = fbm(k*12.7+.51*loose+warp*.37);
  let node = fbm(k*36. + ridge0*.67 + warp*.76);
  let fluff = fbm(vec3f(p*48.,7.14)+warp*.87);
  let flame = detailNoise(vec3f(base*91.,1.)+1.16*node+.61*ridge0+1.76*fluff);
  let current = .62*field0+.53*loose+.19*ridge0+.13*node+.074*flame+.25*fluff;
  let angle = atan2(p.y,p.x);
  let phase = (angle-(r-.25)/.67*2.5*pi + current)*4.;
  let arm = .5+.5*cos(phase);
  let spur = .5+.5*cos(2.*angle-12.*r+current*4.65+.6*flame);
  let bridges = sq(spur)*sat(.55+loose+warp.x*.81);
  let broken = sat(.376+ridge0*.67+node*.36+.37*loose+.45*flame+.46*fluff);
  let outer = 1.-smoothstep(.82,1.121,r+current*.143);
  let mass = (.026+.395*sq(arm)+.25*bridges)*outer*(.036+.75*sq(broken));
  let thread = exp(-abs(.21*ridge0+.26*flame+node)*18.);
  let stream = .5+.5*cos(phase-1.11+.57*node+.56*flame);
  let soot = .41*loose+.49*ridge0+.34*node+.54*flame+.32*fluff;
  let obscured = smoothstep(.042,.465,soot+.26*sq(stream));
  let dust = sat(.96*obscured+.183*thread)*outer*smoothstep(.008,.061,r);

  let cyan = vec3f(.125,.541,1.);
  let azure = mix(cyan,vec3f(.35,.293,.943),sat(.51+field0*2.13+warp.y*.57));
  let copper = vec3f(.967,.345,.162);
  let hue = mix(copper,azure,smoothstep(.12,.52,r+loose*.206));
  let clouds = hue*mass*(.731+thread*.75+.55*flame);
  let stars = vec3f(.41,.62,.97)*sq(sat(.48+warp.z+.47*ridge0+1.31*flame))*mass;
  let knots = smoothstep(.37,.69,node+.67*warp.y+.61*flame);
  let hot = mix(vec3f(1.,.092,.138),vec3f(.559,.863,1.),smoothstep(-.17,.23,loose+.52*warp.x));
  let hii = hot*sq(knots)*(.042+.28*arm+.28*bridges)*outer;
  let inner = copper*sq(stream)*outer*(.031+.15*sq(broken))*(1.-smoothstep(.24,.863,r));
  let bar = abs(dot(p,vec2f(-.311,.951))) + abs(dot(p,vec2f(.951,.311)))*.21;
  let band = copper*exp(-bar*22.)*sq(sat(.62+node+.51*ridge0))*.46;
  let emission = (clouds+stars+hii+inner+band)*smoothstep(.018,.185,r);
  // A square-root encoding keeps faint structures on an 8-bit texture.
  return vec4f(sqrt(max(emission,vec3f(0))),dust);
}

@group(1) @binding(0) var diskLight: texture_2d<f32>;
@group(1) @binding(1) var diskSampler: sampler;
@fragment fn diskMip(input: Plane) -> @location(0) vec4f {
  return textureSampleLevel(diskLight,diskSampler,input.uv,0.);
}

fn layer(p: vec2f, lod: f32) -> vec4f {
  let uv = clamp((p/diskExtent+1.)*.5,vec2f(0),vec2f(1));
  let value = textureSampleLevel(diskLight,diskSampler,uv,lod);
  return vec4f(sq(value.r),sq(value.g),sq(value.b),value.a);
}

// The same disk, seen edge-on from one of its stars. The vertical slope
// has quadratic spacing for extra resolution near the plane. Choose larger
// steps and coarser spiral mips for progressively more distant arm crossings.
@fragment fn paintHorizon(input: Plane) -> @location(0) vec4f {
  let bearing = (input.uv.x-.5)*tau;
  let ray = vec2f(cos(bearing),sin(bearing)*1.5);
  let start = g.horizon.xy/diskRadii;
  let latitude = input.uv.y*2.-1.;
  let slope = latitude*abs(latitude)*.85;
  var emission = vec3f(0.);
  var trans = 1.;
  var travel = .004;
  for (var i=0; i<48; i++){
    let step = .0047+f32(i)*.00173;
    let d = travel+step*.5;
    let p = start+d*ray;
    let r = length(p);
    if (r>1.17 || trans<.015) { break; }
    let h = d*slope;
    let z = h-.0051*sin(12.81*p.x+7.61*p.y)*sin(21.3*p.y-1.6*p.x);
    let starDensity = exp(-abs(z)*24.);
    let dustDensity = exp(-sq(z*53.));
    let disk = layer(p,min(4.,.12+5.73*d));
    let taper = 1.-smoothstep(.72,1.128,r);
    let light = disk.rgb+mix(vec3f(.061,.026,.008),vec3f(.009,.014,.031),smoothstep(.08,.51,r))*taper;
    emission += light*trans*step*starDensity*2.35;
    trans *= exp(-step*(.29*taper+disk.a*8.46)*dustDensity);
    travel += step;
  }
  return vec4f(sqrt(emission),1.-trans);
}

// Foreground and background clusters drift apart as the view approaches
// the rim. Keep glints below the size of selectable star markers.
fn cluster(p: vec2f, footprint: f32) -> f32 {
  let cell = floor(p);
  let energy = hash2(cell);
  let jitter = vec2f(hash2(cell+17.),hash2(cell-35.));
  let delta = fract(p)-.14-.72*jitter;
  let variance = .009+sq(footprint)*.21;
  let spot = .014/variance*exp(-dot(delta,delta)/variance);
  let weight = smoothstep(.54,.998,energy);
  return sq(weight)*spot;
}

fn bulge(dir: vec3f, distance: f32) -> vec3f {
  // Closest point on the ray through an oblate stellar population. A
  // separate, rounder nucleus remains visible above the disk at low angles.
  let axis = vec3f(1.,2.15,1.276);
  let ray = normalize(dir*axis);
  let center = g.galaxy.xyz*axis / (750.*g.galaxy.w);
  let path = dot(ray,center);
  let radius = length(center - ray*max(0.,path));
  let nearest = max(0.,dot(dir,g.galaxy.xyz));
  let nucleus = length(g.galaxy.xyz-nearest*dir)/(750.*g.galaxy.w);
  let gold = mix(vec3f(1.,.339,.116),vec3f(1.,.811,.526),exp(-nucleus*9.));
  let distanceFade = smoothstep(0.,.21,distance);
  return gold*(.314*exp(-radius*7.7)+1.62*exp(-radius*19.7)+5.9*exp(-nucleus*86.))*distanceFade;
}

fn spiral(dir: vec3f) -> vec3f {
  let center = g.galaxy.xyz;
  let scale = g.galaxy.w;
  let gain = g.dust.x*g.horizon.w;
  var core = vec3f(0);
  if (g.dust.y>.5) { core = bulge(dir,length(center)/(750.*scale)); }
  if (abs(dir.y)<.0001) { return core*gain; }
  let depth = center.y/dir.y;
  let p = (dir*depth-center).xz/(diskRadii*scale);
  let r = length(p);
  if (depth<=0. || r>1.36) { return core*gain; }
  let slope = dir.xz/(dir.y*diskRadii);
  // The maximum height approaches zero with the camera altitude so that
  // none of the foreground layers pass through the eye during descent.
  let offset = slope * min(1.,abs(center.y)/(scale*48.));
  let px = 2.*depth*g.up.w/(500.*g.screen.y*scale);
  let diameter = px*488./max(.067,abs(dir.y));
  let lod = clamp(log2(diameter)-.43,0.,4.);
  let disk = layer(p,lod);
  let front = layer(p+offset*7.,lod);
  let far = layer(p-offset*13.,lod+.59);
  let high = layer(p+offset*21.,lod+1.19);
  let shimmer = cluster((p+offset*5.)*vec2f(347.,233.),px*232.);
  let giants = cluster((p-offset*19.)*vec2f(167.,121.),px*109.);
  let density = min(1.62,sqrt(1./max(.15,abs(dir.y))));
  let deep = (disk.rgb*.713 + far.rgb*.374 + high.rgb*.216)*density;
  let haze = mix(vec3f(1.,.579,.215),vec3f(.627,.728,1.),smoothstep(.23,.7,r));
  let glint = smoothstep(97.,316.,depth/scale)*(1.-smoothstep(.78,1.087,r));
  let clusters = (disk.rgb+.019*haze)*(shimmer*5.16+giants*6.6)*glint;
  let dust = sat(.6*front.a+.433*disk.a+.141*high.a);
  let light = (deep+clusters)*(1.-dust*.817) + front.rgb*.186;
  let veil = mix(.83,.982,smoothstep(.024,.131,r));
  return (core*(1.-dust*veil)+light)*gain;
}
