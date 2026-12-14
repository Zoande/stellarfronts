// Fixed celestial directions, sampled on the dominant face. The seams are
// confined to the tiny star layer. The dust itself is a continuous 3D field.
fn motes(dir: vec3f, count: f32, threshold: f32, radius: f32) -> vec3f {
  let a = abs(dir);
  var uv = dir.xy / max(.001, a.z);
  if (a.x > max(a.y,a.z)) { uv = dir.yz/a.x + 3.5; }
  else if (a.y > a.z) { uv = dir.zx/a.y + 7.5; }
  let p = uv * count;
  let id = floor(p);
  let seed = hash2(id);
  if (seed < threshold) { return vec3f(0); }
  let r = vec2f(hash2(id+7.13),hash2(id+1.314));
  let local = fract(p) - (.15+.7*r);
  let d2 = dot(local, local)/sq(radius * count);
  let lum = pow((seed-threshold)/(1.-threshold),5.);
  let light = exp(-d2 * 1.8) * (.28+1.9*lum) + exp(-d2*.09)*.04*lum;
  return mix(vec3f(.49,.74,1), vec3f(1,.82,.59), sin(seed*339.)*.5+.5) * light;
}
@group(0) @binding(4) var bandLight: texture_2d<f32>;

// Project the spiral panorama through foreground dust. The bulge uses the
// true direction to the galactic origin and can be hidden independently.
// This function is shared with the black hole's deflected sight lines.
fn stellarBand(dir: vec3f, broad: f32, fractures: f32, warp: vec3f) -> vec3f {
  let center = -vec3f(g.horizon.x,0.,g.horizon.y)/750.;
  let along = max(dot(center,dir),0.);
  let delta = center-dir*along;
  let rho = length(delta*vec3f(1.,2.15,1.276));
  let r = length(delta);
  let warm = mix(vec3f(1.,.303,.082),vec3f(1.,.794,.49),exp(-r*7.9));
  let core = warm*(.139*exp(-rho*7.7)+.75*exp(-rho*19.7)+1.55*exp(-r*86.))
    *smoothstep(0.,.21,length(center))*g.dust.y;
  let alt = dir.y+(broad*.063+warp.x*.036+fractures*.027);
  if(abs(alt)>.631) { return core; }
  let latitude = sqrt(abs(alt)/(.85*max(.001,length(dir.xz))));
  let u = .5+atan2(dir.z,dir.x)/tau;
  let raw = textureSampleLevel(bandLight,repeatLinear,vec2f(u,clamp(.5+.5*sign(alt)*latitude,.005,.995)),0.);
  let ribbon = raw.rgb*raw.rgb;
  let p = vec3f(g.horizon.x*.048,3.8,g.horizon.y*.048)+dir*21.954+warp*.764;
  let scatter = fbm(p+fractures*.514);
  let curls = twist*(6.182*p+1.12*scatter+2.35*fractures);
  let ridge = fbm(curls)+.113*field(curls*11.77);
  let billows = .412*broad+.49*fractures+.53*scatter+.393*ridge;
  let dust = smoothstep(-.018,.42,billows+.24*warp.z);
  let height = abs(alt+.045*scatter+.012*ridge);
  let lane = exp(-height*16.);
  let starLight = sq(sat(.743+billows*.611));
  let haze = mix(vec3f(.133,.581,1.),vec3f(.961,.247,.184),smoothstep(-.19,.13,scatter+warp.z));
  let stars = haze*lane*(.008+.167*starLight);
  let knot = smoothstep(.286,.548,-scatter-.51*fractures+.423*ridge+.23*warp.y);
  let plasma = mix(vec3f(.883,.084,.173),vec3f(.083,.678,1.),smoothstep(-.35,.27,broad+warp.z));
  let clusters = plasma*sq(knot)*lane*.276;
  let halo = (ribbon*(.338+starLight*1.86)+stars+clusters)*(1.-smoothstep(.32,.626,abs(alt)));
  let laneDust = exp(-height*54.)*smoothstep(-.26,.224,billows-.19*warp.y);
  let obscured = sat(.38*raw.a+.78*dust*exp(-height*6.)+.57*laneDust);
  var glints = vec3f(0.);
  if(g.viewport.z>.5) {
    let px = max(.00027,g.up.w/g.screen.y*.97);
    // Keep dense stellar associations below the size of map signals.
    let sm = motes(dir,393.,.858,px);
    let far = motes(dir,108.,.922,px*1.71);
    let energy = sat(.328*lane+dot(core+halo,vec3f(.67)));
    glints = (sm*.413+far*.868)*energy;
  }
  return (core+halo+glints)*(1.-.921*obscured);
}

fn deepSpace(dir: vec3f) -> vec3f {
  var color = vec3f(.0018, .004, .009);
  if (g.viewport.w > .5) {
    return mix(vec3f(.0015,.004,.009),vec3f(.012,.036,.061), max(0.,dot(dir,g.forward.xyz)));
  }
  let rnd = g.dust.w;
  let haze = g.cloud.w;
  let local = g.horizon.z;
  let origin = vec3f(g.horizon.x,0.,g.horizon.y);
  let p = dir*3.4 + vec3f(8.,3.,1.) + rnd * .028 + origin*(.00036*local);
  let warp = noise3(p * 1.37).xyz-.5;
  let broad = fbm(p + warp*.44);
  let arc = dot(dir, normalize(vec3f(-.37,.54,-.58))) + .24 + broad*.14;
  let weight = exp(-abs(arc)*6.);
  let fieldDir = p + .34*warp + .22*broad;
  let fractures = detailNoise(fieldDir*5.);
  let ribbons = abs(arc + fractures*.095);
  let edge = exp(-ribbons*25.);
  let hue = mix(vec3f(.029,.31,.38),vec3f(.54,.18,.066), smoothstep(-.05,.15,fractures+broad*.2));
  let light = 1.25*sq(sat(.48 + 1.65*broad - .54*fractures));
  let vein = mix(vec3f(.026,.066,.14),hue,.29+.57*edge);
  color += (.20*weight + .35*edge + .043)*vein*light;
  color *= 1.-.84*exp(-ribbons*94.)*smoothstep(-.18,.078,fractures);
  color += vec3f(.003,.004,.012)*sat(.49+2.*broad);
  if (local > 0.) {
    color += local*(1.-.41*haze)*stellarBand(dir,broad,fractures,warp);
  }
  if (g.viewport.z > .5) {
    let px = max(.00039, g.up.w/g.screen.y*1.52);
    let far = motes(dir, 220., .944, px*.829);
    let near = motes(dir, 66., .95, px*1.58);
    color += (far*(.176+weight*.43)+near*.57)*(1.-.29*haze)*(1.-.42*g.dust.x);
  }
  return color;
}
