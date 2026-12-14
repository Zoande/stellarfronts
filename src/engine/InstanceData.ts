import { PlanetType, StarType } from "../data/StarMap";
import { NEBULA_DEFINITIONS, NEBULA_KINDS } from "../data/Nebula";
import { Body, Frame, ModelInstance, StarSprite } from "./Frame";
import { clamp, Point, Pose, RGB, Vec3 } from "./math";
import { bodyAxis, bodySeed } from "./StellarAtmosphere";
import { hasConjunction, MAX_WORLDS, stellarVisibility } from "./OrbitalLight";
// Explicit shader IDs keep the generated geography independent of enum order.
const STAR_IDS: Record<StarType, number> = {
  [StarType.B]:-1, [StarType.A]:-2, [StarType.F]:-3, [StarType.G]:-4,
  [StarType.K]:-5, [StarType.M]:-6, [StarType.MRedGiant]:-7, [StarType.TBrownDwarf]:-8,
  [StarType.NeutronStar]:-9, [StarType.Pulsar]:-10, [StarType.BlackHole]:-11,
};
const ATMOSPHERES: Record<PlanetType, [number,RGB]> = {
  [PlanetType.Barren]:[0,[.18,.15,.13]], [PlanetType.Gaseous]:[1,[.95,.49,.21]],
  [PlanetType.Snowy]:[2,[.23,.57,.97]], [PlanetType.Arid]:[3,[.86,.376,.159]],
  [PlanetType.Dusty]:[4,[.96,.565,.239]], [PlanetType.Grassland]:[5,[.065,.488,.937]],
  [PlanetType.Jungle]:[6,[.047,.65,.76]], [PlanetType.Marshy]:[7,[.159,.73,.573]],
  [PlanetType.Martian]:[8,[.959,.336,.116]], [PlanetType.Methane]:[9,[.163,.58,.848]],
  [PlanetType.Sandy]:[10,[1,.637,.334]], [PlanetType.Tundra]:[11,[.216,.456,.962]],
};
const STYLE: Record<StarSprite["style"],number> =
  { star:0, glow:1, reticle:2, shock:3, spark:4, jump:5, shield:6, flare:7 };

function relative(values: Float32Array, i:number, p: Point, eye: Point, w: number): void {
  values[i]=p.x-eye.x; values[i+1]=p.y-eye.y; values[i+2]=p.z-eye.z; values[i+3]=w;
}

export function packUniforms(a:Float32Array,f:Frame,width:number,height:number):void {
    const c=f.camera, gal=f.galaxy, env=f.environment, sky=f.horizon;
    a.set([...c.right.tuple(),c.width*.5/c.focal,...c.up.tuple(),c.height*.5/c.focal,
      ...c.forward.tuple(),c.near,width,height,f.time,f.settings.detail,
      c.width,c.height,+f.backgroundStars,+f.studio]);
    relative(a,20,f.sun,c.eye,f.sunPower);
    a.set([...f.sunColor,f.clouds.length],24);
    relative(a,28,gal?.origin??c.eye,c.eye,gal?.scale??1);
    const def = NEBULA_DEFINITIONS[env?.kind??"standard"];
    a.set([gal?.opacity??0,+(gal?.core??sky?.core??false),env ? NEBULA_KINDS.indexOf(env.kind) : -1,
      (env?.id??0)*f.environmentMix,...def.color,f.environmentMix,
      sky?.x??0,sky?.z??0,sky?.mix??0,gal?.exposure??1],32);

    const focus=f.settings.shadows && f.shadowFocus;
    if (focus) {
      const axis=Pose.facing(focus.center,Vec3.from(focus.center).subtract(f.sun));
      const size = Math.max(.001,focus.radius);
      a.set([...axis.x.scale(1/size).tuple(),0,...axis.y.scale(1/size).tuple(),0,...axis.z.scale(.5/size).tuple(),0],44);
      relative(a,56,focus.center,c.eye,size);
    } else a[59]=0;
    a.set([+f.settings.bloom,f.lights.length,+!f.settings.motion,+!!gal?.territory],60);
    f.lights.forEach((lamp,i)=>{
      relative(a,64+i*8,lamp.center,c.eye,lamp.radius);
      a.set([...lamp.color,lamp.power],68+i*8);
    });

    const worlds=f.worlds.length>MAX_WORLDS?f.worlds.slice(0,MAX_WORLDS):f.worlds;
    const count=f.sunRadius>0?worlds.length:0;
    a.set([f.sunRadius,count,+hasConjunction(worlds,f.sun,f.sunRadius),+!!f.instances.length],128);
    for(let i=0;i<count;i++){
      const body=f.worlds[i];
      relative(a,132+i*8,body.center,c.eye,body.radius);
      const color=ATMOSPHERES[body.type as PlanetType][1];
      a.set([...color,body.alpha],136+i*8);
    }
}

/** The ring pass reuses the visible planet stream in the same far-to-near
 * order. A culled body must never contribute an index to a later frame. */
