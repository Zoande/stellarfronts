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
  let breeze = noise3(v*43.+seed+drift*.572).xyz-.5;
  var q = storm(normalize(v+breeze*.009),seed);
  // Bound latitudinal shear even after hours of continuous play.
  q = vec3f(rotate(q.xz,drift*.51+.355*sin(drift)*(1.-2.*q.y*q.y)), q.y).xzy;
  let p = q*4.85 + seed;
  let uv = p + .33*(noise3(p*2.).xyz-.5);
  let bands = .12*sin(q.y*13.+fbm(p)*4.);
  var vapor = fbm(p*.95) + .47*detailNoise(uv*5.7+fbm(p*2.7)) + .29*fbm(uv*28.) + bands;
  if (climate==DUST) { vapor += .17; }
  if (climate==SNOW || climate==TUNDRA) { vapor -= .09; }
  if (climate==MARS || climate==ARID || climate==SAND) { vapor -= .23; }
  // A veil of thin cirrus above denser convective cloud.
  let cirrus = sat(.52+fbm(uv*3.23)+.87*breeze.x);
  return .8*smoothstep(.113,.634,vapor)+.2*cirrus*smoothstep(-.19,.374,vapor);
}
fn gasGiant(v: vec3f, seed: f32, methane: bool) -> vec3f {
  let shift = g.screen.z*.006;
  // Differential rotation shears the small vortices along each latitude.
  let flow = rotate(v.xz,.024*sin(23.*v.y+seed)+.109*sin(shift)*sin(v.y*9.));
  let original = vec3f(flow.x,v.y,flow.y);
  let phase = seed+1.314;
  let eye = normalize(vec3f(-sin(phase),-.31,cos(phase)))*select(1.,-1.,methane);
  let east = vec3f(cos(phase),0,sin(phase));
  let north = cross(east,eye);
  let dv = original-eye;
  let tangent = vec2f(dot(dv,east),dot(dv,north)*1.76);
  let radial = length(tangent);
  let spot = 1.-smoothstep(.2,.41,length(dv));
  let angle = exp(-radial*radial*19.)*(5.1+.165*sin(shift*6.));
  let bend = rotate(tangent,angle)-tangent;
  let curved = normalize(original+spot*(bend.x*east+bend.y*north/1.76));
  var q = swirl(curved,vec3f(cos(phase),.48,sin(phase)),.214,4.7);
  q = swirl(q,-eye,.23,-4.2);
  q = swirl(q,-vec3f(cos(phase),.48,sin(phase)),.19,3.8);
  let p = q*vec3f(4.9,17.4,4.9)+seed;
  let curl = noise3(p*.56).xyz-.5;
  let broad = fbm(p+curl*.71);
  let filigree = detailNoise(p*3.93+curl+broad*1.78);
  let lat = q.y+.032*broad+.01*filigree;
  let layer = vec3f(seed,lat*13.85,seed-1.);
  let bands = fbm(layer)*.81+.239*sin(34.*lat+seed)+.09*sin(77.*lat+1.7*seed);
  let streak = .11*field(vec3f(lat*325.+filigree,seed,0))+.143*field(layer*7.61);
  let palette = sat(.42+bands*.92+streak*.56+filigree*.287);
  let dark = select(vec3f(.094,.039,.018),vec3f(.004,.023,.071),methane);
  let mid = select(vec3f(.512,.226,.083),vec3f(.012,.178,.259),methane);
  let high = select(vec3f(.897,.679,.385),vec3f(.361,.716,.724),methane);
  let foam = select(vec3f(1.,.92,.76),vec3f(.812,.943,1.),methane);
  var color = mix(dark,mid,smoothstep(.03,.46,palette));
  color = mix(color,high,smoothstep(.39,.91,palette));
  let cloud = sat(.275+filigree*.69+streak+.389*broad+.48*palette);
  color = mix(color,foam,.61*sq(cloud));
  if (spot>0.) {
    // A long-lived anticyclone. Stretch the eyewall across lines of
    // longitude while wrapping thin ribbons of cloud round the core.
    let d = radial+.019*filigree+.043*broad;
    let az = atan2(tangent.y,tangent.x)+angle*1.76+.15*shift;
    let ribbon = fbm(vec3f(cos(az)*3.1,sin(az)*3.1,d*63.+seed)+filigree);
    let rim = exp(-abs(d-.179)*69.)+.36*exp(-abs(d-.232)*98.);
    let tint = select(vec3f(.589,.116,.037),vec3f(.009,.058,.134),methane);
    let core = mix(tint,dark,.72*(1.-smoothstep(.012,.074,d)));
    let vortex = mix(core,high,.39*sat(.23+ribbon+.34*filigree));
    color = mix(color,vortex,spot*(1.-smoothstep(.133,.213,d)));
    color += spot*foam*rim*sat(.291+filigree*.37+ribbon*.76);
  }
  return color*(.759+.26*cloud+.23*filigree);
}

