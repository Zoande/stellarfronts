import test from "node:test";
import assert from "node:assert/strict";
import { generateStarMap } from "../../src/data/StarMap";
import { Camera } from "../../src/engine/Camera";
import { Flight, GALAXY_SCALE, ENTER_RADIUS, LEAVE_RADIUS } from "../../src/engine/Flight";
import { Resolution } from "../../src/engine/Graphics";
import { Frame, GRAPHICS } from "../../src/engine/Frame";
import { GalacticMap } from "../../src/engine/GalacticMap";
import { Vec3 } from "../../src/engine/math";
import { drawSun, Solar } from "../../src/engine/Solar";
import { SpatialIndex } from "../../src/engine/SpatialIndex";

const stars=generateStarMap(600,400,20,872,28);
const [a,b]=stars;
function setup(){
  const events:string[]=[];
  const camera=new Camera();
  const controller=new Flight(camera,{
    prefetch:s=>events.push("prefetch-"+s.id),
    enter:s=>events.push("enter-"+s.id),
    leave:s=>events.push("leave-"+s.id),
  });
  const advance=(frames=120)=>{
    for(let i=0;i<frames;i++)controller.update(1/60,1280,720);
  };
  advance(1);
  return {events,camera,controller,advance};
}

test("a cinematic offset preserves the tracked orbit, picking ray and framing through a turn",()=>{
  const {controller:flight,camera:c,advance}=setup();
  flight.visit(a);
  advance();
  let p=new Vec3(6,0,-15);
  flight.track({id:"escort",position:()=>p,radius:1},4);
  advance();
  const eye=c.eye, radius=c.radius;
  flight.look(-.31,.155);
  advance();
  const here=c.project(p)!;
  assert.ok(here.x>850 && here.y>450);
  assert.ok(Vec3.distance(c.eye,eye)<1e-5);
  assert.equal(c.radius,radius);
  assert.ok(c.ray(here.x,here.y).dot(p.subtract(c.eye).normalized())>.999999);
  flight.rotate(1.43,.57);
  for(let i=0;i<80;i++){
    p=p.add(new Vec3(.06,.018,-.028));
    advance(1);
    const next=c.project(p)!;
    assert.ok(Math.hypot(next.x-here.x,next.y-here.y)<1e-4);
  }
  assert.ok(Vec3.distance(c.eye,eye)>2);
  assert.equal(flight.tracking,"escort");
  // Reprojecting the same instant must preserve the offset.
  flight.update(0,1280,720);
  assert.ok(Math.abs(c.project(p)!.x-here.x)<1e-4);
  flight.centerLens();
  advance();
  assert.ok(Math.abs(c.project(p)!.x-640)<1e-4);
  assert.equal(flight.tracking,"escort");
});

test("off-axis views return to the center on zoom-out, refocus and loss of tracking",()=>{
  const {controller:flight,camera:c,advance}=setup();
  flight.visit(a);
  advance();
  const p=new Vec3(39,0,-6);
  let live=true;
  const target={id:"ring",position:()=>live?p:null,radius:1};
  for(const reason of ["zoom","focus","hidden"]){
    flight.track(target,2);
    advance();
    flight.look(.75,0);
    advance();
    assert.ok(c.project(p)!.x<0);
    if(reason==="zoom")flight.zoom(Math.log(23),640,360);
    if(reason==="focus")flight.track(target,2);
    if(reason==="hidden")live=false;
    advance();
    assert.equal(flight.tracking,reason==="focus"?"ring":null);
    assert.ok(Math.abs(c.project(c.target)!.x-640)<1e-4);
  }
});

test("reference-frame changes preserve every pixel of the projected map",()=>{
  const {camera,controller,advance}=setup();
  const project=(star:typeof a)=>camera.project(controller.galaxyPoint(star.x,star.z))!;
  const before=stars.map(project);
  const oldRadius=camera.radius;
  controller.visit(a);
  assert.equal(camera.radius,oldRadius);
  assert.deepEqual(controller.galaxyPoint(a.x,a.z),new Vec3());
  stars.map(project).forEach(({x,y,depth},i)=>{
    assert.ok(Math.hypot(x-before[i].x,y-before[i].y,depth-before[i].depth)<1e-8);
  });
  advance();
  assert.ok(camera.target.length()<1e-4);
  controller.exit();
  advance();
  assert.equal(controller.star,null);
  assert.ok(Math.abs(controller.galaxyRadius-1200)<1e-3);
});

