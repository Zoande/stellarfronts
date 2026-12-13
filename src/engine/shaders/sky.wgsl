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

// A stratified spiral disk behind the strategic plane. Pitch, arm count and
// ellipticity follow GalaxyMap. The dark channels are foreground dust lanes.
fn spiral(dir: vec3f) -> vec3f {
  let center = g.galaxy.xyz;
  if (g.dust.x < .0001 || abs(dir.y) < .001) { return vec3f(0); }
  let depth = (center.y-4.*g.galaxy.w)/dir.y;
  if (depth < 0.) { return vec3f(0); }
  let p = (dir*depth-center).xz/(vec2f(750,500)*g.galaxy.w);
  let r = length(p);
  if (r > 1.32) { return vec3f(0); }
  // Lay a sheared noise field along the arms. Narrow warm dust lanes run
  // beside the colder, wider knots of new stars, including inside the bulge.
  let t = atan2(p.y,p.x);
  let loose = fbm(vec3f(p*4.,1.4));
  let a = t-2.85*r + .026*loose;
  let knot = vec3f(r*cos(a),r*sin(a),.8);
  let broad = fbm(knot*9.5+loose*.39);
  let striae = detailNoise(knot*34.+broad);
  let curl = broad*.22+loose*.39+striae*.097;
  let phi = t - (r-.25)/.67*2.5*pi + curl;
  let arc = .5+.5*cos(phi*4.);
  let taper = smoothstep(.081,.32,r)*(1.-smoothstep(.819,1.103,r));
  let lane = .5+.5*cos(phi*4.-1.03+striae*.51);
  let crack = sat(.38 + broad*.67 + striae*.52 + .31*loose);
  let cold = mix(vec3f(.061,.34,.52),vec3f(.26,.26,.65),sat(.51+loose*1.6));
  let gas = mix(cold,vec3f(.98,.31,.16),smoothstep(.42,.81,striae+loose*.49));
  let masses = (.088*arc+.39*sq(arc)) * sq(crack)*taper;
  let filament = exp(-abs(striae+.41*broad)*9.);
  let dark = sq(lane)*smoothstep(.11,.58,.41+broad*.69-striae*.46);
  var color = gas*masses*(.49+.58*filament+.21*striae);
  color += vec3f(.119,.249,.46) * (arc*.033 + .025)*taper*sat(.45+broad);
  color += vec3f(.39,.177,.081) * sq(lane)*taper*.12*sq(crack);
  if (g.dust.y > .5) {
    let k = r*(1.+.26*broad+.095*striae+.19*loose);
    let halo = exp(-k*8.21);
    let bar = abs(dot(p,vec2f(-.311,.951))) + abs(dot(p,vec2f(.951,.311)))*.16;
    let central = .39*halo+1.17*exp(-k*18.)+6.9*exp(-k*74.);
    let shadow = smoothstep(.24,.51,.19+broad*.47+striae*.34);
    let ochre = mix(vec3f(1.,.254,.063),vec3f(1.,.671,.34),sat(halo*1.52));
    let shine = .137*exp(-bar*16.)*exp(-r*3.3) + central;
    color += ochre*shine*(1.-shadow*.96);
    color += vec3f(.28,.11,.134)*exp(-k*5.)*sat(.39+striae+.55*loose);
  }
  color *= 1.-dark*.87*smoothstep(.018,.117,r);
  // Unresolved star clusters. Sub-pixel scintillation is confined to the
  // galactic plane, stable when the camera is stationary and fades up close.
  let zoom = sat(depth/(g.galaxy.w*450.));
  let grain = hash2(floor(p*593.));
  let nuggets = hash2(floor(p*320.));
  let d1 = fract(p*593.)-.5;
  let d2 = fract(p*320.)-.5;
  let spark = exp(-dot(d2,d2)*mix(62.,17.,zoom));
  let scatter = smoothstep(.81,1.,grain)*.63*exp(-dot(d1,d1)*16.)
    + smoothstep(.893,1.,nuggets)*3.29*spark;
  color *= .918+(.475+zoom*.82)*scatter*smoothstep(.044,.17,r);
  color += gas*masses*scatter*.29;
  return color * g.dust.x;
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
