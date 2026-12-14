import { Frame } from "./Frame";
import { graphics, onGraphicsChanged, Resolution } from "./Graphics";
import type { Renderer } from "./WebRenderer";
import type { Pipelines } from "./Pipelines";

type RenderScene=(frame:Frame)=>void;
type ViewKind="game"|"preview"|"backdrop"|"gallery";

async function webGPU():Promise<Pipelines|null> {
  if(!navigator.gpu)return null;
  try {
    return await (await import("./Pipelines")).getPipelines();
  } catch(error) {
    console.warn("WebGPU could not start",error);
    return null;
  }
}

export function prepareGraphics():Promise<void> {
  return webGPU().then(()=>undefined);
}

/** Owns one visible canvas and its GPU resources. Multiple viewports (e.g.
 * game and designer) share the compiled pipelines but never render targets. */
export class Viewport {
  readonly frame=new Frame();
  private renderer?:Renderer;
  private device?:GPUDevice;
  private raf=0;
  private draw?:RenderScene;
  private last=0;
  private time=0;
  private pending=0;
  private restoreTimer=0;
  private recoveries=0;
  private generation=0;
  private snapshot?:BlobCallback;
  private disposed=false;
  private error?:HTMLElement;
  private resolution=new Resolution();
  private onScreen=true;
  private observer?:IntersectionObserver;
  private still?:{width:number;height:number;density:number};
  private releaseGraphics=onGraphicsChanged(()=>{
    this.resolution.reset();
    this.still=undefined;
  });
  private frames=0;
  private measured=0;
  fps=0;
  scale=1;
  get name():string { return this.renderer?.name??"Connecting"; }
  get stats() { return this.renderer?.stats??{calls:0,triangles:0}; }
  get isDisposed():boolean { return this.disposed; }

  constructor(readonly canvas:HTMLCanvasElement,private kind:ViewKind="game") {
    if((kind==="backdrop"||kind==="preview") && typeof IntersectionObserver!=="undefined"){
      this.observer=new IntersectionObserver(entries=>{
        const visible=entries[entries.length-1].isIntersecting;
        if(this.onScreen===visible)return;
        this.onScreen=visible;
        this.last=0;
        if(visible)this.schedule();
      });
      this.observer.observe(canvas);
    }
  }

  private restore():void {
    const delay=Math.min(5_000,360*2**this.recoveries++);
    this.restoreTimer=window.setTimeout(()=>void this.init(),delay);
  }

  async init():Promise<void> {
    const pass=++this.generation;
    const pipes=await webGPU();
    if(pass!==this.generation||this.disposed)return;
    try {
      if(pipes){
        const {WebRenderer}=await import("./WebRenderer");
        if(pass!==this.generation||this.disposed)return;
        this.renderer=new WebRenderer(this.canvas,pipes);
        this.device=pipes.device;
        void this.device.lost.then(info=>{
          if(this.disposed||pass!==this.generation)return;
          console.warn("Restoring lost graphics device",info.message);
          this.renderer?.dispose();
          this.renderer=undefined;
          this.device=undefined;
          this.pending=0;
          delete this.canvas.dataset.renderer;
          this.restore();
        });
      }else if(this.recoveries){
        // A canvas that has presented WebGPU frames cannot be rebound as
        // WebGL. Give the OS time to make its adapters available again.
        throw new Error("Graphics adapter is restarting");
      }else{
        const {PortableRenderer}=await import("./portable/PortableRenderer");
        if(pass!==this.generation||this.disposed)return;
        this.renderer=new PortableRenderer(this.canvas);
      }
      this.recoveries=0;
      this.still=undefined;
      this.canvas.dataset.renderer=this.renderer.name;
      delete this.canvas.dataset.fallback;
      this.error?.remove();
      this.error=undefined;
    } catch(error){
      if(this.disposed||pass!==this.generation)return;
      if(this.recoveries && this.recoveries<9){
        this.restore();
        return;
      }
      this.snapshot?.(null);
      this.snapshot=undefined;
      if(this.kind==="backdrop"){
        this.canvas.dataset.fallback="still";
        console.warn("Using the static backdrop",error);
        return;
      }
      console.error("Could not start graphics",error);
      if(!this.error){
        this.error=document.createElement("div");
        this.error.setAttribute("role","alert");
        this.error.className="sf-render-error";
        this.error.style.cssText="position:absolute;inset:35% 12% auto;padding:24px;color:#edfafc;background:#07121df5;border:1px solid #6fadc5;text-align:center;z-index:90;font:15px/1.6 system-ui";
        this.error.textContent="The 3D view requires WebGPU or WebGL 2. Enable hardware acceleration and reopen this page in a current browser.";
        this.canvas.parentElement?.append(this.error);
      }
    }
  }