// Position impact basins away from the edges of each cell. The three
// superimposed fields give a scattering of bowls with a raised rim.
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

fn rock(v: vec3f, seed: f32, kind: i32, towns: f32, pixels: f32) -> Ground {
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
  var lo = vec3f(.024,.094,.039);
  var hi = vec3f(.312,.295,.088);
  var water = vec3f(.006,.072,.126);
  var shore = vec3f(.037,.493,.422);
  var ice = .87;
  var hydro = false;
  var fault = 0.;
  var deposit = 0.;
  var relief = 1.;
  switch kind {
    case BARREN: {
      lo = vec3f(.142,.125,.116);
      hi = vec3f(.538,.519,.487);
      let c = craters(v*8.+seed)+.5*craters(v*21.+seed)+.3*craters(v*59.+seed);
      altitude += c*.49;
      ice = 2.;
    }
    case SNOW: {
      lo = vec3f(.091,.231,.381);
      hi = vec3f(.731,.873,1.);
      // Branching leads through the pack ice. Use the same fracture
      // throughout the height, pigment and meltwater calculations.
      let shelf = q+.092*(noise3(q*3.93).xyz-.5);
      let rift = field(shelf*1.41)+.29*fbm(3.83*shelf);
      let leads = abs(field(shelf*3.193)+.164*islands);
      fault = exp(-abs(rift)*21.)+.51*exp(-leads*32.)*exp(-abs(rift)*3.);
      deposit = smoothstep(.031,.357,abs(rift)+.163*islands);
      altitude = altitude*.611+.166-.387*fault;
      water = vec3f(.009,.058,.159);
      shore = vec3f(.035,.321,.426);
      ice = .86;
      relief = 1.28;
      hydro = true;
    }
    case ARID: {
      // Exposed strata and evaporating inland seas, with pale mineral
      // deposits around the last patches of water.
      lo = vec3f(.083,.043,.039);
      hi = vec3f(.447,.159,.059);
      ice = 1.14;
      let mesa = continent+.114*islands+.054*fine;
      let ledge = .162*smoothstep(-.072,.013,mesa)+.104*smoothstep(.147,.188,mesa);
      altitude = .238+.59*altitude+ledge;
      fault = 1.-smoothstep(.017,.24,altitude);
      deposit = (.61+.39*sin(altitude*141.+islands*3.12))*smoothstep(.284,.538,altitude);
      water = vec3f(.002,.117,.127);
      shore = vec3f(.061,.423,.318);
      hydro = true;
      relief = 1.55;
    }
    case DUST: {
      lo = vec3f(.109,.087,.078);
      hi = vec3f(.593,.269,.163);
      deposit = smoothstep(-.34,.3,-altitude+.237*islands);
      ice = 1.48;
      relief = .51;
    }
    case GRASS: {
      hydro = true;
      altitude -= .046;
      deposit = smoothstep(.02,.4,-humidity+lat*.11+islands*.34);
    }
    case JUNGLE: {
      lo = vec3f(.004,.064,.043);
      hi = vec3f(.215,.393,.041);
      water = vec3f(.004,.072,.084);
      shore = vec3f(.026,.508,.394);
      let river = abs(fbm(q*2.51)+.15*islands);
      altitude += .021-.161*exp(-river*56.);
      relief = 1.27;
      hydro = true;
      ice = 1.1;
    }
    case MARSH: {
      lo = vec3f(.031,.097,.012);
      hi = vec3f(.378,.396,.083);
      water = vec3f(.009,.067,.053);
      shore = vec3f(.026,.236,.127);
      let waterway = abs(fbm(q*2.07)+.127*islands);
      altitude = altitude*.431+hills*.71-.033-.163*exp(-waterway*17.);
      relief = .648;
      hydro = true;
    }
    case MARS: {
      lo = vec3f(.112,.034,.027);
      hi = vec3f(.654,.194,.071);
      let basin = craters(v*5.7+seed)+.43*craters(v*19.+seed);
      let scar = v.y-.273*field(q*.681)+.146*fbm(q*1.35+3.)+.057*islands;
      let split = abs(scar+.125*field(q*1.87));
      let chasm = min(abs(scar),.013+1.251*split);
      let lengthways = smoothstep(-.44,.274,field(p*.67)+.36);
      fault = (1.-smoothstep(.007,.047,chasm))*lengthways;
      let ridge = exp(-abs(chasm-.061)*69.)*lengthways;
      altitude += .247*basin-.558*fault+.092*ridge;
      deposit = .73*ridge+.49*exp(-abs(altitude-.31)*13.);
      ice = .841;
      relief = 1.64;
    }
    case SAND: {
      lo = vec3f(.201,.087,.042);
      hi = vec3f(.961,.637,.331);
      ice = 2.;
      // Fluted dune faces follow the prevailing wind. Rock stays
      // exposed in high regions sheltered from the drifting sand.
      let wind = q+.43*(noise3(q*1.26).xyz-.5);
      let wave = dot(v,vec3f(53.,79.,-41.))+field(wind*1.49)*34.8+islands*5.57;
      let mobile = 1.-smoothstep(.107,.44,altitude+humidity*.37);
      let slip = sin(wave+.811*sin(wave)+islands*.53);
      deposit = mobile;
      fault = mobile*slip*smoothstep(42.,237.,pixels);
      altitude = (.5-.39*mobile)*altitude+.031*fault+.114;
      relief = .92;
    }
    default: {
      lo = vec3f(.057,.104,.09);
      hi = vec3f(.38,.361,.233);
      ice = .521;
      water = vec3f(.009,.041,.087);
      shore = vec3f(.041,.231,.296);
      altitude += .054-.213*exp(-abs(field(q*2.51)+.31*islands)*18.);
      relief = 1.37;
      hydro = true;
    }
  }

  let frozen = smoothstep(ice-.055,ice+.07,lat+.081*islands+.11*altitude+.04*fine);
  let sea = select(0.,1.-smoothstep(-.006,.003,altitude),hydro);
  let elevation = sat(.41+altitude*.97+.52*humidity+.27*fine);
  var albedo = mix(lo,hi,smoothstep(.18,.93,elevation));
  switch kind {
    case GRASS: {
      albedo = mix(albedo,vec3f(.521,.347,.168),deposit*.653);
    }
    case SNOW: {
      albedo = mix(albedo,vec3f(.821,.913,1.),deposit*.721);
      albedo *= 1.-.74*sat(fault);
    }
    case MARS: {
      albedo = mix(albedo,vec3f(.935,.481,.241),deposit*.76);
      albedo = mix(albedo,vec3f(.063,.021,.017),fault*.889);
    }
    case ARID: {
      let basalt = smoothstep(.494,.91,altitude+humidity*.411);
      albedo = mix(albedo,vec3f(.046,.032,.031),basalt*.95);
      albedo = mix(albedo,vec3f(.865,.413,.163),deposit*(.33-.219*basalt));
      albedo = mix(albedo,vec3f(.739,.581,.389),fault*.91);
    }
    case SAND: {
      let dune = mix(vec3f(.341,.121,.023),vec3f(1.,.765,.391),sat(.52+1.451*humidity+.217*islands+.063*fine));
      albedo = mix(albedo*.249,dune,deposit)*(.947+.107*fault);
    }
    case DUST: {
      albedo = mix(albedo,vec3f(.514,.248,.127),.642*deposit);
    }
    default: {}
  }
  if (hydro && kind!=SNOW && kind!=ARID) {
    let peaks = smoothstep(.34,.72,altitude-.12*humidity);
    albedo = mix(albedo,vec3f(.293,.237,.166),peaks);
    albedo = mix(albedo,vec3f(.92,.933,.93),smoothstep(.62,.85,altitude+.18*lat));
    let beach = (1.-smoothstep(.001,.017,altitude))*.554;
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
    // Large population centres follow fertile lowlands. Roads are wider
    // at a distance so that they dim smoothly into a metropolitan glow.
    let region = fbm(p*4.2+19.);
    let coastal = coast*.429+.151*exp(-abs(altitude-.052)*11.);
    let density = sat(region*2.347+coastal+towns*.671-.653);
    let lights = pow(sat(field(p*181.)+.393),6.);
    let zones = fbm(p*46.)+.161*islands;
    let townsquares = pow(sat(zones+.395),6.);
    let roads = abs(fbm(p*7.13)+.026*islands+.044*region);
    let trails = abs(fbm(p*16.)+.15*fine);
    let contrast = clamp(pixels*.164,11.,109.);
    let highways = exp(-roads*contrast)*sqrt(contrast*.011);
    let blocks = smoothstep(-.116,.28,zones);
    let windows = mix(.142,lights,smoothstep(42.,237.,pixels))*(.49+.896*blocks);
    let hubs = .21*exp(-trails*54.)+.99*townsquares+windows;
    let occupied = sq(density)*hubs*1.109+.41*density*highways;
    city = occupied*(1.-sea)*(1.-frozen*.93)*(.213+.787*towns);
  }
  return Ground(albedo,altitude*(1.-wet)*relief,wet,city);
}

