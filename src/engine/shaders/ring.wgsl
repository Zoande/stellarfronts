// The planet's surface is opaque. Its rings are a separate translucent
// annulus with a parabolic density distribution across its thickness.
// Distances here are in planet radii, independent of the map scale.
const ringInner = 1.24;

fn ringSun(b: Body, hit: vec3f, light: vec3f) -> f32 {
  let penumbra = max(.029,.086*length(hit));
  let gap = length(cross(hit,light));
  let shade = select(1.,.022+.978*smoothstep(1.-penumbra,1.+penumbra,gap),dot(hit,light)<0.);
  let eclipse = planetaryShadow(b.center.xyz+hit*b.center.w,b.center.xyz);
  return shade*(.023+.977*eclipse);
}

fn ringColor(ice: bool, density: f32) -> vec3f {
  let low = select(vec3f(.142,.092,.057),vec3f(.041,.107,.166),ice);
  let bright = select(vec3f(.958,.812,.613),vec3f(.715,.883,.993),ice);
  return mix(low,bright,density);
}

fn ringChord(b: Body, ray: vec3f, pos: vec3f, lo: f32, hi: f32, halfWidth: f32) -> vec4f {
  let mid = (lo+hi)*.5;
  let hit = ray*mid-pos;
  let radius = length(hit);
  let axis = b.axis.xyz;
  let rise = dot(ray,axis)*(hi-lo)/halfWidth;
  let h = dot(hit,axis)/halfWidth;
  // Exact integral of 3/4 (1-y²) over the clipped ray segment. Even
  // a ray parallel to the equator can cross a finite length of the disk.
  let column = .75*(hi-lo)/halfWidth*sat(1.-h*h-rise*rise/12.);
  let span = b.tint.w-ringInner;
  let radial = dot(hit,ray)/max(.001,radius);
  let oblique = max(.001,abs(dot(ray,axis)));
  let pixel = mid*2.*g.up.w/g.screen.y*length(vec2f(1.,radial/oblique));
  let footprint = max(.00001,max(pixel,(hi-lo)*abs(radial)*.051)/span);
  var density = ringDensity((radius-ringInner)/span,b.data.y,footprint);
  // Close in, the strands separate into wakes of powder carried around
  // the planet. Filter the grain as it shrinks below a screen pixel.
  let near = 1.-smoothstep(.38,1.34,mid);
  if (near>.0 && g.screen.w>=1.) {
    let q = rotateWorld(hit,b.axis.xyz,b.axis.w+select(g.screen.z*.0059,0.,g.effects.z>.5));
    let wake = field(vec3f(q.xz*36.,radius*224.));
    let grain = field(vec3f(q.xz*319.,b.data.y+radius*36.));
    let specks = field(vec3f(q.xz*1436.,b.data.y));
    let fine = (1.-smoothstep(.0012,.008,pixel))*grain*.48
      +(1.-smoothstep(.00022,.002,pixel))*specks*.37;
    density *= mix(1.,clamp(.847+.26*wake+fine,.07,1.39),near);
  }
  let unresolved = mix(.029,1.,smoothstep(.018,.469,mid));
  let opacity = 1.-exp(-density*min(3.15,.85*column)*unresolved);
  let light = normalize(g.sun.xyz-b.center.xyz);
  let hue = ringColor(i32(b.data.x)==METHANE,min(1.13,density));
  let saturation = .41+.71*sqrt(abs(dot(axis,light)));
  let rgb = hue*ringSun(b,hit,light)*mix(g.sunlight.xyz,vec3f(1.),.38)*saturation;
  return vec4f(rgb,1.)*opacity;
}

fn ringSide(input: BodyOut, far: bool) -> SpherePixel {
  let b = bodies[input.index];
  let ray = screenRay(input.pos.xy);
  let pos = b.center.xyz/b.center.w;
  let d = dot(pos,ray);
  let miss = pos-ray*d;
  let impact2 = dot(miss,miss);
  let outer2 = sq(b.tint.w)-impact2;
  if (outer2<=0.) { discard; }

  let height = dot(pos,b.axis.xyz);
  let slope = dot(ray,b.axis.xyz);
  let pixel = max(.0,d)*2.*g.up.w/g.screen.y;
  let halfWidth = max(.0053,min(.036,.58*pixel));
  let inv = 1./select(min(-.0000001,slope),max(.0000001,slope),slope>=0.);
  let plane = height*inv;
  let spread = halfWidth*abs(inv);
  let lo = max(max(0.,d-sqrt(outer2)),plane-spread);
  let hi = min(d+sqrt(outer2),plane+spread);
  if (hi<=lo) { discard; }

  // Depth-test the two chords separately. A ship or the atmosphere
  // between them can hide the far arc without hiding the near one.
  let hole = sqrt(max(0.,sq(ringInner)-impact2));
  let start = select(lo,max(lo,d+hole),far);
  let end = select(min(hi,d-hole),hi,far);
  if (start>=end || (far && impact2<1. && d>0.)) { discard; }
  let result = ringChord(b,ray,pos,start,end,halfWidth);
  if (result.w<.0001) { discard; }
  return fadeBody(result,(start+end)*.5,ray,b);
}

@fragment fn farRingFragment(input: BodyOut) -> SpherePixel {
  return ringSide(input,true);
}

@fragment fn ringFragment(input: BodyOut) -> SpherePixel {
  return ringSide(input,false);
}
