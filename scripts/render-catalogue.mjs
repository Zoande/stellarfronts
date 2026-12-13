import { mkdirSync, writeFileSync } from "node:fs";
import { renderBrowser } from "./render-browser.mjs";

const save = process.argv.includes("--write");
await renderBrowser(async ({page, portable}) => {
  if (save && portable) throw new Error("Generate the catalogue with WebGPU");
  const sections = await page.evaluate(async (gl) => {
    const {catalogue} = await import("/src/observatory/catalogue.ts");
    const {Exhibit} = await import("/src/observatory/Exhibit.ts");
    const {Frame} = await import("/src/engine/Frame.ts");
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
    const width = 216, height = 122;
    frame.camera.update(width, height);
    window.captureSection = async (section) => {
      const strip = document.createElement("canvas");
      const entries = catalogue[section];
      strip.width = width * entries.length;
      strip.height = height;
      const ctx = strip.getContext("2d", {willReadFrequently: true});
      for (const [i, entry] of entries.entries()) {
        frame.begin(1 / 60, 3.5);
        scene.show(entry);
        scene.draw(frame);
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
    window.disposeScene = () => { renderer.dispose(); scene.dispose(); };
    return Object.keys(catalogue);
  }, portable);
  for (const section of sections) {
    const {count, data} = await page.evaluate(name => window.captureSection(name), section);
    if (save) {
      mkdirSync("public/observatory", {recursive: true});
      writeFileSync("public/observatory/" + section + ".webp", Buffer.from(data, "base64"));
    }
    console.log(portable ? "WebGL 2" : "WebGPU", section, count, "rendered");
  }
  await page.evaluate(() => window.disposeScene());
});
