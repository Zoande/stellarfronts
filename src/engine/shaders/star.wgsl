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

fn photosphere(b: Body, normal: vec3f, mu: f32) -> vec3f {
  let t = g.screen.z;
  let seed = b.data.y;
  let kind = i32(b.data.x);
  let local = rotateWorld(normal,b.axis.xyz,b.axis.w+t*.021);
  let detail = frequencyScale(b);
  let resolved = smoothstep(25.,183.,detail);
  let giant = kind == -7;
  let cold = kind == -8;
  let scale = select(select(4.53,6.17,kind>=-3),1.72,giant);
  let p = local*scale + vec3f(seed,3.,.012*t);
  let hot = noise3(p *.89).xyz - .5;
  let plasma = fbm(p*1.9 + hot*1.3);
  let current = noise3(p*2.7+plasma*.41).xyz-.5;
  let convection = turbulence(p*5.2 + hot*1.4 + plasma + current*.8);
  let temperature = .484+plasma*.57+(convection-.723)*(.57+resolved*.894);
  var grain = 0.;
  if (detail>25.) {
    let v = p*21.+plasma*4.3+noise3(p*8.13).xyz+vec3f(0,t*.32,0);
    grain = (turbulence(v)-.724)*resolved;
    if (detail>149.) { grain += (turbulence(v*4.+current*3.)-.724)*.47*smoothstep(149.,380.,detail); }
  }
  var heat = temperature+.818*grain;
  let zone = hot.x+.28*hot.z+.49*plasma;
  let spots = smoothstep(.334,.539,zone);
  let umbra = smoothstep(.465,.581,zone+.035*grain);
  var hue = b.tint.rgb;
  var intensity = 1.15;
  if (kind==-1) {
    hue = vec3f(.093,.354,1.);
    intensity = 1.74;
  } else if (kind==-2) {
    hue = vec3f(.494,.728,1.);
    intensity = 2.068;
    heat = .266+.59*heat+.059*local.y;
  } else if (kind==-3) {
    hue = vec3f(1.,.776,.49);
    intensity = 1.74;
  } else if (kind==-4) {
    hue = vec3f(1.,.479,.076);
    intensity = .998;
  } else if (kind==-5) {
    hue = vec3f(1.,.253,.021);
    intensity = .919;
  } else if (kind==-6) {
    hue = vec3f(1.,.056,.017);
    intensity = .92;
  } else if (giant) {
    // Giant convection cells and cool downdrafts the size of entire stars.
    let cell = fbm(p+current*.73+plasma*.52+hot);
    let cleft = smoothstep(.028,.179,abs(cell+plasma*.18+grain*.19));
    heat = heat*.75+.154+cell*.71-.24*(1.-cleft);
    hue = vec3f(1.,.116,.008);
    intensity = 1.19;
  }
  let dark = hue*hue*vec3f(.51,.21,.117);
  let base = mix(dark,hue,smoothstep(.029,.661,heat));
  let hotWhite = mix(hue,vec3f(1),select(.65,.39,kind<=-5));
  let pattern = mix(base,hotWhite,smoothstep(.671,1.075,heat));
  let facula = exp(-abs(zone-.361+.117*grain)*20.);
  let heatFlux = .172+1.84*max(0.,heat)+.38*facula;
  var color = pattern*intensity*heatFlux*(1.-.52*spots)*(1.-.96*umbra);
  color += hotWhite*sq(sat(heat+.27*facula-.73))*3.39;
  if (cold) {
    let bands = fbm(vec3f(local.x*3.,local.y*18.+plasma,local.z*3.));
    color = mix(vec3f(.041,.009,.021),vec3f(.63,.071,.016),sat(heat*.43+bands+.07));
    color += vec3f(1.,.43,.2)*sq(sat(heat+bands*.29-.64))*2.;
  }
  if (kind==-9 || kind==-10) {
    let pole = pow(abs(local.y),6.);
    let shell = exp(-abs(plasma+.31*hot.y)*21.)+1.3*sq(sat(heat+.18*convection));
    color = vec3f(.168,.56,1.)*(.76+1.03*mu+shell*1.17+2.9*pole);
    color += vec3f(.64,.82,1.)*sq(sat(shell-.75));
  }
  let limb = exp(-mu*8.);
  return color*(.586+.414*mu)+limb*hue*1.41;
}

