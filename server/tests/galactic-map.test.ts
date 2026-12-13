import test from "node:test";
import assert from "node:assert/strict";
import { generateStarMap, StarType } from "../../src/data/StarMap";
import { Frame } from "../../src/engine/Frame";
import { Flight } from "../../src/engine/Flight";
import { GalacticMap } from "../../src/engine/GalacticMap";
import { Territory, TERRITORY_HEIGHT, TERRITORY_WIDTH } from "../../src/engine/Territory";

const stars=generateStarMap(300,300,3,5483,29).map((star,i)=>({
  ...star, x:i*40-40, z:0, type:StarType.K,luminosity:1,
}));
const lanes:[number,number][]=[[0,1],[1,2]];

function setup(){
  const f=new Frame();
  const controller=new Flight(f.camera,{prefetch(){},enter(){},leave(){}});
  const map=new GalacticMap(stars,lanes,[{id:7,kind:"ionStorm",starIds:[0],centerX:-40,centerZ:0,radiusWorld:36}]);
  const step=(n=1)=>{
    f.begin(1/60,0);
    for(let i=0;i<n;i++)controller.update(1/60,1280,720);
  };
  step();
  return {f,map,controller,step};
}

test("known lane endpoints, masked ownership and pointer matching use the same positions",()=>{
  const {f,map,controller}=setup();
  const known=new Set([0]);
  map.updateOwnership([0,0,0],[[0,1,1]],known);
  map.draw(f,controller,{known,visible:known});
  assert.equal(f.lines.length,1);
  assert.equal(f.sprites.length,3);
  assert.ok(f.sprites[0].power>f.sprites[1].power);
  const bytes=f.galaxy!.territory!.pixels;
  assert.equal(bytes[(TERRITORY_HEIGHT*.5*TERRITORY_WIDTH+TERRITORY_WIDTH*.5)*4+3],0);
  for(const s of stars){
    const p=f.camera.project(controller.galaxyPoint(s.x,s.z))!;
    assert.equal(map.nearest(controller,p.x,p.y,5)?.id,s.id);
  }
  assert.equal(map.nearest(controller,0,0,5),null);
});

test("connected territories preserve foreign enclaves and only upload on change",()=>{
  const field=new Territory(stars,[[0,2]]);
  const colors:[[number,number,number],[number,number,number]]=[[0,1,.6],[1,.1,.1]];
  const pixel=(x:number)=>field.pixels.subarray((TERRITORY_HEIGHT*.5*TERRITORY_WIDTH+TERRITORY_WIDTH*.5+x)*4);
  field.update([0,1,0],colors);
  assert.equal(pixel(-40)[1],255);
  assert.equal(pixel(0)[0],255);
  assert.equal(pixel(40)[1],255);
  assert.ok(pixel(68)[3]<128);
  assert.equal(pixel(72)[3],0);
  field.update([0,1,0],colors);
  assert.equal(field.version,1);
  field.update([0,0,0],colors);
  assert.equal(field.version,2);
  assert.equal(pixel(0)[1],255);
  assert.ok(pixel(18)[3]>128);
  field.update([0,-1,0],colors);
  assert.equal(pixel(0)[3],0);
});

test("the camera enters the actual nebula volume while map symbols fade",()=>{
  const {f,map,controller,step}=setup();
  const state={known:null,visible:null};
  map.draw(f,controller,state);
  assert.equal(f.clouds.length,1);
  assert.equal(f.horizon,undefined);
  controller.visit(stars[0]);
  step(120);
  map.draw(f,controller,state);
  assert.equal(f.environment?.kind,"ionStorm");
  assert.deepEqual(f.horizon,{x:-40,z:0,mix:1,core:true});
  assert.equal(f.clouds[0].center.x,0);
  assert.equal(f.lines.length,0);
  assert.equal(f.sprites.length,0);
  assert.equal(f.galaxy,undefined);
  controller.visit(stars[2]);
  step(120);
  map.draw(f,controller,{...state,core:false});
  assert.deepEqual(f.horizon,{x:40,z:0,mix:1,core:false});
  assert.equal(f.clouds.length,0);
  assert.equal(f.environment,undefined);
  controller.overview();
  step(120);
  map.draw(f,controller,state);
  assert.equal(f.horizon,undefined);
});
