// The planet coordinates are unit normals. Continuous fields avoid a seam at
// longitude zero, and retain the same shorelines at all levels of detail.
const BARREN = 0;
const GAS = 1;
const SNOW = 2;
const ARID = 3;
const DUST = 4;
const GRASS = 5;
const JUNGLE = 6;
const MARSH = 7;
const MARS = 8;
const METHANE = 9;
const SAND = 10;
const TUNDRA = 11;

fn swirl(p: vec3f, axis: vec3f, size: f32, strength: f32) -> vec3f {
  let a = normalize(axis);
  let d = distance(p,a)/size;
  let angle = exp(-d*d)*strength;
  return p*cos(angle)+cross(a,p)*sin(angle)+a*dot(a,p)*(1.-cos(angle));
}
fn storm(p: vec3f, seed: f32) -> vec3f {
  let h = vec3f(cos(seed),.48,sin(seed));
  let j = vec3f(-sin(seed),-.31,cos(seed));
  var q = swirl(p,h,.23,5.7);
  q = swirl(q,j,.295,-5.1);
  q = swirl(q,-j,.13,4.1);
  q = swirl(q,-h,.29,-3.3);
  return q;
}

fn cloudDensity(v: vec3f, seed: f32, climate: i32) -> f32 {
  let drift = g.screen.z*.006;
  var q = storm(v,seed);
  q = vec3f(rotate(q.xz,drift*(1.-2.*q.y*q.y)), q.y).xzy;
  let p = q*4.85 + seed;
  let uv = p + .33*(noise3(p*2.).xyz-.5);
  let bands = .12*sin(q.y*13.+fbm(p)*4.);
  var vapor = fbm(p*.95) + .47*detailNoise(uv*5.7+fbm(p*2.7)) + .29*fbm(uv*28.) + bands;
  if (climate==DUST) { vapor += .17; }
  if (climate==SNOW || climate==TUNDRA) { vapor -= .09; }
  if (climate==MARS || climate==ARID || climate==SAND) { vapor -= .23; }
  return smoothstep(.16,.56,vapor);
}
fn gasGiant(v: vec3f, seed: f32, methane: bool) -> vec3f {
  let shift = g.screen.z*.005;
  let flow = rotate(v.xz, .026*sin(23.*v.y+seed)+shift*.63*sin(v.y*9.));
  var q = vec3f(flow.x,v.y,flow.y);
  q = storm(q,seed+1.314);
  let p = q*vec3f(6.,19.,6.) + seed;
  let distortion = .11*detailNoise(p + noise3(p*.49).xyz);
  let lat = q.y+distortion*.29;
  let small = fbm(p*6.4 + distortion*14.);
  let bands = fbm(vec3f(seed,lat*14.,seed-1.))*.83 + .18*sin(38.*lat+seed)+small*.21;
  let streak = .12*field(vec3f(lat*340.+small,seed,0)) + .18*field(vec3f(lat*104.,seed,0));
  let palette = sat(.49 + bands*1.17 + streak*.58);
  let dark = select(vec3f(.15,.049,.021),vec3f(.007,.048,.118),methane);
  let mid = select(vec3f(.64,.342,.116),vec3f(.035,.365,.429),methane);
  let high = select(vec3f(.89,.73,.51),vec3f(.664,.909,.934),methane);
  let ivory = vec3f(1.,.945,.84);
  var color = mix(dark,mid,smoothstep(.04,.51,palette));
  color = mix(color,high,smoothstep(.43,.88,palette));
  let tendrils = sat(.43+small*.72+streak+distortion*6.);
  color = mix(color,ivory,.52*sq(tendrils));
  let eye = normalize(vec3f(cos(seed+1.314),.48,sin(seed+1.314)));
  let oval = length((v-eye)*vec3f(1.,1.62,1.)) + distortion*.47;
  let iris = select(vec3f(.625,.125,.027),vec3f(.014,.059,.165),methane);
  color = mix(color,iris,.83*(1.-smoothstep(.056,.142,oval)));
  return color*(.85+.24*tendrils+.13*small);
}

