import { APERTURE_FLOATS, APERTURE_LAYERS, packApertures } from "../Hyperlane";
import { FIELD_FLOATS, packShields } from "../Shield";
import { SCENE_FLOATS } from "../OrbitalLight";
import { TERRITORY_HEIGHT, TERRITORY_WIDTH, type TerritoryField } from "../Territory";
import type { Frame, ModelInstance } from "../Frame";
import { packBodies, packEffects, packModel, packUniforms } from "../InstanceData";
import { randomStream } from "../math";
import type { Model } from "../models/Geometry";
import type { Renderer } from "../WebRenderer";
import * as source from "./shaders";

type GL=WebGL2RenderingContext;
type Pipeline="sky"|"cloud"|"body"|"ring"|"line"|"mesh"|"sprite"|"shield"|"aperture";
interface Mesh {
  vertices: WebGLBuffer;
  indices: WebGLBuffer;
  used: number;
}

function program(gl:GL,name:Pipeline):WebGLProgram {
  const instance=gl.createProgram()!;
  const compile=(type:number,text:string)=>{
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,source.common+text);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
      throw new Error(name+" shader — "+gl.getShaderInfoLog(shader));
    }
    gl.attachShader(instance,shader);
    gl.deleteShader(shader);
  };
  compile(gl.VERTEX_SHADER,(name==="mesh"?"#define MESH\n":"")+source.attributes+source[`${name}Vertex`]);
  compile(gl.FRAGMENT_SHADER,source[`${name}Fragment`]);
  gl.linkProgram(instance);
  if(!gl.getProgramParameter(instance,gl.LINK_STATUS))throw new Error(name+" — "+gl.getProgramInfoLog(instance));
  gl.uniformBlockBinding(instance,gl.getUniformBlockIndex(instance,"Scene"),0);
  return instance;
}

class Stream {
  readonly buffer:WebGLBuffer;
  private storage=new Float32Array(0);
  constructor(private gl:GL,readonly stride:number) { this.buffer=gl.createBuffer()!; }
  reserve(count:number):Float32Array {
    const n=count*this.stride;
    if(n>this.storage.length)this.storage=new Float32Array(2**Math.ceil(Math.log2(n)));
    return this.storage;
  }
  bind(count:number,divisor=1):void {
    const gl=this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,this.storage.subarray(0,count*this.stride),gl.STREAM_DRAW);
    for(let i=0;i<5;i++){
      if(i*4<this.stride){
        gl.enableVertexAttribArray(i+4);
        gl.vertexAttribPointer(i+4,4,gl.FLOAT,false,this.stride*4,i*16);
        gl.vertexAttribDivisor(i+4,divisor);
      }else gl.disableVertexAttribArray(i+4);
    }
  }
  dispose():void { this.gl.deleteBuffer(this.buffer); }
}

/** WebGL 2 compatibility mode keeps the same scene, models, world seed,
 * controls, occlusion and picking. No extra scene graph or asset downloads. */
export class PortableRenderer implements Renderer {
  readonly name="WebGL 2";
  readonly stats={calls:0,triangles:0};
  private gl:GL;
  private programs=new Map<Pipeline,WebGLProgram>();
  private uniform!:WebGLBuffer;
  private quad!:WebGLBuffer;
  private noise!:WebGLTexture;
  private territory!:WebGLTexture;
  private lastField?:TerritoryField;
  private version=-1;
  private constants=new Float32Array(SCENE_FLOATS);
  private streams!:Record<Exclude<Pipeline,"sky">,Stream>;
  private meshes=new Map<Model,Mesh>();
  private instances=new Map<Model,ModelInstance[]>();
  private order:boolean[]=[];
  private rings:number[]=[];
  private tick=0;
  private fence:WebGLSync|null=null;

  ready():boolean {
    const gl=this.gl;
    if(gl.isContextLost())return false;
    if(!this.fence)return true;
    if(gl.clientWaitSync(this.fence,0,0)===gl.TIMEOUT_EXPIRED)return false;
    gl.deleteSync(this.fence);
    this.fence=null;
    return true;
  }

