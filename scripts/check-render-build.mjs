import assert from "node:assert/strict";
import { renderBrowser } from "./render-browser.mjs";

// Test the actual emitted chunks, styles, module worker and asset paths.
// The only network requests allowed outside the preview are intercepted
// below and fulfilled locally. No account or running game server required.
await renderBrowser(async ({page,url,portable})=>{
  const renderer=portable?"WebGL 2":"WebGPU";
  const origin=new URL(url).origin;
  const paths=[];
  let signedIn=true;
  const account={id:1,username:"Nereid",accountType:"player",factionId:1,createdAt:0,updatedAt:0};
  const games=["Nova Imperium","The Shattered Veil","Outer Worlds","Endeavour"].map((name,i)=>({
    id:String(i+1),name,controlledCountries:7+i,countryCapacity:24,isJoined:i<3,
    lastEnteredAt:i?null:1768232000400,availability:i===2?"stopped":"ready",
    joinable:i>=3,isFull:false,membership:i<3?{countryName:"United Core"}:null,
  }));
  const profile={
    level:3,levelColor:"#56e0f7",levelProgress:63,levelName:"Captain",nextLevelName:"Commodore",
    xpIntoLevel:1400,xpForNextLevel:2200,achievements:[],quests:[],
    levels:Array.from({length:10},(_,i)=>({level:i+1,name:"Tier "+(i+1),color:"#73e4e6"})),
  };
  await page.route("**/*",route=>{
    const {pathname,origin:source}=new URL(route.request().url());
    paths.push(pathname);
    const headers={"access-control-allow-origin":origin,"access-control-allow-credentials":"true"};
    if(pathname==="/api/me")return route.fulfill({headers,json:{account:signedIn?account:null}});
    if(pathname==="/api/games")return route.fulfill({headers,json:{games}});
    if(pathname==="/api/player/profile")return route.fulfill({headers,json:{profile}});
    if(pathname==="/api/messages")return route.fulfill({headers,json:{conversations:[]}});
    if(source===origin)return route.continue();
    return route.abort();
  });
  page.setDefaultTimeout(90_000);
  await page.addInitScript(()=>{
    localStorage.setItem("stellarfronts.graphics.v1",JSON.stringify({
      adaptive:false,resolution:.5,motion:false,detail:1,
    }));
    window.received=new Set();
    window.Worker=class ObservedWorker extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message",({data})=>{
          const mesh=data.asset?.body??data.asset;
          if(mesh?.vertices?.byteLength>0)window.received.add(data.type);
        });
      }
    };
  });

  await page.setViewportSize({width:1280,height:720});
  await page.goto(url+"home");
  const home=page.locator(".home-convoy[data-renderer]");
  await home.waitFor();
  assert.equal(await home.getAttribute("data-renderer"),renderer);
  await page.locator(".home-game-row").first().waitFor();
  const button=name=>page.getByRole("button",{name,exact:true});
  for(const [width,height] of [[1280,720],[320,568],[390,844]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const bounds=await button("Continue Playing").boundingBox();
    assert.ok(bounds && bounds.x>0 && bounds.y>0 &&
      bounds.x+bounds.width<width && bounds.y+bounds.height<height, "Unreachable launch button");
    assert.ok(await page.locator(".home-page").evaluate(el=>el.scrollWidth===el.clientWidth));
  }
  await button("Games").click();
  assert.equal(await page.locator(".home-game-row").count(),4);
  assert.equal(await home.count(),0);
  assert.ok(!paths.some(p=>/textures\/planets\/|\/BackgroundScene-|stellarfrontslogonotext/.test(p)),
    "Loaded unused login or legacy assets");
  console.log(renderer,"signed-in navigation and responsive launch button passed");

  await page.setViewportSize({width:876,height:529});
  await button("Observatory").click();
  const gallery=page.locator(".obs-canvas[data-renderer]");
  await gallery.waitFor();
  assert.equal(await gallery.getAttribute("data-renderer"),renderer);
  await page.getByRole("link",{name:"Explore galaxy"}).click();
  await page.waitForSelector(".obs-canvas[data-view=galaxy]");
  await page.waitForFunction(()=>window.received.has("hull") && window.received.has("station"));
  assert.ok(paths.some(p=>/\/model\.worker-[\w-]+\.js$/.test(p)));
  await page.getByRole("button",{name:/Erath/}).click();
  await page.waitForSelector(".obs-canvas[data-view=system]");
  await button("Orbital docks Star Fortress").click();
  await page.waitForSelector(".obs-canvas[data-tracking=true]");
  assert.equal(await gallery.getAttribute("data-renderer"),renderer);
  console.log(renderer,"built geometry worker delivered hulls and stations during flight");

  // Protected routes must never flash the login scene. Confirm that an
  // expired session can still reach the sign-in form without acceleration.
  signedIn=false;
  await page.goto(url+"game/example");
  await button("Sign In").waitFor();
  assert.equal(await page.locator("canvas").count(),0);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"gpu",{value:undefined});
    const context=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind.includes("webgl")?null:context.call(this,kind,...args);
    };
  });
  await page.goto(url);
  await page.waitForSelector('#authBgCanvas[data-fallback="still"]');
  await page.locator("form").first().waitFor();
  assert.match(await page.locator("#authBgCanvas").evaluate(el=>getComputedStyle(el).backgroundImage),/patrol\.webp/);
  console.log("Expired session, protected route and static sign-in backdrop passed");
},{built:true});
