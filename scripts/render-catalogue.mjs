import { mkdirSync, writeFileSync } from "node:fs";
import { renderBrowser } from "./render-browser.mjs";

const save = process.argv.includes("--write");
await renderBrowser(async ({page, portable}) => {
  if (save && portable) throw new Error("Generate the catalogue with WebGPU");
  const sections = await page.evaluate(async (gl) => {
    const {catalogue} = await import("/src/observatory/catalogue.ts");
    const {Exhibit} = await import("/src/observatory/Exhibit.ts");
    const {Frame, DEFAULT_PAINT} = await import("/src/engine/Frame.ts");
    const canvas = document.body.appendChild(document.createElement("canvas"));
    const frame = new Frame();
    const scene = new Exhibit();
    scene.thumbnail = true;
    const pipes = gl ? null : await (await import("/src/engine/Pipelines.ts")).getPipelines();
    if (!gl && !pipes) throw new Error("WebGPU unavailable. For headless Linux try --software.");
    if (gl) canvas.getContext("webgl2", {preserveDrawingBuffer: true, antialias: true, alpha: false});
    const renderer = gl
      ? new (await import("/src/engine/portable/PortableRenderer.ts")).PortableRenderer(canvas)
      : new (await import("/src/engine/WebRenderer.ts")).WebRenderer(canvas, pipes);
    const {TILE_WIDTH, TILE_HEIGHT: height} = await import("/src/data/CelestialAtlas.ts");
    const {STARBASE_BUILDING_KINDS} = await import("/src/data/Starbase.ts");
    const {Pose, Vec3} = await import("/src/engine/math.ts");
    const {createFacility} = await import("/src/engine/models/Facilities.ts");
    const {drawAssembly} = await import("/src/engine/SystemAssetRegistry.ts");
    const {VERTEX_STRIDE} = await import("/src/engine/models/Geometry.ts");

    // Building picker and occupied berths share square portraits. Fit the
    // complete assembly in its current pose, including its moving joints.
    function drawFacility(kind) {
      const c=frame.camera;
      frame.studio=true;
      frame.sun=new Vec3(8,12,6);
      frame.sunPower=2.61;
      frame.sunColor=[1,.806,.62];
      c.alpha=2.437;
      c.beta=.964;
      c.update(height,height);
      drawAssembly(frame,createFacility(kind,2),new Pose(),DEFAULT_PAINT,0,0);
      const points=[];
      let left=Infinity, right=-Infinity, low=Infinity, high=-Infinity;
      for(const {model,pose} of frame.instances) {
        const v=model.vertices;
        for(let i=0;i<v.length;i+=VERTEX_STRIDE) {
          const p=pose.apply(new Vec3(v[i],v[i+1],v[i+2]));
          points.push(p);
          const x=c.right.dot(p), y=c.up.dot(p);
          left=Math.min(left,x);
          right=Math.max(right,x);
          low=Math.min(low,y);
          high=Math.max(high,y);
        }
      }
      c.target=c.right.scale((left+right)*.5).add(c.up.scale((low+high)*.5));
      c.radius=.1;
      for(const p of points) {
        const d=p.subtract(c.target);
        const edge=Math.max(Math.abs(c.right.dot(d)),Math.abs(c.up.dot(d)));
        c.radius=Math.max(c.radius,edge*c.focal/(.445*height)-c.forward.dot(d));
      }
      c.update(height,height);
      frame.shadowFocus={center:c.target,radius:Math.max(right-left,high-low)};
    }
    window.captureSection = async (section) => {
      const strip = document.createElement("canvas");
      const facilities=section==="facilities";
      const entries=facilities?STARBASE_BUILDING_KINDS.map(kind=>({kind,name:kind})):catalogue[section];
      const width=facilities?height:TILE_WIDTH;
      frame.camera.update(width,height);
      strip.width = width * entries.length;
      strip.height = height;
      const ctx = strip.getContext("2d", {willReadFrequently: true});
      for (const [i, entry] of entries.entries()) {
        frame.begin(1 / 60, 3.5);
        if(facilities)drawFacility(entry.kind);
        else {
          scene.show(entry);
          scene.draw(frame);
        }
        renderer.render(frame, width, height);
        // Read before presentation. A WebGPU canvas may be cleared as soon as
        // its texture is handed back to the compositor (especially headless).
        const snapshot = new Image();
        snapshot.src = canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot, width * i, 0);
        const pixels = ctx.getImageData(i * width, 0, width, height).data;
        let lo = 765, hi = 0, lit = 0;
        for (let j = 0; j < pixels.length; j += 4) {
          const value = pixels[j] + pixels[j + 1] + pixels[j + 2];
          if (value > 165) lit++;
          lo = Math.min(lo, value);
          hi = Math.max(hi, value);
        }
        if (hi - lo < 90 || lit < 18) throw new Error("Blank frame for " + entry.name + " (" + [lo, hi, lit] + ")");
        if (gl && canvas.getContext("webgl2").getError()) throw new Error("WebGL error for " + entry.name);
      }
      return {count: entries.length, data: strip.toDataURL("image/webp", .91).split(",")[1]};
    };
    // Depth is per surface. An opaque slab in front hides both sides,
    // a slab through the middle hides only the rear. Remove the point
    // light and flare so the only differences come from shield fragments.
    window.checkShield = async () => {
      const {Geometry, carbon}=await import("/src/engine/models/Geometry.ts");
      const {Pose, Vec3}=await import("/src/engine/math.ts");
      const {shieldImpact}=await import("/src/engine/Shield.ts");
      const hull=new Geometry();
      hull.box(0,0,0,6,6,.03,carbon);
      const barrier=hull.finish("Shield test slab");
      const sky=new Frame();
      const w=308, h=196;
      sky.camera.radius=3.9;
      sky.camera.alpha=-Math.PI*.5;
      sky.camera.beta=Math.PI*.5;
      sky.camera.update(w,h);
      sky.studio=true;
      sky.settings.bloom=false;
      sky.settings.shadows=false;
      const strip=document.createElement("canvas");
      strip.width=w;
      strip.height=h;
      const ctx=strip.getContext("2d",{willReadFrequently:true});
      const sample=async (z,power)=>{
        sky.begin(1/60,0);
        sky.model(barrier,Pose.at(new Vec3(0,0,z)));
        const surface={pose:new Pose(),kind:"starFortress"};
        for (let i=0;i<power;i++) shieldImpact(sky,surface,new Vec3(.8,.3,1),.213,.9);
        sky.sprites.length=sky.lights.length=0;
        renderer.render(sky,w,h);
        const snapshot=new Image();
        snapshot.src=canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot,0,0);
        const pixels=ctx.getImageData(0,0,w,h).data;
        let energy=0;
        for(let i=0;i<pixels.length;i+=4)energy+=pixels[i+2];
        return energy/(w*h);
      };
      const difference=async z=>(await sample(z,1))-(await sample(z,0));
      const front=await difference(-1.6);
      const middle=await difference(0);
      const behind=await difference(1.6);
      const burst=await sample(0,22);
      const pair=await sample(0,2);
      if(Math.abs(front)>.02 || middle<.6 || behind<middle+.4 || Math.abs(pair-burst)>.02)
        throw new Error("Shield depth or energy regression "+[front,middle,behind,pair,burst]);
      return [front,middle,behind].map(n=>n.toFixed(2));
    };

    // A solid probe stays clear in front of a ring and partly visible behind
    // it. Inside the layer, the equator remains visible on both sides.
    window.checkRings = async () => {
      const {Geometry,alloy} = await import("/src/engine/models/Geometry.ts");
      const {bodySeed,bodyAxis} = await import("/src/engine/StellarAtmosphere.ts");
      const {hashString} = await import("/src/engine/math.ts");
      const f=new Frame(), c=f.camera, w=192, h=112;
      const profile=new Geometry();
      profile.box(0,0,0,.32,.32,.32,alloy([1,.008,.003],.08,1.8));
      const beacon=profile.finish("Translucency probe");
      const id="survey-Methane", n=bodyAxis(bodySeed(hashString(id)));
      const radial=n.cross(new Vec3(1,0,0)).normalized();
      const p=radial.scale(1.59), tangent=radial.cross(n);
      const strip=document.createElement("canvas");
      strip.width=w;
      strip.height=h;
      const ctx=strip.getContext("2d",{willReadFrequently:true});
      const sample=async (ring,probe,height,time=3,motion=true,detail=2)=>{
        f.begin(.016,time);
        f.settings.motion=motion;
        f.settings.detail=detail;
        f.settings.bloom=false;
        f.studio=true;
        f.sun=n.add(radial).scale(18);
        const inside=height!==undefined, facing=inside?tangent:n;
        c.radius=.84;
        c.target=inside?p.add(n.scale(height)).subtract(facing.scale(c.radius)):p;
        c.alpha=Math.atan2(facing.z,facing.x);
        c.beta=Math.acos(facing.y);
        c.update(w,h);
        f.planet(new Vec3(),1,"Methane",id,0,1,ring?1.938:0);
        if(probe)f.model(beacon,Pose.at(p.add(n.scale(probe))));
        renderer.render(f,w,h);
        const shot=new Image();
        shot.src=canvas.toDataURL();
        await shot.decode();
        ctx.drawImage(shot,0,0);
        return (inside?ctx.getImageData(0,0,w,h):ctx.getImageData(w/2-4,h/2-4,8,8)).data;
      };
      const difference=(a,b)=>{
        let total=0;
        for(let i=0;i<a.length;i+=4)for(let k=0;k<3;k++)total+=Math.abs(a[i+k]-b[i+k]);
        return total/(a.length*.75);
      };
      const front=difference(await sample(true,.33),await sample(false,.33));
      const through=await sample(true,-.33);
      const shade=difference(through,await sample(false,-.33));
      const transmitted=difference(through,await sample(true,0));
      const middle=await sample(true,0,0);
      const edge=difference(middle,await sample(false,0,0));
      const crossing=difference(await sample(true,0,.000025),await sample(true,0,-.000025));
      if(front>.35 || shade<3 || transmitted<5 || edge<1 || crossing>4)
        throw new Error("Ring depth or continuity regression "+[front,shade,transmitted,edge,crossing]);
      const spin=difference(middle,await sample(true,0,0,7));
      const still=difference(await sample(true,0,0,3,false),await sample(true,0,0,7,false));
      const resolved=difference(middle,await sample(true,0,0,3,true,0));
      if(!gl && (spin<.25 || still>.02 || resolved<.25))
        throw new Error("Ring motion or detail regression "+[spin,still,resolved]);
      // Aim through the limb at the far arc. Odd dimensions put the
      // center pixel exactly on a sight line of known impact parameter.
      strip.width=w+1;
      strip.height=h+1;
      const limb=async (impact,planet,probe=0,ring=false)=>{
        f.begin(.016,3);
        f.settings.detail=2;
        f.studio=true;
        f.sun=n.add(radial).scale(18);
        const dir=radial.scale(Math.sqrt(1-(impact/1.59)**2)).add(n.scale(impact/1.59));
        c.target=p;
        c.radius=.9+Math.sqrt(1.59**2-impact**2);
        c.alpha=Math.atan2(-dir.z,-dir.x);
        c.beta=Math.acos(-dir.y);
        c.update(strip.width,strip.height);
        if(planet)f.planet(new Vec3(),1,"Methane",id,0,1,ring?1.938:0);
        if(probe)f.model(beacon,Pose.at(c.eye.add(dir.scale(probe))));
        renderer.render(f,strip.width,strip.height);
        const shot=new Image();
        shot.src=canvas.toDataURL();
        await shot.decode();
        ctx.drawImage(shot,0,0);
        return ctx.getImageData(w/2,h/2,1,1).data;
      };
      const hazy=await limb(1.008,true);
      const near=difference(await limb(1.008,true,.32),await limb(1.008,false,.32));
      const behind=difference(hazy,await limb(1.008,true,1.9));
      const farRing=difference(hazy,await limb(1.008,true,0,true));
      const blocked=difference(await limb(.97,true),await limb(.97,true,1.9));
      if(near>2 || behind<8 || farRing<4 || blocked>2)
        throw new Error("Opaque surface or transparent limb regression "+[near,behind,farRing,blocked]);
      return [front,shade,transmitted,edge,crossing,spin,still,resolved,near,behind,farRing,blocked].map(n=>n.toFixed(2));
    };

    // Sample the projected gate alone. A foreground hull occludes it and
    // reduced motion freezes both the layers and the ion paths.
    window.checkAperture = async () => {
      const {Geometry, carbon}=await import("/src/engine/models/Geometry.ts");
      const {Pose, Vec3}=await import("/src/engine/math.ts");
      const {drawAperture}=await import("/src/engine/Hyperlane.ts");
      const cam=new Frame(), w=304,h=194;
      const gate={position:new Vec3(0,4.8,52),radius:1.6,id:"15"};
      cam.camera.target=gate.position;
      cam.camera.radius=6.3;
      cam.camera.alpha=-Math.PI*.5;
      cam.camera.beta=Math.PI*.5;
      cam.camera.update(w,h);
      cam.settings.bloom=false;
      cam.studio=true;
      const hull=new Geometry();
      hull.box(0,0,0,12,12,.05,carbon);
      const barrier=hull.finish("Lane occluder");
      const strip=document.createElement("canvas");
      strip.width=w;
      strip.height=h;
      const ctx=strip.getContext("2d",{willReadFrequently:true});
      const sample=async (t,arriving=false,block=false,motion=true)=>{
        cam.begin(.016,t);
        cam.settings.motion=motion;
        if(block)cam.model(barrier,Pose.at(new Vec3(0,4.8,50)));
        if(t>0)drawAperture(cam,gate,1,true,{strength:.83,arriving,boosted:false});
        cam.lights.length=cam.sprites.length=cam.lines.length=0;
        renderer.render(cam,w,h);
        const snapshot=new Image();
        snapshot.src=canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot,0,0);
        return ctx.getImageData(0,0,w,h).data;
      };
      const difference=(a,b)=>{
        let sum=0;
        for(let i=0;i<a.length;i+=4)for(let k=0;k<3;k++)sum+=Math.abs(a[i+k]-b[i+k]);
        return sum/(3*w*h);
      };
      const visible=await sample(2);
      const energy=difference(visible,await sample(0));
      const arrival=difference(visible,await sample(2,true));
      const animated=difference(visible,await sample(4));
      const still=difference(await sample(2,false,false,false),await sample(4,false,false,false));
      const occluded=difference(await sample(2,false,true),await sample(0,false,true));
      if(energy<3 || arrival<1 || animated<.5 || still>.02 || occluded>.02)
        throw new Error("Hyperlane regression "+[energy,arrival,animated,still,occluded]);
      return [energy,arrival,animated,still,occluded].map(n=>n.toFixed(2));
    };

    // Isolate the disk from game markers, terrain and nebulae. Check its
    // exposure, the core switch and continuity over departure and return.
    window.checkDisk = async () => {
      const {Flight} = await import("/src/engine/Flight.ts");
      const {GalacticMap} = await import("/src/engine/GalacticMap.ts");
      const sky = new Frame();
      const map = new GalacticMap([], [], []);
      const flight = new Flight(sky.camera, {enter(){}, leave(){}, prefetch(){}});
      const w = 479, h = 271;
      const strip = document.createElement("canvas");
      strip.width=w;
      strip.height=h;
      const ctx = strip.getContext("2d", {willReadFrequently:true});
      sky.camera.update(w,h);
      sky.backgroundStars = false;
      sky.settings.bloom = false;
      const sample = async (core, cinematic=true, beta=.785, horizon) => {
        sky.begin(1/60,0);
        sky.camera.beta = beta;
        sky.camera.update(w,h);
        if(horizon) sky.horizon=horizon;
        else if(core !== null) map.draw(sky,flight,{known:null,visible:null,core,cinematic});
        renderer.render(sky,w,h);
        const snapshot = new Image();
        snapshot.src = canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot,0,0);
        return ctx.getImageData(0,0,w,h).data;
      };
      const difference = (a,b) => {
        let d=0;
        for(let i=0;i<a.length;i+=4)for(let k=0;k<3;k++)d+=Math.abs(a[i+k]-b[i+k]);
        return d/(w*h*3);
      };
      const empty = await sample(null);
      const full = await sample(true);
      await sample(true);
      const recorded = await sample(true);
      const calls = renderer.stats.calls;
      const reused = await sample(true);
      if(!gl && renderer.stats.calls>=calls)throw new Error("Repeated sky was drawn again");
      const arms = await sample(false);
      const tactical = await sample(true,false);
      const low = await sample(true,true,1.31);
      const stats = {
        arms: difference(arms,empty), core:difference(full,arms), exposure:difference(full,tactical),
        saved:difference(full,recorded), reused:difference(full,reused),
        tilt:difference(full,low), stale:difference(empty,await sample(null)), repeat:difference(full,await sample(true)),
      };
      // Same camera above opposite sides of the disk, facing +Z. One looks at
      // the galactic center and the other looks away. Revisit the first star
      // after the sky cache has settled on the second one.
      const orbit=(z,core=true,mix=1)=>sample(null,true,1.492,{x:0,z,core,mix});
      const inward=await orbit(-397);
      const muted=await orbit(-397,false);
      const outward=await orbit(397);
      await orbit(397);
      await orbit(397);
      await orbit(397);
      const back=await orbit(-397);
      Object.assign(stats,{
        bulge:difference(inward,muted),
        direction:difference(inward,outward),
        revisit:difference(inward,back),
        faded:difference(await orbit(-397,true,0),await sample(null,true,1.492)),
      });
      if(stats.bulge<3 || stats.direction<4 || stats.revisit>.02 || stats.faded>.02)
        throw new Error("Orbital sky regression "+JSON.stringify(stats));
      if(stats.arms<1.6 || stats.core<.75 || stats.exposure<.5 || stats.tilt<5 ||
        stats.saved>.02 || stats.reused>.02 || stats.stale>.02 || stats.repeat>.02)
        throw new Error("Galaxy regression "+JSON.stringify(stats));
      return Object.fromEntries(Object.entries(stats).map(([k,v])=>[k,+v.toFixed(2)]));
    };
    // The volume and bloom passes share memory. Include odd sizes,
    // a live quality change and a frame with no visible volume.
    window.checkVolume = async () => {
      const strip = document.createElement("canvas");
      strip.width = 451;
      strip.height = 273;
      const ctx = strip.getContext("2d", {willReadFrequently: true});
      frame.camera.update(strip.width, strip.height);
      frame.begin(1 / 60, 3.5);
      scene.show(catalogue.nebulae.find(entry => entry.kind === "stellarNursery"));
      scene.draw(frame);
      const clouds = frame.clouds.splice(0);
      const sample = async (detail, bloom) => {
        Object.assign(frame.settings, {detail, bloom});
        renderer.render(frame, strip.width, strip.height);
        const snapshot = new Image();
        snapshot.src = canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot, 0, 0);
        return ctx.getImageData(0, 0, strip.width, strip.height).data;
      };
      const distance = (a,b) => {
        let total=0;
        for(let i=0;i<a.length;i+=4)for(let k=0;k<3;k++)total+=Math.abs(a[i+k]-b[i+k]);
        return total/(strip.width*strip.height*3);
      };
      const clear = await sample(2, false);
      frame.clouds.push(...clouds);
      const high = await sample(2, false);
      const ultra = await sample(3, false);
      const energy = distance(clear, high);
      const delta = distance(high, ultra);
      if (energy < 1 || delta > energy*.56) throw new Error("Nebula reconstruction regression " + [energy,delta]);
      await sample(0, true);
      frame.clouds.length=0;
      const stale = distance(clear, await sample(2, false));
      if (stale>.02) throw new Error("Residual nebula " + stale);
      return {energy, delta, stale};
    };
    // Render the same geographic seed twice. Removing settlement data must
    // remove city lights without changing the clouds or the atmosphere.
    window.checkSettlement = async () => {
      const strip = document.createElement("canvas");
      strip.width = 352;
      strip.height = 212;
      const ctx = strip.getContext("2d", {willReadFrequently: true});
      frame.camera.update(strip.width, strip.height);
      frame.begin(1 / 60, 3.5);
      scene.show(catalogue.planets.find(entry => entry.kind === "Grassland"), 2);
      scene.draw(frame);
      const sample = async (cities) => {
        frame.bodies[0].cities = cities;
        renderer.render(frame, strip.width, strip.height);
        const snapshot = new Image();
        snapshot.src = canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot, 0, 0);
        return ctx.getImageData(0, 0, strip.width, strip.height).data;
      };
      const a = await sample(0);
      const b = await sample(1);
      const c = await sample(0);
      let windows = 0, stale = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (b[i] > a[i] + 37 && b[i + 1] > a[i + 1] + 9) windows++;
        if (c[i] > a[i] + 16) stale++;
      }
      if (windows < 32 || stale > 4) throw new Error("Night lighting regression " + [windows, stale]);
      return windows;
    };
    // Put the caster behind the camera. The central 8x8 sample must
    // darken gradually as the apparent disk grows, with identical surface,
    // clouds and viewpoint. Removing it must restore the original image.
    window.checkEclipse = async () => {
      const strip = document.createElement("canvas");
      strip.width = 352;
      strip.height = 212;
      const ctx = strip.getContext("2d", {willReadFrequently: true});
      const c = frame.camera;
      c.update(strip.width, strip.height);
      const sample = async (radius) => {
        frame.begin(1 / 60, 3.5);
        scene.show(catalogue.planets.find(entry => entry.kind === "Grassland"), 0);
        scene.draw(frame);
        const facing = c.eye.normalized();
        frame.sun = facing.scale(24);
        frame.sunRadius = 2.2;
        if (radius) frame.planet(facing.scale(8), radius, "Barren", "umbra-46");
        if (frame.bodies.length !== 1) throw new Error("Caster unexpectedly visible");
        renderer.render(frame, strip.width, strip.height);
        const snapshot = new Image();
        snapshot.src = canvas.toDataURL();
        await snapshot.decode();
        ctx.drawImage(snapshot, 0, 0);
        const pixels = ctx.getImageData(strip.width/2-4, strip.height/2-4, 8, 8).data;
        let energy = 0;
        for (let i=0; i<pixels.length; i+=4) energy += pixels[i]+pixels[i+1]+pixels[i+2];
        return energy / (64*3);
      };
      const lit = await sample(0);
      const annular = await sample(.5);
      const total = await sample(.95);
      const recovered = await sample(0);
      if (lit-annular < 4 || annular-total < 10 || Math.abs(lit-recovered)>.1)
        throw new Error("Eclipse regression " + [lit, annular, total, recovered]);
      return [lit, annular, total, recovered].map(v=>Math.round(v));
    };
    // The landing page uses two theatrical stills and a static alternative
    // for the live convoy when a 3D context is unavailable.
    window.homeArt = async (name) => {
      const strip = document.createElement("canvas");
      const login = name === "patrol";
      const live = name === "convoy";
      strip.width = login ? 1440 : live ? 1140 : 510;
      strip.height = login ? 810 : live ? 456 : 326;
      const view = new Frame();
      view.camera.update(strip.width, strip.height);
      view.settings.detail = 3;
      view.begin(1/60, login ? 3 : 3.8);
      let art;
      if (login) {
        const {Dawn} = await import("/src/engine/Dawn.ts");
        art = new Dawn();
      } else if (live) {
        const {Convoy} = await import("/src/engine/Convoy.ts");
        art = new Convoy();
      } else {
        art = new Exhibit();
        art.cinematic = true;
        if (name === "frontier") {
          art.show(catalogue.nebulae.find(item => item.kind==="stellarNursery"));
          art.zoom(-.25);
        } else {
          art.show(catalogue.stations.find(item => item.kind==="starFortress"));
          art.rotate(-.324,.11);
          art.zoom(-.16);
        }
      }
      art.draw(view);
      renderer.render(view, strip.width, strip.height);
      const data = canvas.toDataURL("image/webp",login ? .93 : .9).split(",")[1];
      if (!data || data.length<5000) throw new Error("Blank home artwork for "+name);
      art.dispose();
      return data;
    };
    window.disposeScene = () => { renderer.dispose(); scene.dispose(); };
    return [...Object.keys(catalogue),"facilities"];
  }, portable);
  for (const section of sections) {
    const {count, data} = await page.evaluate(name => window.captureSection(name), section);
    if (save) {
      mkdirSync("public/observatory", {recursive: true});
      writeFileSync("public/observatory/" + section + ".webp", Buffer.from(data, "base64"));
    }
    console.log(portable ? "WebGL 2" : "WebGPU", section, count, "rendered");
  }
  const windows = await page.evaluate(() => window.checkSettlement());
  console.log("Settlement lighting changed", windows, "pixels and cleared when data was withdrawn");
  console.log("Direct light, annular, total and restored", await page.evaluate(() => window.checkEclipse()));
  console.log("Occluded, near surface and full shield",await page.evaluate(() => window.checkShield()));
  console.log("Rings (front, shade, through, edge, crossing, moving, still, detail) and atmosphere (front, behind, far arc, blocked)",await page.evaluate(() => window.checkRings()));
  console.log("Gate, arrival, animation, reduced motion and occlusion",await page.evaluate(() => window.checkAperture()));
  console.log("Spiral disk",await page.evaluate(() => window.checkDisk()));
  if(!portable)console.log("Volume composition",await page.evaluate(() => window.checkVolume()));
  if (save) {
    for (const id of ["patrol","convoy","frontier","fortress"]) {
      const data = await page.evaluate(name => window.homeArt(name), id);
      writeFileSync("public/observatory/" + id + ".webp", Buffer.from(data, "base64"));
      console.log("Landing page",id,"rendered");
    }
  }
  await page.evaluate(() => window.disposeScene());
});