test("inward wheel gestures prefetch once, hold the chosen star and reverse without a scene cut",()=>{
  const {controller,camera,events,advance}=setup();
  const point=camera.project(controller.galaxyPoint(a.x,a.z))!;
  let previous=camera.radius;
  for(let i=0;i<17;i++){
    controller.zoom(-.288,point.x,point.y,i===0?a:b);
    advance(4);
    assert.ok(camera.radius<previous);
    previous=camera.radius;
  }
  advance();
  assert.deepEqual(events,["prefetch-"+a.id,"enter-"+a.id]);
  assert.equal(controller.star?.id,a.id);
  assert.equal(controller.systemMix,1);
  const start=controller.goalRadius;
  controller.zoom(Math.log((ENTER_RADIUS+1)/start),640,360);
  advance();
  assert.ok(controller.star);
  controller.zoom(Math.log((LEAVE_RADIUS+100)/controller.goalRadius),640,360);
  advance(1);
  controller.zoom(-.41,640,360);
  advance();
  assert.equal(events.length,2);
  controller.zoom(1,640,360);
  advance();
  assert.deepEqual(events,["prefetch-"+a.id,"enter-"+a.id,"leave-"+a.id]);
  assert.equal(controller.systemMix,0);
});

test("the approach follows zoom distance independently of wheel event frequency",()=>{
  const journey=(steps:number)=>{
    const {controller,camera,advance,events}=setup();
    const p=camera.project(controller.galaxyPoint(a.x,a.z))!;
    const interval=Math.log(ENTER_RADIUS*1.65/controller.goalRadius)/steps;
    for(let i=0;i<steps;i++)controller.zoom(interval,p.x,p.y,a);
    advance();
    assert.deepEqual(events,["prefetch-"+a.id]);
    return camera.project(controller.galaxyPoint(a.x,a.z))!;
  };
  const wheel=journey(1);
  assert.ok(Math.hypot(wheel.x-640,wheel.y-360)>1);
  for(const steps of [4,15,60,120,240]){
    const target=journey(steps);
    assert.ok(Math.hypot(wheel.x-target.x,wheel.y-target.y)<.001,`${steps} events`);
  }
});

test("empty or hidden space cannot enter a system. A cancelled target releases exactly once",()=>{
  const {controller,events,advance}=setup();
  for(let i=0;i<44;i++)controller.zoom(-.29,540,313,null);
  advance();
  assert.equal(events.length,0);
  assert.ok(controller.goalRadius>=GALAXY_SCALE*40);
  controller.zoom(-.4,540,313,a);
  advance();
  controller.cancel();
  advance();
  assert.equal(controller.star,null);
  assert.equal(events.length,3);
  assert.equal(controller.tracking,null);
});

test("a slow wheel crossing or a turn toward a star at minimum map radius starts at zero local opacity",()=>{
  for(const approach of [61.1,41]){
    const {controller,camera,advance}=setup();
    controller.zoom(Math.log(approach*GALAXY_SCALE/controller.goalRadius),640,360,approach>61?a:null);
    advance();
    const start=controller.star;
    assert.equal(start,null);
    assert.equal(controller.systemMix,0);
    const eye=camera.eye.add(controller.galaxyOrigin.scale(-1));
    controller.zoom(-.1,640,360,a);
    assert.equal(controller.star?.id,a.id);
    assert.ok(Vec3.distance(eye,camera.eye.subtract(controller.galaxyOrigin))<.00001);
    assert.equal(controller.systemMix,0);
    let mix=0;
    for(let i=0;i<30;i++){
      advance(1);
      const alpha=controller.systemMix;
      assert.ok(alpha>=mix && alpha-mix<.121,`step ${alpha-mix} at ${approach} on frame ${i}`);
      mix=alpha;
    }
    assert.ok(mix>.1);
    controller.zoom(-1.3,640,360,a);
    advance();
    assert.equal(controller.systemMix,1);
    controller.exit();
    advance();
    assert.equal(controller.systemMix,0);
  }
});

