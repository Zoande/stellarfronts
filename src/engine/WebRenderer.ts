import { Batches } from "./Batches";
import { Frame } from "./Frame";
import { SkyState } from "./SkyState";
import { COLOR_USAGE, DEPTH, HDR, Pipelines } from "./Pipelines";

class Targets {
  private textures: GPUTexture[] = [];
  private readonly color:GPUTexture;
  private readonly history=new SkyState();
  private sky?:GPUTexture;
  readonly hdr: GPUTextureView;
  readonly depth: GPUTextureView;
  readonly shadow: GPUTextureView;
  readonly shadowGroup: GPUBindGroup;
  readonly levels: GPUTextureView[] = [];
  readonly sources: GPUBindGroup[] = [];
  readonly final: GPUBindGroup;

  constructor(p:Pipelines,readonly width:number,readonly height:number,readonly shadowSize:number) {
    const make = (label:string,w:number,h:number,format:GPUTextureFormat=HDR) => {
      const t=p.device.createTexture({label,size:[w,h],format,usage:COLOR_USAGE});
      this.textures.push(t);
      return t.createView();
    };
    this.color=p.device.createTexture({
      label:"HDR",size:[width,height],format:HDR,usage:COLOR_USAGE|GPUTextureUsage.COPY_DST,
    });
    this.textures.push(this.color);
    this.hdr=this.color.createView();
    this.depth=make("Perspective depth",width,height,DEPTH);
    this.shadow=make("Local shadows",shadowSize,shadowSize,DEPTH);
    this.shadowGroup=p.device.createBindGroup({layout:p.shadows,entries:[
      {binding:0,resource:this.shadow},{binding:1,resource:p.comparison},
    ]});
    for (let i=1;i<=4;i++) {
      this.levels.push(make("Bloom "+i,Math.max(1,width>>i),Math.max(1,height>>i)));
    }
    for (const view of [this.hdr,...this.levels]) {
      this.sources.push(p.device.createBindGroup({layout:p.filter,entries:[
        {binding:0,resource:view},{binding:1,resource:p.clamp},
      ]}));
    }
    this.final=p.device.createBindGroup({layout:p.output,entries:[
      {binding:0,resource:this.hdr},{binding:1,resource:p.clamp},
      {binding:2,resource:this.levels[0]},{binding:3,resource:this.depth},
    ]});
  }
  restoreSky(p:Pipelines,encoder:GPUCommandEncoder,batches:Batches,f:Frame):boolean {
    const mode=this.history.next(batches.uniformArray,f.galaxy?.territory);
    if(mode==="direct")return false;
    const size:GPUExtent3D=[this.width,this.height];
    if(mode==="record"||!this.sky){
      if(!this.sky){
        this.sky=p.device.createTexture({
          label:"Distant light",size,format:HDR,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC,
        });
        this.textures.push(this.sky);
      }
      const pass=encoder.beginRenderPass({
        label:"Distant light",
        colorAttachments:[{view:this.sky.createView(),loadOp:"clear",storeOp:"store",clearValue:[0,0,0,1]}],
        depthStencilAttachment:{view:this.depth,depthLoadOp:"clear",depthClearValue:0,depthStoreOp:"discard"},
      });
      batches.sky(pass,f);
      pass.end();
    }
    // Preserve all HDR detail. Bloom and tonemapping run after the live
    // stars, clouds, bodies and ships have been composed over this copy.
    encoder.copyTextureToTexture({texture:this.sky},{texture:this.color},size);
    return true;
  }

  dispose():void { this.textures.forEach(t=>t.destroy()); }
}

export interface Renderer {
  readonly name: string;
  readonly stats: { calls: number; triangles: number };
  ready?():boolean;
  render(frame:Frame,width:number,height:number):void;
  dispose():void;
}

export class WebRenderer implements Renderer {
  readonly name = "WebGPU";
  private readonly context: GPUCanvasContext;
  private targets?:Targets;
  readonly stats:Batches;

  constructor(private canvas:HTMLCanvasElement,private p:Pipelines) {
    const context=canvas.getContext("webgpu");
    if (!context) throw new Error("Cannot initialize the WebGPU canvas");
    this.context=context;
    context.configure({device:p.device,format:p.format,alphaMode:"opaque"});
    this.stats=new Batches(p);
  }

  render(f:Frame,width:number,height:number):void {
    const p=this.p;
    const shadowSize=f.settings.shadows?(f.settings.detail===3?2048:1024):1;
    if (!this.targets || width!==this.targets.width || height!==this.targets.height || this.targets.shadowSize!==shadowSize) {
      this.targets?.dispose();
      this.canvas.width=width;
      this.canvas.height=height;
      this.targets=new Targets(p,width,height,shadowSize);
    }
    const t=this.targets;
    const batches=this.stats;
    batches.prepare(f,width,height);
    const encoder=p.device.createCommandEncoder({label:"StellarFronts frame"});

    if (f.galaxy || f.horizon)batches.prepareDisk(encoder,f.horizon);
    if (f.shadowFocus && f.settings.shadows && f.instances.length) {
      const shadow=encoder.beginRenderPass({
        label:"Local shadows",colorAttachments:[],
        depthStencilAttachment:{view:t.shadow,depthLoadOp:"clear",depthClearValue:1,depthStoreOp:"store"},
      });
      batches.drawModels(shadow);
      shadow.end();
    }
    // Reuse a bloom level before the extraction pass. It is never sampled
    // while attached and costs no additional render-target memory. Keep
    // small previews and the Ultra preset at native volume resolution.
    let volume:GPUBindGroup|undefined;
    if(f.clouds.length && f.settings.detail<3 && Math.min(width,height)>192){
      const mip=f.settings.detail===0 && Math.min(width,height)>384 ? 1:0;
      const gas=encoder.beginRenderPass({
        label:"Nebulae",colorAttachments:[{view:t.levels[mip],loadOp:"clear",storeOp:"store",clearValue:[0,0,0,0]}],
      });
      batches.volumes(gas,f.clouds.length);
      gas.end();
      volume=t.sources[mip+1];
    }
    const cached=t.restoreSky(p,encoder,batches,f);
    const scene=encoder.beginRenderPass({
      label:"Universe",
      colorAttachments:[{view:t.hdr,loadOp:cached?"load":"clear",storeOp:"store",clearValue:[0,0,0,1]}],
      depthStencilAttachment:{view:t.depth,depthLoadOp:"clear",depthClearValue:0,depthStoreOp:"store"},
    });
    if(!cached)batches.sky(scene,f);
    batches.scene(scene,f,t.shadowGroup,volume);
    scene.end();

    const post = (pipeline:GPURenderPipeline, group:GPUBindGroup, view:GPUTextureView, add=false) => {
      const pass=encoder.beginRenderPass({label:pipeline.label,colorAttachments:[
        {view,loadOp:add?"load":"clear",storeOp:"store",clearValue:[0,0,0,1]},
      ]});
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,batches.global);
      pass.setBindGroup(1,group);
      pass.draw(3);
      pass.end();
      batches.calls++;
    };
    if (f.settings.bloom) {
      for (let i=0;i<t.levels.length;i++) post(i===0?p.bright:p.down,t.sources[i],t.levels[i]);
      for (let i=t.levels.length-2;i>=0;i--) post(p.up,t.sources[i+2],t.levels[i],true);
    }
    post(p.final,t.final,this.context.getCurrentTexture().createView());
    p.device.queue.submit([encoder.finish()]);
  }
  dispose():void {
    this.context.unconfigure();
    this.targets?.dispose();
    this.stats.dispose();
  }
}
