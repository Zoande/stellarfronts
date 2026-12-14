// Reduced single-pass shaders for WebGL 2 devices. All programs use
// exactly the same camera and instance streams as the WebGPU pipelines.
export const common=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
layout(std140) uniform Scene {
  vec4 right,up,forward,screen,viewport,sun,sunlight,galaxy,dust,cloud,horizon;
  vec4 shadowX,shadowY,shadowZ,shadowOrigin,effects,lamps[16];
  vec4 orbit,worlds[32];
};
uniform sampler3D noiseMap;
const float pi=3.141592654;
float sq(float a){return a*a;}
float sat(float a){return clamp(a,0.,1.);}
// Disk overlap approximation for compatibility mode. Match the limits
// of complete and annular eclipses, then interpolate across the penumbra.
vec4 orbitalLight(vec3 hit,vec3 N,vec3 receiver,bool surface) {
  vec3 path=sun.xyz-hit;
  float pathSq=max(.00001,dot(path,path));
  float visibility=1.;
  vec3 bounce=vec3(0);
  for(int i=0;i<16;i++){
    if(i>=int(orbit.y))break;
    vec4 b=worlds[2*i],t=worlds[2*i+1];
    if(surface && all(equal(b.xyz,receiver)))continue;
    vec3 delta=b.xyz-hit;
    float z=dot(delta,path)/pathSq;
    if(z>0. && z<1.){
      float s=max(.00001,orbit.x*z);
      float gap=length(delta-path*z);
      float coverage=min(1.,sq(b.w/s))*(1.-smoothstep(abs(b.w-s),b.w+s,gap));
      visibility=min(visibility,1.-coverage*t.w);
    }
    if(!surface){
      float area=sq(b.w)/max(dot(delta,delta),sq(b.w));
      vec3 direction=normalize(delta);
      float phase=sq(sat(.56-.48*dot(direction,normalize(sun.xyz-b.xyz))));
      float facing=sat(dot(direction,N)+.32*sqrt(area));
      bounce+=mix(vec3(.61),t.rgb,.73)*(.61*facing)*area*phase*t.w;
    }
  }
  return vec4(bounce,visibility);
}
float hash(vec2 p) {
  vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
vec3 noise3D(vec3 p){return textureLod(noiseMap,(p+.5)/64.,0.).rgb;}
float n(vec3 p){return noise3D(p).x*2.-1.;}
const mat3 twist=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p){
  vec3 a=twist*p*2.03+9.73;
  vec3 b=twist*a*2.04+8.53;
  vec3 c=twist*b*2.01+3.19;
  return dot(vec4(n(p),n(a),n(b),n(c)),vec4(.57,.29,.145,.0725));
}
vec3 film(vec3 x){
  x=max(x,vec3(0));
  return pow(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.),vec3(.4545));
}
vec4 project(vec3 p){
  float w=dot(p,forward.xyz);
  return vec4(dot(p,right.xyz)/right.w,dot(p,up.xyz)/up.w,2.*forward.w-w,w);
}
vec3 ray(vec2 coord){
  vec2 ndc=coord/screen.xy*2.-1.;
  return normalize(forward.xyz+right.xyz*ndc.x*right.w+up.xyz*ndc.y*up.w);
}
`;
export const attributes=`
layout(location=4) in vec4 i0;
layout(location=5) in vec4 i1;
layout(location=6) in vec4 i2;
layout(location=7) in vec4 i3;
layout(location=8) in vec4 i4;
#ifndef MESH
layout(location=0) in vec2 vertexCorner;
vec2 corner(){return vertexCorner;}
#endif
`;

const sky=`
float pinpoints(vec3 d,float density,float cutoff){
  vec2 cell=d.xy/max(abs(d.z),.001);
  if(abs(d.x)>max(abs(d.y),abs(d.z)))cell=d.yz/abs(d.x)+3.5;
  else if(abs(d.y)>abs(d.z))cell=d.zx/abs(d.y)+7.5;
  cell*=density;
  vec2 id=floor(cell);
  float h=hash(id);
  vec2 r=vec2(hash(id+7.13),hash(id+1.314));
  vec2 uv=fract(cell)-(.15+.7*r);
  float size=max(.00032,up.w*1.07/screen.y)*density;
  float power=pow(sat((h-cutoff)/(1.-cutoff)),6.);
  float dd=dot(uv,uv)/sq(size);
  return step(cutoff,h)*((.168+1.12*power)*exp(-dd)+.012*power*exp(-dd*.13));
}
// Approximate the length of the view through the disk without allocating
// a second map in compatibility mode. The direction to the core is exact.
vec3 stellarBand(vec3 dir,float broad,float fractures,vec3 warp){
  vec3 center=-vec3(horizon.x,0.,horizon.y)/750.;
  float along=max(0.,dot(center,dir));
  vec3 delta=center-dir*along;
  float rho=length(delta*vec3(1.,2.15,1.276)),r=length(delta);
  vec3 gold=mix(vec3(1.,.303,.082),vec3(1.,.794,.49),exp(-r*7.9));
  vec3 core=gold*(.139*exp(-rho*7.7)+.75*exp(-rho*19.7)+1.55*exp(-r*86.))
    *smoothstep(0.,.21,length(center))*dust.y;
  float alt=dir.y+broad*.063+warp.x*.036+fractures*.027;
  if(abs(alt)>.631)return core;
  vec3 p=vec3(horizon.x*.048,3.8,horizon.y*.048)+dir*21.954+warp*.764;
  float scatter=fbm(p+fractures*.514);
  float ridge=fbm(twist*(6.182*p+1.12*scatter+2.35*fractures));
  float billows=.412*broad+.49*fractures+.53*scatter+.393*ridge;
  float soot=smoothstep(-.018,.42,billows+.24*warp.z);
  float h=abs(alt+.045*scatter+.012*ridge);
  float lane=exp(-h*16.);
  float light=sq(sat(.743+billows*.611));
  vec3 tint=mix(vec3(.133,.581,1.),vec3(.961,.247,.184),smoothstep(-.19,.13,scatter+warp.z));
  vec2 start=horizon.xy/vec2(750,500),ray2=dir.xz*vec2(1.,1.5);
  float b=dot(start,ray2),d=dot(ray2,ray2);
  float reach=(sqrt(max(0.,b*b+(1.15-dot(start,start))*d))-b)/max(.001,d);
  float thickness=exp(-h*7.)*sat(reach*.737);
  vec3 blue=mix(vec3(.079,.193,.426),vec3(.362,.171,.414),smoothstep(-.22,.19,warp.z));
  vec3 halo=(blue*thickness*.289+tint*lane*.104)*(.234+light*1.54);
  float laneDust=exp(-h*54.)*smoothstep(-.26,.224,billows-.19*warp.y);
  float obscured=sat(.243*thickness+.78*soot*exp(-h*6.)+.57*laneDust);
  return (core+halo*(1.-smoothstep(.32,.626,abs(alt))))*(1.-.921*obscured);
}
vec3 space(vec3 dir){
  if(viewport.w>.5)return mix(vec3(.002,.003,.009),vec3(.012,.036,.061),sat(dot(dir,forward.xyz)));
  vec3 p=dir*3.4+vec3(8,3,1)+dust.w*.028+vec3(horizon.x,0.,horizon.y)*(.00036*horizon.z);
  vec3 bend=noise3D(p*1.37)-.5;
  float haze=fbm(p+bend*.44);
  float arc=dot(dir,normalize(vec3(-.37,.54,-.58)))+.24+haze*.14;
  float structure=fbm((p+.34*bend+.22*haze)*5.);
  float edge=abs(arc+structure*.095);
  vec3 hue=mix(vec3(.026,.216,.338),vec3(.425,.143,.061),smoothstep(-.05,.15,structure+haze*.2));
  float light=1.35*sq(sat(.47+1.54*haze-.514*structure));
  float band=exp(-abs(arc)*6.);
  vec3 c=vec3(.0019,.0038,.010)+(.021+.33*exp(-edge*18.)+.13*band)*hue*light*(1.-.89*exp(-edge*71.));
  c+=vec3(.002,.004,.012)*sat(.49+2.*haze);
  if(horizon.z>0.)c+=horizon.z*(1.-.41*cloud.w)*stellarBand(dir,haze,structure,bend);
  if(viewport.z>.5)c+=vec3(.667,.816,1.)*(pinpoints(dir,207.,.957)*(.123+band*.258)+pinpoints(dir,64.,.958)*.638);
  return c;
}
`;
export const skyVertex=`void main(){ gl_Position=vec4(corner(),-1,1); }`;
export const skyFragment=sky+`
uniform highp sampler2D frontier;
out vec4 outColor;
void main(){
  vec3 dir=ray(gl_FragCoord.xy);
  vec3 c=space(dir);
  if(dust.x>0.){
    vec3 core=vec3(0);
    if(dust.y>.5){
      vec3 axis=vec3(1.,2.15,1.276),view=normalize(dir*axis);
      vec3 center=galaxy.xyz*axis/(750.*galaxy.w);
      float rho=length(center-view*max(0.,dot(view,center)));
      float circ=length(galaxy.xyz-dir*max(0.,dot(dir,galaxy.xyz)))/(750.*galaxy.w);
      vec3 gold=mix(vec3(1.,.339,.116),vec3(1.,.811,.526),exp(-circ*9.));
      core=gold*(.314*exp(-rho*7.7)+1.62*exp(-rho*19.7)+5.9*exp(-circ*86.))*
        smoothstep(0.,.21,length(galaxy.xyz)/(750.*galaxy.w));
    }
    vec3 disk=vec3(0);
    float d=galaxy.y/(abs(dir.y)<.0001?.0001:dir.y);
    vec2 p=(dir*d-galaxy.xyz).xz/(vec2(750,500)*galaxy.w);
    float r=length(p);
    if(d>0. && r<1.17){
      // A single, analytic approximation of the layered WebGPU field.
      float field=fbm(vec3(p*3.86,1.4));
      float t=atan(p.y,p.x),a=t-2.16*r+.054*field;
      vec2 base=vec2(r*cos(a),r*sin(a));
      vec3 k=vec3(r*cos(t-4.59*r),r*sin(t-4.59*r),.8);
      vec3 warp=noise3D(vec3(base*11.,4.7))-.5;
      float loose=fbm(vec3(base*6.86,.8)+warp*.51);
      float broad=fbm(k*12.7+.51*loose+warp*.37);
      float node=fbm(k*36.+broad*.67+warp*.76);
      float fluff=fbm(vec3(p*48.,7.14)+warp*.87);
      float flame=fbm(vec3(base*91.,1.)+1.16*node+.61*broad+1.76*fluff);
      float flow=.62*field+.53*loose+.19*broad+.13*node+.074*flame+.25*fluff;
      float phase=(t-(r-.25)/.67*2.5*pi+flow)*4.;
      float arm=.5+.5*cos(phase);
      float spur=.5+.5*cos(2.*t-12.*r+flow*4.65+.6*flame);
      float bridges=sq(spur)*sat(.55+loose+warp.x*.81);
      float outer=1.-smoothstep(.82,1.12,r+flow*.143);
      float mass=(.026+.395*sq(arm)+.25*bridges)*outer*
        (.036+.75*sq(sat(.376+broad*.67+node*.36+.37*loose+.45*flame+.46*fluff)));
      float lane=.5+.5*cos(phase-1.11+.57*node+.56*flame);
      float soot=.41*loose+.49*broad+.34*node+.54*flame+.32*fluff;
      float veil=smoothstep(.04,.47,soot+.26*sq(lane))*outer*smoothstep(.008,.061,r);
      vec3 blue=mix(vec3(.125,.541,1.),vec3(.35,.293,.943),sat(.51+field*2.13+warp.y*.57));
      vec3 hue=mix(vec3(.967,.345,.162),blue,smoothstep(.12,.52,r+loose*.206));
      vec3 clouds=hue*mass*(.731+exp(-abs(.21*broad+.26*flame+node)*18.)*.75+.55*flame);
      float knots=smoothstep(.37,.69,node+.67*warp.y+.61*flame);
      vec3 hot=mix(vec3(1.,.092,.138),vec3(.559,.863,1.),smoothstep(-.17,.23,loose+.52*warp.x));
      vec3 light=clouds+hot*sq(knots)*(.042+.28*arm+.28*bridges)*outer;
      vec2 cluster=(p+.009*dir.xz/max(.09,abs(dir.y)))*vec2(342.,218.);
      vec2 local=fract(cluster)-.5;
      float sparkle=4.23*smoothstep(.71,1.,hash(floor(cluster)))*exp(-dot(local,local)*33.);
      disk=light*(1.28+sparkle*smoothstep(97.,316.,d/galaxy.w))*
        smoothstep(.018,.19,r)*(1.-.77*veil);
      core*=1.-veil*.91;
    }
    c+=(core+disk)*dust.x*horizon.w;
  }
  if(effects.w>.5 && abs(dir.y)>.001){
    float d=galaxy.y/dir.y;
    vec2 uv=(dir*d-galaxy.xyz).xz/(vec2(textureSize(frontier,0))*galaxy.w)+.5;
    if(d>0. && all(greaterThan(uv,vec2(0))) && all(lessThan(uv,vec2(1)))){
      vec4 t=textureLod(frontier,uv,0.);
      float dist=(t.a-.5)*18.,w=clamp(d*2.*up.w/(galaxy.w*viewport.y),.1,2.1);
      float edge=1.-smoothstep(.31*w,.94*w+.19,abs(dist));
      float glow=.119*exp(-abs(dist)/(w*1.42+.45));
      c+=t.rgb*t.rgb*(.62*edge+glow+.048*smoothstep(-w,w,dist))*dust.x;
    }
  }
  outColor=vec4(film(c),1);
}
`;

export const cloudVertex=`
flat out vec4 sphere,tint,second;
flat out float seed;
void main(){
  sphere=i0;tint=i1;second=i2;seed=i3.x;
  vec4 p=project(i0.xyz);
  vec2 uv=corner();
  if(p.w>i0.w*1.2){
    vec2 size=i0.w*(1./vec2(right.w,up.w)+abs(p.xy/p.w))/(p.w-i0.w);
    uv=clamp(p.xy/p.w+uv*size,-1.,1.);
  }
  gl_Position=vec4(uv,-1.,1.);
}
`;
export const cloudFragment=`
flat in vec4 sphere,tint,second;
flat in float seed;
out vec4 outColor;
void main(){
  vec3 shape=vec3(1,1.72,1);
  vec3 d=normalize(ray(gl_FragCoord.xy)*shape);
  vec3 p=-sphere.xyz*shape/sphere.w;
  float b=dot(-p,d);
  float disc=1.-sq(length(cross(p,d)));
  if(disc<=0.||b+sqrt(disc)<=0.)discard;
  float start=max(0.,b-sqrt(disc)),end=b+sqrt(disc),stepSize=(end-start)*.2;
  vec3 sum=vec3(0);
  float trans=1.;
  vec3 offset=vec3(seed,3.,screen.z*.006);
  vec3 shear=normalize(vec3(.64*sin(seed),1.,.51*cos(seed*1.32)));
  for(int i=0;i<5;i++){
    vec3 x=p+d*(start+(float(i)+.51)*stepSize);
    vec3 breeze=noise3D(x*2.176+offset)-.5;
    vec3 warp=x+breeze*.639;
    float band=dot(shear,warp);
    float envelope=1.-smoothstep(.42,.979,dot(x,x));
    float mass=envelope*sat(1.21-1.45*(dot(warp,warp)+.76*band*band)+.84*breeze.y);
    vec3 v=(x+shear*.421*band)*2.87+offset;
    vec3 eddy=noise3D(v*1.55)-.5;
    float m=fbm(v+.49*eddy+.69*breeze);
    float light=smoothstep(-.21,.294,breeze.z+.374*m+.51*eddy.z);
    vec3 hue=mix(tint.xyz,second.xyz,light);
    float thread=exp(-abs(m-.163+.253*breeze.x+.13*eddy.y)*28.);
    float dust=smoothstep(.193,.47,m+.22*eddy.x);
    vec3 emission=hue*hue*(.31+.31*m+.203*thread)*(1.-.938*dust);
    if(second.w==2.)emission*=.466;
    if(second.w==5.)emission+=mix(vec3(1.,.411,.18),vec3(.311,.566,1.),light)*sq(sat(m*3.93+breeze.y*.61-.61));
    if(second.w==3.||second.w==6.)emission+=second.xyz*exp(-abs(m+.16*eddy.z)*79.)*(.46+sq(sin(screen.z+seed)));
    float mist=mass*(sat(.106*mass+.25+m*1.57+.435*breeze.z)+.122*thread);
    float alpha=1.-exp(-mist*stepSize*3.47);
    sum+=trans*alpha*emission;
    trans*=1.-alpha;
  }
  vec3 middle=p+d*mix(start,end,.577);
  vec3 billow=middle*6.37+offset+(noise3D(middle*5.+offset)-.5)*.81;
  float curtain=fbm(billow),fold=fbm(billow*2.61+curtain*1.262);
  float vein=exp(-abs(fold+curtain*.223)*21.);
  sum*=(.73+.56*vein+.78*fold)*(1.-.906*smoothstep(.084,.576,curtain+fold*.333));
  outColor=vec4(film(sum)*tint.a,(1.-trans)*tint.a);
}
`;

export const bodyVertex=`
flat out vec4 sphere,data,tint,axis;
void main(){
  sphere=i0;data=i1;tint=i2;axis=i3;
  gl_Position=vec4(i4.xy+corner()*i4.zw,-1,1);
}
`;
const ringDensity=`float rings(float r,float footprint){
  float w=min(.081,footprint);
  float bands=fbm(vec3(r*22.,data.y,.13*r))*(1.-smoothstep(.017,.168,footprint));
  float fine=n(vec3(r*195.,data.y,0))*(1.-smoothstep(.0012,.012,footprint));
  float gap=(1.-smoothstep(.012,.025+w,abs(r-.68)))*(.033/(.033+w));
  float crack=(1.-smoothstep(.002,.008+w,abs(r-.43)))*(.012/(.012+w));
  float density=sat(.469+.223*smoothstep(.17,.37,r)+.43*bands+.174*fine);
  return density*smoothstep(-w,.061+w,r)*(1.-smoothstep(.88-w,1.+w,r))*(1.-gap-.82*crack);
}
`;
export const bodyFragment=sky+`
flat in vec4 sphere,data,tint,axis;
out vec4 outColor;
vec3 local(vec3 nrm,float angle){
  vec3 z=normalize(cross(vec3(1,0,0),axis.xyz));
  vec3 x=cross(axis.xyz,z);
  vec2 f=vec2(dot(nrm,x),dot(nrm,z));
  float s=sin(angle),c=cos(angle);
  return vec3(c*f.x-s*f.y,dot(nrm,axis.xyz),s*f.x+c*f.y);
}
`+ringDensity+`
void main(){
  vec3 dir=ray(gl_FragCoord.xy);
  vec3 center=sphere.xyz/sphere.w;
  float impact=length(cross(center,dir));
  float d=dot(center,dir);
  if(d<0.)discard;
  float hit=d-sqrt(max(0.,1.-impact*impact));
  vec3 norm=normalize(dir*hit-center);
  float time=screen.z;
  vec3 seed=vec3(data.y,4.291,8.75);
  vec3 rgb=vec3(0);
  float alpha=0.;
  float depth=0.;
  int kind=int(data.x);
  float edge=max(.0001,d*2.*up.w/screen.y);
  float mask=1.-smoothstep(1.-edge,1.+edge,impact);
  if(kind<0){
    if(kind==-11){
      vec3 tangent=normalize(dir*d-center+vec3(.000001));
      float x=dot(tangent,right.xyz)*impact;
      float y=dot(tangent,up.xyz)*impact+.134*x;
      float orbit=length(vec2(x,y*4.4));
      float disk=exp(-abs(y)*5.)*smoothstep(.44,1.,impact)*(1.-smoothstep(2.,5.,orbit));
      float arc=exp(-abs(impact-1.08)*11.);
      float streak=.414+.586*sat(.53+fbm(vec3(orbit*21.,time*.057,data.y)));
      rgb=vec3(1,.379,.109)*(disk*streak*2.2+arc*.53)*(1.+sat(x));
      rgb+=vec3(1.,.823,.614)*exp(-abs(impact-1.)*83.)*2.1;
      rgb+=space(normalize(dir-tangent*.238/max(.76,impact)))*(1.-mask);
      alpha=1.-smoothstep(4.,6.,impact);
    }else{
      bool remnant=kind==-9||kind==-10;
      bool giant=kind==-7;
      if(impact>(remnant?15.8:4.8))discard;
      vec3 p=local(norm,time*.021+axis.w);
      float f=fbm(p*(giant?2.54:6.)+seed+time*.033)+.47*fbm(p*37.+seed);
      float surface=sat(.49+.84*f+.19*n(p*94.+seed));
      float rim=exp(-31.*abs(impact-1.));
      vec3 base=pow(tint.xyz,vec3(2.24));
      if(kind==-1)base=vec3(.09,.36,1.);
      if(kind==-4)base=vec3(1.,.51,.103);
      if(kind==-5)base=vec3(1.,.265,.028);
      if(kind==-6||giant)base=vec3(1.,giant?.13:.058,.016);
      vec3 hot=mix(base,vec3(1),.533*smoothstep(.64,1.,surface));
      float mu=sqrt(max(0.,1.-impact*impact));
      rgb=hot*(.14+surface*surface*3.57)*mix(.49,1.,mu)*mask;
      float plume=sat(.48+f+.16*n(p*41.+seed));
      float corona=exp(-max(0.,impact-1.)*(8.91-3.89*plume)*(giant?.74:1.));
      rgb+=base*(.67*rim+.49*corona*plume)*(1.-mask);
      rgb+=base*max(0.,f)*rim*.91;
      if(kind==-8){
        float band=fbm(p*vec3(3.,16.,3.)+seed+f*.79);
        rgb=mix(vec3(.032,.009,.02),vec3(.62,.061,.014),sat(band+.48*surface+.082))*mask;
        rgb+=base*.06*rim;
      }
      if(remnant){
        bool beacon=kind==-10;
        vec3 a=normalize(axis.xyz+(beacon?.683:.137)*vec3(cos(time*.61+data.y-1.837),0,sin(time*.61+data.y-1.837)));
        vec3 across=cross(a,dir);
        vec3 side=across/max(.00001,length(across));
        vec3 offset=dir*d-center;
        vec2 uv=vec2(dot(offset,side),dot(offset,cross(dir,side)));
        float perpendicular=abs(uv.x);
        float beam=exp(-sq(perpendicular/(.041+.043*impact)));
        float glow=exp(-perpendicular/(.11+.17*impact));
        float jets=(beam*2.7+.61*glow)*exp(-impact*(beacon?.16:.86));
        float l=log(1.+impact),t=atan(uv.y,uv.x)+1.55*l-time*.041;
        float swirl=fbm(vec3(cos(t)*l,sin(t)*l,impact*.071)*4.73+data.y);
        float lanes=exp(-abs(cos(2.*t+swirl*1.72))*4.7);
        float wind=sq(sat(.48+1.53*swirl))*(.16+.86*lanes);
        vec3 mist=mix(vec3(.041,.34,1.),vec3(.814,.116,1.),smoothstep(4.,12.,impact+swirl*4.));
        vec3 gas=vec3(.372,.512,1.)*jets+mist*wind*(beacon?.52:.113);
        if(!beacon){
          float shell=impact*impact*impact/max(.001,sq(uv.x));
          gas+=vec3(.064,.63,.982)*exp(-abs(shell-3.51-.25*swirl)*3.2);
        }
        rgb=vec3(.19,.62,1.)*(1.71+surface)*mask;
        rgb+=(gas*(1.-smoothstep(10.,15.8,impact))+vec3(.079,.482,1.)*corona)*(1.-mask);
      }
      alpha=mask;
    }
  }else{
    vec3 L=normalize(sun.xyz-sphere.xyz);
    float nl=dot(L,norm),day=smoothstep(-.263,.491,nl);
    float fresnel=pow(1.-sat(dot(norm,-dir)),3.);
    bool giant=kind==1||kind==9;
    vec3 p=local(norm,axis.w+time*(giant?.026:.011));
    vec3 v=p*3.7+seed;
    float land=fbm(v+.52*(noise3D(v*1.57)-.5))+.24*fbm(v*4.12);
    float detail=fbm(v*8.14);
    float sea=0.,clouds=0.;
    vec3 albedo=tint.xyz;
    if(giant){
      float phase=data.y+1.314;
      vec3 eye=normalize(vec3(-sin(phase),-.31,cos(phase)))*(kind==1?1.:-1.);
      vec3 east=vec3(cos(phase),0,sin(phase));
      vec3 dv=p-eye;
      vec2 uv=vec2(dot(dv,east),dot(dv,cross(east,eye))*1.76);
      float r=length(uv);
      float spot=1.-smoothstep(.20,.41,length(dv));
      float a=exp(-19.*r*r)*5.1;
      float wrap=uv.x*sin(a)+uv.y*(cos(a)-1.);
      float belt=p.y+.047*land+.013*detail+spot*wrap*.55;
      float bands=.41*sin(37.*belt)+.241*sin(92.*belt)+.087*sin(329.*belt);
      albedo=mix(tint.rgb*.126,kind==1?vec3(1,.781,.56):vec3(.418,.858,1.),sat(.553+bands+.3*land+.21*detail));
      albedo=mix(albedo,kind==1?vec3(.637,.135,.041):vec3(.012,.116,.202),spot*(1.-smoothstep(.074,.21,r+detail*.061)));
      albedo+=spot*vec3(.22,.23,.25)*exp(-abs(r+.024*detail-.192)*91.);
    }else{
      float coast=kind==6?-.083:kind==7?.126:.014;
      bool wet=kind==5||kind==6||kind==7||kind==11;
      float elevation=sat(.49+1.21*land+.42*detail);
      if(wet){
        sea=1.-smoothstep(coast-.017,coast+.017,land);
        vec3 ground=kind==5?vec3(.169,.315,.094):kind==6?vec3(.022,.196,.084):
          kind==7?vec3(.089,.236,.123):vec3(.237,.301,.288);
        vec3 water=kind==7?vec3(.008,.066,.049):vec3(.007,.036,.111);
        albedo=ground*(.71+.741*land+.467*detail);
        albedo=mix(albedo,water+vec3(.01,.211,.184)*exp(-abs(land-coast)*16.),sea);
        float ice=kind==11?.497:kind==6?.982:.844;
        float polar=smoothstep(ice-.11,ice+.07,abs(p.y)+land*.211);
        albedo=mix(albedo,vec3(.817,.903,.97),polar);
      }else if(kind==2){
        float ice=abs(n(v*1.41)+.29*detail);
        float line=exp(-ice*21.);
        albedo=mix(vec3(.091,.231,.381),vec3(.821,.913,1.),sat(elevation+.31));
        albedo=mix(albedo,vec3(.009,.058,.159),line);
      }else if(kind==3){
        albedo=mix(vec3(.654,.396,.211),vec3(.186,.064,.043),elevation);
        albedo=mix(albedo,vec3(.766,.644,.393),1.-smoothstep(-.42,-.19,land));
        sea=1.-smoothstep(-.49,-.41,land);
        albedo=mix(albedo,vec3(.021,.291,.229),sea);
      }else if(kind==4){
        albedo=mix(vec3(.167,.095,.089),vec3(.557,.236,.124),elevation);
      }else if(kind==8){
        float scar=abs(p.y-.243*n(v*.681)+.138*land+.047*detail);
        albedo=mix(vec3(.111,.032,.011),vec3(.669,.227,.098),elevation);
        albedo*=.26+.74*smoothstep(.007,.044,scar);
        albedo+=vec3(.306,.193,.117)*exp(-abs(scar-.057)*71.);
        albedo=mix(albedo,vec3(.841,.896,.937),smoothstep(.781,.949,abs(p.y)+.11*detail));
      }else if(kind==10){
        float wave=dot(p,vec3(53.,79.,-41.))+n(v*1.49)*34.8+detail*5.57;
        float sand=sin(wave+.811*sin(wave))*(1.-smoothstep(.003,.012,edge));
        albedo=mix(vec3(.347,.163,.039),vec3(.99,.722,.371),elevation)*(.92+.103*sand);
      }else{
        vec3 cell=v*2.7;
        float d=distance(fract(cell),.32+.36*noise3D(floor(cell)))/.271;
        float crater=.47*exp(-sq((d-1.)*7.))-.37*(1.-smoothstep(.53,1.,d));
        albedo=mix(vec3(.123,.101,.084),vec3(.493,.476,.442),elevation)*(1.+crater);
      }
      if(wet||kind==2||kind==4){
        float storm=fbm(local(norm,axis.w+time*.019)*5.31+seed+8.13+.272*detail);
        clouds=smoothstep(.071,.558,storm+detail*.36+(kind==4?.211:0.))*.773;
        albedo=mix(albedo,kind==4?vec3(.711,.437,.241):vec3(1.),clouds);
      }
    }
    float eclipse=orbit.z>.5?orbitalLight(sphere.xyz+norm*sphere.w,norm,sphere.xyz,true).w:1.;
    rgb=albedo*(.026+(.062+max(0.,nl)*1.21)*eclipse)*mix(sunlight.rgb,vec3(1),.491);
    rgb+=vec3(.881,.836,.738)*pow(sat(dot(normalize(L-dir),norm)),124.)*sea*(1.-clouds)*eclipse;
    float city=smoothstep(.482,.699,n(v*61.)*.36+fbm(v*4.33)+.32*data.z);
    rgb+=vec3(1,.513,.129)*city*data.z*(1.-day)*(1.-sea)*(1.-clouds);
    if(kind!=0)rgb+=tint.rgb*fresnel*(.09+.84*day*eclipse);
    rgb*=mask;
    alpha=mask;
    if(kind!=0)rgb+=tint.xyz*exp(-abs(1.-impact)*54.)*(.018+day*.349);
    if((kind==2||kind==5||kind==6||kind==9||kind==11)&&edge<.046&&impact<1.047&&day<1.){
      vec3 air=local((dir*(d-sqrt(max(0.,1.074-impact*impact)))-center)/1.036,axis.w+time*.011);
      vec3 u=vec3(normalize(air.xz+vec2(.0001))*3.337,data.y+time*.039);
      float drift=.035*fbm(u*2.61)+.061*n(u)+.014*n(u*6.4);
      float fold=abs(air.y)-.803-drift-sin(data.y+u.y*.629)*.063;
      float strength=sat(.49+fbm(u*1.14)+n(u*13.71)*.181);
      vec3 gas=mix(vec3(.021,.826,.401),vec3(.317,.131,.738),smoothstep(-.018,.032,fold));
      rgb+=gas*exp(-abs(fold)*52.)*strength*(1.-day)*(1.-smoothstep(1.,1.047,impact));
    }
    if(tint.w>1.24){
      float span=tint.w-1.24;
      float angle=dot(axis.xyz,L);
      if(mask>0. && abs(angle)>.0001){
        float t=-dot(norm,axis.xyz)/angle;
        if(t>0.){
          float r=(length(norm+L*t)-1.24)/span;
          float density=rings(r,.007+.57*edge/abs(angle));
          rgb*=exp(-density*min(3.43,1.14/abs(angle)));
        }
      }
    }
  }
  if(mask>.5 && depth==0.)depth=hit;
  gl_FragDepth=depth>0.?sat(forward.w/(depth*sphere.w*dot(dir,forward.xyz))):0.;
  outColor=vec4(film(rgb)*data.w,alpha*data.w);
}
`;

// As on WebGPU, draw both halves of a finite ring volume only after the
// opaque models. This backend works in film-mapped, premultiplied colours.
export const ringVertex=bodyVertex;
export const ringFragment=`
flat in vec4 sphere,data,tint,axis;
out vec4 outColor;
`+ringDensity+`
vec4 chord(vec3 dir,vec3 center,float lo,float hi,float halfWidth){
  float t=.5*(lo+hi);
  vec3 q=dir*t-center;
  float r=length(q);
  float slope=dot(axis.xyz,dir);
  float rise=slope*(hi-lo)/halfWidth;
  float h=dot(axis.xyz,q)/halfWidth;
  float column=.75*(hi-lo)/halfWidth*sat(1.-h*h-rise*rise/12.);
  float radial=dot(q,dir)/max(.001,r);
  float pixel=t*2.*up.w/screen.y*length(vec2(1.,radial/max(.001,abs(slope))));
  float span=tint.w-1.24;
  float footprint=max(.00001,max(pixel,(hi-lo)*abs(radial)*.051)/span);
  float density=rings((r-1.24)/span,footprint);
  float unresolved=mix(.029,1.,smoothstep(.018,.445,t));
  float a=1.-exp(-density*min(3.15,.85*column)*unresolved);
  vec3 L=normalize(sun.xyz-sphere.xyz);
  float shade=dot(q,L)<0.?.022+.978*smoothstep(1.-.086*r,1.+.086*r,length(cross(q,L))):1.;
  if(orbit.z>.5)shade*=.023+.977*orbitalLight(sphere.xyz+q*sphere.w,axis.xyz,sphere.xyz,true).w;
  vec3 low=int(data.x)==9?vec3(.041,.107,.166):vec3(.142,.092,.057);
  vec3 high=int(data.x)==9?vec3(.715,.883,.993):vec3(.958,.812,.613);
  vec3 rgb=mix(low,high,density)*shade*(.41+.71*sqrt(abs(dot(axis.xyz,L))));
  return vec4(film(rgb),1.)*a;
}
void main(){
  vec3 dir=ray(gl_FragCoord.xy),center=sphere.xyz/sphere.w;
  float d=dot(dir,center);
  vec3 miss=center-dir*d;
  float impact2=dot(miss,miss);
  float outer2=sq(tint.w)-impact2;
  if(outer2<=0.)discard;
  float width=clamp(1.16*d*up.w/screen.y,.0053,.036);
  float slope=dot(dir,axis.xyz);
  float inv=1./(slope>=0.?max(.0000001,slope):min(-.0000001,slope));
  float plane=dot(center,axis.xyz)*inv;
  float spread=width*abs(inv);
  float lo=max(max(0.,d-sqrt(outer2)),plane-spread);
  float hi=min(d+sqrt(outer2),plane+spread);
  if(hi<=lo)discard;
  float hole=sqrt(max(0.,sq(1.24)-impact2));
  float end=min(hi,d-hole);
  vec4 result=vec4(0);
  float depth=(lo+end)*.5;
  if(end>lo)result=chord(dir,center,lo,end,width);
  float back=max(lo,d+hole);
  if(hi>back && (impact2>=1. || d<0.)){
    if(result.a<.001)depth=(back+hi)*.5;
    result+=chord(dir,center,back,hi,width)*(1.-result.a);
  }
  if(result.a<.0001)discard;
  gl_FragDepth=sat(forward.w/max(.000001,depth*sphere.w*dot(dir,forward.xyz)));
  outColor=result*data.w;
}
`;

export const meshVertex=`
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
layout(location=3) in vec3 surface;
out vec3 localPos,relativePos,nrm,material;
out vec2 plate;
out vec4 alloy;
void main(){
  mat3 basis=mat3(i0.xyz,i1.xyz,i2.xyz);
  relativePos=basis*position+i3.xyz;
  nrm=normalize(basis*normal);
  localPos=position;
  vec3 axis=abs(normal);
  plate=axis.y>max(axis.x,axis.z)?position.xz:(axis.x>axis.z?position.zy:position.xy)*vec2(1.,1.73);
  material=mix(color,i4.xyz,surface.z);
  alloy=vec4(surface.xy,i3.w,i4.w);
  gl_Position=project(relativePos);
}
`;
export const meshFragment=`
in vec3 localPos,relativePos,nrm,material;
in vec2 plate;
in vec4 alloy;
out vec4 outColor;
void main(){
  vec3 eye=normalize(-relativePos),N=normalize(nrm);
  vec3 L=normalize(sun.xyz-relativePos);
  float k=alloy.x;
  vec2 uv=plate*vec2(1.967,1.076);
  vec2 size=vec2(.51,.93);
  vec2 w=max(fwidth(uv)*size,vec2(.0001));
  uv.y+=.61*hash(vec2(floor(uv.x),6.59));
  float keyId=hash(floor(uv)+.89);
  uv=fract(uv);
  vec2 edge=min(uv,1.-uv)*size;
  vec2 seams=(1.-smoothstep(-.32*w,.008+.55*w,edge))*min(vec2(1.),.014/w);
  float seal=max(seams.x,seams.y);
  float grime=.171*exp(-min(edge.x,edge.y)*26.);
  float hatch=step(.723,keyId)*(1.-smoothstep(.004,.016+max(w.x,w.y),max(abs(uv.x-.251)-.103,abs(uv.y-.123)-.029)));
  float amount=(1.-smoothstep(.016,.09,length(fwidth(localPos))))*step(alloy.y,.1);
  float detail=mix(1.,(.829+.221*keyId)*(1.-sat(.929*seal+grime+.763*hatch)),amount);
  float soot=smoothstep(.03,.61,alloy.z)*smoothstep(.54,.91,fbm(localPos*2.7)*.8+alloy.z);
  vec3 albedo=material*detail*(1.-.91*soot);
  float glaze=smoothstep(.49,.76,min(albedo.r,min(albedo.g,albedo.b)));
  albedo*=mix(vec3(1),vec3(.813,.733,.654),glaze);
  float nl=sat(dot(L,N));
  vec4 surroundings=orbitalLight(relativePos,N,vec3(0),false);
  vec3 key=mix(sunlight.rgb,vec3(1),.18)*sun.w*.467*surroundings.w;
  float spec=pow(sat(dot(normalize(eye+L),N)),45.+k*59.);
  float rim=pow(1.-sat(dot(eye,N)),3.);
  vec3 color=albedo*(vec3(.123,.156,.223)*(.68+.32*N.y)+nl*key*(1.-.71*k)+surroundings.rgb);
  float reflection=reflect(-eye,N).y;
  float stripe=exp(-sq((reflection-.26)*7.));
  color+=mix(vec3(.054),albedo,k)*vec3(.49,.749,1.)*(stripe*.58+.083)*(.39+rim);
  color+=mix(vec3(.085),albedo,k)*spec*key*4.;
  color+=vec3(.093,.226,.398)*rim*(.421+nl);
  color+=material*alloy.y+vec3(.049,.738,1.)*alloy.w*(.426+rim);
  color+=vec3(.952,.119,.024)*soot*smoothstep(.34,.701,n(localPos*3.));
  for(int i=0;i<8;i++){
    if(i>=int(effects.y))break;
    vec4 lamp=lamps[i*2],tint=lamps[i*2+1];
    vec3 path=lamp.xyz-relativePos;
    color+=tint.xyz*tint.a*albedo*sat(.28+dot(N,normalize(path)))*sq(sat(1.-length(path)/lamp.w));
  }
  outColor=vec4(film(color),1.);
}
`;
// Hit waves use one instance for each of the two depth-tested roots.
export const apertureVertex=`
out vec2 uv;
flat out vec4 state;
flat out vec3 params;
void main(){
  float side=float(gl_InstanceID%3)-1.;
  float t=effects.z>.5?0.:screen.z;
  float spin=i2.x+t*.73+side*1.67;
  vec3 axis=i1.xyz;
  uv=corner()*1.46;
  float incline=side*(.12*sin(spin)*uv.x+.14*cos(spin)*uv.y);
  vec3 p=vec3(axis.z,0.,-axis.x)*uv.x+vec3(0,uv.y,0)+axis*(incline+side*(.232+.24*i2.y));
  params=vec3(side,i1.w,t);
  state=i2;
  gl_Position=project(i0.xyz+i0.w*p);
}
`;
export const apertureFragment=`
in vec2 uv;
flat in vec4 state;
flat in vec3 params;
out vec4 outColor;
float arcLight(float d,float w,float px){
  float span=max(w,.54*px);
  return exp(-sq(d/span))*w/span;
}
void main(){
  float r=length(uv),px=max(.0001,fwidth(r));
  if(r>1.441)discard;
  float a=atan(uv.y,uv.x),side=params.x;
  float seed=state.x,charge=state.y,spin=params.z*mix(1.,-1.,state.z);
  float phase=a+seed*.37;
  vec3 blue=mix(vec3(.013,.136,1.),vec3(.29,.034,1.),state.w);
  vec3 tip=mix(vec3(.062,.712,1.),vec3(1.,.361,.069),state.z);
  vec3 hot=mix(vec3(.627,.967,1.),vec3(1.,.826,.369),state.z);
  if(side!=0.){
    float edge=r-1.061-.055*side;
    float sweep=phase*3.+spin*side*.73;
    float bead=pow(sat(cos(sweep*2.)),26.);
    float gap=smoothstep(-.55,.47,sin(sweep)+sin(a*15.-spin)*.24);
    float line=arcLight(edge,.0067,px)*1.64+exp(-abs(edge)*42.)*.264;
    float pin=arcLight(edge-.033,.012,px)*bead*(1.-smoothstep(.021,.116,px));
    vec3 col=mix(blue,tip,.743)*line*gap+hot*pin*1.551;
    outColor=vec4(col*params.y*(.544+.88*charge)*.77,0.);
    return;
  }
  float rotation=2.4*r-spin*.31;
  float s=sin(rotation),c=cos(rotation);
  vec3 p=vec3(mat2(c,s,-s,c)*uv*3.462,seed-spin*.156);
  vec3 warp=noise3D(p*1.47)-.5;
  float mist=fbm(p+warp*.45),sheet=fbm(p*3.47+warp+mist);
  float filament=exp(-abs(mist+.28*sheet-.123)*19.);
  float broken=sat(.57+mist*1.32+sheet*.64);
  float lane=r-.89-.027*mist-.017*sheet;
  float split=sin(6.*phase+2.6*mist+spin*.8);
  float rim=arcLight(lane,.018,px)*(.86+broken);
  float tails=arcLight(lane+.062+.036*split,.0081,px)*sat(.55+split);
  float fringe=exp(-abs(lane)*12.)*(.46+.851*broken+.56*filament);
  float front=sin(r*27.3+phase*3.+mist*3.9+spin*2.4);
  float wake=pow(sat(.47+.53*front),4.)*.467;
  float gas=(1.-smoothstep(.66,1.14,r))*smoothstep(.014,.506,r);
  float current=gas*(.073+wake+.58*filament)*(.22+.89*sq(broken));
  float source=exp(-r*6.37)*(.026+.704*charge);
  vec3 col=hot*(rim*1.131+.58*tails+source*1.47)
    +tip*(fringe*.695+tails+current*.47)+blue*(current+fringe*.73+source);
  outColor=vec4(col*params.y*(.59+.756*charge),.47*gas*params.y);
}
`;

export const shieldVertex=`
flat out vec4 sphere,rowX,rowY,rowZ,impact;
void main(){
  sphere=i0; rowX=i1; rowY=i2; rowZ=i3;
  impact=vec4(i4.xyz,(gl_InstanceID%2)==1?1.:-1.);
  vec4 p=project(sphere.xyz);
  vec2 uv=corner();
  if(p.w>sphere.w*1.02){
    vec2 span=sphere.w*(1./vec2(right.w,up.w)+abs(p.xy/p.w))/(p.w-sphere.w);
    uv=clamp(p.xy/p.w+uv*span,-1.,1.);
  }
  gl_Position=vec4(uv,0,1);
}
`;
export const shieldFragment=`
flat in vec4 sphere,rowX,rowY,rowZ,impact;
out vec4 outColor;
void main(){
  vec3 d=ray(gl_FragCoord.xy);
  mat3 rows=mat3(rowX.xyz,rowY.xyz,rowZ.xyz);
  vec3 v=d*rows,origin=-sphere.xyz*rows;
  float speed=length(v);
  vec3 dir=v/speed;
  float mid=-dot(origin,dir);
  vec3 closest=origin+mid*dir;
  float disc=1.-dot(closest,closest);
  if(disc<=0.)discard;
  float x=impact.w*sqrt(disc);
  float depth=(mid+x)*dot(d,forward.xyz)/speed;
  if(depth<=forward.w)discard;
  gl_FragDepth=forward.w/depth;
  vec3 point=closest+x*dir;
  vec3 N=normalize(rows*point);
  float fresnel=1.-abs(dot(d,N));
  float cosine=clamp(dot(impact.xyz,point),-1.,1.);
  float arc=acos(cosine),age=rowX.w;
  float front=arc-2.67*(1.-exp(-age*3.1))-.051;
  float pixel=2.*depth*up.w/(sphere.w*screen.y);
  float wave=exp(-abs(front)*min(48.,1./pixel));
  float halo=exp(-abs(front)*6.8);
  float echo=exp(-abs(front+.34)*18.);
  float glow=sat(.5-front*2.)*exp(-arc*1.14);
  vec3 axis=abs(impact.y)>.96?vec3(1,0,0):vec3(0,1,0);
  vec3 a=normalize(cross(impact.xyz,axis)),b=cross(impact.xyz,a);
  vec2 p=vec2(dot(point,a),dot(point,b))*sqrt(2./max(.001,1.+cosine))*rowZ.w;
  vec2 shift=vec2(1.73205,1.);
  vec2 h=p-shift*round(p/shift),k=p-shift*(floor(p/shift)+.5);
  vec2 tile=dot(h,h)<dot(k,k)?h:k;
  float edge=max(dot(abs(tile),vec2(.866025,.5)),abs(tile.y));
  float width=pixel*rowZ.w/max(.061,1.-fresnel);
  float resolve=(1.-smoothstep(.18,.61,width))*smoothstep(-.97,-.72,cosine);
  float flicker=hash(round((p-tile)*6.));
  float cell=resolve*(1.-smoothstep(.006,.026+width*.82,abs(edge-.485)));
  float current=cell*(.37+flicker*.91)*(exp(-abs(front+.081+flicker*.18)*5.3)+.38*glow);
  float rim=pow(sat(fresnel),2.6)*(.39+.55*halo+.42*glow);
  float flash=exp(-arc*4.74-age*5.7);
  vec3 color=vec3(.135,.461,1.)*(rim+.43*halo+glow*.21)
    +vec3(.43,.921,1.)*(wave*.76+flash*2.7+current*.73)
    +vec3(.53,.235,1.)*(echo*.41+.19*current);
  outColor=vec4(color*rowY.w*(impact.w>0.?.412:.814)*smoothstep(0.,max(.002,pixel*1.42),disc),0);
}
`;

export const spriteVertex=`
out vec2 uv;
flat out vec4 tint,info,nozzle;
void main(){
  tint=i1;info=i2;uv=corner();nozzle=i0;
  vec4 p=project(i0.xyz);
  if(i2.x==8.){
    vec4 tip=project(i0.xyz+i1.xyz*i0.w*i2.y);
    vec4 endPoint=uv.x>0.?tip:p;
    vec2 along=normalize((tip.xy*p.w-p.xy*tip.w)*viewport.xy+vec2(1e-10,0));
    vec2 delta=(along*uv.x+vec2(-along.y,along.x)*uv.y)*i0.w*1.68;
    gl_Position=endPoint+vec4(delta/vec2(right.w,up.w),0,0);
  }else gl_Position=p+vec4(uv*2.*i0.w*p.w/viewport.xy,0,0);
}
`;
export const spriteFragment=`
in vec2 uv;
flat in vec4 tint,info,nozzle;
out vec4 outColor;
// The same cylindrical bounds as WebGPU with fewer, untextured samples.
vec3 plume(){
  vec3 axis=tint.xyz,d=ray(gl_FragCoord.xy);
  vec3 offset=(dot(nozzle.xyz,d)*d-nozzle.xyz)/nozzle.w;
  float c=dot(d,axis),base=dot(offset,axis);
  vec3 across=d-axis*c,lateral=offset-axis*base;
  float denom=max(.000001,dot(across,across));
  float mid=-dot(lateral,across)/denom;
  vec3 closest=lateral+across*mid;
  float reach=sqrt(max(0.,(1.96-dot(closest,closest))/denom));
  vec2 ends=vec2(-base,info.y-base)/(abs(c)<.000001?.000001:c);
  float start=max(max(mid-reach,min(ends.x,ends.y)),-dot(nozzle.xyz,d)/nozzle.w);
  float ds=(min(mid+reach,max(ends.x,ends.y))-start)*.2;
  if(ds<=0.)return vec3(0);
  vec3 inside=mix(vec3(.304,.812,1.),vec3(.817,.48,1.),info.w);
  vec3 skin=mix(vec3(.096,.369,1.),vec3(.411,.124,1.),info.w);
  vec3 light=vec3(0);
  for(int i=0;i<5;i++){
    float s=start+ds*(float(i)+.5);
    float z=base+c*s,t=sat(z/info.y);
    float radius=length(lateral+across*s);
    float pulse=cos(21.4*t-info.z*.19-.31+sin(info.z+screen.z*5.7)*.15);
    float rho=radius/((.672+.115*pulse)*(1.-.63*t));
    float glow=.57*exp(-sq((rho-.978)*4.2))+.42*exp(-2.*radius*radius);
    light+=(inside*1.23*exp(-2.41*rho*rho)+skin*glow)*smoothstep(0.,.20,z)*sq(1.-t);
  }
  return light*(ds*min(1.2,tint.w)*.683);
}
void main(){
  if(info.x==8.){outColor=vec4(plume(),0);return;}
  float r=length(uv);
  vec2 p=abs(uv);
  int style=int(info.x);
  float lum=exp(-5.4*r*r);
  if(style==0){
    float core=1.-smoothstep(.078,.173,r);
    float spikes=exp(-p.x*51.-p.y*4.)+exp(-p.y*58.-p.x*3.1);
    lum=core+.54*exp(-r*5.7)+.39*exp(-r*11.)+.21*spikes;
  }else if(style==2)lum=1.-smoothstep(.43,1.47,abs((r-.82)*info.y));
  else if(style==3)lum=exp(-abs(r-.75)*46.)+.38*exp(-abs(r-.71)*11.);
  else if(style==4)lum=exp(-p.x*12.-p.y*2.)+.5*exp(-r*4.);
  else if(style==5)lum=exp(-p.y*54.-p.x*2.1)+exp(-r*6.);
  else if(style==6)lum=exp(-abs(r-.84)*32.)+.13*exp(-abs(r-.72)*8.)+.082*step(r,.84);
  else if(style==7)lum=exp(-r*5.7)+.031*exp(-p.y*135.-p.x*2.);
  outColor=vec4(pow(tint.rgb,vec3(.71))*lum*tint.a*(1.-smoothstep(.81,1.,r)),0);
}
`;
export const lineVertex=`
out vec3 params;
flat out vec4 tint;
void main(){
  vec4 a=project(i0.xyz),b=project(i1.xyz);
  float nearClip=forward.w*1.01;
  if(a.w<nearClip && b.w<nearClip){gl_Position=vec4(0,0,2,1);return;}
  if(a.w<nearClip)a=mix(a,b,(nearClip-a.w)/(b.w-a.w));
  if(b.w<nearClip)b=mix(b,a,(nearClip-b.w)/(a.w-b.w));
  vec2 d=normalize((b.xy/b.w-a.xy/a.w)*viewport.xy+vec2(.000001,0));
  vec2 vertex=corner();
  vec4 p=vertex.x>0.?b:a;
  float r=.5*i0.w;
  float ext=r*(1.+i1.w*6.)+.8;
  vec2 delta=(vec2(-d.y,d.x)*vertex.y*ext+d*vertex.x*min(.52,r))*2./viewport.xy;
  gl_Position=p+vec4(delta*p.w,0,0);
  params=vec3(vertex.y*ext,r,i1.w);
  tint=i2;
}
`;
export const lineFragment=`
in vec3 params;
flat in vec4 tint;
out vec4 outColor;
void main(){
  float d=abs(params.x),r=params.y,glow=params.z;
  float a=sat(r+.5-d)*tint.a;
  float halo=exp(-d/max(.01,r*1.96))*glow*tint.a;
  outColor=vec4(pow(tint.rgb,vec3(.72))*(a+halo*.52),sat(a)*(1.-sat(glow)));
}
`;