test("late system detail fades in without restarting the star or the sky",()=>{
  const {controller,camera,advance}=setup();
  const star=stars.find(s=>s.system.planets.length>0)!;
  const index=new SpatialIndex();
  const solar=new Solar(index);
  const frame=new Frame();
  controller.visit(star);
  advance();
  assert.equal(controller.systemMix,1);
  solar.update(star,[],2100);
  // A local subscription can complete well after the flight has settled.
  controller.detailsArrived();
  const position=camera.eye;
  let previous=0;
  for(let i=0;i<18;i++){
    frame.begin(1/60,i/60);
    const alpha=controller.detailMix;
    assert.equal(controller.systemMix,1);
    drawSun(frame,star,controller.systemMix);
    solar.draw(frame,star,[],alpha,true);
    assert.equal(frame.bodies[0].alpha,1);
    if(i===0){
      assert.equal(alpha,0);
      assert.equal(frame.worlds.length,0);
    }else{
      assert.equal(frame.worlds.length,star.system.planets.length);
      assert.equal(frame.worlds[0].alpha,alpha);
    }
    assert.ok(alpha>=previous && alpha-previous<.11);
    assert.ok(Vec3.distance(position,camera.eye)<.00001);
    previous=alpha;
    advance(1);
  }
  assert.equal(controller.detailMix,1);
  controller.exit();
  advance();
  assert.equal(controller.detailMix,0);
  controller.visit(a);
  controller.detailsArrived();
  for(let i=0;i<20;i++){
    advance(1);
    assert.equal(controller.detailMix,controller.systemMix,"a prefetched layer must follow the original curve");
  }
  controller.cancel();
  assert.equal(controller.detailMix,0);
});

test("tracking a moving object follows its orbit and releases when it leaves sensor range",()=>{
  const {controller,camera,advance}=setup();
  let focus:Vec3|null=new Vec3(13.71,4.8,7);
  controller.visit(a);
  controller.track({id:"fleet:1",position:()=>focus,radius:.52},2.1);
  advance();
  assert.ok(Vec3.distance(focus,camera.target)<.001);
  focus=new Vec3(14.03,4.8,8.2);
  advance(1);
  assert.ok(Vec3.distance(focus,camera.target)<.001);
  controller.zoom(-3,640,360);
  assert.ok(controller.goalRadius>.52);
  focus=null;
  advance(1);
  assert.equal(controller.tracking,null);
  controller.rotate(.04,.3);
  controller.pan(.015,-.03);
  advance();
  const ground=camera.ground(640,360,camera.target.y);
  assert.ok(ground&&Vec3.distance(ground,camera.target)<1e-4);
  assert.ok(camera.sphereHit(640,360,camera.target,.013));
});

test("edge-on refocus clears the stellar surface without a cut and arrives in real time",()=>{
  const bodies=[{position:new Vec3(),radius:6},{position:new Vec3(23,0,0),radius:1.55}];
  for(const fps of [8,24,60,120]){
    const {controller:f,camera:c,advance}=setup();
    f.visit(a);
    advance();
    f.rotate(-c.alpha,Math.PI/2-c.beta);
    f.track({id:"left",radius:1,position:()=>new Vec3(-32,0,0)},4);
    advance();
    const destination=new Vec3(32,0,0);
    f.track({id:"right",radius:1,position:()=>destination},4);
    let farthest=0;
    for(let i=0;i<Math.ceil(.71*fps);i++){
      const before=c.forward;
      destination.z+=.08/fps;
      f.update(1/fps,1280,720,bodies);
      assert.ok(c.forward.dot(before)>Math.cos(4/fps),"sudden change in viewing angle");
      farthest=Math.max(farthest,c.radius);
      for(const planet of bodies)assert.ok(Vec3.distance(c.eye,planet.position)>planet.radius*1.07);
      const screen=c.project(c.target)!;
      assert.ok(Math.hypot(screen.x-640,screen.y-360)<1e-7);
    }
    assert.ok(farthest>15,"pull back to see some of the intervening space");
    assert.ok(Vec3.distance(c.target,destination)<1e-7);
    assert.ok(Math.abs(c.radius-4)<1e-7);
    assert.equal(f.tracking,"right");
    assert.ok(Math.abs(c.beta-Math.PI/2)<.00001);
  }
});

test("wheel, pan and loss of visibility can interrupt a transfer",()=>{
  const {controller:f,camera:c,advance}=setup();
  let end:Vec3|null=new Vec3(38,0,0);
  const subject={id:"world",radius:1.2,position:()=>end};
  const port={id:"port",radius:2,position:()=>new Vec3(-38,0,0)};
  f.visit(a);
  advance();
  f.track(port,7);
  advance();
  f.track(subject,5);
  advance(11);
  const midway=c.eye.clone();
  f.zoom(-.25,640,360);
  assert.deepEqual(c.eye,midway);
  advance();
  assert.ok(c.radius<5 && Vec3.distance(c.target,end)<.001);
  f.track(port,7);
  advance(10);
  f.pan(.28,.11);
  const expected=f.goalRadius;
  advance();
  assert.equal(f.tracking,null);
  assert.equal(c.radius,expected);
  assert.ok(Vec3.distance(c.target,port.position())>.5);
  f.track(subject,5);
  advance(10);
  end=null;
  advance();
  assert.equal(f.tracking,null);
  f.exit();
  advance();
  assert.equal(f.star,null);
});

