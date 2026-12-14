// The mouth and two broken arcs occupy separate world planes. Each has
// its own perspective, parallax and depth test against passing ships.
struct Passage {
  center: vec4f,
  axis: vec4f,
  state: vec4f,
}
@group(1) @binding(0) var<storage, read> passages: array<Passage>;
struct ApertureOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) state: vec4f,
  @location(2) @interpolate(flat) params: vec3f,
}

@vertex fn apertureVertex(@builtin(vertex_index) i: u32, @builtin(instance_index) index: u32) -> ApertureOut {
  let gate = passages[index/3u];
  let side = f32(index%3u)-1.;
  let axis = gate.axis.xyz;
  let time = select(g.screen.z,0.,g.effects.z>.5);
  let charge = gate.state.y;
  let spin = gate.state.x + time*.73 + side*1.67;
  let right = vec3f(axis.z,0.,-axis.x);
  let up = vec3f(0,1,0);
  let uv = quad(i)*1.46;
  let incline = side*(.12*sin(spin)*uv.x+.14*cos(spin)*uv.y);
  let offset = right*uv.x+up*uv.y+axis*(incline+side*(.232+.24*charge));
  let p = project(gate.center.xyz+offset*gate.center.w);
  return ApertureOut(p,uv,gate.state,vec3f(side,gate.axis.w,time));
}

fn arcLight(distance: f32, width: f32, pixel: f32) -> f32 {
  let span = max(width,.54*pixel);
  return exp(-sq(distance/span))*width/span;
}

@fragment fn apertureFragment(input: ApertureOut) -> @location(0) vec4f {
  let uv = input.uv;
  let r = length(uv);
  let pixel = max(.0001,fwidth(r));
  if (r>1.441) { discard; }
  let a = atan2(uv.y,uv.x);
  let side = input.params.x;
  let time = input.params.z;
  let seed = input.state.x;
  let charge = input.state.y;
  let spin = time*mix(1.,-1.,input.state.z);
  let phase = a+seed*.37;
  let blue = mix(vec3f(.013,.136,1.),vec3f(.29,.034,1.),input.state.w);
  let tip = mix(vec3f(.062,.712,1.),vec3f(1.,.361,.069),input.state.z);
  let hot = mix(vec3f(.627,.967,1.),vec3f(1.,.826,.369),input.state.z);

  if (side!=0.) {
    let edge = r-(1.061+.055*side);
    let sweep = phase*3.+spin*side*.73;
    let bead = pow(sat(cos(sweep*2.)),26.);
    let gap = smoothstep(-.55,.47,sin(sweep)+sin(a*15.-spin)*.24);
    let line = arcLight(edge,.0067,pixel)*1.35 + exp(-abs(edge)*42.)*.169;
    let pin = arcLight(edge-.033,.012,pixel)*bead*(1.-smoothstep(.021,.116,pixel));
    let color = mix(blue,tip,.743)*line*gap+hot*pin*1.551;
    return vec4f(color*input.params.y*(.544+.88*charge),0.);
  }

  // Differential rotation pulls the mist into the central stream. Use a
  // continuous field in Cartesian space so no polar seam forms at the rim.
  let p = vec3f(rotate(uv,2.4*r-spin*.31)*3.462,seed-spin*.156);
  let warp = noise3(p*1.47).xyz-.5;
  let mist = fbm(p+warp*.45);
  let sheet = fbm(p*3.47+warp+mist);
  let filament = exp(-abs(mist+.28*sheet-.123)*19.);
  let broken = sat(.57+mist*1.32+sheet*.64);
  let lane = r-.89-.027*mist-.017*sheet;
  let split = sin(6.*phase+2.6*mist+spin*.8);
  let rim = arcLight(lane,.018,pixel)*(.86+broken);
  let tails = arcLight(lane+.062+.036*split,.0081,pixel)*sat(.55+split);
  let fringe = exp(-abs(lane)*12.)*(.46+.851*broken+.56*filament);
  let front = sin(r*27.3+phase*3.+mist*3.9+spin*2.4);
  let wake = pow(sat(.47+.53*front),4.)*.467;
  let gas = (1.-smoothstep(.66,1.14,r))*smoothstep(.014,.506,r);
  let current = gas*(.073+wake+.58*filament)*(.22+.89*sq(broken));
  // Radial streaks converge at the center. Fade them out before they
  // become subpixel near the vanishing point or on the strategic view.
  let count = 167.;
  let cell = phase*(count/tau);
  let u = fract(cell)-.5;
  let key = hash2(vec2f(floor(cell),seed));
  let head = fract(key*7.3-spin*.436);
  let dash = exp(-abs(r-head)*22.)*sq(key)*exp(-sq(u*8.6));
  let streaks = dash*(1.-smoothstep(.009,.047,pixel/max(.03,r)))*gas;
  let source = exp(-r*6.37)*(.026+.704*charge);
  let color = hot*(rim*1.131+.58*tails+1.93*streaks+source*1.47)
    + tip*(fringe*.695+tails+current*.47)+blue*(current+fringe*.73+source);
  let gain = input.params.y*(.468+.753*charge);
  return vec4f(color*gain,.53*gas*input.params.y);
}
