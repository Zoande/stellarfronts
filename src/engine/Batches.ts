import { PlanetType, StarType } from "../data/StarMap";
import { NEBULA_DEFINITIONS, NEBULA_KINDS } from "../data/Nebula";
import { Body, Frame, ModelInstance, StarSprite } from "./Frame";
import { clamp, Point, Pose, RGB, Vec3 } from "./math";
import type { Pipelines } from "./Pipelines";
import type { Model } from "./models/Geometry";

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

class Stream {
  private buffer?: GPUBuffer;
  private values = new Float32Array(0);
  group!: GPUBindGroup;
  constructor(private readonly pipes: Pipelines, private readonly name: string) {}

  allocate(size: number): Float32Array {
    if (size>this.values.length) {
      this.buffer?.destroy();
      this.values = new Float32Array(2**Math.ceil(Math.log2(Math.max(256,size))));
      this.buffer = this.pipes.device.createBuffer({
        label:this.name,size:this.values.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,
      });
      this.group = this.pipes.device.createBindGroup({
        layout:this.pipes.storage, entries:[{ binding:0,resource:{ buffer:this.buffer } }],
      });
    }
    return this.values;
  }
  upload(size: number): void {
    if (this.buffer && size) this.pipes.device.queue.writeBuffer(this.buffer,0,this.values.buffer,0,size*4);
  }
  dispose(): void { this.buffer?.destroy(); }
}

function relative(values: Float32Array, i:number, p: Point, eye: Point, w: number): void {
  values[i]=p.x-eye.x; values[i+1]=p.y-eye.y; values[i+2]=p.z-eye.z; values[i+3]=w;
}

interface MeshBuffer {
  vertices: GPUBuffer;
  indices: GPUBuffer;
  used: number;
}
interface Draw { gpu: MeshBuffer; count: number; offset: number; size: number }

function staticBuffer(device:GPUDevice, name:string, data:Float32Array|Uint32Array, usage:GPUBufferUsageFlags):GPUBuffer {
  const buffer = device.createBuffer({ label:name,size:data.byteLength,usage,mappedAtCreation:true });
  new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
  buffer.unmap();
  return buffer;
}

export class Batches {
  private readonly models = new Map<Model,MeshBuffer>();
  private readonly groups = new Map<Model, ModelInstance[]>();
  private readonly meshes: Draw[] = [];
  private readonly order: boolean[] = [];
  private readonly uniformArray = new Float32Array(128);
  private readonly globals: GPUBuffer;
  private readonly model: Stream;
  private readonly sprite: Stream;
  private readonly stroke: Stream;
  private readonly body: Stream;
  private readonly cloud: Stream;
  readonly global: GPUBindGroup;
  private tick = 0;
  triangles = 0;
  calls = 0;

  constructor(private readonly pipes: Pipelines) {
    const {device} = pipes;
    this.globals = device.createBuffer({
      label:"Universe constants",size:this.uniformArray.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,
    });
    this.global = device.createBindGroup({ layout:pipes.global, entries:[
      { binding:0,resource:{ buffer:this.globals } },
      { binding:1,resource:pipes.noise.createView() },
      { binding:2,resource:pipes.repeat },
    ] });
    this.model = new Stream(pipes,"Hull instances");
    this.body = new Stream(pipes,"Celestial bodies");
    this.sprite = new Stream(pipes,"Sprites");
    this.stroke = new Stream(pipes,"Paths");
    this.cloud = new Stream(pipes,"Nebula volumes");
  }