test("a manual pan stays outside a body on either side of the orbital plane",()=>{
  const c=new Camera();
  const origin=new Vec3();
  c.alpha=.75;
  c.radius=3;
  for(const side of [-1,1]){
    c.beta=Math.PI/2+side*.01;
    const pose=[c.alpha,c.beta,c.radius];
    for(let i=-150;i<=150;i++){
      c.target=new Vec3(i/50-3*Math.cos(.75),0,-3*Math.sin(.75));
      c.update(900,600);
      const raw=c.eye.clone();
      c.clearSurface(origin,2);
      assert.ok(c.eye.length()>=2.159999);
      assert.equal(Math.sign(c.eye.y),-side);
      assert.deepEqual([c.alpha,c.beta,c.radius],pose);
      if(Math.abs(i)===150)assert.deepEqual(c.eye,raw);
      assert.ok(c.ray(450,300).dot(c.target.subtract(c.eye).normalized())>.999999);
      assert.ok(Math.abs(c.right.dot(c.forward))<1e-7);
    }
  }
});

test("rotating through the orbital plane and changing gestures never swaps hemispheres in a frame",()=>{
  const body={key:"star",position:new Vec3(),radius:2.9};
  for(const range of [3.8,11.3,68]){
    for(const interrupt of [false,true]){
      const {controller:f,camera:c,advance}=setup();
      f.visit(a);
      advance();
      f.rotate(-c.alpha,.3-c.beta);
      const focus=new Vec3(-range,0,0);
      f.track({id:"point",radius:.55,position:()=>focus},range);
      advance();
      for(let i=0;i<200;i++){
        const before=c.forward;
        if(!interrupt||i<51)f.rotate(0,i<100?.025:-.025);
        else if(i===51)f.zoom(-.12,640,360);
        f.update(1/60,1280,720,[body]);
        assert.ok(c.forward.dot(before)>Math.cos(interrupt?.09:.026));
        assert.ok(Vec3.distance(c.eye,body.position)>1.07*body.radius);
        const screen=c.project(focus)!;
        assert.ok(Math.hypot(screen.x-640,screen.y-360)<1e-6);
      }
    }
  }
});

test("adaptive rendering has hysteresis and respects explicit full resolution",()=>{
  const scale=new Resolution();
  const sample=(dt:number,n:number)=>{
    for(let i=0;i<n;i++)scale.sample(dt,GRAPHICS.High);
    return scale.sample(dt,GRAPHICS.High);
  };
  assert.equal(sample(.08,5),GRAPHICS.High.resolution);
  const slow=sample(.044,144);
  assert.ok(slow<GRAPHICS.High.resolution && slow>=.5);
  assert.ok(sample(.014,840)>slow);
  assert.equal(scale.sample(.041,GRAPHICS.Ultra),2);
});

test("the approach keeps a large station clear of its star until the player takes over",()=>{
  const {controller,camera,advance}=setup();
  const base=new Vec3(4.2,4.8,-10.5);
  const original=camera.alpha;
  controller.visit(a);
  controller.frameStation(base,10.6);
  assert.equal(camera.alpha,original);
  advance();
  const center=camera.project(new Vec3())!;
  const station=camera.project(base)!;
  assert.ok(Math.hypot(center.x-station.x,center.y-station.y)>camera.focal*9.5/camera.radius);
  controller.exit();
  advance();
  assert.ok(Math.abs(camera.alpha-original)<.00001);
  controller.visit(a);
  controller.rotate(.351,0);
  controller.frameStation(base,10.6);
  advance();
  assert.ok(Math.abs(camera.alpha-original-.351)<.001);
});

test("turning the screen fits both wide views and restores the original zoom",()=>{
  const {controller,camera,advance}=setup();
  const portrait=()=>{ for(let i=0;i<120;i++)controller.update(1/60,390,844); };
  const initial=camera.radius;
  portrait();
  for(const x of [-688,688]){
    const p=camera.project(controller.galaxyPoint(x,0))!;
    assert.ok(p.x>0 && p.x<390);
  }
  assert.ok(controller.galaxyRadius>4000);
  controller.zoom(.5,195,422);
  assert.ok(controller.goalRadius>camera.radius);
  controller.zoom(-Math.log(1.25),195,422);
  controller.visit(a);
  portrait();
  assert.ok(camera.radius>=290);
  advance();
  assert.ok(Math.abs(camera.radius-135)<.001);
  portrait();
  controller.exit();
  advance();
  assert.ok(Math.abs(camera.radius-initial)<.001);
});

