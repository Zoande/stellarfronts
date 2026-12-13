import { SCENE_FLOATS } from "../../src/engine/OrbitalLight";
import assert from "node:assert/strict";
import test from "node:test";
import { Frame } from "../../src/engine/Frame";
import { packGroup, packUniforms } from "../../src/engine/InstanceData";
import { Pose, Vec3 } from "../../src/engine/math";
import type { Model } from "../../src/engine/models/Geometry";

const part:Model={name:"test hull",radius:2,vertices:new Float32Array(),indices:new Uint32Array()};

test("a shadow batch keeps the scaled meshes grazing any light-space plane",()=>{
  const f=new Frame();
  const center=new Vec3(92003,-10,850);
  f.sun=center.add(new Vec3(100,91,-37));
  f.shadowFocus={center,radius:5};
  f.camera.target=center;
  f.camera.update(960,540);
  const u=new Float32Array(SCENE_FLOATS);
  packUniforms(u,f,960,540);
  const light=Pose.facing(center,center.subtract(f.sun));
  const inside=new Set<number>();
  for(const axis of [light.x,light.y,light.z]){
    for(const sign of [-1,1]){
      const extent=axis===light.z?10:5;
      for(const gap of [.25,0,-.25]){
        const position=center.add(axis.scale(sign*(extent+part.radius*1.5+gap)));
        // Each instance carries its own ID in the highlight channel.
        const id=f.instances.length;
        f.model(part,Pose.at(position,1.5).pitch(.85).yaw(.32),[.25,.5,.75],id/32,id);
        if(gap<=0)inside.add(id);
      }
    }
  }
  const data=new Float32Array((f.instances.length+2)*20).fill(-11);
  const count=packGroup(data,1,f.instances,f,u);
  assert.equal(count,inside.size);
  assert.ok(data.slice(0,20).every(n=>n===-11));
  assert.ok(data.slice(-20).every(n=>n===-11));
  const seen=new Set<number>();
  for(let i=0;i<f.instances.length;i++){
    const values=data.slice((1+i)*20,(2+i)*20);
    const id=values[19];
    assert.equal(inside.has(id),i<count);
    const {pose,paint,damage}=f.instances[id];
    const expected=new Float32Array([
      ...pose.x.scale(1.5).tuple(),0,...pose.y.scale(1.5).tuple(),0,...pose.z.scale(1.5).tuple(),0,
      ...pose.position.subtract(f.camera.eye).tuple(),damage,...paint,id,
    ]);
    assert.deepEqual(values,expected);
    seen.add(id);
  }
  assert.equal(seen.size,f.instances.length);
});

test("disabling local shadows clears stale focus and preserves the entire colour batch",()=>{
  const f=new Frame();
  f.shadowFocus={center:new Vec3(),radius:2};
  f.model(part,Pose.at(new Vec3(500,0,0)),undefined,0,.25);
  f.model(part,new Pose(),undefined,0,.5);
  const u=new Float32Array(SCENE_FLOATS);
  const data=new Float32Array(40);
  packUniforms(u,f,600,400);
  assert.equal(packGroup(data,0,f.instances,f,u),1);
  assert.equal(data[19],.5);
  f.settings.shadows=false;
  packUniforms(u,f,600,400);
  assert.equal(packGroup(data,0,f.instances,f,u),0);
  assert.deepEqual([data[19],data[39]],[.25,.5]);
  assert.equal(u[59],0);
  assert.equal(u[131],1,"edge antialiasing should stay enabled for models");
  f.begin(.016,1);
  packUniforms(u,f,600,400);
  assert.equal(u[131],0,"skip model filtering on sky-only frames");
});