// Scattered basins with a raised rim and ejecta. Project on a cube only
// locally, fading each axis before the grazing-angle stretch becomes visible.
fn craters(p: vec3f) -> f32 {
  let cell = floor(p);
  var h = 0.;
  for (var i=0; i<3; i++) {
    let c = noise3(cell+f32(i)*13.);
    let d = length(fract(p)-(.32+.36*c.xyz))/(.091+.218*c.w);
    h += .43*exp(-sq((d-1.)*7.))-.59*(1.-smoothstep(.53,1.,d));
  }
  return h;
}

struct Ground {
  albedo: vec3f,
  height: f32,
  sea: f32,
  city: f32,
}

fn rock(v: vec3f, seed: f32, kind: i32, towns: f32) -> Ground {
  let lat = abs(v.y);
  let p = v*3.1 + vec3f(seed,2.1,seed*.331);
  let plates = noise3(p*.814).xyz-.5;
  let q = p+plates*.56;
  let islands = detailNoise(q*3.75);
  let ridges = turbulence(q*7.+islands);
  let fine = detailNoise(q*28. + islands);
  let hills = .32*islands+.085*fine+.42*(ridges-.72);
  let continent = detailNoise(q*1.02)+.08*fbm(q*1.92);
  var altitude = continent + hills;
  let humidity = fbm(q*2.+4.)+.4*islands;
  var lo = vec3f(.092,.133,.036);
  var hi = vec3f(.424,.277,.139);
  var water = vec3f(.006,.072,.126);
  var shore = vec3f(.037,.493,.422);
  var ice = .87;
  var hydro = false;
  switch kind {
    case BARREN: {
      lo = vec3f(.142,.125,.116);
      hi = vec3f(.538,.519,.487);
      let c = craters(v*8.+seed)+.5*craters(v*21.+seed)+.3*craters(v*59.+seed);
      altitude += c*.49;
      ice = 2.;
    }
    case SNOW: {
      lo = vec3f(.257,.441,.575);
      hi = vec3f(.865,.941,1.);
      let split = abs(detailNoise(q*2.1));
      altitude -= .46*exp(-split*53.);
      water = vec3f(.014,.091,.149);
      shore = vec3f(.09,.295,.461);
      ice = .44;
      altitude += .193;
      hydro = true;
    }
    case ARID: {
      lo = vec3f(.278,.116,.039);
      hi = vec3f(.861,.525,.204);
      ice = 1.14;
      altitude = altitude*.78 + .19*tanh(altitude*18.);
    }
    case DUST: {
      lo = vec3f(.21,.142,.126);
      hi = vec3f(.604,.37,.229);
      ice = 1.48;
    }
    case GRASS: { hydro = true; altitude -= .046; }
    case JUNGLE: {
      lo = vec3f(.014,.109,.04);
      hi = vec3f(.334,.439,.059);
      water = vec3f(.004,.072,.084);
      shore = vec3f(.026,.508,.394);
      altitude += .021;
      hydro = true;
      ice = 1.1;
    }
    case MARSH: {
      lo = vec3f(.051,.126,.024);
      hi = vec3f(.413,.389,.072);
      water = vec3f(.009,.076,.064);
      shore = vec3f(.038,.229,.14);
      altitude = altitude*.55 + hills*.89 - .076;
      hydro = true;
    }
    case MARS: {
      lo = vec3f(.191,.048,.025);
      hi = vec3f(.763,.29,.098);
      let fault = abs(fbm(q*1.37+3.)+v.y*.65);
      altitude -= .29*exp(-fault*41.);
      altitude += .17*craters(v*21.+seed);
      ice = .914;
    }
    case SAND: {
      lo = vec3f(.439,.186,.043);
      hi = vec3f(1.,.71,.32);
      ice = 2.;
      altitude += .091*sin(v.x*390.+islands*9.+plates.x*18.);
    }
    default: {
      lo = vec3f(.057,.104,.09);
      hi = vec3f(.38,.361,.233);
      ice = .412;
      water = vec3f(.012,.053,.085);
      altitude += .11;
      hydro = true;
    }
  }

  let frozen = smoothstep(ice-.055,ice+.07,lat+.081*islands+.11*altitude+.04*fine);
  let sea = select(0.,1.-smoothstep(-.006,.003,altitude),hydro);
  let elevation = sat(.41+altitude*.97+.52*humidity+.27*fine);
  var albedo = mix(lo,hi,smoothstep(.18,.93,elevation));
  if (hydro && kind!=SNOW) {
    let peaks = smoothstep(.34,.72,altitude-.12*humidity);
    albedo = mix(albedo,vec3f(.293,.237,.166),peaks);
    albedo = mix(albedo,vec3f(.92,.933,.93),smoothstep(.62,.85,altitude+.18*lat));
    let beach = (1.-smoothstep(.002,.021,altitude))*.75;
    albedo = mix(albedo,vec3f(.83,.673,.367),beach);
  }
  albedo *= .82+.21*elevation+.44*fine;
  let coast = exp(-abs(altitude)*16.);
  let oceans = mix(water*(.72+humidity*.31),shore,coast);
  albedo = mix(albedo,oceans,sea);
  albedo = mix(albedo,vec3f(.797,.882,.966)*(.87+fine*.22),frozen);
  let wet = sea*(1.-frozen);
  var city = 0.;
  if (towns>.001) {
    let region = fbm(p*4.2 + 19.);
    let roads = abs(fbm(p*16.)+fine*.38);
    let density = sat(region*2.41+coast*.48+towns*.63-.59);
    let lights = pow(sat(field(p*181.)+.45),6.);
    let zones = pow(sat(fbm(p*51.)+.39),6.);
    city = sq(density)*(1.-sea)*(1.-frozen*.9)*(lights*.72+zones*1.21+.11*exp(-roads*113.));
  }
  return Ground(albedo,altitude*(1.-wet),wet,city);
}