test("turning the screen preserves a tracked ship's framing and close inspection limit",()=>{
  const {controller,camera,advance}=setup();
  const ship={id:"ship:1",position:()=>new Vec3(13.71,4.8,7),radius:.41};
  controller.visit(a);
  controller.track(ship,3.86*ship.radius);
  advance();
  const extent=()=>camera.extent(ship.position(),ship.radius)/Math.min(camera.width,camera.height);
  const fraction=extent();
  const portrait=()=>{ for(let i=0;i<120;i++)controller.update(1/60,390,844); };
  portrait();
  assert.ok(Math.abs(extent()-fraction)<.001);
  assert.equal(controller.tracking,ship.id);
  advance();
  assert.ok(Math.abs(extent()-fraction)<.001);
  controller.zoom(-4,640,360);
  advance();
  const nearest=camera.radius;
  portrait();
  assert.ok(Math.abs(camera.radius-nearest)<.001);
  advance();
  assert.ok(Math.abs(camera.radius-nearest)<.001);
});

test("a fast wheel burst cannot fall into a star or latch onto passing objects",()=>{
  const {controller,camera,advance,events}=setup();
  const point=camera.project(controller.galaxyPoint(a.x,a.z))!;
  const passing={id:"planet",position:()=>new Vec3(19,0,-12),radius:1.6};
  for(let i=0;i<16;i++){
    controller.zoom(-1.3,point.x,point.y,a,passing);
    advance(1);
  }
  assert.deepEqual(events,["prefetch-"+a.id,"enter-"+a.id]);
  assert.ok(controller.goalRadius>=12);
  assert.equal(controller.tracking,null);
  advance();
  assert.ok(camera.target.length()<.001);
  controller.zoom(-.25,100,100,null,passing);
  advance(2);
  controller.zoom(-.4,102,98,null,{...passing,id:"other"});
  assert.equal(controller.tracking,"planet");
  controller.zoom(-.4,300,182,null,{...passing,id:"new"});
  assert.equal(controller.tracking,"new");
});

test("a destination revoked at entry returns to the preceding position",()=>{
  const camera=new Camera();
  const controller=new Flight(camera,{
    prefetch:()=>{},enter:()=>controller.cancel(),leave:()=>{},
  });
  const initial=camera.radius;
  controller.visit(a);
  for(let i=0;i<120;i++)controller.update(1/60,1280,720);
  assert.equal(controller.star,null);
  assert.equal(controller.approaching,null);
  assert.equal(controller.goalRadius,initial);
  assert.ok(camera.target.length()<.001);
});

test("whole-map reset smoothly restores projection from a rotated, tracked system",()=>{
  const {controller,camera,advance,events}=setup();
  const original=camera.eye.clone();
  controller.pan(.1,.05);
  controller.rotate(1.7,-.45);
  controller.visit(a);
  advance();
  controller.track({id:"port",radius:6,position:()=>new Vec3(4,4,-10)},26);
  advance();
  const prior=camera.eye.clone();
  controller.overview();
  assert.deepEqual(camera.eye,prior);
  assert.equal(controller.tracking,null);
  advance();
  assert.equal(controller.star,null);
  assert.equal(controller.approaching,null);
  assert.ok(Vec3.distance(camera.eye,original)<.01);
  assert.deepEqual(events,["prefetch-"+a.id,"enter-"+a.id,"leave-"+a.id]);
});

test("cinematic frames drop map orders, targeting and hover emphasis but retain the same intelligence",()=>{
  const map=new GalacticMap(stars,[[a.id,b.id]],[]);
  const f=new Frame();
  const controller=new Flight(f.camera,{prefetch(){},enter(){},leave(){}});
  controller.update(1/60,1280,720);
  const known=new Set([a.id]);
  const draw=(cinematic:boolean,hover?:number)=>{
    f.begin(1/60,3);
    map.draw(f,controller,{known,visible:known,cinematic,hover,targets:hover===undefined?undefined:new Set([b.id])});
    return structuredClone({sprites:f.sprites,lines:f.lines});
  };
  const clean=draw(true);
  assert.ok(clean.sprites.length);
  assert.deepEqual(draw(true,a.id),clean);
  assert.equal(clean.lines.length,0);
  assert.ok(!clean.sprites.some(s=>s.style==="reticle"));
  const tactical=draw(false,a.id);
  assert.ok(tactical.lines.length);
  assert.ok(tactical.sprites.some(s=>s.style==="reticle"));
  assert.deepEqual(draw(true),clean);
});
