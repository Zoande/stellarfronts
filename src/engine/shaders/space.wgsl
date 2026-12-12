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
fn deepSpace(dir: vec3f) -> vec3f {
  var color = vec3f(.0018, .004, .009);
  if (g.viewport.w > .5) {
    return mix(vec3f(.0015,.004,.009),vec3f(.012,.036,.061), max(0.,dot(dir,g.forward.xyz)));
  }
  let rnd = g.dust.w;
  let haze = g.cloud.w;
  let p = dir*3.4 + vec3f(8.,3.,1.) + rnd * .028;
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
  if (g.viewport.z > .5) {
    let px = max(.00039, g.up.w/g.screen.y*1.52);
    let far = motes(dir, 220., .944, px*.829);
    let near = motes(dir, 66., .95, px*1.58);
    color += (far*(.176+weight*.43)+near*.57)*(1.-.29*haze)*(1.-.42*g.dust.x);
  }
  return color;
}
