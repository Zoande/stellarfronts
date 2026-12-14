import assert from "node:assert/strict";
import { checkMatchHud } from "./check-match-hud.mjs";
import { renderBrowser } from "./render-browser.mjs";

await renderBrowser(async ({page, portable}) => {
  const renderer = portable ? "WebGL 2" : "WebGPU";
  page.setDefaultTimeout(90_000);
  await checkMatchHud(page);
  const oldTextures = [];
  page.on("request", r => {
    if (r.url().includes("/textures/planets/")) oldTextures.push(r.url());
  });
  const click = selector => page.locator(selector).click();
  await page.evaluate(async () => {
    localStorage.setItem("stellarfronts.graphics.v1", JSON.stringify({resolution:.72, detail:2, adaptive:false}));
    await import("/src/styles/Auth.css");
    await import("/src/styles/Game.css");
    const {CelestialObjectPanel} = await import("/src/ui/CelestialObjectPanel.ts");
    const {PlanetOperationsPanel} = await import("/src/ui/PlanetOperationsPanel.ts");
    const {setClientIntelligence} = await import("/src/game/ClientIntelligence.ts");
    const {createPlanetStateFromConfig, createPlanetObjectDetails, createStarObjectDetails} = await import("/src/data/StarMap.ts");
    const panel = new CelestialObjectPanel();
    const planet = {id:"test-planet", name:"Aurelia", type:"Grassland", isHabited:true, diameter:1.2};
    planet.objectDetails = createPlanetObjectDetails(planet);
    const planetState = createPlanetStateFromConfig(0,0,planet,{ownerId:1});
    const details = {...planet, kind:"planet", subtitle:"Erath", objectId:planet.id, planetState, playerFactionId:1};
    const intel = (known, inhabited) => {
      const fields = known ? {"objectDetails.typeName":{status:"current",value:planet.type}} : {};
      if (inhabited) fields.isHabited = {status:"current",value:true};
      setClientIntelligence({entities:[{kind:"planet",id:planet.id,fields}]});
    };
    intel(true,true);
    panel.show(details);
    window.refreshIntel = (known, inhabited) => {
      intel(known,inhabited);
      panel.refreshPlanetState(planet.id,planetState,planet.objectDetails,true);
    };
    window.showStar = () => panel.show({
      kind:"star",objectId:"test-star",name:"Erath",subtitle:"System",isHabited:false,
      objectDetails:createStarObjectDetails("G"),
    });
    window.showOperations = () => {
      panel.dispose();
      const list = new PlanetOperationsPanel();
      list.show({planets:[{starId:0,starName:"Erath",ownerId:1,planet,planetState}],
        leaders:[],factions:[],factionEconomies:[],playerFactionId:1});
      window.closeOperations = () => list.dispose();
    };
  });
  const portrait = page.locator("[data-co-portrait]");
  const banner = page.locator("[data-co-hero]");
  const background = node => node.evaluate(el => el.style.backgroundImage);
  assert.match(await background(portrait), /observatory\/planets.webp/);
  assert.match(await background(banner), /Grassland_banner_city.webp/);
  await page.evaluate(() => window.refreshIntel(true,false));
  assert.match(await background(banner), /Grassland_banner.webp/);
  await page.evaluate(() => window.refreshIntel(false,false));
  assert.equal(await background(portrait), "");
  assert.equal(await background(banner), "");
  await page.evaluate(() => window.showStar());
  assert.match(await background(portrait), /observatory\/stars.webp/);
  await page.evaluate(() => window.showOperations());
  assert.match(await background(page.locator(".poPlanetPortrait").first()), /observatory\/planets.webp/);
  await page.evaluate(() => window.closeOperations());
  assert.deepEqual(oldTextures, []);
  console.log("World portraits, city visibility, refreshed intelligence and manager rows passed");

  await page.evaluate(async () => {
    const {FleetManagerPanel} = await import("/src/ui/FleetManagerPanel.ts");
    const {createDefaultShipDesign} = await import("/src/data/ShipDesigns.ts");
    const {STARBASE_SHIP_KINDS} = await import("/src/data/Starbase.ts");
    const {TECHNOLOGY_DEFINITIONS} = await import("/src/data/Technology.ts");
    const designs = STARBASE_SHIP_KINDS.map(k => createDefaultShipDesign(1,k));
    window.empire = {playerFactionId:1, shipDesigns:designs, fleets:[], ships:[],
      technology:{completedTechIds:TECHNOLOGY_DEFINITIONS.map(t=>t.id)}};
    const manager = new FleetManagerPanel();
    const report = {starId:1, endedAtYear:2100, participantFleetIds:["test"], shipsLost:[],
      projectilesIntercepted:4, strayHits:2, subsystemCriticals:1, capturedStarbaseIds:[]};
    manager.show({...window.empire, clockYear:2100, stars:[], starbases:[], combatReports:Array(5).fill(report),
      factions:[{id:1,name:"Aurora",color:[.08,.72,.56]}]});
    window.closeManager = () => manager.dispose();
  });
  await click('[data-fm-tab="shipDesigner"]');
  const ship = page.locator(".fmShipPreviewCanvas[data-renderer]");
  await ship.waitFor();
  assert.equal(await ship.getAttribute("data-renderer"),renderer);
  const ships = page.locator(".fmDesignThumb");
  assert.match(await background(ships.first()),/observatory\/ships.webp/);
  const designs = await ships.evaluateAll(nodes => nodes.map(n => n.style.backgroundPosition));
  assert.equal(designs.length,8);
  assert.equal(new Set(designs).size,8);
  await click('[data-fm-design-slot="weapon:0"]');
  const fittings = () => ship.getAttribute("data-fittings");
  const mode = page.locator("[data-fm-fitting-view]");
  const name = page.locator("[data-fm-fitting-name]");
  const originalName = await name.innerText();
  const slot = "weapon.1.1.small";
  assert.equal(await ship.getAttribute("data-inspecting"),slot);
  assert.equal(await mode.innerText(),"Whole ship");
  assert.match(originalName,/Slot 1/);
  const original = await fittings();
  const choice = page.locator("[data-fm-module]:not(.selected)").first();
  await choice.hover();
  const refit = await fittings();
  assert.ok(original && refit && original!==refit);
  const refitName = await name.innerText();
  assert.notEqual(refitName,originalName);
  assert.equal(await ship.getAttribute("data-inspecting"),slot);
  await page.mouse.move(2,2);
  assert.equal(await fittings(),original);
  assert.equal(await name.innerText(),originalName);
  await mode.click();
  assert.equal(await mode.innerText(),"Inspect slot");
  assert.equal(await ship.getAttribute("data-inspecting"),"");
  await choice.click();
  await page.mouse.move(2,2);
  assert.equal(await fittings(),refit);
  assert.equal(await name.innerText(),refitName);
  assert.equal(await ship.getAttribute("data-inspecting"),"","Installing a fitting keeps the chosen view");
  await mode.click();
  assert.equal(await ship.getAttribute("data-inspecting"),slot);
  await click('[data-fm-design-slot="defense:1"]');
  assert.match(await name.innerText(),/Slot 2/);
  assert.equal(await ship.getAttribute("data-inspecting"),"defense.1.2");
  await ship.focus();
  await page.keyboard.press("0");
  assert.equal(await ship.getAttribute("data-inspecting"),"");
  assert.equal(await mode.innerText(),"Inspect slot");
  await click('[data-fm-design-slot="weaponSection:0"]');
  assert.equal(await mode.count(),0);
  // Reports compete with the viewport for height. Resize an already open panel,
  // then use the lower row of slots without closing and reopening the designer.
  const desktop = page.viewportSize();
  for (const [width, height] of [[320,568], [862,478], [575,638], [971,643], [390,844]]) {
    await page.setViewportSize({width,height});
    // The resize handler clamps a dragged window in the next rendering step.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    const layout = await page.locator(".fleetManagerPanel").evaluate(root => {
      const r = root.getBoundingClientRect();
      const bounds = selector => root.querySelector(selector).getBoundingClientRect();
      const work = bounds(".fmDesignWorkbench");
      const palette = bounds(".fmPreviewPalette");
      const bottom = bounds(".fmPreviewBottomBands");
      const body = root.querySelector(".fmDesignerBody");
      return {
        panel: r.toJSON(),
        fits: root.querySelector(".fmShipPreviewCanvas").clientHeight > 100
          && r.x >= 0 && r.y >= 0 && r.right <= innerWidth+.5 && r.bottom <= innerHeight+.5
          && body.scrollWidth <= body.clientWidth+1 && palette.bottom <= bottom.top+1
          && bottom.bottom <= work.bottom+1,
      };
    });
    assert.ok(layout.fits, `Clipped ship designer at ${width}×${height} ${JSON.stringify(layout.panel)}`);
  }
  await click('[data-fm-design-slot="utility:0"]');
  assert.match(await ship.getAttribute("data-inspecting"),/^utility\./);
  await mode.click();
  assert.equal(await ship.getAttribute("data-inspecting"),"");
  await ships.last().scrollIntoViewIfNeeded();
  await ships.last().click();
  assert.equal(await ship.getAttribute("data-inspecting"),"");
  await page.setViewportSize(desktop);
  await click("[data-fm-close]");
  assert.equal(await ship.count(),0);
  await page.evaluate(() => window.closeManager());
  console.log(renderer,"ship refit preview, cancellation and draft selection passed");

  await page.evaluate(async () => {
    const {StarbasePanel} = await import("/src/ui/StarbasePanel.ts");
    const {createStarbaseShipQueueItem} = await import("/src/data/Starbase.ts");
    const station = new StarbasePanel();
    window.orders = [];
    const base = {id:"orbital",level:"starbase",ownerId:1,starId:0,
      buildingSlots:["shipyard",null,"solarArray",null],constructionQueue:[],
      shipQueue:[createStarbaseShipQueueItem("cruiser",{totalDays:300,remainingDays:160})],
      status:"online",hull:1600,maxHull:1600};
    station.show({...window.empire,id:"orbital",name:"Erath Station",ownerColor:[.06,.65,.59],
      ownerName:"Aurora",systemName:"Erath",power:"11K",starbase:base,
      onStarbaseCommand:cmd=>window.orders.push(cmd)});
    window.upgrade = () => station.refreshStarbase({...base,level:"starFortress",
      buildingSlots:["hydroponicsBay","shipyard","solarArray","orbitalFabricator",null,
        "mineralHarvester","researchAnnex","listeningStation","logisticsDepot"]});
    window.closeStation = () => station.dispose();
  });
  const dock = page.locator(".sbPreviewCanvas[data-renderer]");
  await dock.waitFor();
  const originalCanvas = await dock.elementHandle();
  assert.equal(await dock.getAttribute("data-renderer"),renderer);
  const tier = page.locator(".sbHeaderIcon");
  assert.match(await background(tier),/observatory\/stations.webp/);
  const tierCrop = await tier.evaluate(n => n.style.backgroundPosition);
  assert.match(await background(page.locator(".sbSlot.filled span").first()),/observatory\/facilities.webp/);
  await click("[data-sb-compare]");
  assert.equal(await dock.getAttribute("data-level"),"starhold");
  await click("[data-sb-inspect]");
  assert.equal(await page.locator("[data-sb-inspect]").getAttribute("aria-expanded"),"true");
  await click("[data-sb-inspect]");
  await click("[data-sb-compare]");
  await click('[data-sb-building-slot="1"]');
  const option = page.locator('[data-sb-pick-building="researchAnnex"]');
  assert.match(await background(option.locator(".sbBuildingIcon")),/observatory\/facilities.webp/);
  assert.ok(await page.locator(".sbBuildingCard").evaluateAll(cards=>cards.every(n=>n.scrollHeight<=n.clientHeight+1)),
    "Facility descriptions must fit the picking rows");
  await option.hover();
  assert.equal(await dock.getAttribute("data-module"),"researchAnnex");
  await page.mouse.move(2,2);
  assert.equal(await dock.getAttribute("data-module"),"");
  assert.equal(await page.evaluate(() => window.orders.length),0);
  await option.click();
  assert.equal(await page.evaluate(() => window.orders.length),1);
  await click("[data-sb-close-building-picker]");
  await page.evaluate(() => window.upgrade());
  // The panel defers server-driven layout updates during clicks and scrolling.
  await page.locator('.sbPreviewCanvas[data-level="starFortress"]').waitFor();
  assert.equal(await dock.getAttribute("data-level"),"starFortress");
  assert.notEqual(await tier.evaluate(n => n.style.backgroundPosition),tierCrop);
  assert.ok(await originalCanvas.evaluate(el=>el===document.querySelector(".sbPreviewCanvas")));
  await page.setViewportSize({width:390,height:844});
  await click('[data-starbase-tab="shipyard"]');
  assert.match(await background(page.locator(".sbAvailableShipCard .sbShipIcon").first()),/observatory\/ships.webp/);
  assert.match(await background(page.locator(".sbShipyardIcon")),/observatory\/facilities.webp/);
  await click("[data-starbase-close]");
  assert.equal(await dock.count(),0);
  await page.evaluate(() => window.closeStation());
  console.log(renderer,"station comparison, installation preview, refresh and mobile shipyard passed");

  const checks = await page.evaluate(async () => {
    const {Camera} = await import("/src/engine/Camera.ts");
    const {SpatialIndex} = await import("/src/engine/SpatialIndex.ts");
    const {SystemLabelOverlay} = await import("/src/scenes/system/SystemLabelOverlay.ts");
    const camera = new Camera();
    const index = new SpatialIndex();
    const overlay = new SystemLabelOverlay(document.body);
    const origin = {x:0,y:0,z:0};
    camera.radius = 80;
    camera.update(innerWidth,innerHeight);
    const fleet = index.put("fleet","solo",origin,1.35);
    const station = index.put("starbase","base",origin,2.4);
    let clicked = false;
    const items = [
      {object:fleet,text:"2 × Construction Ship",portrait:"constructionShip",detail:"C  ·  270  ·  Operational",priority:98,onClick:()=>clicked=true},
      {object:station,text:"Star Fortress",portrait:"starFortress",detail:"11K",priority:93},
    ];
    const label = key => document.querySelector('.systemLabelNode[data-object="'+key+'"]');
    const art = key => label(key).querySelector(".systemLabelArt").style.backgroundImage;
    const check = () => items.every(({object}) => {
      const el = label(object.key);
      const {x,y,width,height} = el.getBoundingClientRect();
      return !el.hidden && x>=0 && x+width<=innerWidth &&
        [...el.querySelectorAll("strong,small")].every(t=>t.scrollWidth<=t.clientWidth) &&
        overlay.hit(x+width/2,y+height/2)?.object===object;
    });
    overlay.draw(camera,items,1);
    const placed = check();
    const button = label(fleet.key);
    button.focus();
    button.click();
    const sources = items.map(i=>art(i.object.key)).join(" ");
    fleet.position.x = -(innerWidth/2-5)*camera.radius/camera.focal;
    overlay.draw(camera,items,1);
    const edge = check();
    overlay.draw(camera,[{object:fleet,text:"Fleet contact",detail:"Unclassified",priority:98}],1);
    const cleared = button===document.activeElement && !art(fleet.key) &&
      !button.classList.contains("illustrated") && !label(station.key);
    overlay.dispose();
    return {placed,clicked,sources,edge,cleared};
  });
  assert.match(checks.sources,/ships\.webp.*stations\.webp/);
  assert.ok(checks.placed && checks.clicked && checks.edge && checks.cleared,JSON.stringify(checks));
  console.log(renderer,"fleet and station portraits, hit tests at screen edges and contact redaction passed");

  await page.evaluate(async () => {
    const {SelectionPanel} = await import("/src/ui/SelectionPanel.ts");
    const {STARBASE_SHIP_KINDS} = await import("/src/data/Starbase.ts");
    const state = {};
    const ui = new SelectionPanel(undefined, {onFollowShip:id => {
      window.followedShip = id;
      return true;
    }},state);
    const fleet = {
      type:"fleet",id:"solo",name:"Starwatch Fleet",readoutId:"CF-006",hp:1071,maxHp:1071,canCommand:true,
      actions:["move","build","merge","retreat"],class:"9 ships",status:"Operational",ownerName:"Starwatch",
      ships:STARBASE_SHIP_KINDS.map((shipKind,i)=>({
        id:"s"+i,shipKind,hull:119,maxHull:119,shield:157,maxShield:157,armor:78,maxArmor:78,
        name:"CS-"+i+' "Falcon"',className:shipKind,designName:"Falcon-class",
      })),
      movement:{destination:"Rinia-α",startedYear:2100,arrivalYear:2102},
      repairTargets:[{fleetId:"repair",label:"Cruisers"}],repairStatus:"En route",activeRepairTargetFleetId:"repair",
    };
    ui.select(fleet,false);
    window.refreshFleets = status => ui.syncFleets([{...fleet,status}],null);
    window.sensorContact = () => ui.syncFleets([{...fleet,id:"redacted",hp:0,maxHp:0,canCommand:false,
      shipCount:1,ships:[{...fleet.ships[0],shipKind:"corvette",maxHull:0}]}],null);
    const galaxy = new SelectionPanel(undefined,{},state);
    window.changeLayer = local => {
      (local ? galaxy : ui).detach();
      (local ? ui : galaxy).syncFleets([fleet],null);
    };
    window.closeFleets = () => ui.clear();
  });
  const list = page.locator(".fleetSelectionShipList");
  const detail = page.locator(".fleetSelectionExpand");
  const follow = page.locator("[data-follow-ship]");
  assert.equal(await follow.count(),9);
  assert.match(await background(follow.first().locator(".fleetSelectionShipThumb")),/observatory\/ships.webp/);
  assert.match(await follow.last().getAttribute("aria-label"),/Follow CS-8 "Falcon"/);
  for (const [width,height] of [[320,568],[390,844],[600,700],[750,420],[1280,720]]) {
    await page.setViewportSize({width,height});
    const overflow = await page.locator(".spaceSelectionPanelContainer").evaluate(el=>el.scrollWidth-el.clientWidth);
    assert.ok(overflow<=1,`Fleet roster overflows by ${overflow}px at ${width}×${height}`);
    assert.ok(await list.evaluate(el=>el.clientHeight>=el.firstElementChild.clientHeight));
    await follow.last().click();
    assert.equal(await page.evaluate(()=>window.followedShip),"s8");
    await page.evaluate(()=>window.refreshFleets("Departing"));
    assert.equal(await detail.count(),1);
    await detail.click();
    const scroll = await list.evaluate(el=>el.scrollTop);
    assert.ok(scroll>0);
    await page.evaluate(()=>window.refreshFleets("Arriving"));
    assert.equal(await list.evaluate(el=>el.scrollTop),scroll);
    await page.evaluate(()=>{window.followedShip = undefined;});
  }
  await follow.first().click();
  await page.evaluate(()=>window.changeLayer(false));
  assert.equal(await detail.count(),1,"A followed fleet reopened over the galaxy");
  assert.equal(await list.count(),0);
  await page.evaluate(()=>window.changeLayer(true));
  assert.equal(await detail.count(),1,"Roster reopened on system re-entry");
  await detail.click();
  await page.evaluate(()=>window.changeLayer(false));
  assert.equal(await list.count(),1,"An expanded roster should stay expanded");
  await page.evaluate(()=>window.changeLayer(true));
  await click("[data-collapse-fleet]");
  await page.evaluate(()=>window.sensorContact());
  assert.equal(await detail.count(),0,"A different fleet inherited a collapsed roster");
  assert.equal(await follow.count(),0);
  assert.match(await page.locator(".fleetContact").innerText(),/Unclassified/);
  assert.doesNotMatch(await page.locator(".fleetContact").innerText(),/Corvette|Operational|0%/i);
  await page.evaluate(()=>window.closeFleets());
  console.log(renderer,"following a ship, compact controls, roster scrolling and redacted fleet details passed");
});