  start(draw:RenderScene):void {
    if(this.disposed)return;
    this.still=undefined;
    this.draw=draw;
    this.schedule();
  }

  private schedule():void {
    if(this.draw&&!this.disposed&&!this.raf&&(this.onScreen||this.snapshot)){
      this.raf=requestAnimationFrame(this.tick);
    }
  }

  /** Capture the unadorned scene before presentation. WebGL doesn't need
   * to retain its drawing buffer on any of the other frames. */
  capture():Promise<Blob|null> {
    if(this.disposed || !this.renderer || !this.draw || this.snapshot)return Promise.resolve(null);
    return new Promise(resolve=>{
      this.snapshot=resolve;
      this.schedule();
    });
  }

  private tick=(stamp:number):void=>{
    this.raf=0;
    if(this.disposed||(!this.onScreen&&!this.snapshot))return;
    this.schedule();
    if(!this.renderer || !this.draw || this.pending>=2 || document.hidden)return;
    if(this.renderer.ready && !this.renderer.ready())return;
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if(!w||!h){
      this.snapshot?.(null);
      this.snapshot=undefined;
      return;
    }
    const density=devicePixelRatio||1;
    const freeze=this.kind==="backdrop" && !graphics.motion && !this.snapshot;
    if(freeze && this.still?.width===w && this.still.height===h && this.still.density===density)return;
    const seconds=this.last?(stamp-this.last)*.001:1/60;
    if(seconds<=0)return;
    if(this.kind==="backdrop"&&this.last&&seconds<1/31)return;
    this.last=stamp;
    this.measured+=seconds;
    this.frames++;
    if(this.measured>=.78){
      this.fps=Math.round(this.frames/this.measured);
      this.frames=this.measured=0;
    }
    const dt=Math.min(.134,seconds);
    if(graphics.motion)this.time+=dt;
    const f=this.frame;
    Object.assign(f.settings,graphics);
    f.begin(dt,this.time);
    const budget=this.kind==="preview"?2.4e6:this.kind==="backdrop"?2.1e6:8.4e6;
    const maxSize=this.device?.limits.maxTextureDimension2D??4096;
    const factor=this.kind==="preview"?f.settings.resolution:
      this.kind==="backdrop"?Math.min(1,this.resolution.sample(seconds*.5,f.settings)):
      this.resolution.sample(seconds,f.settings);
    const request=this.snapshot?2:factor*Math.min(1.5,density);
    this.scale=Math.min(request,Math.sqrt(budget/(w*h)),maxSize/w,maxSize/h);
    f.captureScale=this.snapshot?this.scale:0;
    f.camera.update(w,h);
    this.draw(f);
    if(this.disposed)return;
    this.renderer.render(f,Math.max(1,Math.floor(w*this.scale)),Math.max(1,Math.floor(h*this.scale)));
    this.still=freeze?{width:w,height:h,density}:undefined;
    if(this.snapshot){
      const save=this.snapshot;
      this.snapshot=undefined;
      try { this.canvas.toBlob(save,"image/png"); } catch { save(null); }
    }
    if(this.device){
      const current=this.device;
      this.pending++;
      const done=()=>{ if(current===this.device)this.pending=Math.max(0,this.pending-1); };
      void current.queue.onSubmittedWorkDone().then(done,done);
    }
  };

  dispose():void {
    if(this.disposed)return;
    this.disposed=true;
    this.generation++;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.restoreTimer);
    this.observer?.disconnect();
    this.releaseGraphics();
    this.snapshot?.(null);
    this.snapshot=undefined;
    this.renderer?.dispose();
    this.error?.remove();
    this.renderer=undefined;
    this.draw=undefined;
    this.device=undefined;
    delete this.canvas.dataset.renderer;
    delete this.canvas.dataset.fallback;
  }
}
