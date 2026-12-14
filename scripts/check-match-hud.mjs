import assert from "node:assert/strict";

/** An overflowing balance can cover a rate even when the item itself fits.
 * Measure the actual text and the neighbouring control surfaces in CSS pixels. */
export async function checkMatchHud(page) {
  const size=page.viewportSize();
  await page.evaluate(async () => {
    await import("/src/styles/Auth.css");
    await import("/src/styles/Game.css");
    await import("/src/ui/view-controls.css");
    const {HudOverlay}=await import("/src/ui/HudOverlay.ts");
    const {RESOURCE_KINDS}=await import("/src/data/Economy.ts");
    const game=document.createElement("div");
    game.className="game-container";
    game.innerHTML='<div class="game-username">Sol Expeditionary Command</div>'+
      '<div class="game-logout-rail"><button class="game-logout-btn">Log out</button></div>';
    document.body.appendChild(game);
    const counts=values=>Object.fromEntries(RESOURCE_KINDS.map((r,i)=>[r,values[i]]));
    const hud=new HudOverlay({});
    hud.update({
      title:"Kaven System",canExitSystem:true,connectedSystems:[{id:7,name:"Nawis-β"}],
      clock:{year:2101.989,syncedAtMs:Date.now(),speedMultiplier:0},
      economy:{
        stockpiles:counts([999999999,0,842350000000,987000,121880,98879998]),
        monthlyDelta:counts([-11880000000,-44100000,238000000000,-11033400000000,1111334000,6123400000]),
        crewStockpile:999100,
      },
      darkMatter:102340000,
    });
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll(".spaceHudResourceIcon img")].map(image=>image.decode()));
    window.disposeHud=()=>{hud.dispose();game.remove();};
  });
  const sizes=[[320,568],[390,844],[560,780],[561,720],[760,420],[761,586],[844,390],
    [981,540],[1120,630],[1121,630],[1220,690],[1221,690],[1366,768],[1441,890],[1920,1080]];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    const faults=await page.evaluate(()=>{
      const errors=[];
      const strip=document.getElementById("spaceHudResources");
      if(strip.scrollWidth>strip.clientWidth+1)errors.push("balance scroll");
      const items=strip.querySelectorAll(".spaceHudResourceItem");
      if(items.length!==6)errors.push("missing balance");
      for(const item of items){
        const cell=item.getBoundingClientRect();
        for(const text of item.querySelectorAll(".spaceHudResourceText > span")){
          const range=new Range();
          range.selectNodeContents(text);
          const box=range.getBoundingClientRect();
          if(!box.width||box.left<cell.left-1||box.right>cell.right+1||box.top<cell.top-1||
              box.bottom>cell.bottom+1||text.scrollWidth>text.clientWidth+1)errors.push(text.textContent);
        }
      }
      const controls=["#spaceHudResources","#spaceHudClock","#spaceHudDarkMatter",".game-logout-rail",".game-username","#spaceHudNotifications"];
      const boxes=controls.map(sel=>document.querySelector(sel).getBoundingClientRect());
      for(const [i,a] of boxes.entries()){
        if(a.left<-.5||a.right>innerWidth+.5)errors.push(controls[i]+" outside screen");
        for(let j=i+1;j<boxes.length;j++){
          const b=boxes[j];
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
             Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)errors.push(controls[i]+" covers "+controls[j]);
        }
      }
      return errors;
    });
    assert.deepEqual(faults,[],`Command HUD at ${width}×${height}`);
  }
  await page.evaluate(()=>window.disposeHud());
  await page.setViewportSize(size);
  console.log("All six resource totals, rates and session controls fit at",sizes.length,"viewport sizes");
}
