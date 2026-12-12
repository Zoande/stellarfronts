// The orbit of a photon in its geodesic plane, in Schwarzschild radii.
// Integrating u=1/r advances by equal azimuth, resolving the narrow critical
// curve without tiny steps out in the sky. Each disk crossing adds emission.
fn lens(b: Body, ray: vec3f) -> vec3f {
  let radial = normalize(-b.center.xyz);
  let side = ray - radial*dot(ray,radial);
  let tangent = normalize(side + vec3f(1e-8));
  let r = length(b.center.xyz)/b.center.w * 2.5980762;
  var u = 1./max(1.02,r);
  var v = -u*dot(ray,radial)/max(.00001,length(side));
  let disk = b.axis.xyz;
  let step = .105 - .014*g.screen.w;
  var p = radial;
  var prev = dot(radial,disk);
  var trans = 1.;
  var col = vec3f(0.);
  var dir = ray;
  let time = g.screen.z;
  for (var i=0; i<128; i++) {
    let a = (1.5*u-1.)*u;
    let next = u + step*(v + .5*step*a);
    v += .5*step*(a + (1.5*next-1.)*next);
    let angle = f32(i+1) * step;
    let q = radial*cos(angle) + tangent*sin(angle);
    let lat = dot(q,disk);
    if (lat*prev<=0. && abs(prev-lat)>.00001) {
      let f = prev/(prev-lat);
      let h = mix(u,next,f);
      let radius = 1./max(h,.00001);
      if (radius > 2.92 && radius < 15.) {
        let vpc = normalize(mix(p,q,f));
        let shift = dot(cross(disk,vpc),radial)*sqrt(3./radius);
        let ring = (radius-2.92)/12.08;
        let accretion = smoothstep(0.,.04,ring)*(1.-smoothstep(.38,1.,ring));
        let swirl = rotateWorld(vpc,disk,2.*log(radius)-time*.74*pow(3./radius,1.5));
        let detail = fbm(swirl*4. + vec3f(0,radius*6.,0));
        let stream = field(vec3f(swirl.x,radius*14.8,swirl.z)+detail);
        let striation = .73+.193*stream+.674*detail;
        let heat = pow(3./radius,2.15);
        let tint = mix(vec3f(1,.17,.036), vec3f(1.,.84,.61),sat(heat+.17+shift*.2));
        let emission = heat * pow(1.+shift*.61,3.) * striation * 4.2;
        col += trans*accretion*tint*emission;
        trans *= 1.-accretion*.88;
      }
    }
    prev = lat;
    p = q;
    u = next;
    if (u>1.) { trans=0.; break; }
    if (u<=0.) {
      dir = normalize(-v*q + u*(tangent*cos(angle)-radial*sin(angle)));
      break;
    }
  }
  let impact = length(side)*r/2.5980762;
  let photonRing = exp(-abs(impact-1.)*min(190.,frequencyScale(b)*1.3));
  let glow = exp(-abs(impact-1.)*5.7);
  return col + trans*deepSpace(dir) + vec3f(1.,.6,.24)*(.96*photonRing+.08*glow);
}

fn photosphere(b: Body, normal: vec3f, view: vec3f, mu: f32) -> vec3f {
  let t = g.screen.z;
  let seed = b.data.y;
  let kind = i32(b.data.x);
  let local = rotateWorld(normal,b.axis.xyz,b.axis.w+t*.021);
  let p = local*4.2 + vec3f(seed,3.,.012*t);
  let hot = noise3(p *.89).xyz - .5;
  let plasma = fbm(p*1.9 + hot*1.3);
  let convection = turbulence(p*5.2 + hot*1.4 + plasma);
  let spots = smoothstep(.46,.69,hot.x+.28*hot.z+.53*plasma);
  let resolved = smoothstep(25.,183.,frequencyScale(b));
  let granules = mix(.68,turbulence(p*21. + plasma*4.3 + noise3(p*8.13).xyz + vec3f(0,t*.32,0)),resolved);
  let heat = .49+plasma*.52+(convection-.68)*(.59+resolved*.85)+(granules-.68)*1.06;
  let edge = pow(1.-mu,3.);
  let cold = kind == -8;
  let giant = kind == -7;
  var hue = b.tint.rgb;
  var intensity = 1.064;
  if (kind==-1 || kind==-2) {
    hue = vec3f(.21,.56,1.);
    intensity = 2.3;
  } else if (kind==-3) {
    hue = vec3f(1.,.835,.615);
    intensity = 1.93;
  } else if (kind==-4) {
    hue = vec3f(1.,.485,.095);
  } else if (kind==-5) {
    hue = vec3f(1.,.29,.032);
  } else if (kind==-6 || giant) {
    hue = vec3f(1.,.103,.024);
    intensity = select(1.02,1.57,giant);
  }
  let dark = hue*hue*vec3f(.89,.41,.19);
  let base = mix(dark,hue, smoothstep(.14,.79,heat));
  let hotWhite = mix(hue,vec3f(1),.59);
  let pattern = mix(base,hotWhite,smoothstep(.72,1.12,heat));
  var color = pattern*intensity*(.32+1.63*max(0.,heat))*(1.-spots*.93);
  if (cold) {
    let bands = fbm(vec3f(local.x*3.,local.y*18.+plasma,local.z*3.));
    color = mix(vec3f(.041,.009,.021),vec3f(.63,.071,.016),sat(heat*.43+bands+.07));
    color += vec3f(1.,.43,.2)*sq(sat(heat+bands*.29-.64))*2.;
  }
  if (kind==-9 || kind==-10) {
    let pole = pow(abs(local.y),6.);
    color = vec3f(.27,.58,1.)*(1.42+4.3*mu+2.*plasma+3.*pole);
  }
  let limb = exp(-mu*8.);
  return color*(1.-edge*.36)+limb*hue*1.6;
}

