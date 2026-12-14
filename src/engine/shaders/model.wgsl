struct Instance {
  x: vec4f,
  y: vec4f,
  z: vec4f,
  center: vec4f,
  paint: vec4f,
}
@group(1) @binding(0) var<storage, read> instances: array<Instance>;
@group(2) @binding(0) var shade: texture_depth_2d;
@group(2) @binding(1) var comparison: sampler_comparison;
struct Vertex {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) alloy: vec3f,
}
struct Surface {
  @builtin(position) pos: vec4f,
  @location(0) relative: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) local: vec3f,
  @location(4) alloy: vec4f,
  @location(5) uv: vec2f,
  @location(6) tangent: vec3f,
  @location(7) bitangent: vec3f,
}
fn objectSpace(inst: Instance) -> mat3x3f {
  return mat3x3f(inst.x.xyz,inst.y.xyz,inst.z.xyz);
}
fn shadowUV(p: vec3f) -> vec3f {
  let r = p-g.shadowOrigin.xyz;
  return vec3f(dot(g.shadowX.xyz,r),dot(g.shadowY.xyz,r),dot(g.shadowZ.xyz,r)*.5+.5);
}
@vertex fn shadowVertex(v: Vertex,@builtin(instance_index) index: u32) -> @builtin(position) vec4f {
  let inst = instances[index];
  let p = objectSpace(inst)*v.position+inst.center.xyz;
  return vec4f(shadowUV(p),1.);
}
@vertex fn modelVertex(v: Vertex,@builtin(instance_index) index: u32) -> Surface {
  let inst = instances[index];
  let basis = objectSpace(inst);
  let p = basis*v.position+inst.center.xyz;
  let color = mix(v.color,inst.paint.rgb,v.alloy.z);
  let n = abs(v.normal);
  let roof = n.y>max(n.x,n.z);
  let side = !roof && n.x>n.z;
  let u = select(vec3f(1,0,0),vec3f(0,0,1),side);
  let t = select(vec3f(0,1,0),vec3f(0,0,1),roof);
  let uv = vec2f(dot(v.position,u),dot(v.position,t)*select(1.73,1.,roof));
  return Surface(project(p),p,normalize(basis*v.normal),color,v.position,
    vec4f(v.alloy.x,v.alloy.y,inst.center.w,inst.paint.w),uv,normalize(basis*u),normalize(basis*t));
}
fn shadowAt(p: vec3f, normal: vec3f) -> f32 {
  if (g.shadowOrigin.w<=0.) { return 1.; }
  let samplePos = shadowUV(p+normal*(g.shadowOrigin.w*.0022));
  if (max(abs(samplePos.x),abs(samplePos.y))>=1. || samplePos.z<=0. || samplePos.z>=1.) { return 1.; }
  let texel = 1./vec2f(textureDimensions(shade));
  let uv = samplePos.xy*vec2f(.5,-.5)+.5;
  let compare = samplePos.z-.00097;
  var sum = 0.;
  for (var i=0u; i<4u; i++) {
    let offset = vec2f(f32(i&1u),f32(i>>1u))-.5;
    sum += textureSampleCompareLevel(shade,comparison,uv+offset*texel*1.41,compare);
  }
  return mix(1.,sum*.25,1.-smoothstep(.85,1.,max(abs(samplePos.x),abs(samplePos.y))));
}
fn brdf(albedo: vec3f, metal: f32, rough: f32, normal: vec3f, eye: vec3f, L: vec3f) -> vec3f {
  let h = normalize(eye+L);
  let nl = sat(dot(normal,L));
  let nv = max(.001,dot(normal,eye));
  let nh = sat(dot(normal,h));
  let fresnel = mix(vec3f(.047),albedo,metal);
  let F = fresnel+(1.-fresnel)*pow(1.-sat(dot(eye,h)),5.);
  let a2 = sq(sq(rough));
  let D = a2 / max(.0001,pi*sq(nh*nh*(a2-1.)+1.));
  let k = sq(rough+1.)/8.;
  let vis = .25/((nl*(1.-k)+k)*(nv*(1.-k)+k));
  let specular = D*vis*F;
  return (albedo*(1.-F)*(1.-metal)/pi + specular)*nl;
}
// Only the dominant face is projected. The physical hull supplies its
// chamfers. An inset, a raised seal and a few flush service plates are
// resolved where the projected footprint can carry them.
struct Cladding {
  diffuse: f32,
  roughness: f32,
  slope: vec2f,
}
fn panel(p: vec2f) -> Cladding {
  var uv = p*vec2f(1.967,1.076);
  let footprint = max(fwidth(uv),vec2f(.0001));
  uv.y += .61*hash2(vec2f(floor(uv.x),6.59));
  let id = floor(uv);
  uv = fract(uv);
  let key = hash2(id+.89);
  let edge = min(uv,1.-uv);
  // Distances in local model units. Use per-axis pixel widths to stop
  // skinny bevels flashing as the view passes parallel to the hull.
  let scale = vec2f(.51,.93);
  let d = edge*scale;
  let w = footprint*scale;
  let sharp = min(vec2f(1.),.014/w);
  let seams = (1.-smoothstep(-.32*w,.008+.55*w,d))*sharp;
  let gap = max(seams.x,seams.y);
  let lip = (1.-smoothstep(vec2f(.002),.006+.46*w,abs(d-.012)))*sharp;
  let slope = sign(uv-.5)*(.36*lip+.18*seams);
  let variation = .831+.221*key;
  let grime = .174*exp(-min(d.x,d.y)*26.);
  let seal = sat(.93*gap+grime-.153*max(lip.x,lip.y));
  let latch = max(abs(uv.x-.251)-.103,abs(uv.y-.123)-.029);
  let wear = max(w.x,w.y);
  let hatch = step(.723,key)*(1.-smoothstep(-.004,.012+wear,latch));
  let slot = (1.-smoothstep(.028,.036+wear,abs(uv.x-.767)))*
    (1.-smoothstep(.061,.069+wear,abs(uv.y-.825)))*step(key,.181);
  let bore = length(d-vec2f(.033,.039));
  let screw = (1.-smoothstep(.004,.009+wear*.59,bore))*sat(.014/wear);
  let fastener = .821*hatch+.731*slot+.882*screw;
  return Cladding(variation*(1.-seal)*(1.-sat(fastener)),key-.5,slope);
}
@fragment fn modelFragment(input: Surface) -> @location(0) vec4f {
  let eye = normalize(-input.relative);
  let original = normalize(input.normal);
  let sun = normalize(g.sun.xyz-input.relative);
  let p = input.local;
  let clad = panel(input.uv);
  let amount = (1.-smoothstep(.016,.09,length(fwidth(p))))*select(1.,.04,input.alloy.y>.1);
  let relief = (input.tangent*clad.slope.x+input.bitangent*clad.slope.y)*amount;
  let normal = normalize(original+relief);
  let micro = field(p*73.);
  let metal = input.alloy.x;
  let rough = clamp(.53-metal*.269+(.15*clad.roughness+.074*micro)*amount,.17,.72);
  var albedo = input.color*mix(1.,max(.011,clad.diffuse*(.948+.066*micro)),amount);
  // A warm mineral glaze over a dark structural alloy. Keep luminous
  // glass and faction insignia saturated.
  let porcelain = smoothstep(.49,.76,min(albedo.r,min(albedo.g,albedo.b)));
  albedo *= mix(vec3f(1.),vec3f(.813,.733,.654),porcelain);
  let damage = input.alloy.z;
  let ember = fbm(p*2.7)*.8 + damage - .81;
  let soot = smoothstep(-.19,.13,ember)*smoothstep(.01,.45,damage);
  albedo *= 1.-.89*soot;

  let shadow = shadowAt(input.relative,original);
  let nl = max(0.,dot(normal,sun));
  let tint = mix(g.sunlight.xyz,vec3f(1),.18);
  let key = brdf(albedo,metal,rough,normal,eye,sun) * tint * (g.sun.w*1.51);
  let rim = pow(1.-sat(dot(normal,eye)),4.);
  let fill = vec3f(.086,.114,.166)*(.73+.27*normal.y);
  let reflection = reflect(-eye,normal);
  let stripe = exp(-sq((reflection.y-.26)*7.));
  let frost = vec3f(.279,.561,.932)*pow(sat(dot(normal,normalize(vec3f(.78,.32,-.57)))),4.);
  let surroundings = orbitalLight(input.relative,normal,reflection);
  var light = key*shadow*surroundings.a+albedo*(fill+surroundings.rgb);
  light += frost*(albedo*.46+.14)*(.43+rim);
  let base = mix(vec3f(.054),albedo,metal);
  let horizon = exp(-sq((reflection.y+.191)*9.));
  let daylight = vec3f(.49,.749,1.)*(stripe*.596+.113)*(.395+rim);
  let dusk = vec3f(.66,.213,.061)*horizon*(.33+.614*rim);
  light += base*(daylight+dusk);
  light += vec3f(.079,.177,.303)*rim*(.31+.69*nl);
  for (var i=0; i<i32(g.effects.y); i++) {
    let lamp = g.lamps[i];
    let path = lamp.center.xyz-input.relative;
    let att = sq(sat(1.-length(path)/lamp.center.w));
    light += lamp.color.xyz*lamp.color.w*att * albedo*sat(.28+dot(normal,normalize(path)));
  }
  let alert = step(.54,damage) * (.5+.5*sin(g.screen.z*5.));
  let emission = mix(input.color,vec3f(1,.023,.002),alert*.84);
  light += emission*input.alloy.y;
  light += vec3f(1.,.139,.012)*soot*smoothstep(.15,.43,ember+.09*micro)*2.1;
  light += vec3f(.038,.689,.937)*input.alloy.w*(.41+rim*2.);
  return vec4f(light,1.);
}
