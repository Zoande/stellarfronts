import { APERTURE_FLOATS, APERTURE_LAYERS, packApertures } from "./Hyperlane";
import { FIELD_FLOATS, packShields } from "./Shield";
import { DiskLight } from "./DiskLight";
import { SCENE_FLOATS } from "./OrbitalLight";
import { TERRITORY_HEIGHT, TERRITORY_WIDTH, type TerritoryField } from "./Territory";
import type { Frame, ModelInstance } from "./Frame";
import { packUniforms,packBodies,packGroup,packEffects } from "./InstanceData";
import type { Pipelines } from "./Pipelines";
import type { Model } from "./models/Geometry";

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

interface MeshBuffer {
  vertices: GPUBuffer;
  indices: GPUBuffer;
  used: number;
}
interface Draw { gpu: MeshBuffer; count: number; casters: number; offset: number; size: number }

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
  private readonly rings: number[] = [];
  private readonly debris: number[] = [];
  readonly uniformArray = new Float32Array(SCENE_FLOATS);
  private readonly globals: GPUBuffer;
  private readonly model: Stream;
  private readonly shield: Stream;
  private readonly aperture: Stream;
  private readonly sprite: Stream;
  private readonly stroke: Stream;
  private readonly body: Stream;
  private readonly cloud: Stream;
  global: GPUBindGroup;
  private disk?:DiskLight;
  private territory:GPUTexture;
  private lastField?:TerritoryField;
  private version=-1;
  private tick = 0;
  triangles = 0;
  calls = 0;

  constructor(private readonly pipes: Pipelines) {
    const {device} = pipes;
    this.globals = device.createBuffer({
      label:"Universe constants",size:this.uniformArray.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,
    });
    this.territory=this.makeField(1,1);
    this.global=this.bindGlobals();
    this.model = new Stream(pipes,"Hull instances");
    this.body = new Stream(pipes,"Celestial bodies");
    this.shield = new Stream(pipes,"Shield waves");
    this.aperture = new Stream(pipes,"Hyperlane mouths");
    this.sprite = new Stream(pipes,"Sprites");
    this.stroke = new Stream(pipes,"Paths");
    this.cloud = new Stream(pipes,"Nebula volumes");
  }

  private makeField(width:number,height:number):GPUTexture {
    return this.pipes.device.createTexture({
      label:"Empire borders",size:[width,height],format:"rgba8unorm",
      usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  private bindGlobals(horizon=this.disk?.horizon):GPUBindGroup {
    const pipes=this.pipes;
    return pipes.device.createBindGroup({ layout:pipes.global, entries:[
      { binding:0,resource:{ buffer:this.globals } },
      { binding:1,resource:pipes.noise.createView() },
      { binding:2,resource:pipes.repeat },
      { binding:3,resource:this.territory.createView() },
      { binding:4,resource:(horizon??this.territory).createView() },
    ] });
  }

  private territoryFor(field:TerritoryField):void {
    if(field===this.lastField && this.version===field.version)return;
    if(!this.lastField){
      this.territory.destroy();
      this.territory=this.makeField(TERRITORY_WIDTH,TERRITORY_HEIGHT);
      this.global=this.bindGlobals();
    }
    this.lastField=field;
    this.version=field.version;
    this.pipes.device.queue.writeTexture({texture:this.territory},field.pixels,
      {bytesPerRow:TERRITORY_WIDTH*4},[TERRITORY_WIDTH,TERRITORY_HEIGHT]);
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
      const casters=packGroup(data,offset,bucket,f,this.uniformArray);
      this.meshes.push({gpu,count:bucket.length,casters,offset,size:model.indices.length});
      this.triangles+=model.indices.length/3*bucket.length;
      offset+=bucket.length;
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
    if(f.galaxy?.territory)this.territoryFor(f.galaxy.territory);
    this.tick++;
    this.triangles=this.calls=0;
    packUniforms(this.uniformArray,f,width,height);
    this.pipes.device.queue.writeBuffer(this.globals,0,this.uniformArray);
    packBodies(f,this.body.allocate(f.bodies.length*20),this.order,this.rings,this.debris);
    this.body.upload(this.order.length*20);
    this.modelsFor(f);
    packEffects(f,this.sprite.allocate(f.sprites.length*12),this.stroke.allocate(f.lines.length*12),this.cloud.allocate(f.clouds.length*16));
    packApertures(f,this.aperture.allocate(f.apertures.length*APERTURE_FLOATS));
    this.aperture.upload(f.apertures.length*APERTURE_FLOATS);
    packShields(f,this.shield.allocate(f.shields.length*FIELD_FLOATS));
    this.shield.upload(f.shields.length*FIELD_FLOATS);
    this.sprite.upload(f.sprites.length*12);
    this.stroke.upload(f.lines.length*12);
    this.cloud.upload(f.clouds.length*16);
  }

  drawModels(pass:GPURenderPassEncoder,shadow?:GPUBindGroup):void {
    if (!this.meshes.length) return;
    pass.setPipeline(shadow?this.pipes.mesh:this.pipes.shadow);
    pass.setBindGroup(0,this.global);
    pass.setBindGroup(1,this.model.group);
    if (shadow) pass.setBindGroup(2,shadow);
    for (const item of this.meshes) {
      const count=shadow?item.count:item.casters;
      if(!count)continue;
      pass.setVertexBuffer(0,item.gpu.vertices);
      pass.setIndexBuffer(item.gpu.indices,"uint32");
      pass.drawIndexed(item.size,count,0,0,item.offset);
      this.calls++;
    }
  }
  prepareDisk(encoder:GPUCommandEncoder,sky:Frame["horizon"]):void {
    if(!this.disk){
      this.disk=new DiskLight(this.pipes,encoder,this.global);
      this.calls+=this.disk.texture.mipLevelCount;
    }
    const disk=this.disk;
    if(sky && !disk.matches(sky.x,sky.z)){
      // The write pass must not bind its own target for reading.
      const first=!disk.horizon;
      disk.paintHorizon(this.pipes,encoder,first?this.global:this.bindGlobals(this.territory),sky.x,sky.z);
      if(first)this.global=this.bindGlobals();
      this.calls++;
    }
  }

  volumes(pass:GPURenderPassEncoder,count:number):void {
    pass.setPipeline(this.pipes.volume);
    pass.setBindGroup(0,this.global);
    pass.setBindGroup(1,this.cloud.group);
    pass.draw(6,count);
    this.calls++;
  }

  sky(pass:GPURenderPassEncoder,f:Frame):void {
    pass.setPipeline(f.galaxy?this.pipes.galaxy:this.pipes.background);
    pass.setBindGroup(0,this.global);
    if(f.galaxy)pass.setBindGroup(1,this.disk!.group);
    pass.draw(3);
    this.calls++;
  }

  scene(pass:GPURenderPassEncoder,f:Frame,shadow:GPUBindGroup,volume?:GPUBindGroup):void {
    const draw=(stream:Stream,pipe:GPURenderPipeline,count:number,first=0,vertices=6)=>{
      if (!count) return;
      pass.setPipeline(pipe);
      pass.setBindGroup(1,stream.group);
      pass.draw(vertices,count,0,first);
      this.calls++;
    };
    pass.setBindGroup(0,this.global);
    if(volume){
      pass.setPipeline(this.pipes.integrateVolume);
      pass.setBindGroup(1,this.cloud.group);
      pass.setBindGroup(2,volume);
      pass.draw(3);
      this.calls++;
    }else{
      draw(this.cloud,this.pipes.clouds,f.clouds.length);
    }
    const sections=this.pipes.planetSections;
    for (let i=0; i<this.order.length;) {
      const star=this.order[i];
      let end=i+1;
      while (this.order[end]===star) end++;
      draw(this.body,star?this.pipes.stars:this.pipes.planets,end-i,i,star?6:sections*3);
      i=end;
    }
    draw(this.stroke,this.pipes.strokes,f.lines.length);
    this.drawModels(pass,shadow);
    // Composite the transparent layers in the same far-to-near order
    // as the surfaces. Batch adjacent atmospheres between ringed planets.
    for(let i=0,ring=0;i<this.order.length;){
      if(this.order[i]){ i++; continue; } // Star
      if(i===this.rings[ring]){
        draw(this.body,this.pipes.farRings,1,i);
        draw(this.body,this.pipes.atmospheres,1,i,sections*6);
        draw(this.body,this.pipes.rings,1,i);
        ring++;
        i++;
      }else{
        let end=i+1;
        while(end<this.order.length && !this.order[end] && end!==this.rings[ring])end++;
        draw(this.body,this.pipes.atmospheres,end-i,i,sections*6);
        i=end;
      }
    }
    if(this.debris.length){
      // A 45-degree sector, 128 radial lanes × 64 cells per detail layer.
      const grains=128*64*f.settings.detail;
      pass.setPipeline(this.pipes.debris);
      pass.setBindGroup(1,this.body.group);
      for(const i of this.debris){
        pass.draw(6*grains,1,0,i);
        this.calls++;
        this.triangles+=grains*2;
      }
    }
    draw(this.aperture,this.pipes.apertures,f.apertures.length*APERTURE_LAYERS);
    // Two roots of the same ellipsoid, depth tested independently.
    draw(this.shield,this.pipes.shields,f.shields.length*2);
    draw(this.sprite,this.pipes.sprites,f.sprites.length);
  }

  dispose():void {
    this.territory.destroy();
    this.disk?.texture.destroy();
    this.disk?.horizon?.destroy();
    this.globals.destroy();
    for (const stream of [this.sprite,this.cloud,this.body,this.model,this.stroke,this.shield,this.aperture]) stream.dispose();
    for (const gpu of this.models.values()) {
      gpu.vertices.destroy();
      gpu.indices.destroy();
    }
    this.models.clear();
  }
}
