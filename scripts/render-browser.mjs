import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer, preview } from "vite";

/** Only used by the local graphics checks. A loopback server and a blank
 * document keep tests independent of the login service and any game save. */
export async function renderBrowser(check, {built = false} = {}) {
  const software = process.argv.includes("--software");
  const portable = process.argv.includes("--portable");
  const chromiumPath = process.env.CHROMIUM_PATH ?? [
    "/usr/bin/chromium", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find(existsSync);
  const server = built ? await preview({
    logLevel: "error", preview: { host: "127.0.0.1", port: 0, open: false },
  }) : await createServer({
    // Each backend can run alongside the app or the other renderer. Keep
    // dependency scans separate and prebundle the lazy gallery's JSX helper
    // up front. There's no HMR client to recover from a mid-test reload.
    cacheDir: "node_modules/.vite-graphics/" + (portable ? "portable" : "webgpu"),
    optimizeDeps: { include: ["react/jsx-dev-runtime"] },
    logLevel: "error", server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
    plugins: [{
      name: "renderer-check",
      configureServer(vite) {
        vite.middlewares.use("/__render", (_, response) => {
          response.setHeader("Content-Type", "text/html");
          response.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body style="margin:0">');
        });
      },
    }],
  });
  let browser;
  try {
    if (!built) await server.listen();
    const args = ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"];
    if (software) {
      args.push("--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage");
      if (!portable) args.push("--enable-features=Vulkan", "--use-vulkan=swiftshader",
        "--enable-unsafe-webgpu", "--ignore-gpu-blocklist");
    }
    browser = await chromium.launch({executablePath: chromiumPath, args});
    const page = await browser.newPage({viewport: {width: 1200, height: 760}});
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("console", event => {
      if (event.type() === "error") errors.push(event.text());
    });
    if (portable) await page.addInitScript(() => Object.defineProperty(navigator, "gpu", {value: undefined}));
    const url = server.resolvedUrls.local[0];
    if (!built) await page.goto(url + "__render");
    try {
      await check({page, url, portable});
    } catch (error) {
      // Keep the first render or asset failure when the symptom is an
      // eventual timeout waiting for the canvas to appear.
      if (errors.length) console.error(errors.slice(0,8).join("\n"));
      throw error;
    }
    if (errors.length) throw new Error(errors.join("\n"));
  } finally {
    await browser?.close();
    await server.close();
  }
}
