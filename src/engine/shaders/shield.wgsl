// Rows of the world to unit-sphere transform. Use separate front and back
// fragments to keep the far side behind the actual hull and nearby objects.
struct Shield {
  center: vec4f,
  x: vec4f,
  y: vec4f,
  z: vec4f,
  impact: vec4f,
}
@group(1) @binding(0) var<storage, read> shields: array<Shield>;
struct FieldQuad {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) index: u32,
}
@vertex fn shieldVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> FieldQuad {
  let s = shields[index/2u].center;
  let p = project(s.xyz);
  var uv = quad(i);
  if (p.w > 1.02*s.w) {
    let span = s.w*(1./vec2f(g.right.w,g.up.w) + abs(p.xy/p.w)) / (p.w-s.w);
    uv = clamp(p.xy/p.w + uv*span,vec2f(-1),vec2f(1));
  }
  return FieldQuad(vec4f(uv,0.,1.),index);
}

struct Ripple {
  @location(0) light: vec4f,
  @builtin(frag_depth) depth: f32,
}

fn lattice(p: vec2f, pixel: f32) -> vec2f {
  let shift = vec2f(1.73205,1.);
  let a = p - shift*round(p/shift);
  let b = p - shift*(floor(p/shift)+.5);
  let q = select(b,a,dot(a,a)<dot(b,b));
  let local = abs(q);
  let d = max(dot(local,vec2f(.866025,.5)),local.y);
  let edge = 1.-smoothstep(.006,.026+pixel*.82,abs(d-.485));
  return vec2f(edge,hash2(round((p-q)*6.)));
}

@fragment fn shieldFragment(input: FieldQuad) -> Ripple {
  let s = shields[input.index/2u];
  let ray = screenRay(input.pos.xy);
  let rows = mat3x3f(s.x.xyz,s.y.xyz,s.z.xyz);
  let v = ray*rows;
  let speed = length(v);
  let direction = v/speed;
  let origin = -s.center.xyz*rows;
  let near = -dot(origin,direction);
  let closest = origin + near*direction;
  let disc = 1.-dot(closest,closest);
  if (disc <= 0.) { discard; }
  let back = input.index%2u==1u;
  let x = select(-1.,1.,back)*sqrt(disc);
  let lengthToHit = (near+x)/speed;
  let depth = lengthToHit*dot(ray,g.forward.xyz);
  if (depth <= g.forward.w) { discard; }

  let sphere = closest + x*direction;
  let normal = normalize(rows*sphere);
  let fresnel = 1.-abs(dot(ray,normal));
  let incidence = s.impact.xyz;
  let cosine = clamp(dot(incidence,sphere),-1.,1.);
  let distance = acos(cosine);
  let age = s.x.w;
  let advance = 2.67*(1.-exp(-age*3.1))+.051;
  let front = distance-advance;
  let pixel = 2.*depth*g.up.w/(s.center.w*g.screen.y);
  let wave = exp(-abs(front)*min(48.,1./pixel));
  let halo = exp(-abs(front)*6.8);
  let echo = exp(-abs(front+.34)*18.);
  let residual = sat(.5-front*2.)*exp(-distance*1.14);

  // Equal-area projection centered on the pulse. Fade the cell edges at
  // grazing angles and subpixel scales before they can alias.
  let axis = select(vec3f(0,1,0),vec3f(1,0,0),abs(incidence.y)>.96);
  let right = normalize(cross(incidence,axis));
  let up = cross(incidence,right);
  let p = vec2f(dot(sphere,right),dot(sphere,up))*sqrt(2./max(.001,1.+cosine));
  let width = pixel*s.z.w/max(.061,1.-fresnel);
  let tile = lattice(p*s.z.w,width);
  let resolve = (1.-smoothstep(.18,.61,width))*smoothstep(-.97,-.72,cosine);
  let current = exp(-abs(front+.081+tile.y*.18)*5.3);
  let emission = resolve*(tile.x*(.47+tile.y*.76)+.119*pow(tile.y,4.))*(current+.38*residual);
  let rim = pow(sat(fresnel),2.6)*(.39+.55*halo+.42*residual);
  let flash = exp(-distance*4.74-age*5.7);
  let outer = vec3f(.043,.289,1.)*(rim+.41*halo+residual*.119);
  let inner = vec3f(.208,.868,1.)*(wave*.636+flash*2.7+emission*.638);
  let violet = vec3f(.38,.132,.985)*(.384*echo+.23*emission);
  let energy = s.y.w*select(.784,.414,back)*smoothstep(0.,max(.002,pixel*1.42),disc);
  return Ripple(vec4f((inner+outer+violet)*energy,0.),g.forward.w/depth);
}
