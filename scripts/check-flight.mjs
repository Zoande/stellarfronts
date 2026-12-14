import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkModelStream } from "./check-model-stream.mjs";
import { renderBrowser } from "./render-browser.mjs";

await renderBrowser(async ({page, url, portable}) => {
  const name=portable ? "WebGL 2" : "WebGPU";
  const requests=[];
  await checkModelStream(page);
  page.setDefaultTimeout(90_000);
  page.on("websocket", socket=>{
    const ws=new URL(socket.url());
    // The development server injects its own control channel into index.html.
    if(ws.host===new URL(url).host && ws.pathname==="/" && ws.searchParams.has("token"))return;
    requests.push(ws.origin+ws.pathname);
  });
  page.on("request", r=>{
    if(["xhr","fetch"].includes(r.resourceType()) || !r.url().startsWith(url))requests.push(r.url());
  });
  await page.addInitScript(()=>{
    localStorage.setItem("stellarfronts.graphics.v1",JSON.stringify({adaptive:false,resolution:.5,motion:false}));
  });
  await page.setViewportSize({width:914,height:546});
  const gallery=url+"observatory";
  const canvas=page.locator("canvas.obs-canvas");
  const button=label=>page.getByRole("button",{name:label,exact:true});
  async function ready(){
    await page.waitForSelector("canvas[data-renderer]");
    assert.equal(await canvas.getAttribute("data-renderer"),name);
  }
  async function view(view) {
    await page.waitForSelector("canvas[data-view="+view+"]");
  }
  async function zoom(x,y,delta,count){
    await page.mouse.move(x,y);
    for(let i=0;i<count;i++)await page.mouse.wheel(0,delta);
  }
  await page.goto(gallery+"?tab=ships&item=cruiser");
  await ready();
  await button("Refit").click();
  await button("Iris").click();
  await page.reload();
  await ready();
  assert.equal(await button("Iris").getAttribute("aria-pressed"),"true");
  assert.equal(await button("Refit").getAttribute("aria-pressed"),"true");
  await button("Shield").click();
  assert.ok(new URL(page.url()).searchParams.get("view")==="Shield");
  await page.waitForSelector(".obs-description:has-text('Tap the shield')");
  await page.mouse.click(564,227);
  await page.setViewportSize({width:320,height:585});
  for(const key of ["Standard","Refit","Empty slots","Shield"]){
    const bounds=await button(key).boundingBox();
    assert.ok(bounds && bounds.x>0 && bounds.x+bounds.width<320,key+" control clipped on phone");
  }
  await button("Stations").click();
  await button("Star Fortress").click();
  await button("Shield").click();
  const fieldBounds=await button("Shield").boundingBox();
  assert.ok(fieldBounds && fieldBounds.x+fieldBounds.width<320,"Station shield clipped on phone");
  await page.setViewportSize({width:914,height:546});
  await button("Building").click();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("h1").innerText(),"Starhold");
  await button("Planets").click();
  await page.setViewportSize({width:320,height:585});
  await button("Eclipse").click();
  const transit=page.getByRole("slider",{name:"Transit"});
  const planet=await page.locator("h1").innerText();
  const bounds=await button("Eclipse").boundingBox();
  assert.ok(bounds && bounds.x>0 && bounds.x+bounds.width<320);
  await transit.focus();
  const initial=Number(await transit.inputValue());
  await page.keyboard.press("ArrowRight");
  assert.equal(Number(await transit.inputValue()),initial+1);
  assert.equal(await page.locator("h1").innerText(),planet);
  await button("Night").click();
  assert.ok(await transit.isHidden());
  await page.setViewportSize({width:390,height:648});
  const image=page.waitForEvent("download");
  await button("Save image").click();
  const file=await image;
  const png=await readFile(await file.path());
  assert.equal(png.readUInt32BE(16),780);
  assert.equal(png.readUInt32BE(20),1296);
  assert.ok(png.length>100_000, "Blank image download");
  await file.delete();
  await button("Gaseous").click();
  await button("Rings").click();
  const altitude=page.getByRole("slider",{name:"Altitude"});
  for(const [width,height] of [[320,585],[390,844],[690,352],[840,546],[1280,720]]){
    await page.setViewportSize({width,height});
    for(const entry of [button("Daylight"),button("Rings"),altitude]){
      const rect=await entry.boundingBox();
      assert.ok(rect && rect.x>0 && rect.x+rect.width<width && rect.y>0 &&
        rect.y+rect.height<height, "Ring controls clipped at "+width+"×"+height);
    }
  }
  await altitude.focus();
  const start=Number(await altitude.inputValue());
  for(let i=0;i<start-50;i++)await page.keyboard.press("ArrowLeft");
  assert.equal(await altitude.getAttribute("aria-valuetext"),"In the ring plane");
  assert.equal(await page.locator("h1").innerText(),"Halcyon");
  await button("Methane").click();
  assert.ok(await altitude.isHidden());
  await button("Rings").click();
  await page.reload();
  await ready();
  assert.equal(await button("Rings").getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator("h1").innerText(),"Nereid");
  assert.equal(Number(await altitude.inputValue()),start);
  console.log(name,"gallery, ring navigation, reload, keyboard and capture passed");

  await page.setViewportSize({width:914,height:546});
  await page.getByRole("link",{name:"Explore galaxy"}).click();
  await ready();
  await view("galaxy");
  // Calculate the target from generated data and an independent projection,
  // then point and scroll using real input. Never touch the live camera.
  const aim=async()=>page.evaluate(async()=>{
    const {Camera}=await import("/src/engine/Camera.ts");
    const {Flight}=await import("/src/engine/Flight.ts");
    const {LANDMARKS,surveyGalaxy}=await import("/src/observatory/Survey.ts");
    const target=surveyGalaxy().stars[LANDMARKS[0]];
    const flight=new Flight(new Camera(),{});
    flight.update(.01,innerWidth,innerHeight);
    const p=flight.camera.project(flight.galaxyPoint(target.x,target.z));
    return {x:p.x,y:p.y,id:String(target.id)};
  });
  const held=await canvas.elementHandle();
  const p=await aim();
  await zoom(p.x,p.y,-389,4);
  await view("system");
  assert.equal(await canvas.getAttribute("data-system"),p.id);
  await button("Hyperlane to Dezor-γ").click();
  await page.waitForSelector("canvas[data-tracking=true]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("canvas[data-tracking=false]");
  await button("Orbital docks Star Fortress").click();
  await page.waitForSelector("canvas[data-tracking=true]");
  await page.keyboard.press("c");
  await page.waitForSelector("canvas[data-cinematic=true]");
  assert.ok(await page.locator(".obs-header").isHidden());
  const center=button("Center subject (0)");
  const reframe=async()=>{
    await page.mouse.move(404,250);
    await page.mouse.down();
    await page.mouse.move(534,297,{steps:5});
    await page.mouse.up();
    await center.waitFor();
    assert.equal(await canvas.getAttribute("data-tracking"),"true");
  };
  await reframe();
  await page.keyboard.press("0");
  await center.waitFor({state:"hidden"});
  await reframe();
  await center.click();
  await center.waitFor({state:"hidden"});
  await reframe();
  await page.keyboard.press("Escape");
  await page.waitForSelector("canvas[data-cinematic=false]:not([data-reframed])");
  await zoom(440,260,388,6);
  await view("galaxy");
  assert.ok(await held.evaluate(c=>c===document.querySelector("canvas")));
  console.log(name,"wheel to system, tracking, cinema and return on a single canvas passed");

  // A guided flight can be interrupted at any scale and must never
  // consume the next manual gesture.
  await button("Start guided tour").click();
  await button("End tour").waitFor();
  await page.keyboard.press("Escape");
  await button("Start guided tour").click();
  await view("system");
  await button("End tour").waitFor();
  await page.mouse.move(458,270);
  await page.mouse.wheel(0,-95);
  await page.waitForSelector("canvas[data-cinematic=false]");
  await view("system");
  await zoom(440,260,388,6);
  await view("galaxy");
  assert.ok(await held.evaluate(c=>c===document.querySelector("canvas")));
  await button("Start ring flight").click();
  await page.locator(".obs-chapter").filter({hasText:"Nawis-β"}).waitFor();
  await view("system");
  assert.equal(await canvas.getAttribute("data-system"),"323");
  await page.locator(".obs-chapter").filter({hasText:"Ring crossing"}).waitFor();
  await page.waitForSelector("canvas[data-reframed]");
  await page.mouse.move(450,265);
  await page.mouse.down({button:"right"});
  await page.mouse.move(481,265,{steps:3});
  await page.mouse.up({button:"right"});
  await button("End tour").waitFor({state:"detached"});
  await center.waitFor();
  assert.equal(await canvas.getAttribute("data-cinematic"),"true");
  assert.equal(await canvas.getAttribute("data-tracking"),"true");
  await page.keyboard.press("Escape");
  await page.waitForSelector("canvas[data-cinematic=false]:not([data-reframed])");
  await zoom(440,260,388,6);
  await view("galaxy");
  assert.ok(await held.evaluate(c=>c===document.querySelector("canvas")));
  console.log(name,"guided patrol, ring crossing and manual takeover passed");

  await page.setViewportSize({width:390,height:844});
  await button("Reset view").click();
  // A real two-finger gesture, including pointer capture on the canvas.
  const client=await page.context().newCDPSession(page);
  await client.send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
  const pinch=async(x,y,sign)=>{
    const spans=[6,9,15,23,36,55,80,110];
    if(sign<0)spans.reverse();
    for(const [i,d] of spans.entries()){
      await client.send("Input.dispatchTouchEvent",{
        type:i?"touchMove":"touchStart",
        touchPoints:[{x,y:y-d,id:0},{x,y:y+d,id:1}],
      });
    }
    await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  };
  // Reset interpolates like every other camera movement. Allow at least
  // one simulated second, even when running under software emulation.
  await page.evaluate(async()=>{
    for(let i=0;i<64;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  const q=await aim();
  await pinch(q.x,q.y,1);
  await pinch(q.x,q.y,1);
  await view("system");
  assert.equal(await canvas.getAttribute("data-system"),q.id);
  await button("Orbital docks Star Fortress").click();
  await page.waitForSelector("canvas[data-tracking=true]");
  for(const [i,x] of [112,164,203,255,318].entries()){
    await client.send("Input.dispatchTouchEvent",{
      type:i?"touchMove":"touchStart",touchPoints:[{x,y:280+i*24,id:0}],
    });
  }
  await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await page.evaluate(async()=>{
    for(let i=0;i<5;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  assert.equal(await canvas.getAttribute("data-tracking"),"true","Single-finger orbit lost the fortress");
  await pinch(195,422,-1);
  await pinch(195,422,-1);
  await view("galaxy");
  assert.ok(await held.evaluate(c=>c===document.querySelector("canvas")));
  assert.deepEqual(requests,[],"The sample galaxy must be independent of account and game services");
  console.log(name,"portrait pinch, touch orbit and return passed. No auth or game traffic.");
});