fn corona(b: Body, ray: vec3f, radial: vec3f, impact: f32) -> vec4f {
  let t = g.screen.z;
  let h = max(0.,impact-1.);
  let category = i32(b.data.x);
  let p = rotateWorld(radial,b.axis.xyz,b.axis.w+t*.021);
  let seed = b.data.y;
  let filament = fbm(p*19. + seed - h*1.5 + t*.025);
  let wave = fbm(p*5. + seed + filament*.22);
  let power = exp(-h*(6.4+3.*wave))*sat(.69+filament*.84+wave*.8);
  let outline = exp(-h*54.)*(1.27+filament);
  let hue = pow(b.tint.rgb,vec3f(2.4));
  var c = hue*(outline + .33*power + .033*exp(-h*2.7));
  if (category>=-7) {
    // Suspended magnetic arcs. Arc endpoints live in rotating world space.
    let tangent = normalize(cross(-ray,b.axis.xyz)+vec3f(.00001));
    let up = cross(tangent,-ray);
    let angle = atan2(dot(radial,up),dot(radial,tangent));
    for (var i=0; i<6; i++) {
      let key = hash2(vec2f(f32(i)*3.19+7.,seed));
      let span = (.055+.15*key)*(1.+.11*sin(t*.17+key*5.));
      let a = angle - key*tau - t*.014;
      let u = atan2(sin(a),cos(a));
      let d = length(vec2f(u+.34*h,h*.83+.015))-span;
      let strands = abs(d + .013*filament + .004*sin(190.*h+key*54.+t*.42));
      let q = exp(-strands*210.)+.18*exp(-strands*46.);
      c += hue*q*(.72+wave)*(.82+.21*sin(key*6.+t*.6));
    }
  }
  if (category==-8) { c *= .2; }
  if (category==-9 || category==-10) {
    let spin = t*1.13;
    let axis = normalize(b.axis.xyz + .36*vec3f(cos(spin),0,sin(spin)));
    let axisPlane = normalize(axis-ray*dot(ray,axis));
    let axial = abs(dot(radial,axisPlane));
    let width = length(cross(radial,axisPlane))*impact;
    let reach = select(5.,11.,category==-10);
    let cone = exp(-width/(.072+.035*impact))*exp(-impact*.21);
    let waves = .6+.4*sin(impact*7.-t*3.+filament*3.);
    let flare = 1.+.32*cos(spin*2.);
    let jets = cone*(1.+waves)*flare*4.8 + .5*pow(axial,18.)*exp(-impact*.45);
    let wind = exp(-abs((.22*impact+axial+filament*.05)-1.)*28.);
    c += vec3f(.12,.54,1.3)*(jets+wind*.31)*(1.-smoothstep(.7*reach,reach,impact));
  }
  return vec4f(c*(1.-smoothstep(2.4,3.8,h)*select(0.,1.,category>=-8)),0.);
}

@fragment fn starFragment(input: BodyOut) -> SpherePixel {
  let b = bodies[input.index];
  let ray = screenRay(input.pos.xy);
  let pos = b.center.xyz/b.center.w;
  let centerDist = dot(pos,ray);
  let offset = ray*centerDist-pos;
  let impact = length(offset);
  if (centerDist<0.) { discard; }
  let px = frequencyScale(b);
  if (b.data.x==-11.) {
    if (impact>6.8) { discard; }
    let blend = 1.-smoothstep(5.15,6.8,impact);
    return fadeBody(vec4f(lens(b,ray)*blend,blend),centerDist,ray,b);
  }
  let rayDepth = sqrt(max(0.,1.-impact*impact));
  let normal = normalize(offset-ray*rayDepth);
  var out = vec4f(0);
  let alpha = 1.-smoothstep(1.-.6/px,1.+.6/px,impact);
  if (alpha>0.) {
    out = vec4f(photosphere(b,normal,-ray,sat(rayDepth))*alpha,alpha);
  }
  if (alpha<1.) {
    if (impact > select(4.8,11.,b.data.x<=-9.)) { discard; }
    out += corona(b,ray,normalize(offset),impact)*(1.-alpha);
  }
  // Transparent coronal gas must not write an opaque billboard into the
  // depth map. Opaque stars still hide far-side fleets and orbital lines.
  if (alpha<.5) { return SpherePixel(out*b.data.w,0.); }
  return fadeBody(out,centerDist-rayDepth,ray,b);
}
