// The polar grid is fixed to each world. Only generate the nearest eighth
// of each orbit. Wrapping the cell number, not its angle, keeps IDs stable
// through the seam and while the eye moves between sectors.
struct Grain {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) index: u32,
  @location(1) @interpolate(flat) center: vec4f, // camera space in planet radii, size
  @location(2) @interpolate(flat) shape: vec4f,  // radius in pixels, opacity, mineral, seed
  @location(3) uv: vec2f,
}
fn grainNoise(id: u32) -> f32 {
  var x = id*747796405u+2891336453u;
  x = ((x>>((x>>28u)+4u))^x)*277803737u;
  return f32((x>>22u)^x)*(1./4294967296.);
}
fn grainTime() -> f32 { return select(g.screen.z,0.,g.effects.z>.5); }

@vertex fn debrisVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> Grain {
  var out: Grain;
  out.position = vec4f(0.,0.,-1.,1.);
  let b = bodies[index];
  let axis = b.axis.xyz;
  let z = normalize(cross(vec3f(1,0,0),axis));
  let x = cross(axis,z);
  let eye = -b.center.xyz/b.center.w;
  let yaw = atan2(dot(eye,z),dot(eye,x));
  let id = i/6u;
  let lane = (id&127u) + 128u*(id/8192u);
  let world = u32(b.data.y*1057.1+.5)*257u;
  let span = b.tint.w-ringInner;
  let row = (f32(id&127u)+.5)/128.;
  let distance = ringInner+span*row;
  // Differential rotation. Adjacent grains on the same streamline stay
  // together while the material closer to the planet overtakes them.
  let sweep = tau*grainNoise(lane+world)-grainTime()*.012/sqrt(distance*distance*distance);
  let cell = u32(i32(floor((yaw-sweep)*(512./tau)))+i32((id>>7u)&63u)-32)&511u;
  let seed = (world+lane*512u+cell)*13u;
  let angle = (f32(cell)+grainNoise(seed))*(tau/512.)+sweep;
  let r = row+(grainNoise(seed+1u)-.5)/128.;
  let gaps = smoothstep(.009,.026,abs(r-.68))*smoothstep(.001,.009,abs(r-.43));
  let band = gaps*smoothstep(0.,.078,r)*(1.-smoothstep(.923,1.,r));
  if (band<.002) { return out; }
  let size = grainNoise(seed+2u);
  let large = smoothstep(.952,1.,size);
  let tilt = (grainNoise(seed+3u)+grainNoise(seed+4u)-1.)*(.018+.046*large);
  let height = tilt*sin(angle+grainNoise(seed+5u)*tau);
  let radial = x*cos(angle)+z*sin(angle);
  let p = radial*(ringInner+r*span)+axis*height-eye;
  let depth = dot(p,g.forward.xyz);
  let t = length(p);
  if (depth<=.005 || t>=.435) { return out; }

  let grainSize = (.00018+.00071*size*size+.0047*large*large)*(.63+.57*grainNoise(seed+6u));
  let close = smoothstep(.002+grainSize*5.,.012+grainSize*15.,t);
  let fog = smoothstep(.112,.426,t);
  // Distant fragments merge into the dust. Shed projected area before
  // fading their silhouettes, so bright clouds cannot shine through rock.
  let mass = band*close*(1.-fog);
  let radius = grainSize*pow(mass,.774);
  let pixel = depth*2.*g.up.w/g.screen.y;
  let px = radius/pixel;
  let side = smoothstep(-.012,.012,dot(eye,axis))*2.-1.;
  let farSide = smoothstep(-.008,.008,-height*side);
  let clear = smoothstep(.0,.36,mass)*(1.-farSide*fog*.28);
  let distant = mass*(1.-farSide*fog*.82);
  let opacity = mix(distant,clear,smoothstep(1.34,6.8,px))*min(1.,px*px*2.8)*b.data.w;
  if (opacity<.012) { return out; }

  let uv = quad(i%6u);
  let extent = max(.86*pixel,radius*1.28*t/depth);
  var clip = project(p*b.center.w);
  let corners = uv*extent*b.center.w/vec2f(g.right.w,g.up.w);
  clip = vec4f(clip.xy+corners,clip.zw);
  out.position = clip;
  out.index = index;
  out.center = vec4f(p,radius);
  out.shape = vec4f(px,opacity,grainNoise(seed+7u),grainNoise(seed+8u));
  out.uv = uv;
  return out;
}