  constructor(private canvas:HTMLCanvasElement) {
    const gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"high-performance"});
    if(!gl)throw new Error("WebGL 2 unavailable");
    this.gl=gl;
    this.init();
    canvas.addEventListener("webglcontextlost",this.lost);
    canvas.addEventListener("webglcontextrestored",this.restore);
  }

  private lost=(e:Event):void=>{ e.preventDefault(); };
  private restore=():void=>{
    this.meshes.clear();
    this.programs.clear();
    this.fence=null;
    this.init();
  };

  private init():void {
    const gl=this.gl;
    for(const name of ["sky","cloud","body","ring","line","mesh","sprite","shield","aperture"] as const){
      this.programs.set(name,program(gl,name));
    }
    this.uniform=gl.createBuffer()!;
    gl.bindBufferBase(gl.UNIFORM_BUFFER,0,this.uniform);
    this.quad=gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
    this.streams={aperture:new Stream(gl,APERTURE_FLOATS),shield:new Stream(gl,FIELD_FLOATS),sprite:new Stream(gl,12),line:new Stream(gl,12),cloud:new Stream(gl,16),
      body:new Stream(gl,20),ring:new Stream(gl,20),mesh:new Stream(gl,20)};
    this.noise=gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D,this.noise);
    const random=randomStream(831843);
    const data=new Uint8Array(64**3*4);
    for(let i=0;i<data.length;i++)data[i]=random()*256;
    gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,64,64,64,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    this.territory=gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.territory);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
    const sky=this.programs.get("sky")!;
    gl.useProgram(sky);
    gl.uniform1i(gl.getUniformLocation(sky,"frontier"),1);
    this.lastField=undefined;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.GEQUAL);
    gl.clearDepth(0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }

  private quads(key:Exclude<Pipeline,"mesh">,count:number):void {
    if(!count)return;
    const gl=this.gl;
    gl.depthMask(key==="body");
    gl.useProgram(this.programs.get(key)!);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,8,0);
    for(let i=1;i<4;i++)gl.disableVertexAttribArray(i);
    const divisor=key==="shield"?2:key==="aperture"?APERTURE_LAYERS:1;
    if(key!=="sky")this.streams[key].bind(count,divisor);
    gl.drawArraysInstanced(gl.TRIANGLES,0,6,count*divisor);
    this.stats.calls++;
  }

  private surfaces(frame:Frame):void {
    const gl=this.gl;
    gl.depthMask(true);
    gl.useProgram(this.programs.get("mesh")!);
    this.instances.clear();
    for(const inst of frame.instances){
      let batch=this.instances.get(inst.model);
      if(!batch)this.instances.set(inst.model,batch=[]);
      batch.push(inst);
    }
    for(const [model,batch] of this.instances){
      let buffers=this.meshes.get(model);
      if(!buffers){
        buffers={vertices:gl.createBuffer()!,indices:gl.createBuffer()!,used:0};
        gl.bindBuffer(gl.ARRAY_BUFFER,buffers.vertices);
        gl.bufferData(gl.ARRAY_BUFFER,model.vertices,gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers.indices);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW);
        this.meshes.set(model,buffers);
      }
      buffers.used=this.tick;
      gl.bindBuffer(gl.ARRAY_BUFFER,buffers.vertices);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers.indices);
      for(let i=0;i<4;i++){
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,3,gl.FLOAT,false,48,12*i);
      }
      const instances=this.streams.mesh.reserve(batch.length);
      batch.forEach((v,i)=>packModel(instances,i,v,frame.camera.eye));
      this.streams.mesh.bind(batch.length);
      gl.drawElementsInstanced(gl.TRIANGLES,model.indices.length,gl.UNSIGNED_INT,0,batch.length);
      this.stats.calls++;
      this.stats.triangles+=model.indices.length*batch.length/3;
    }
    if(this.tick%90===0)for(const [model,buffers] of this.meshes){
      if(this.tick-buffers.used>600){
        gl.deleteBuffer(buffers.indices);
        gl.deleteBuffer(buffers.vertices);
        this.meshes.delete(model);
      }
    }
  }

  render(frame:Frame,width:number,height:number):void {
    const gl=this.gl;
    if(gl.isContextLost())return;
    if(this.canvas.width!==width)this.canvas.width=width;
    if(this.canvas.height!==height)this.canvas.height=height;
    this.stats.calls=this.stats.triangles=0;
    this.tick++;
    gl.viewport(0,0,width,height);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    packUniforms(this.constants,frame,width,height);
    gl.bindBuffer(gl.UNIFORM_BUFFER,this.uniform);
    gl.bufferData(gl.UNIFORM_BUFFER,this.constants,gl.STREAM_DRAW);
    const s=this.streams;
    const bodies=s.body.reserve(frame.bodies.length);
    packBodies(frame,bodies,this.order,this.rings);
    packEffects(frame,s.sprite.reserve(frame.sprites.length),s.line.reserve(frame.lines.length),s.cloud.reserve(frame.clouds.length));
    const field=frame.galaxy?.territory;
    if(field && (field!==this.lastField||this.version!==field.version)){
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,TERRITORY_WIDTH,TERRITORY_HEIGHT,0,gl.RGBA,gl.UNSIGNED_BYTE,field.pixels);
      gl.activeTexture(gl.TEXTURE0);
      this.lastField=field;
      this.version=field.version;
    }
    this.quads("sky",1);
    this.quads("cloud",frame.clouds.length);
    this.quads("body",this.order.length);
    this.quads("line",frame.lines.length);
    this.surfaces(frame);
    if(this.rings.length){
      const layers=s.ring.reserve(this.rings.length);
      this.rings.forEach((index,i)=>layers.set(bodies.subarray(index*20,index*20+20),i*20));
      this.quads("ring",this.rings.length);
    }
    packApertures(frame,s.aperture.reserve(frame.apertures.length));
    this.quads("aperture",frame.apertures.length);
    packShields(frame,s.shield.reserve(frame.shields.length));
    this.quads("shield",frame.shields.length);
    this.quads("sprite",frame.sprites.length);
    if(this.fence)gl.deleteSync(this.fence);
    this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    gl.flush();
  }

  dispose():void {
    this.canvas.removeEventListener("webglcontextlost",this.lost);
    this.canvas.removeEventListener("webglcontextrestored",this.restore);
    const gl=this.gl;
    for(const p of this.programs.values())gl.deleteProgram(p);
    for(const stream of Object.values(this.streams))stream.dispose();
    for(const mesh of this.meshes.values()){
      gl.deleteBuffer(mesh.vertices);gl.deleteBuffer(mesh.indices);
    }
    if(this.fence)gl.deleteSync(this.fence);
    gl.deleteTexture(this.noise);
    gl.deleteTexture(this.territory);
    gl.deleteBuffer(this.uniform);
    gl.deleteBuffer(this.quad);
    this.instances.clear();
    this.meshes.clear();
    this.programs.clear();
  }
}
