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
  let q = vec3f(p*6.,1.);
  let swirl = fbm(q);
  let m = detailNoise(q*3.4 + swirl);
  let phi = atan2(p.y,p.x) - (r-.25)/.67*2.5*pi + .19*swirl + .09*m;
  let arm = .5+.5*cos(phi*4.);
  let w = sq(arm)*exp(-sq((r-.61)*2.65));
  let cloud = mix(vec3f(.079,.154,.39),vec3f(.28,.155,.29),sat(.23+swirl*1.9));
  let band = (.088*arm+.22*w)*sat(.49+swirl*.79+m*1.38);
  var color = cloud * band * (1.-smoothstep(.87,1.19,r));
  let dust = smoothstep(.33,.56,m*.55+swirl*.28+.26);
  color *= 1.-dust*.7;
  if (g.dust.y > .5) {
    let k = r*(1.+.25*swirl+.13*m);
    let halo = exp(-k*8.);
    let central = .24*halo+.78*exp(-k*21.)+4.*exp(-k*79.);
    color += vec3f(1.,.605,.35)*central*(1.-dust*.84);
    color += vec3f(.11,.18,.34)*exp(-k*4.)*(.44+swirl);
  }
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
  return vec4f(deepSpace(dir)+spiral(dir),1.);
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
    let x = eye + dir*(start+(f32(i)+.29+.42*jitter)*dt);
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