// Integrate unresolved strands into a continuous band at grazing angles.
// Resolve the broader divisions all the way from orbit to the surface.
fn ringDensity(r: f32, seed: f32, footprint: f32) -> f32 {
  let w = min(.081,footprint);
  let fine = field(vec3f(r*195.,seed,0.))*(1.-smoothstep(.0012,.012,footprint));
  let bands = fbm(vec3f(r*22.,seed,r*.13))*(1.-smoothstep(.017,.168,footprint));
  let gap = (1.-smoothstep(.012,.025+w,abs(r-.68)))*(.033/(.033+w));
  let crack = (1.-smoothstep(.002,.008+w,abs(r-.43)))*(.012/(.012+w));
  let streaks = (.174*fine+.081*cos(408.*r))*(1.-smoothstep(.001,.014,footprint));
  let density = sat(.469+.223*smoothstep(.17,.37,r)+.43*bands+streaks);
  return density*smoothstep(-w,.061+w,r)*(1.-smoothstep(.88-w,1.+w,r))*(1.-gap-.82*crack);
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
  if (px<2.8) {
    return mix(b.tint.rgb,vec3f(.293,.273,.246),.35)*(.192+1.65*diffuse+.43*limb);
  }
  let air = select(1.,.023,kind==BARREN);
  var color = vec3f(0);
  var night = vec3f(0);
  var specular = vec3f(0);
  var slopeLight = diffuse;
  if (giant) {
    color = gasGiant(v,seed,kind==METHANE);
  } else {
    let pixels = px*sqrt(mu);
    let ground = rock(v,seed,kind,select(0.,b.data.z,day<1.),pixels);
    color = ground.albedo;
    // Screen-space relief with an analytic tangent basis. The normal stays
    // stable under magnification and is damped for sub-pixel geography.
    if (g.screen.w>=1. && px>26. && incidence>-.12 && ground.sea<1.) {
      let tangent = normalize(sun - v*dot(v,sun)+vec3f(.000001));
      let eps = clamp(.78/px,.001,.012);
      let hill = rock(normalize(v+tangent*eps),seed,kind,0.,pixels).height;
      let rise = clamp((hill-ground.height)*.008/eps,-.52,.52);
      let shade = smoothstep(26.,176.,px)*smoothstep(-.12,.191,incidence);
      slopeLight = max(0.,incidence-rise*sqrt(1.-sq(sat(incidence)))*shade);
    }
    let spec = sat(dot(reflect(ray,normal),light));
    if (ground.sea>0. && spec>.68) {
      let waves = noise3(v*659.+seed+g.screen.z*.19).xy-.5;
      let ripple = smoothstep(97.,313.,px)*(waves.x+.18*waves.y);
      let glitter = .235*pow(spec,19.)+(1.54+2.35*ripple)*pow(spec,173.);
      specular = glitter*ground.sea*vec3f(1,.96,.78)*(.35+limb);
    }
    let bulbs = mix(vec3f(1.,.353,.082),vec3f(1.,.874,.543),smoothstep(.279,1.,ground.city));
    night = bulbs*ground.city*3.19*(1.-day);
    if (kind!=BARREN) {
      let sky = cloudDensity(v,seed,kind);
      var shadow = sky;
      if (g.screen.w>=1. && px>38. && incidence>0.) {
        shadow = mix(sky,cloudDensity(normalize(v+sun*.012),seed,kind),smoothstep(38.,102.,px));
      }
      let tint = select(vec3f(.92,.963,1.),vec3f(.683,.466,.264),kind==DUST || kind==SAND || kind==MARS);
      color *= 1.-.49*shadow;
      specular *= 1.-sky;
      night *= 1.-.81*sky;
      let coverage = select(.961,.756,kind==DUST || kind==MARS);
      color = mix(color,tint*(.81+.19*sky),sky*coverage);
      slopeLight = mix(slopeLight,diffuse,sky);
    }
  }
  let eclipse = planetaryShadow(b.center.xyz+normal*b.center.w,b.center.xyz);
  var shadow = eclipse;
  let angle = dot(b.axis.xyz,light);
  if (b.tint.w > 1.24 && abs(angle)>.0001) {
    let dist = -dot(b.axis.xyz,normal)/angle;
    if (dist>0.) {
      let ring = length(normal+light*dist);
      let coverage = .007+.57/max(px*abs(angle),.1);
      let optical = ringDensity((ring-1.24)/(b.tint.w-1.24),seed,coverage);
      shadow *= exp(-optical*min(3.43,1.14/abs(angle)));
    }
  }
  let hue = mix(vec3f(1.),g.sunlight.rgb,.57);
  let ambient = color * vec3f(.016,.023,.042);
  let lit = (color*slopeLight*1.39+specular)*hue*shadow;
  let scattering = b.tint.rgb*(.056*pow(limb,.91)+.39*pow(limb,3.8))*day;
  let dusk = select(vec3f(1.,.313,.102),b.tint.rgb*.77,giant);
  let glow = mix(dusk,b.tint.rgb,smoothstep(.03,.34,incidence));
  let twilight = exp(-abs(incidence+.018)*14.);
  var haze = ((.018+.046*limb)*twilight+.41*pow(limb,7.)*(.06+day))*glow;
  if (kind==DUST) {
    haze += b.tint.rgb*(.081*pow(limb,.62)+.037)*smoothstep(-.292,.207,incidence);
  }
  return lit+ambient+night+(scattering+haze)*air*(.15+.85*eclipse);
}

