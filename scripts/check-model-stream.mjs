import assert from "node:assert/strict";

/** Exercise the bundled worker protocol in an actual browser. A shape is
 * ready only when its hull, sockets, components and moving joints agree
 * with the immediate path used in the editor. */
export async function checkModelStream(page) {
  const result=await page.evaluate(async()=>{
    const {SystemAssetRegistry}=await import("/src/engine/SystemAssetRegistry.ts");
    const {Frame}=await import("/src/engine/Frame.ts");
    const {Pose}=await import("/src/engine/math.ts");
    const {STARBASE_BUILDING_KINDS}=await import("/src/data/Starbase.ts");
    const registry=new SystemAssetRegistry();
    registry.stream();
    if(!registry.streaming)throw Error("Geometry worker failed to start");
    let ticks=0;
    async function settle(){
      const start=performance.now();
      while(registry.pending && performance.now()-start<45_000){
        await new Promise(resolve=>requestAnimationFrame(resolve));
        ticks++;
      }
      if(registry.pending||!registry.streaming)throw Error("Geometry worker failed to complete");
    }
    await settle();
    const style={buildings:STARBASE_BUILDING_KINDS,shipyards:[{slot:1,kind:"corvette",fraction:.75}]};
    const ships=["constructionShip","colonizationShip","battleship"];
    const resolve=()=>[
      registry.flightStation("starFortress",180,2,style),
      ...ships.map(kind=>registry.flightShip(kind,180,2)),
    ];
    const initial=resolve().map(s=>s.detail);
    const jobs=registry.pending;
    for(let i=0;i<30;i++)resolve();
    if(jobs!==registry.pending)throw Error("Duplicate geometry jobs");
    await settle();
    const ready=resolve();
    const exact=new SystemAssetRegistry();
    const expected=[exact.station("starFortress",2),...ships.map(k=>exact.ship(k,2))];
    function frame(assets,[base,...fleet]){
      const f=new Frame();
      f.begin(1/60,8.5);
      const root=new Pose().yaw(.4).roll(-.12);
      assets.drawStation(f,base,root,style);
      for(const [i,ship] of fleet.entries()){
        const pose=root.move(i*12,4,0);
        assets.drawShip(f,ship,pose,{thrust:.8,bearing:.7});
        f.light(assets.shipEmitter(ship,pose,0,.7),[1,0,0],.1);
      }
      const signature=f.instances.map(({model,pose})=>[model.name,model.indices.length,model.vertices.length,pose]);
      return JSON.stringify([signature,f.sprites,f.lights]);
    }
    const match=frame(registry,ready)===frame(exact,expected);
    const same=resolve().every((item,i)=>item===ready[i]);
    if(registry.pending)throw Error("Late work during steady-state draw");
    registry.dispose();
    exact.dispose();
    // Disposing while the first job is in flight must also cancel the queue.
    registry.stream();
    registry.dispose();
    return {jobs,ticks,initial,final:ready.map(s=>s.detail),match,same,disposed:!registry.streaming&&!registry.pending};
  });
  assert.ok(result.ticks>0 && result.jobs>0);
  assert.deepEqual(result.initial,[0,0,0,0]);
  assert.deepEqual(result.final,[2,2,2,2]);
  assert.ok(result.match && result.same && result.disposed);
  console.log("Geometry worker completed",result.jobs,"unique jobs with matching transforms, motion and attachments");
}