// Clip the sight line against pairs of mineral fracture planes in the
// rotating local frame. Both the silhouette and the surface normal come
// from this intersection. Return the actual hit depth for self occlusion.
struct Facet { normal: vec3f, entry: f32, exit: f32 }
fn cleave(incoming: Facet, origin: vec3f, ray: vec3f, normal: vec3f, reach: f32) -> Facet {
  let s = dot(ray,normal);
  let face = select(normal,-normal,s>0.);
  let d = dot(origin,face);
  let inv = 1./max(1e-6,abs(s));
  let a = (d-reach)*inv;
  let b = (d+reach)*inv;
  return Facet(select(incoming.normal,face,a>incoming.entry),max(a,incoming.entry),min(b,incoming.exit));
}

// Chip away at the polygonal blank with a density field in the rotating
// frame. Small stones use the planes alone, below a pixel a filtered grain.
fn weathering(q: vec3f, k: vec3f, seed: f32, rough: f32) -> f32 {
  let a = q*2.65+seed;
  let ridges = .213*field(a)+.108*field(twist*a*2.35)+.042*field(a*5.49);
  return length(q*k)-.777+ridges*rough;
}
@fragment fn debrisFragment(input: Grain) -> SpherePixel {
  let b = bodies[input.index];
  let center = input.center.xyz;
  let size = input.center.w;
  let px = input.shape.x;
  let mineral = input.shape.z;
  let seed = input.shape.w;
  let ice = i32(b.data.x)==METHANE;
  let light = normalize(g.sun.xyz-b.center.xyz);
  let ray = screenRay(input.position.xy);
  var depth = dot(ray,center);
  var coverage = input.shape.y;
  var normal = -ray;
  var pattern = 1.;
  var thin = 0.;
  let time = grainTime();
  if (px<1.12) {
    coverage *= 1.-smoothstep(.31,1.,length(input.uv));
    if(coverage<.01){discard;}
  } else {
    let v = normalize(vec3f(sin(seed*74.),cos(seed*133.2),sin(seed*93.7+.61)));
    let a = normalize(cross(v,vec3f(1,0,0)));
    let angle = seed*13.7+time*(.039+.247*mineral);
    let u = a*cos(angle)+cross(v,a)*sin(angle);
    let basis = mat3x3f(u,cross(v,u),v);
    // Project the origin onto the plane through the grain before scaling.
    // Avoid losing the nearest facets when the radius is subpixel.
    let o = ((ray*depth-center)/size)*basis;
    let d = ray*basis;
    var hit = Facet(vec3f(0.),-1.6,1.6);
    // Each of the fracture planes has its own pitch. The seeded frame
    // stays fixed as the body turns and as fine relief comes into focus.
    hit = cleave(hit,o,d,normalize(vec3f(1.,.42*v.y,.37*v.z)),.81+.17*mineral);
    hit = cleave(hit,o,d,normalize(vec3f(-.38*v.x,1.,.44*v.y)),.38+.39*seed);
    hit = cleave(hit,o,d,normalize(vec3f(.36*v.x,-.4*v.z,1.)),.48+.38*mineral);
    hit = cleave(hit,o,d,normalize(vec3f(.8,.72,1.)+.38*v),.72);
    hit = cleave(hit,o,d,normalize(vec3f(-.8,1.,.84)-.23*v),.61+.21*seed);
    hit = cleave(hit,o,d,normalize(vec3f(1.,.73,-.84)+.32*v),.68);
    hit = cleave(hit,o,d,normalize(vec3f(1.,-.92,.74)-.34*v),.78-.18*mineral);
    if (hit.entry>=hit.exit) { discard; }
    var at = hit.entry;
    var p = o+d*at;
    var face = hit.normal+.57*p;
    if (px>2.6) {
      let stone = seed*37.;
      let rough = smoothstep(2.6,6.,px);
      let k = vec3f(.903+.072*v.z,1.05+seed*.23,1.118+.137*v.x);
      var dist = 0.;
      let limit = .44*(1.-rough);
      for(var j=0; j<11; j++) {
        p = o+d*at;
        dist = weathering(p,k,stone,rough)-limit;
        if (dist<.008) { break; }
        at += dist*.535;
        if (at>hit.exit) { discard; }
      }
      if (dist>.043) { discard; }
      if (at>hit.entry) {
        let e = vec2f(.018,0.);
        let gradient = vec3f(weathering(p+e.xyy,k,stone,rough),weathering(p+e.yxy,k,stone,rough),
          weathering(p+e.yyx,k,stone,rough))-dist-limit;
        face = normalize(gradient)+p*.47;
      }
      let seams = noise3(p*3.1+stone);
      thin = (1.-smoothstep(.0,1.34,hit.exit-at))*(.5+.7*seams.x)*rough;
      face += (seams.xyz-.5)*.69;
      pattern = .73+.34*seams.w+.56*field(p*7.7+stone);
      if (px>8.) {
        let grain = noise3(p*22.+stone);
        if (px>17.) {
          // A crystalline surface catches the light along broken edges.
          let chips = noise3(p*48.+stone);
          let focus = smoothstep(17.,46.,px);
          face += (chips.yzw-.5)*.51*focus;
          let vein = 1.-smoothstep(.0,.083,abs(grain.x+seams.y-.74));
          pattern += ((chips.x-.5)*.64+.22*vein)*focus;
        }
        face += (grain.yzw-.5)*.57;
        pattern += (grain.x-.5)*.72;
        let occlusion = weathering(p+(light*basis)*.147,k,stone,rough);
        pattern *= .53+.47*smoothstep(-.03,.066,occlusion);
      }
    }
    depth += at*size;
    coverage *= sat((hit.exit-at)*px*.78);
    normal = normalize(basis*face);
  }
  let local = center-b.center.xyz/b.center.w;
  let beltShadow = smoothstep(-.012,.008,dot(local,b.axis.xyz)*sign(dot(b.axis.xyz,light)));
  let eclipse = ringSun(b,local,light)*(.423+.577*beltShadow);
  let halfVector = normalize(light-ray);
  let diffuse = max(0.,dot(normal,light));
  let specular = pow(sat(dot(normal,halfVector)),27.);
  let glint = pow(sat(cos(seed*701.+time*(.5+mineral*2.))),36.);
  let hue = ringColor(ice,.18+.78*mineral*mineral)*select(vec3f(.89,.82,.71),vec3f(.71,.81,1.),ice);
  let fill = select(vec3f(.198,.13,.079),vec3f(.071,.154,.288),ice);
  let bounce = .32+.68*sat(-dot(normal,normalize(local)));
  let rim = pow(1.-sat(dot(normal,-ray)),3.);
  let sky = mix(vec3f(.027,.039,.061),fill,.72);
  let base = hue*(sky*bounce+.037)*max(.18,pattern)+fill*.54*rim;
  let scatter = mix(diffuse,.254+glint*1.92,1.-smoothstep(1.,2.,px));
  let sun = hue*max(.16,pattern)*(.043+.96*scatter)+vec3f(specular*(.13+mineral*.93));
  let transmit = select(vec3f(0.),vec3f(.054,.235,.415),ice)*thin*(.18+.41*rim+.46*sat(dot(light,ray)));
  let rgb = base+(transmit+sun*mix(g.sunlight.xyz,vec3f(1.),.43))*eclipse;
  return SpherePixel(vec4f(rgb,1.)*coverage,sphereDepth(depth*b.center.w,ray));
}
