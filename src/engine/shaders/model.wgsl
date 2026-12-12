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
  @location(5) originalNormal: vec3f,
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
  return Surface(project(p),p,normalize(basis*v.normal),color,v.position,
    vec4f(v.alloy.x,v.alloy.y,inst.center.w,inst.paint.w),v.normal);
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
// Bevels are real geometry. The micro-panels are a triplanar material layer
// fading with footprint to avoid moire on distant tactical ships.
fn panel(p: vec2f) -> vec2f {
  let cell = p*vec2f(2.6,1.34);
  let id = floor(cell);
  let uv = fract(cell);
  let key = hash2(id);
  let edge = min(uv,1.-uv);
  let d = min(edge.x*.58,edge.y);
  let w = max(.001,length(fwidth(cell)));
  let seam = (1.-smoothstep(.001,.008+w,d))*sat(.024/w);
  let inset = step(.67,key)*step(.15,uv.y)*step(uv.y,.31)*step(.22,uv.x)*step(uv.x,.39);
  let bolts = 1.-smoothstep(.011,.013+w,length(edge-.061));
  return vec2f(1.-.49*seam-.25*inset-.39*bolts, key);
}
@fragment fn modelFragment(input: Surface) -> @location(0) vec4f {
  let eye = normalize(-input.relative);
  let normal = normalize(input.normal);
  let sun = normalize(g.sun.xyz-input.relative);
  let p = input.local;
  let orient = abs(input.originalNormal);
  let a = panel(p.xz);
  let b = panel(p.zy);
  let c = panel(p.xy);
  let detail = select(select(c,b,orient.x>orient.z),a,orient.y>max(orient.x,orient.z));
  let amount = 1.-smoothstep(.014,.19,length(fwidth(p)));
  let micro = field(p*73.);
  let metal = input.alloy.x;
  let rough = clamp(.47-metal*.21 + (detail.y-.5)*.11+.056*micro,.16,.66);
  var albedo = input.color*mix(1.,detail.x*(.92+.113*detail.y+.043*micro),amount);
  let damage = input.alloy.z;
  let ember = fbm(p*2.7)*.8 + damage - .81;
  let soot = smoothstep(-.19,.13,ember)*smoothstep(.01,.45,damage);
  albedo *= 1.-.89*soot;

  let shadow = shadowAt(input.relative,normal);
  let nl = max(0.,dot(normal,sun));
  let tint = mix(g.sunlight.xyz,vec3f(1),.18);
  let key = brdf(albedo,metal,rough,normal,eye,sun) * tint * (g.sun.w*1.75);
  let rim = pow(1.-sat(dot(normal,eye)),4.);
  let fill = vec3f(.172,.236,.34)*(.62+.38*normal.y);
  let reflection = reflect(-eye,normal);
  let stripe = exp(-sq((reflection.y-.26)*7.));
  let frost = vec3f(.36,.655,1.)*pow(sat(dot(normal,normalize(vec3f(.78,.32,-.57)))),4.);
  var light = key*shadow+albedo*fill;
  light += frost*(albedo*.46+.14)*(.43+rim);
  light += mix(vec3f(.076),albedo,metal) * (stripe*.56+.15)*vec3f(.58,.78,1.)*(.44+rim);
  light += vec3f(.096,.233,.34)*rim*(.31+.69*nl);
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
