import assert from "node:assert/strict";
import test from "node:test";
import type { GameDetailEvent, GameDetailPayload } from "../../src/game/GameProtocol";
import type { GameServerClient } from "../../src/game/GameServerClient";
import { SystemStream } from "../../src/game/SystemStream";

function setup(){
  const blocked=new Set<number>();
  const calls:string[]=[];
  const views:string[]=[];
  const callbacks:Array<(e:GameDetailEvent)=>void>=[];
  const client:Pick<GameServerClient,"subscribeDetail">={
    subscribeDetail(scope,id,handler,options){
      assert.equal(options?.emitCached,false);
      calls.push("+"+scope+id);
      callbacks.push(handler as (e:GameDetailEvent)=>void);
      return ()=>calls.push("-"+scope+id);
    },
  };
  const emit=(index:number,payload:unknown=null)=>callbacks[index]({
    type:"detail",scope:"system",status:payload?"full":"unavailable",revision:"1",
    payload:payload as GameDetailPayload,
  });
  const stream=new SystemStream(client,{
    allowed:id=>!blocked.has(id),
    system:data=>views.push("system"+data.star.id),
    station:(id,station)=>views.push(id+(station?" on":" off")),
    unavailable:id=>views.push("unavailable"+id),
  });
  return {stream,blocked,calls,views,emit};
}

test("a confirmed prefetch becomes the live system without a second request",async()=>{
  const {stream,calls,emit,views}=setup();
  stream.prefetch(2);
  stream.prefetch(2);
  emit(0,{star:{id:2},starbases:[{id:"A"}]});
  assert.deepEqual(views,[]);
  stream.enter(2);
  assert.equal(await stream.ready,true);
  emit(1,{starbase:{id:"A",starId:2}});
  emit(0,{star:{id:2},starbases:[]});
  emit(1,{starbase:{id:"A",starId:2}});
  stream.clear();
  stream.clear();
  assert.deepEqual(calls,["+system2","+starbaseA","-starbaseA","-system2"]);
  assert.deepEqual(views,["system2","A on","system2","A off"]);
});

test("reversing a flight or changing the destination ignores late network callbacks",async()=>{
  const {stream,emit,calls,views}=setup();
  stream.prefetch(1);
  stream.abandon();
  stream.enter(2);
  const old=stream.ready;
  stream.enter(3);
  assert.equal(await old,false);
  emit(1,{star:{id:2},starbases:[]});
  emit(0,{star:{id:1},starbases:[]});
  emit(2,{star:{id:4},starbases:[]});
  assert.deepEqual(views,[]);
  emit(2,{star:{id:3},starbases:[]});
  stream.abandon();
  assert.equal(await stream.ready,true);
  assert.deepEqual(views,["system3"]);
  stream.clear();
  assert.deepEqual(calls,["+system1","-system1","+system2","-system2","+system3","-system3"]);
});

test("a revoked destination drops the system and station data immediately",async()=>{
  const {stream,blocked,emit,calls,views}=setup();
  blocked.add(5);
  stream.prefetch(5);
  assert.equal(calls.length,0);
  stream.enter(4);
  emit(0,{star:{id:4},starbases:[{id:"B"}]});
  blocked.add(4);
  stream.checkAccess();
  emit(1,{starbase:{id:"B",starId:4}});
  assert.equal(stream.id,undefined);
  assert.deepEqual(views,["system4","unavailable4"]);
  assert.deepEqual(calls,["+system4","+starbaseB","-system4","-starbaseB"]);
  stream.enter(3);
  const pending=stream.ready;
  emit(2);
  assert.equal(await pending,false);
  assert.equal(views.at(-1),"unavailable3");
});