// Integrate an exponential emission profile between two samples instead
// of drawing visible slices when the line of sight grazes the atmosphere.
fn curtainIntegral(x: f32) -> f32 {
  return sign(x)*(1.-exp(-abs(x)));
}
fn curtain(a: f32, b: f32) -> f32 {
  return select(abs(curtainIntegral(a)-curtainIntegral(b))/max(.0001,abs(b-a)),
    exp(-abs(a)),abs(b-a)<.001);
}

// Emission at different heights over the magnetic poles. Sample a
// spherical shell along the view ray so the folds separate above the limb.
fn aurora(b: Body, offset: vec3f, d: f32, ray: vec3f, light: vec3f, px: f32) -> vec3f {
  let closest = normalize(offset-ray*sqrt(max(0.,1.053*1.053-d*d)));
  let night = 1.-smoothstep(-.36,.031,dot(closest,light));
  if (night<.001 || abs(dot(closest,b.axis.xyz))<.56) { return vec3f(0.); }
  let seed = b.data.y;
  let time = g.screen.z;
  let spin = b.axis.w+time*.011;
  let ang = rotateWorld(closest,b.axis.xyz,spin);
  let u = normalize(ang.xz+vec2f(.000001));
  let p = vec3f(u*3.337,seed+time*.039);
  let curtains = .035*fbm(p*2.61)+.061*field(p)+.014*field(p*6.4);
  let rays = noise3(p*16.36+time*.069).xy;
  let gust = sat(.453+1.23*fbm(p*1.14)+.61*(rays.x-.5));
  let trail = .786+sin(seed+u.y*2.1)*.063+curtains;
  var glow = vec3f(0.);
  let lower = max(1.006,d);
  let minHeight = sat((lower-1.006)/.066);
  let start = (offset-ray*sqrt(max(0.,lower*lower-d*d)))/lower;
  var prev = abs(dot(start,b.axis.xyz))-trail-.041*minHeight;
  for (var i=1; i<=4; i++) {
    let h = mix(minHeight,1.,f32(i)*.25);
    let radius = 1.006+.066*h;
    let surface = (offset-ray*sqrt(max(0.,radius*radius-d*d)))/radius;
    let fold = abs(dot(surface,b.axis.xyz))-trail-.041*h;
    let band = curtain(prev*117.,fold*117.)+.29*curtain((prev+.041)*137.,(fold+.041)*137.);
    let gas = mix(vec3f(.031,.731,.379),vec3f(.38,.123,.84),smoothstep(.31,.941,h));
    glow += band*gas*(1.-h*.69);
    prev = fold;
  }
  let activity = smoothstep(31.,154.,px)*(.034+.966*gust);
  return glow*(.295+.576*sq(d))*night*activity*(1.-minHeight);
}