fn ringDensity(r: f32, seed: f32) -> f32 {
  let fine = field(vec3f(r*195.,seed,0.));
  let bands = fbm(vec3f(r*22.,seed,r*.13));
  let gap = (1.-smoothstep(.012,.025,abs(r-.68)))+.75*(1.-smoothstep(.002,.008,abs(r-.43)));
  return sat(.6+fine*.19+bands*.54+.07*cos(408.*r))*
    smoothstep(0.,.061,r)*(1.-smoothstep(.88,1.,r))*(1.-gap);
}

fn terrain(b: Body, normal: vec3f, ray: vec3f, light: vec3f, px: f32) -> vec3f {
  let kind = i32(b.data.x);
  let seed = b.data.y;
  let giant = kind==GAS || kind==METHANE;
  let spin = b.axis.w+g.screen.z*select(.011,.026,giant);
  let v = rotateWorld(normal,b.axis.xyz,spin);
  let sun = rotateWorld(light,b.axis.xyz,spin);
  let mu = sat(dot(-ray,normal));
  let incidence = dot(light,normal);
  let diffuse = max(0.,incidence);
  let limb = 1.-mu;
  let day = smoothstep(-.15,.31,incidence);
  let air = select(1.,.023,kind==BARREN);
  var color = vec3f(0);
  var night = vec3f(0);
  var specular = vec3f(0);
  var slopeLight = diffuse;
  if (giant) {
    color = gasGiant(v,seed,kind==METHANE);
  } else {
    let ground = rock(v,seed,kind,b.data.z);
    color = ground.albedo;
    // Screen-space relief with an analytic tangent basis. The normal stays
    // stable under magnification and is damped for sub-pixel geography.
    let tangent = normalize(sun - v*dot(v,sun)+vec3f(.000001));
    let eps = clamp(.68/px,.001,.012);
    let hill = rock(normalize(v+tangent*eps),seed,kind,0.).height;
    let rise = clamp((hill-ground.height)*.006/eps,-.46,.46);
    slopeLight = max(0.,incidence-rise*sqrt(1.-sq(sat(incidence)))*smoothstep(26.,193.,px));
    let spec = sat(dot(reflect(ray,normal),light));
    specular = (.31*pow(spec,29.)+1.6*pow(spec,173.))*ground.sea*vec3f(1,.96,.78)*(.35+limb);
    night = vec3f(1.,.423,.092)*ground.city*3.1*(1.-day);
    if (kind!=BARREN) {
      let sky = cloudDensity(v,seed,kind);
      let shadow = cloudDensity(normalize(v+sun*.012),seed,kind);
      let tint = select(vec3f(.92,.963,1.),vec3f(.683,.466,.264),kind==DUST || kind==SAND);
      color *= 1.-.49*shadow;
      specular *= 1.-sky;
      night *= 1.-.81*sky;
      color = mix(color,tint,sky*.89);
      slopeLight = mix(slopeLight,diffuse,sky);
    }
  }
  var shadow = 1.;
  if (b.tint.w > 1.) {
    let dist = -dot(b.axis.xyz,normal)/dot(b.axis.xyz,light);
    if (dist>0.) {
      let ring = length(normal+light*dist);
      shadow = 1.-.87*ringDensity((ring-1.24)/(b.tint.w-1.24),seed);
    }
  }
  let hue = mix(vec3f(1.),g.sunlight.rgb,.57);
  let ambient = color * vec3f(.016,.023,.042);
  let lit = (color*slopeLight*1.39+specular)*hue*shadow;
  let scattering = b.tint.rgb*(.056*pow(limb,.91)+.39*pow(limb,3.8))*day;
  let glow = mix(vec3f(1.,.295,.068),b.tint.rgb,smoothstep(.03,.34,incidence));
  let twilight = exp(-abs(incidence+.018)*19.);
  let haze = (.083*twilight+.41*pow(limb,7.)*(.06+day))*glow;
  return lit+ambient+night+(scattering+haze)*air;
}