// Relativistic wind and polar emission. Project the oblique spin axis
// into the current ray plane and measure distance to the beam in stellar
// radii. Looking down a pole foreshortens the jet into a flare.
fn magnetosphere(b: Body, ray: vec3f, radial: vec3f, impact: f32) -> vec3f {
  let beacon = b.data.x == -10.;
  let t = g.screen.z;
  let seed = b.data.y;
  let spin = t*.61+seed-1.837;
  let pole = normalize(b.axis.xyz + select(.137,.683,beacon)*vec3f(cos(spin),0,sin(spin)));
  let side = cross(pole,ray);
  let lengthOnScreen = length(side);
  let tangent = side/max(lengthOnScreen,.00001);
  let parallel = cross(ray,tangent);
  let uv = vec2f(dot(radial,tangent),dot(radial,parallel));
  // The expanding wind turns slowly about the spin axis, independently
  // of the sweeping magnetic pole. Keep its axis continuous near the poles.
  let normal = normalize(b.axis.xyz+vec3f(.392,0,0));
  let azimuth = cross(normal,ray);
  let sidewind = azimuth/max(length(azimuth),.001);
  let windUV = vec2f(dot(radial,sidewind),dot(radial,cross(ray,sidewind)));
  let theta = atan2(windUV.y,windUV.x);
  let l = log(1.+impact);
  let phase = theta+1.46*l-.048*t+seed;
  let local = rotateWorld(radial,b.axis.xyz,seed-.071*t);
  let reach = select(8.7,15.8,beacon);
  let radius = impact/reach;
  let taper = 1.-smoothstep(.644,1.,radius);
  let q = vec3f(rotate(windUV,1.46*l-.048*t)*l,seed+impact*.113);
  let warp = noise3(q*3.21).xyz-.5;
  let spiral = fbm(q*4.25 + .849*warp);
  let fold = detailNoise(q*12.32+warp*1.973+spiral*1.31);
  let drift = .41*spiral+.164*fold+.078*warp.x;
  let filament = exp(-abs(fold+.26*spiral)*23.);
  // Fold a torn sheet of ionised gas through the equator. The inner
  // white-blue bow and the outer violet ribbons move at different rates.
  let band = cos(phase*2.+6.*drift);
  let arc = exp(-abs(band)*4.5);
  let wisp = exp(-abs(band+.82*warp.z)*14.)*(.32+.68*filament);
  let density = sat(.37+spiral*1.62+.51*fold);
  let veil = .39*sat(.5+spiral+.29*fold)*(.46+.54*sin(phase*2.-.54+.047*t));
  let wind = (sq(density)*(.11+.81*arc+.41*filament)+wisp*.57+veil)*exp(-impact*.127);
  let hue = mix(vec3f(.049,.31,1.),vec3f(.91,.18,.98),smoothstep(.34,.88,radius+drift));
  var c = hue*wind*select(.086,.687,beacon)*smoothstep(.0,.32,length(azimuth));
  if (!beacon) {
    // Relatively quiet remnants retain nested dipole loops. The field
    // lines close smoothly across the equator at r = L sin²(theta).
    let shell = impact/max(.011,uv.x*uv.x);
    let loops = exp(-abs(shell-3.1-drift)*11.)+.53*exp(-abs(shell-4.45-drift*.81)*15.);
    let sheet = exp(-abs(shell-3.81-drift)*.96)*(.58+spiral+filament);
    c += vec3f(.037,.63,.914)*(.48*loops+.34*sheet);
    let belts = exp(-abs(uv.y+.088*spiral)*10.)*exp(-sq((impact-2.66)*1.61));
    c += vec3f(.12,.77,1.)*belts*(.095+filament*.79);
  }
  let axis = abs(uv.y)*impact;
  let spread = select(.22,.125,beacon);
  let width = .047+spread*axis;
  let z = uv.x*impact/width;
  let ripple = field(local*7.+vec3f(z*13.,axis*.73-t*2.15,0));
  let stria = field(vec3f(z*33.,axis*.32-t*.63,seed));
  let halo = exp(-sq(z)*.86)*(.529+.21*ripple+.236*stria);
  let beam = exp(-sq(z*4.87))*(1.34+.141*ripple)+.116*exp(-abs(z)*.48);
  let spark = exp(-sq(z*9.34))*1.81;
  let flicker = 1.+.17*sin(t*4.-axis*1.71+spiral);
  let power = select(.133*exp(-axis*.61),2.7*exp(-axis*.121),beacon)*flicker;
  let flare = exp(-sq(lengthOnScreen*2.35))*exp(-(impact-1.)*.44);
  let polar = mix(vec3f(.148,.375,1.),vec3f(.556,.479,1.),sat(radius));
  c += (polar*(beam+halo)+vec3f(.92,1.,1.)*spark)*power*smoothstep(.04,.69,lengthOnScreen);
  c += vec3f(.12,.44,1.)*(.63*flare+1.05*exp(-(impact-1.)*2.21));
  return c*taper;
}