// A sphere subtends a cone around the eye-to-center vector. Rasterize
// that cone for the ground and only a narrow band around it for the air.
// These are conservative bounds. The pixel shader still solves the exact
// ray/sphere intersection, including when a pole or limb is off screen.
fn planetBound(i: u32,index: u32,air: bool) -> BodyOut {
  let b = bodies[index];
  let d = length(b.center.xyz)/b.center.w;
  if (d<1.14 || frequencyScale(b)<6.) {
    // Inside the outer bounding sphere, or when the antialiasing filter
    // spans a significant fraction of the world, keep the full rectangle.
    if (i>=6u) { return BodyOut(vec4f(0.,0.,0.,1.),index); }
    return BodyOut(vec4f(b.bounds.xy+quad(i)*b.bounds.zw,0.,1.),index);
  }

  let axis = normalize(b.center.xyz);
  var point = axis;
  if (air || i%3u!=0u) {
    let pole = select(vec3f(0,1,0),vec3f(1,0,0),abs(axis.y)>.96);
    let tangent = normalize(cross(pole,axis));
    let bitangent = cross(axis,tangent);
    let corner = quad(i%6u);
    let step = select(i/3u,i/6u,air);
    let next = select(i%3u==2u,corner.x>0.,air);
    let angle = tau*f32((step+u32(next))%planetSections)/f32(planetSections);
    // Expand the outer radius past the chord error of a 64-gon. The
    // inner edge lies just inside the surface. Haze fades out at 1.101.
    let radius = select(1.002,select(.998,1.115,corner.y>0.),air);
    point = axis*sqrt(sq(d)-sq(radius))+(tangent*cos(angle)+bitangent*sin(angle))*radius;
  }
  let clip = project(point);
  return BodyOut(vec4f(clip.xy,0.,clip.w),index);
}

