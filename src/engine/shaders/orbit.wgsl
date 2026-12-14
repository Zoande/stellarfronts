// Fraction of a finite stellar disk still visible behind a circular
// foreground silhouette. Disjoint and nested disks need no trigonometry.
fn transmission(s: f32, r: f32, d: f32) -> f32 {
  if (d>=s+r) { return 1.; }
  if (d<=abs(r-s)) { return sat(1.-sq(r/s)); }
  let x = clamp((d*d + s*s - r*r)/(2.*d),-s,s);
  let y = sqrt(max(0.,s*s-x*x));
  let starArc = acos(x/s);
  let bodyArc = acos(clamp((d-x)/r,-1.,1.));
  let covered = s*s*starArc + r*r*bodyArc - d*y;
  return sat(1.-covered/(pi*s*s));
}
fn starlight(path: vec3f, distanceSq: f32, delta: vec3f, radius: f32) -> f32 {
  let z = dot(path,delta)/max(1e-8,distanceSq);
  if (z<=0. || z>=1.) { return 1.; }
  return transmission(max(.00001,g.orbit.x*z),radius,length(delta-path*z));
}
fn planetaryShadow(hit: vec3f, center: vec3f) -> f32 {
  if (g.orbit.z<.5) { return 1.; }
  let path = g.sun.xyz-hit;
  let distanceSq = dot(path,path);
  var visibility = 1.;
  for (var i=0; i<i32(g.orbit.y); i++) {
    let world = g.worlds[i];
    if (all(world.center.xyz==center)) { continue; }
    let light = starlight(path,distanceSq,world.center.xyz-hit,world.center.w);
    visibility = min(visibility,mix(1.,light,world.color.w));
  }
  return visibility;
}

// Broad reflected light from the illuminated fraction of nearby planets.
// A passing ship sees cold light above an ocean and warm light above dust.
// The alpha channel carries the unoccluded fraction of the direct beam.
fn orbitalLight(hit: vec3f, normal: vec3f, reflection: vec3f) -> vec4f {
  let path = g.sun.xyz-hit;
  let distanceSq = dot(path,path);
  var visibility = 1.;
  var bounce = vec3f(0);
  for (var i=0; i<i32(g.orbit.y); i++) {
    let world = g.worlds[i];
    let delta = world.center.xyz-hit;
    let r = world.center.w;
    let light = starlight(path,distanceSq,delta,r);
    visibility = min(visibility,mix(1.,light,world.color.w));
    let area = r*r/max(dot(delta,delta),r*r);
    if (area>.0008) {
      let direction = normalize(delta);
      let phase = sq(sat(.56-.48*dot(direction,normalize(g.sun.xyz-world.center.xyz))));
      let facing = sat(dot(direction,normal)+.32*sqrt(area));
      let highlight = pow(sat(dot(direction,reflection)),7.);
      let hue = mix(vec3f(.61),world.color.rgb,.73);
      bounce += hue*(.61*facing+.36*highlight)*area*phase*world.color.w;
    }
  }
  return vec4f(bounce,visibility);
}