@fragment fn planetFragment(input: BodyOut) -> SpherePixel {
  let b = bodies[input.index];
  let ray = screenRay(input.pos.xy);
  let pos = b.center.xyz/b.center.w;
  let centerDist = dot(pos,ray);
  if (centerDist<0.) { discard; }
  let offset = ray*centerDist-pos;
  let d = length(offset);
  let depth = centerDist-sqrt(max(0.,1.-sq(d)));
  let light = normalize(g.sun.xyz-b.center.xyz);
  let px = max(.5,frequencyScale(b));
  let edge = 1.-smoothstep(1.-.56/px,1.+.56/px,d);
  let atmo = (d-1.)*58.;
  var distance = depth;
  var result = vec4f(0);
  if (edge>.001) {
    let normal = normalize(offset-ray*sqrt(max(0.,1.-sq(d))));
    result = vec4f(terrain(b,normal,ray,light,px),1.)*edge;
  }
  if (edge<1. && atmo<7. && i32(b.data.x)!=BARREN) {
    let side = sat(.21+.83*dot(normalize(offset),light));
    let thickness = exp(-max(0.,atmo)*1.48);
    result += vec4f(b.tint.rgb*(.13+1.48*side),.57)*thickness*(1.-edge);
  }
  if (b.tint.w>1.) {
    let t = dot(pos,b.axis.xyz)/dot(ray,b.axis.xyz);
    let hit = t*ray-pos;
    let r = length(hit);
    if (t>0. && r>=1.24 && r<=b.tint.w && (edge<.5 || t<depth)) {
      let f = (r-1.24)/(b.tint.w-1.24);
      let opacity = ringDensity(f,b.data.y);
      let shade = select(1.,.046,dot(hit,light)<0. && length(cross(hit,light))<1.);
      let hue = mix(vec3f(.392,.295,.194),vec3f(.94,.871,.721),opacity);
      result = mix(result,vec4f(hue*shade*g.sunlight.xyz,1.),opacity);
      distance = t;
    }
  }
  if (result.w < .0001) { discard; }
  if (result.w<.14) { return SpherePixel(result*b.data.w,0.); }
  return fadeBody(result,distance,ray,b);
}
