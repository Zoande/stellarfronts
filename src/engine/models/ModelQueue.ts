import { restoreRig, type ModelRequest, type ModelResult } from "./ModelWork";

interface Pending {
  request:ModelRequest;
  priority:number;
}

/** One job in flight leaves the rest available for reprioritization as
 * the camera moves. One worker bounds peak memory on small devices. */
export class ModelQueue {
  private worker?:Worker;
  private waiting=new Map<string,Pending>();
  private current?:ModelRequest;
  private timeout?:ReturnType<typeof setTimeout>;

  constructor(receive:(product:ModelResult)=>void) {
    if(typeof Worker==="undefined")return;
    try {
      const worker=this.worker=new Worker(new URL("./model.worker.ts",import.meta.url),
        {type:"module",name:"StellarFronts geometry"});
      worker.onerror=worker.onmessageerror=()=>this.dispose();
      worker.onmessage=(event:MessageEvent<ModelResult>)=>{
        const product=event.data;
        if(!this.worker)return;
        if(product.key!==this.current?.key || product.type!==this.current.type){
          this.dispose();
          return;
        }
        clearTimeout(this.timeout);
        this.current=undefined;
        restoreRig(product);
        receive(product);
        this.pump();
      };
    } catch {
      // A CSP or older browser may disallow module workers. The registry
      // still has its synchronous path for every model, at every quality.
      this.dispose();
    }
  }

  get active():boolean { return !!this.worker; }
  get pending():number { return this.waiting.size+Number(!!this.current); }

  request(request:ModelRequest,priority:number):void {
    if(!this.worker || this.current?.key===request.key && this.current.type===request.type)return;
    const id=request.type+":"+request.key;
    const existing=this.waiting.get(id);
    if(existing)existing.priority=Math.max(priority,existing.priority);
    else this.waiting.set(id,{request,priority});
    this.pump();
  }

  private pump():void {
    if(!this.worker || this.current || !this.waiting.size)return;
    let best:Pending|undefined;
    for(const job of this.waiting.values()){
      if(!best || best.priority<job.priority)best=job;
    }
    const job=best!.request;
    this.waiting.delete(job.type+":"+job.key);
    this.current=job;
    try {
      this.worker.postMessage(job);
      this.timeout=setTimeout(()=>this.dispose(),30_000);
    } catch {
      this.dispose();
    }
  }

  dispose():void {
    clearTimeout(this.timeout);
    this.worker?.terminate();
    this.worker=undefined;
    this.current=undefined;
    this.waiting.clear();
  }
}