  private uniforms(f:Frame,width:number,height:number):void {
    const c=f.camera, a=this.uniformArray, gal=f.galaxy, env=f.environment;
    a.set([...c.right.tuple(),c.width*.5/c.focal,...c.up.tuple(),c.height*.5/c.focal,
      ...c.forward.tuple(),c.near,width,height,f.time,f.settings.detail,
      c.width,c.height,+f.backgroundStars,+f.studio]);
    relative(a,20,f.sun,c.eye,f.sunPower);
    a.set([...f.sunColor,0],24);
    relative(a,28,gal?.origin??c.eye,c.eye,gal?.scale??1);
    const def = NEBULA_DEFINITIONS[env?.kind??"standard"];
    a.set([gal?.opacity??0,+(gal?.core??false),env ? NEBULA_KINDS.indexOf(env.kind) : -1,
      (env?.id??0)*f.environmentMix,...def.color,f.environmentMix,...def.accentColor,0],32);

    const focus=f.settings.shadows && f.shadowFocus;
    if (focus) {
      const axis=Pose.facing(focus.center,Vec3.from(focus.center).subtract(f.sun));
      const size = Math.max(.001,focus.radius);
      a.set([...axis.x.scale(1/size).tuple(),0,...axis.y.scale(1/size).tuple(),0,...axis.z.scale(.5/size).tuple(),0],44);
      relative(a,56,focus.center,c.eye,size);
    } else a[59]=0;
    a.set([+f.settings.bloom,f.lights.length,+!f.settings.motion,0],60);
    f.lights.forEach((lamp,i)=>{
      relative(a,64+i*8,lamp.center,c.eye,lamp.radius);
      a.set([...lamp.color,lamp.power],68+i*8);
    });
    this.pipes.device.queue.writeBuffer(this.globals,0,a);
  }

  private bodies(f:Frame):void {
    const c=f.camera;
    const values=this.body.allocate(f.bodies.length*20);
    const distance = (b: Body) => Vec3.distance(c.eye,b.center);
    this.order.length=0;
    for (const b of f.bodies.sort((a,b)=>distance(b)-distance(a))) {
      const [id,tint] = ATMOSPHERES[b.type as PlanetType] ?? [STAR_IDS[b.type as StarType],f.sunColor];
      const isStar = id<0;
      const extent = isStar ? (id===-11 ? 6.8 : id<=-9 ? 11 : 4.8) : Math.max(1.13,b.ring);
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
      const seed=(b.seed%65521)/1057.1;
      const axis=new Vec3(.43*Math.sin(seed*17.81+.38),1,.31*Math.cos(seed*9.17-2.78)).normalized();
      const offset=this.order.length*20;
      values.set([...p.tuple(),b.radius,id,seed,b.cities,b.alpha,...tint,b.ring,...axis.tuple(),seed*2.35,
        (left+right)*.5,(top+bottom)*.5,(right-left)*.5,(top-bottom)*.5],offset);
      this.order.push(isStar);
    }
    this.body.upload(this.order.length*20);
  }

  private modelsFor(f:Frame):void {
    this.meshes.length=0;
    this.groups.clear();
    const device = this.pipes.device;
    const data = this.model.allocate(f.instances.length*20);
    for (const inst of f.instances) {
      let bucket=this.groups.get(inst.model);
      if (!bucket) this.groups.set(inst.model,bucket=[]);
      bucket.push(inst);
    }
    let offset=0;
    for (const [model,bucket] of this.groups) {
      let gpu=this.models.get(model);
      if (!gpu) {
        gpu={
          vertices:staticBuffer(device,model.name,model.vertices,GPUBufferUsage.VERTEX),
          indices:staticBuffer(device,model.name,model.indices,GPUBufferUsage.INDEX),
          used:this.tick,
        };
        this.models.set(model,gpu);
      }
      gpu.used=this.tick;
      this.meshes.push({gpu,count:bucket.length,offset,size:model.indices.length});
      this.triangles+=model.indices.length/3*bucket.length;
      for (const {pose,paint,highlight,damage} of bucket) {
        const i=offset++*20;
        data.set([...pose.x.scale(pose.scale).tuple(),0,...pose.y.scale(pose.scale).tuple(),0,
          ...pose.z.scale(pose.scale).tuple(),0],i);
        relative(data,i+12,pose.position,f.camera.eye,damage);
        data.set([...paint,highlight],i+16);
      }
    }
    this.model.upload(offset*20);
    if (this.tick%90===0) {
      for (const [model,gpu] of this.models) {
        if (this.tick-gpu.used>600) {
          gpu.vertices.destroy();
          gpu.indices.destroy();
          this.models.delete(model);
        }
      }
    }
  }

