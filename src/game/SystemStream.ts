import type { GameServerClient } from "./GameServerClient";
import type { ServerStarbase, StarbaseDetailPayload, SystemDetailPayload } from "./GameProtocol";

interface StreamHandlers {
  allowed:(id:number)=>boolean;
  system:(value:SystemDetailPayload)=>void;
  station:(id:string,value:ServerStarbase|null)=>void;
  unavailable:(id:number)=>void;
}

interface Region {
  id:number;
  active:boolean;
  delivered:boolean;
  latest?:SystemDetailPayload;
  release?:()=>void;
  timer?:ReturnType<typeof setTimeout>;
  stations:Map<string,()=>void>;
  ready:Promise<boolean>;
  resolve:(ok:boolean)=>void;
}

/**
 * One speculative destination at a time. On approach the normal permission-
 * checked subscription doubles as a prefetch. Never show a cached payload until
 * the server confirms the revision for the player's current perspective.
 */
export class SystemStream {
  private region?:Region;

  constructor(
    private client:Pick<GameServerClient,"subscribeDetail">,
    private handlers:StreamHandlers,
  ) {}

  get id():number|undefined { return this.region?.id; }
  get ready():Promise<boolean> { return this.region?.ready??Promise.resolve(false); }

  prefetch(id:number):void {
    if(!this.handlers.allowed(id) || this.region?.id===id || this.region?.active)return;
    this.clear();
    let resolve!:(ok:boolean)=>void;
    const ready=new Promise<boolean>(accept=>{resolve=accept;});
    const r:Region={id,active:false,delivered:false,stations:new Map(),ready,resolve};
    this.region=r;
    // Abandon an idle approach. A later gesture can renew it. A live system
    // remains subscribed until the outward flight actually leaves the region.
    r.timer=setTimeout(()=>this.fail(r),8000);
    r.release=this.client.subscribeDetail<SystemDetailPayload>("system",id,event=>{
      if(r!==this.region)return;
      if(event.status==="unavailable" || !this.handlers.allowed(id)){
        this.fail(r);
        return;
      }
      const payload=event.payload;
      if(!payload||!("star" in payload)||payload.star.id!==id)return;
      r.latest=payload;
      if(r.active)this.deliver(r,payload);
    },{emitCached:false});
  }

  enter(id:number):void {
    if(this.region?.id!==id)this.clear();
    if(!this.handlers.allowed(id)){
      this.clear();
      this.handlers.unavailable(id);
      return;
    }
    this.prefetch(id);
    const r=this.region!;
    if(r.active)return;
    r.active=true;
    if(r.latest)this.deliver(r,r.latest);
  }

  private deliver(r:Region,payload:SystemDetailPayload):void {
    clearTimeout(r.timer);
    this.handlers.system(payload);
    if(this.region!==r)return;
    if(!r.delivered){
      r.delivered=true;
      r.resolve(true);
    }

    // Summary payloads intentionally omit modules and shipyard queues.
    // These are normal detail subscribers, separate from the panel's own
    // listener, so closing the panel does not remove visible station parts.
    const live=new Set(payload.starbases.map(station=>station.id));
    for(const [id,release] of r.stations){
      if(live.has(id))continue;
      release();
      r.stations.delete(id);
      this.handlers.station(id,null);
    }
    for(const id of live){
      if(r.stations.has(id))continue;
      const release=this.client.subscribeDetail<StarbaseDetailPayload>("starbase",id,event=>{
        if(this.region!==r||!r.stations.has(id))return;
        if(event.status==="unavailable"){
          this.handlers.station(id,null);
          r.stations.get(id)?.();
          r.stations.delete(id);
          return;
        }
        const value=event.payload;
        if(value && "starbase" in value && value.starbase.id===id && value.starbase.starId===r.id){
          this.handlers.station(id,value.starbase);
        }
      },{emitCached:false});
      r.stations.set(id,release);
    }
  }

  checkAccess():void {
    const r=this.region;
    if(r&&!this.handlers.allowed(r.id))this.fail(r);
  }

  abandon():void {
    if(!this.region?.active)this.clear();
  }

  private fail(r:Region):void {
    if(this.region!==r)return;
    this.clear();
    if(r.active)this.handlers.unavailable(r.id);
  }

  clear():void {
    const r=this.region;
    if(!r)return;
    this.region=undefined;
    clearTimeout(r.timer);
    r.resolve(false);
    r.release?.();
    for(const release of r.stations.values())release();
    r.stations.clear();
  }
}
