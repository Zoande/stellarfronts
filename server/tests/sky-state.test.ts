import assert from "node:assert/strict";
import test from "node:test";
import { Frame } from "../../src/engine/Frame";
import { packUniforms } from "../../src/engine/InstanceData";
import { SCENE_FLOATS } from "../../src/engine/OrbitalLight";
import { SkyState } from "../../src/engine/SkyState";
import { Vec3 } from "../../src/engine/math";

function subject() {
  const frame=new Frame();
  const state=new SkyState();
  const data=new Float32Array(SCENE_FLOATS);
  const next=(w=960,h=540)=>{
    frame.camera.update(w,h);
    packUniforms(data,frame,w,h);
    return state.next(data,frame.galaxy?.territory);
  };
  const settle=()=>{
    assert.equal(next(),"direct");
    assert.equal(next(),"direct");
    assert.equal(next(),"record");
    assert.equal(next(),"reuse");
  };
  return {frame,next,settle};
}

test("distant light is stationary through local movement and animation, but follows the camera lens",()=>{
  const {frame:f,next,settle}=subject();
  settle();
  f.begin(.033,301.337);
  f.camera.target=new Vec3(420,31,-13);
  f.camera.radius=9;
  f.sun=new Vec3(100,30,-100);
  f.light(new Vec3(),[1,.4,.03],3,1);
  assert.equal(next(),"reuse");
  f.camera.alpha+=.012;
  settle();
  f.camera.beta+=.01;
  settle();
  f.camera.fov*=.993;
  settle();
  f.backgroundStars=false;
  settle();
  f.environmentMix=.63;
  settle();
  f.environment={kind:"ionStorm",id:12,centerX:1,centerZ:2,radiusWorld:3,starIds:[]};
  settle();
  assert.equal(next(1000,681),"direct");
});

test("galaxy motion, exposure and changes in ownership invalidate the cached map",()=>{
  const {frame:f,next,settle}=subject();
  const origin=new Vec3();
  const field={pixels:new Uint8Array(4),version:1};
  f.galaxy={origin,scale:14,opacity:1,core:true,exposure:1,territory:field};
  settle();
  f.camera.target.x+=1;
  settle();
  f.camera.radius+=1;
  settle();
  origin.x=2;
  settle();
  f.galaxy.exposure=.64;
  settle();
  f.galaxy.opacity=.725;
  settle();
  f.galaxy.core=false;
  settle();
  field.version++;
  settle();
  // A new server snapshot can supply another field with the same version.
  f.galaxy.territory={pixels:new Uint8Array(4),version:field.version};
  settle();
  f.galaxy.territory=undefined;
  settle();
  f.galaxy=undefined;
  settle();
});

test("the edge-on disk follows the observer through transfers and layer changes",()=>{
  const {frame:f,settle}=subject();
  f.horizon={x:431,z:32,mix:.79,core:true};
  settle();
  f.horizon.x+=12;
  settle();
  f.horizon.z-=11;
  settle();
  f.horizon.mix=1;
  settle();
  f.horizon.core=false;
  settle();
  f.begin(.033,12);
  assert.equal(f.horizon,undefined);
  settle();
});

test("large outputs, moving cameras and cheap studio backdrops skip the optional HDR buffer",()=>{
  const {frame:f,next,settle}=subject();
  for(let i=0;i<8;i++){
    f.camera.alpha+=.022;
    assert.equal(next(),"direct");
  }
  for(let i=0;i<8;i++)assert.equal(next(3840,2160),"direct");
  f.studio=true;
  for(let i=0;i<8;i++)assert.equal(next(),"direct");
  f.studio=false;
  settle();
});