  prepare(f: Frame, width: number, height: number):void {
    this.tick++;
    this.triangles=this.calls=0;
    this.uniforms(f,width,height);
    this.bodies(f);
    this.modelsFor(f);
    const eye=f.camera.eye;
    const sprites=this.sprite.allocate(f.sprites.length*12);
    f.sprites.forEach((s,i)=>{
      relative(sprites,12*i,s.center,eye,s.size);
      sprites.set([...s.color,s.power,STYLE[s.style],s.size,0,0],12*i+4);
    });
    this.sprite.upload(f.sprites.length*12);
    const strokes=this.stroke.allocate(f.lines.length*12);
    f.lines.forEach((s,i)=>{
      relative(strokes,i*12,s.a,eye,s.width);
      relative(strokes,i*12+4,s.b,eye,s.glow);
      strokes.set(s.color,12*i+8);
      strokes[12*i+11]=s.opacity;
    });
    this.stroke.upload(f.lines.length*12);
    const clouds=this.cloud.allocate(f.clouds.length*16);
    f.clouds.forEach(({center,radius,region,alpha},i)=>{
      const def=NEBULA_DEFINITIONS[region.kind];
      relative(clouds,16*i,center,eye,radius);
      clouds.set([...def.color,alpha,...def.accentColor,NEBULA_KINDS.indexOf(region.kind),
        (region.id*17.4129)%61.34,0,0,0],16*i+4);
    });
    this.cloud.upload(f.clouds.length*16);
  }

  drawModels(pass:GPURenderPassEncoder,shadow?:GPUBindGroup):void {
    if (!this.meshes.length) return;
    pass.setPipeline(shadow?this.pipes.mesh:this.pipes.shadow);
    pass.setBindGroup(0,this.global);
    pass.setBindGroup(1,this.model.group);
    if (shadow) pass.setBindGroup(2,shadow);
    for (const item of this.meshes) {
      pass.setVertexBuffer(0,item.gpu.vertices);
      pass.setIndexBuffer(item.gpu.indices,"uint32");
      pass.drawIndexed(item.size,item.count,0,0,item.offset);
      this.calls++;
    }
  }
  scene(pass:GPURenderPassEncoder,f:Frame, shadow:GPUBindGroup):void {
    const draw=(stream:Stream,pipe:GPURenderPipeline,count:number,first=0)=>{
      if (!count) return;
      pass.setPipeline(pipe);
      pass.setBindGroup(1,stream.group);
      pass.draw(6,count,0,first);
      this.calls++;
    };
    pass.setPipeline(this.pipes.background);
    pass.setBindGroup(0,this.global);
    pass.draw(3);
    this.calls++;
    draw(this.cloud,this.pipes.clouds,f.clouds.length);
    for (let i=0; i<this.order.length;) {
      const star=this.order[i];
      let end=i+1;
      while (this.order[end]===star) end++;
      draw(this.body,star?this.pipes.stars:this.pipes.planets,end-i,i);
      i=end;
    }
    draw(this.stroke,this.pipes.strokes,f.lines.length);
    this.drawModels(pass,shadow);
    draw(this.sprite,this.pipes.sprites,f.sprites.length);
  }

  dispose():void {
    this.globals.destroy();
    for (const stream of [this.sprite,this.cloud,this.body,this.model,this.stroke]) stream.dispose();
    for (const gpu of this.models.values()) {
      gpu.vertices.destroy();
      gpu.indices.destroy();
    }
    this.models.clear();
  }
}