@vertex fn planetVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> BodyOut {
  return planetBound(i,index,false);
}

@vertex fn atmosphereVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> BodyOut {
  return planetBound(i,index,true);
}

// The cloud tops and rock stop a ray. Beyond the limb, haze can tint
// a more distant object but must never become part of the depth buffer.
fn planetPixel(input: BodyOut, exterior: bool) -> SpherePixel {
  let b = bodies[input.index];
  let ray = screenRay(input.pos.xy);
  let pos = b.center.xyz/b.center.w;
  let centerDist = dot(pos,ray);
  if (centerDist<0.) { discard; }
  let offset = ray*centerDist-pos;
  let d = length(offset);
  if ((d>=1.)!=exterior) { discard; }
  let depth = centerDist-sqrt(max(0.,1.-sq(d)));
  let light = normalize(g.sun.xyz-b.center.xyz);
  let px = max(.5,frequencyScale(b));
  let edge = 1.-smoothstep(1.-.56/px,1.+.56/px,d);
  let atmo = (d-1.)*58.;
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
  let kind = i32(b.data.x);
  let magnetic = kind==GRASS || kind==TUNDRA || kind==JUNGLE || kind==SNOW || kind==METHANE;
  if (magnetic && g.screen.w>=1. && px>31. && d<1.076) {
    let curtains = aurora(b,offset,d,ray,light,px);
    result += vec4f(curtains,(1.-result.w)*min(.191,length(curtains)));
  }
  if (result.w < .0001) { discard; }
  return fadeBody(result,depth,ray,b);
}

@fragment fn planetFragment(input: BodyOut) -> SpherePixel {
  return planetPixel(input,false);
}

@fragment fn atmosphereFragment(input: BodyOut) -> SpherePixel {
  return planetPixel(input,true);
}
