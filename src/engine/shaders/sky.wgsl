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
}
@vertex fn cloudVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> CloudOut {
  let c = clouds[index].center;
  let p = project(c.xyz);
  var uv = quad(i);
  if (p.w > 1.2*c.w) {
    let halfSize = c.w*(1./vec2f(g.right.w,g.up.w) + abs(p.xy/p.w)) / (p.w-c.w);
    uv = clamp(p.xy/p.w + uv*halfSize,vec2f(-1),vec2f(1));
  }
  return CloudOut(vec4f(uv, 0., 1.), index);
}

// Trace a bounded volume in region coordinates at every zoom level. A star
// inside the cloud therefore sees the same ridges and gaps as on approach.
@fragment fn cloudFragment(input: CloudOut) -> @location(0) vec4f {
  let cloud = clouds[input.index];
  let shape = vec3f(1.,1.72,1.);
  let eye = -cloud.center.xyz/cloud.center.w * shape;
  let dir = normalize(screenRay(input.pos.xy)*shape);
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
  for (var i = 0; i < steps; i++) {
    let x = eye + dir*(start+(f32(i)+.41+.18*jitter)*dt);
    let falloff = sat(1.0-dot(x,x));
    let p = x*2.87 + vec3f(seed,3.,drift);
    let warp = noise3(p*1.55).xyz-.5;
    let q = p+warp*.56;
    let val = fbm(q);
    let density = sat((falloff-.31)*.72 + val*1.47 + .18);
    let mist = density*falloff;
    let facing = sat(.46+1.64*(val-field(q+lamp*.26)*.65));
    let bright = sat(.5+val+warp.z);
    var hue = mix(cloud.color.rgb,cloud.accent.rgb,bright);
    hue = hue*hue;
    let dust = smoothstep(.25,.55,val+warp.x*.22);
    var radiance = (.09+.5*facing)*hue*(1.-.94*dust);
    if (key == 2.) { radiance *= .42; }
    if (key == 5.) {
      radiance += vec3f(1.,.61,.3)*sq(sat(val*3.57))*1.17;
    }
    if (energized) {
      let discharge = abs(val+.05*field(q*8.)+.16*warp.z);
      let pulse = pow(sat(sin(g.screen.z*1.63+seed)*.5+.5),9.);
      radiance += cloud.accent.xyz*exp(-discharge*95.)*(.37+3.1*pulse);
    }
    let alpha = 1.-exp(-mist*dt*2.34);
    result += transmission*alpha*radiance;
    transmission *= 1.-alpha;
  }
  // Wisps on the far wall provide finer structure than the integration grid.
  let surface = (eye+dir*stop)*7.+seed;
  let fold = detailNoise(surface*2.4+fbm(surface*.69));
  let veil = exp(-abs(fold)*9.);
  result *= .59 + .64*veil + .54*fold;
  return vec4f(result,1.-transmission)*cloud.color.w;
}