fn corona(b: Body, ray: vec3f, radial: vec3f, impact: f32) -> vec4f {
  let t = g.screen.z;
  let h = max(0.,impact-1.);
  let category = i32(b.data.x);
  if (category==-9 || category==-10) {
    return vec4f(magnetosphere(b,ray,radial,impact),0.);
  }
  let p = rotateWorld(radial,b.axis.xyz,b.axis.w+t*.021);
  let seed = b.data.y;
  let giant = category==-7;
  let fuel = select(.741,1.18,giant);
  let r = h/fuel;
  let hue = pow(b.tint.rgb,vec3f(2.76));
  let envelope = .036*exp(-h*2.7);
  var c = hue*envelope;
  if (r<1.46) {
    let wave = fbm(p*4.93+seed);
    let flow = p*19. + seed - r*1.5 + t*.025;
    let filament = fbm(flow+.25*wave);
    let gust = sat(.49+filament*.84+wave*.89);
    let power = exp(-r*(7.6+3.*wave))*gust;
    let outline = exp(-r*73.)*(1.027+filament);
    var flare = 0.;
    if (r<.61 && frequencyScale(b)>19.) {
      let wisps = detailNoise(flow*3.17 + filament*1.81 + t*.174);
      let plume = sq(sat(.48+filament*1.19+.78*wisps));
      let fall = exp(-r*(15.41-6.46*plume));
      let edge = exp(-abs(wisps+.22*filament)*18.);
      flare = (plume*fall*(.68+edge*.72)+edge*power*.11)*(1.-smoothstep(.243,.59,r));
    }
    let gold = mix(hue,hue*hue,.72);
    c += hue*outline+gold*(.389*power+.73*flare)*(1.-smoothstep(.667,1.46,r));
  }
  if (category==-8) { c *= .2; }
  return vec4f(c*(1.-smoothstep(2.4,3.8,h)),0.);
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
    out = vec4f(photosphere(b,normal,sat(rayDepth))*alpha,alpha);
  }
  if (alpha<1.) {
    if (impact > select(4.8,select(8.7,15.8,b.data.x==-10.),b.data.x<=-9.)) { discard; }
    out += corona(b,ray,normalize(offset),impact)*(1.-alpha);
  }
  // Transparent coronal gas must not write an opaque billboard into the
  // depth map. Opaque stars still hide far-side fleets and orbital lines.
  if (alpha<.5) { return SpherePixel(out*b.data.w,0.); }
  return fadeBody(out,centerDist-rayDepth,ray,b);
}