export function packBodies(f:Frame,values:Float32Array,order:boolean[],rings?:number[],debris?:number[]):void {
    const c=f.camera;
    const distance = (b: Body) => Vec3.distance(c.eye,b.center);
    order.length=0;
    if(rings)rings.length=0;
    if(debris)debris.length=0;
    for (const b of f.bodies.sort((a,b)=>distance(b)-distance(a))) {
      const [id,tint] = ATMOSPHERES[b.type as PlanetType] ?? [STAR_IDS[b.type as StarType],f.sunColor];
      const isStar = id<0;
      const extent = isStar ? (id===-11 ? 6.8 : id===-10 ? 15.8 : id===-9 ? 8.7 : 4.8) : Math.max(1.13,b.ring);
      const radius = b.radius*extent;
      if (b.alpha<=0 || !c.extent(b.center,radius)) continue;

      const p=Vec3.from(b.center).subtract(c.eye);
      const depth=c.forward.dot(p);
      let left=-1, right=1, top=1, bottom=-1;
      if (depth>radius*1.01) {
        const px=c.right.dot(p)/depth, py=c.up.dot(p)/depth;
        const w=(1+Math.abs(px))*radius/(depth-radius);
        const h=(1+Math.abs(py))*radius/(depth-radius);
        left=clamp((px-w)*2*c.focal/c.width,-1,1);
        right=clamp((px+w)*2*c.focal/c.width,-1,1);
        top=clamp((py+h)*2*c.focal/c.height,-1,1);
        bottom=clamp((py-h)*2*c.focal/c.height,-1,1);
      }
      const seed=bodySeed(b.seed);
      const axis=bodyAxis(seed);
      const offset=order.length*20;
      values.set([...p.tuple(),b.radius,id,seed,b.cities,b.alpha,...tint,b.ring,...axis.tuple(),seed*2.35,
        (left+right)*.5,(top+bottom)*.5,(right-left)*.5,(top-bottom)*.5],offset);
      if(!isStar && b.ring>1.24){
        rings?.push(order.length);
        if(debris && f.settings.detail>0){
          // Distance to the nearest point of the annulus. All grains fade
          // to zero within .435 radii of the eye (see debris.wgsl).
          const h=p.dot(axis)/b.radius;
          const r=p.cross(axis).length()/b.radius;
          const gap=Math.max(0,1.24-r,r-b.ring);
          if(h*h+gap*gap<.47*.47)debris.push(order.length);
        }
      }
      order.push(isStar);
    }
}

function column(a:Float32Array,i:number,basis:Point,scale:number):void {
  a[i]=basis.x*scale;
  a[i+1]=basis.y*scale;
  a[i+2]=basis.z*scale;
  a[i+3]=0;
}

export function packModel(data:Float32Array,offset:number,inst:ModelInstance,eye:Point):void {
  const {pose,paint,highlight,damage}=inst;
  const i=offset*20;
  column(data,i,pose.x,pose.scale);
  column(data,i+4,pose.y,pose.scale);
  column(data,i+8,pose.z,pose.scale);
  relative(data,i+12,pose.position,eye,damage);
  data[i+16]=paint[0];
  data[i+17]=paint[1];
  data[i+18]=paint[2];
  data[i+19]=highlight;
}

/** The local shadow projection clips a box one focus radius wide either
 * side of the light's X and Y axes and twice as deep on Z. Test each
 * mesh's bounding sphere against those same planes, including the scale
 * of its parent assembly. Grazing and partially overlapping meshes stay. */
function casts(inst:ModelInstance,center:Point,u:Float32Array):boolean {
  const {pose,model}=inst;
  const x=pose.position.x-center.x, y=pose.position.y-center.y, z=pose.position.z-center.z;
  const radius=model.radius*pose.scale/u[59];
  const limit=1.0001+radius;
  return Math.abs(x*u[44]+y*u[45]+z*u[46])<=limit
    && Math.abs(x*u[48]+y*u[49]+z*u[50])<=limit
    && Math.abs(x*u[52]+y*u[53]+z*u[54])<=1.0001+radius*.5;
}

/** Pack casters at the start of each mesh batch. Both passes can then
 * share a single instance upload with no per-frame array sorting. */
export function packGroup(data:Float32Array,offset:number,batch:ModelInstance[],f:Frame,u:Float32Array):number {
  const focus=u[59]>0?f.shadowFocus:undefined;
  const eye=f.camera.eye;
  if(!focus){
    for(const inst of batch)packModel(data,offset++,inst,eye);
    return 0;
  }
  let first=offset,last=offset+batch.length;
  for(const inst of batch){
    const i=casts(inst,focus.center,u)?first++:--last;
    packModel(data,i,inst,eye);
  }
  return first-offset;
}

export function packEffects(f:Frame,sprites:Float32Array,strokes:Float32Array,clouds:Float32Array):void {
    const eye=f.camera.eye;
    f.sprites.forEach((s,i)=>{
      relative(sprites,12*i,s.center,eye,s.size);
      if(s.style==="exhaust"){
        const {x,y,z}=s.direction;
        sprites.set([x,y,z,s.power,8,s.length,s.phase,+s.boosted],12*i+4);
      }else{
        const power=s.style==="flare"?s.power*stellarVisibility(eye,f.sun,f.sunRadius,f.worlds):s.power;
        sprites.set([...s.color,power,STYLE[s.style],s.size,0,0],12*i+4);
      }
    });
    f.lines.forEach((s,i)=>{
      relative(strokes,i*12,s.a,eye,s.width);
      relative(strokes,i*12+4,s.b,eye,s.glow);
      strokes.set(s.color,12*i+8);
      strokes[12*i+11]=s.opacity;
    });
    f.clouds.forEach(({center,radius,region,alpha},i)=>{
      const def=NEBULA_DEFINITIONS[region.kind];
      relative(clouds,16*i,center,eye,radius);
      clouds.set([...def.color,alpha,...def.accentColor,NEBULA_KINDS.indexOf(region.kind),
        (region.id*17.4129)%61.34,0,0,0],16*i+4);
    });
}
