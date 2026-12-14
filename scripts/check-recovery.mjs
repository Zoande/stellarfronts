import { renderBrowser } from "./render-browser.mjs";

// Exercise the same shared-device arrangement as a live system with the
// ship designer open. Camera state and animation must survive the reset.
await renderBrowser(async ({page, portable}) => {
  const result = await page.evaluate(async gl => {
    const { Viewport } = await import("/src/engine/Viewport.ts");
    const { setGraphics } = await import("/src/engine/Graphics.ts");
    const { Exhibit } = await import("/scripts/graphics/Exhibit.ts");
    const { catalogue } = await import("/scripts/graphics/catalogue.ts");
    setGraphics({ motion: false, resolution: .5, adaptive: false, shadows: true, detail: 2 });
    const create = async entry => {
      const canvas = document.body.appendChild(document.createElement("canvas"));
      canvas.style.cssText = "width:219px;height:127px";
      const scene = new Exhibit();
      scene.thumbnail = true;
      scene.show(entry);
      scene.rotate(.793,.21);
      const view = new Viewport(canvas, "preview");
      await view.init();
      if (view.name !== (gl ? "WebGL 2" : "WebGPU")) throw new Error("Missing renderer " + view.name);
      let draws=0;
      view.start(frame=>{ draws++; scene.draw(frame); });
      return {view, canvas, scene, frames:()=>draws};
    };
    const game = await create(catalogue.planets[0]);
    const preview = await create(catalogue.ships[0]);
    const views = [game, preview];
    const sample = async ({view}) => {
      const image = await view.capture();
      if (!image) throw new Error("Capture failed");
      const bitmap = await createImageBitmap(image);
      const copy = document.createElement("canvas");
      copy.width = bitmap.width;
      copy.height = bitmap.height;
      const ctx = copy.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const pixels = ctx.getImageData(0,0,copy.width,copy.height).data;
      if (!pixels.some((v,i)=>i%4!==3 && v>166)) throw new Error("Blank frame after recovery");
      return pixels;
    };
    const deadline = (promise, label) => {
      let timer;
      const fail = new Promise((_,reject) => {
        timer = setTimeout(()=>reject(new Error("Timed out waiting for " + label)), 45_000);
      });
      return Promise.race([promise,fail]).finally(()=>clearTimeout(timer));
    };
    const before = await deadline(Promise.all(views.map(sample)), "initial frames");
    if (gl) {
      const {canvas} = game;
      const extension = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
      if (!extension) throw new Error("Browser lacks WEBGL_lose_context");
      const event = name => new Promise(resolve => canvas.addEventListener(name,resolve,{once:true}));
      const lost = event("webglcontextlost");
      extension.loseContext();
      await deadline(lost,"context loss");
      const restored = event("webglcontextrestored");
      // Let the browser finish processing preventDefault on the loss event.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      extension.restoreContext();
      await deadline(restored,"context restore");
    } else {
      const { getPipelines } = await import("/src/engine/Pipelines.ts");
      const first = await getPipelines();
      // Simulate the short window in which the OS has not re-enumerated
      // its adapters. An existing WebGPU canvas cannot switch context type.
      const adapter = navigator.gpu.requestAdapter.bind(navigator.gpu);
      let misses = 0;
      navigator.gpu.requestAdapter = async options => {
        if (misses < 2) {
          misses++;
          return null;
        }
        return adapter(options);
      };
      first.device.destroy();
      await deadline(first.device.lost,"device loss");
      await deadline(new Promise(resolve => {
        const ready = () => {
          if (views.every(({view})=>view.name==="WebGPU" && view.stats.calls>0)) resolve();
          else requestAnimationFrame(ready);
        };
        requestAnimationFrame(ready);
      }), "both views to restore");
      if (misses !== 2) throw new Error("Skipped adapter retry");
      if ((await getPipelines()).device === first.device) throw new Error("Reused lost device");
    }
    const after = await deadline(Promise.all(views.map(sample)), "recovered frames");
    const error = before.map((pixels,i)=>{
      if (pixels.length !== after[i].length) throw new Error("Capture size changed");
      let distance = 0;
      for(let j=0;j<pixels.length;j++)distance+=Math.abs(pixels[j]-after[i][j]);
      return distance/pixels.length;
    });
    if (error.some(value=>value>1.5)) throw new Error("Frames changed after device loss " + error);
    // Tall equipment panes can scroll completely past the 3D preview.
    // The game must keep drawing while the preview sleeps. It can still
    // service one explicit capture and should resume on the next reveal.
    const move = y => new Promise(resolve => {
      const observer=new IntersectionObserver(entries=>{
        if(entries.at(-1).isIntersecting !== (y===0))return;
        observer.disconnect();
        requestAnimationFrame(()=>resolve());
      });
      preview.canvas.style.transform=`translateY(${y}vh)`;
      observer.observe(preview.canvas);
    });
    const advance = (item,count) => deadline(new Promise(resolve=>{
      const end=item.frames()+count;
      const check=()=>item.frames()>=end ? resolve() : requestAnimationFrame(check);
      check();
    }),"active view");
    await deadline(move(-150),"preview to leave the screen");
    const start=preview.frames();
    await advance(game,4);
    if(preview.frames()!==start)throw new Error("Offscreen preview kept rendering");
    await deadline(sample(preview),"single offscreen capture");
    await advance(game,3);
    if(preview.frames()!==start+1)throw new Error("Offscreen capture kept rendering");
    await deadline(move(0),"preview to return");
    await advance(preview,2);
    const pending = preview.view.capture();
    for (const {view,scene,canvas} of views) {
      view.dispose();
      scene.dispose();
      if (canvas.dataset.renderer || !view.isDisposed) throw new Error("Renderer survived disposal");
    }
    if (await pending) throw new Error("Pending capture survived disposal");
    return error;
  }, portable);
  console.log(portable ? "WebGL 2" : "WebGPU", "two views recovered, offscreen pause and capture passed, mean channel differences", result);
});
