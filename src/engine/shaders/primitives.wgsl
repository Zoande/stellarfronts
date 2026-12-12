struct Stroke {
  a: vec4f,
  b: vec4f,
  color: vec4f,
}
struct StrokeOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(linear) params: vec3f,
  @location(1) color: vec4f,
}
@group(1) @binding(0) var<storage, read> lines: array<Stroke>;
@vertex fn strokeVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> StrokeOut {
  let s = lines[index];
  var a = project(s.a.xyz);
  var b = project(s.b.xyz);
  let near = g.forward.w*1.01;
  if (a.w<near && b.w<near) { return StrokeOut(vec4f(0,0,-1,1),vec3f(0),vec4f(0)); }
  if (a.w<near) { a = mix(a,b,(near-a.w)/(b.w-a.w)); }
  if (b.w<near) { b = mix(b,a,(near-b.w)/(a.w-b.w)); }
  let dir = normalize((b.xy/b.w-a.xy/a.w)*g.viewport.xy+vec2f(.000001,0));
  let corner = quad(i);
  let pos = select(a,b,corner.x>0.);
  let halfWidth = .5*s.a.w;
  let extent = halfWidth*(1.+s.b.w*6.)+.8;
  let delta = (vec2f(-dir.y,dir.x)*corner.y*extent+dir*corner.x*min(.52,halfWidth))*2./g.viewport.xy;
  return StrokeOut(pos+vec4f(delta*pos.w,0.,0.),vec3f(corner.y*extent,halfWidth,s.b.w),s.color);
}
@fragment fn strokeFragment(input: StrokeOut) -> @location(0) vec4f {
  let d = abs(input.params.x);
  let r = input.params.y;
  let glow = input.params.z;
  let a = sat(r+.5-d)*input.color.a;
  let halo = exp(-d/max(.01,r*1.96)) * glow * input.color.a;
  return vec4f(input.color.rgb*(a+halo*.52),sat(a)*(1.-sat(glow)));
}

struct Sprite {
  center: vec4f,
  color: vec4f,
  data: vec4f,
}
struct SpriteOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) @interpolate(flat) data: vec4f,
}
@group(1) @binding(0) var<storage, read> sprites: array<Sprite>;
@vertex fn spriteVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> SpriteOut {
  let s = sprites[index];
  let p = project(s.center.xyz);
  let uv = quad(i);
  let delta = uv*2.*s.center.w/g.viewport.xy;
  return SpriteOut(p+vec4f(delta*p.w,0.,0.),uv,s.color,s.data);
}
@fragment fn spriteFragment(input: SpriteOut) -> @location(0) vec4f {
  let p = input.uv;
  let r = length(p);
  let radius = input.data.y;
  let mode = i32(input.data.x);
  let c = input.color.rgb;
  let energy = input.color.w;
  var out = c*exp(-5.4*r*r);
  switch mode {
    case 0: { // Stellar markers, readable even with post bloom disabled.
      let core = 1.-smoothstep(.082,.181,r);
      let halo = .47*exp(-r*7.9)+.37*exp(-r*14.);
      let spikes = exp(-abs(p.x)*53.-abs(p.y)*4.) + exp(-abs(p.y)*57.-abs(p.x)*3.1);
      out = c*(1.07*core+halo+spikes*.184)+vec3f(.28)*core*core;
    }
    case 2: {
      let ring = 1.-smoothstep(.45,1.37,abs((r-.82)*radius));
      let ticks = step(.962,cos(atan2(p.y,p.x)*4.))*step(.72,r);
      out = c*(ring*.76+ticks+exp(-abs(r-.82)*15.)*.28);
    }
    case 3: {
      out = c*(exp(-abs(r-.75)*46.)+.38*exp(-abs(r-.71)*11.));
    }
    case 4: {
      out = c*(exp(-abs(p.x)*12.-abs(p.y)*2.)+.5*exp(-r*4.));
    }
    case 5: {
      out = c*(exp(-abs(p.y)*54.-abs(p.x)*2.1)+exp(-r*6.));
    }
    case 6: {
      let membrane = exp(-abs(r-.84)*32.);
      let h = abs(sin(29.*p.y+13.*p.x)*cos(24.*p.x));
      out = c*(membrane+.13*exp(-abs(r-.72)*8.)+step(.92,h)*.15*step(r,.84));
    }
    case 7: {
      out = c*(exp(-r*5.7)+.031*exp(-abs(p.y)*135.-abs(p.x)*2.));
    }
    default: { }
  }
  return vec4f(out * energy * (1.-smoothstep(.82,1.,r)),0.);
}
