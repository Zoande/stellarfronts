import { getShipModuleDefinition, type ShipModuleDefinition } from "../../data/ShipDesigns";
import { TAU, Vec3 } from "../math";
import {
  alloy, beacon, brass, bronze, carbon, ceramic, channel, coolGray, copper, drive, Geometry,
  glass, hull, marking, Model, paint, porcelain, recess, steel, whiteLight, windowLight,
} from "./Geometry";
import type { Detail } from "./Kit";
import type { Hardpoint } from "./Loadout";
import { DECKS } from "./Hulls";
import type { StarbaseShipKind } from "../../data/Starbase";

const violet=alloy([.465,.094,1],.21,3.8);
const emerald=alloy([.048,.984,.41],.12,2.1);
const ruby=alloy([1,.043,.069],.09,2.8);
const indigo=alloy([.045,.056,.315],.78,.24);
const enamel=alloy([.202,.253,.31],.36);

/** All coordinates are local to the individual socket, so a change of module
 * or a turret animation can never shift the surrounding hull geometry. */
export function createDecks(kind:StarbaseShipKind,points:Hardpoint[],detail:Detail):Model {
  const mesh=new Geometry();
  for(const deck of DECKS[kind]){
    const g=mesh.place(deck.anchor);
    const w=deck.width,l=deck.length;
    const x=w*.5,z=l*.5;
    g.plate([[-x*.723,-z],[x*.723,-z],[x,-z*.763],[x,z*.635],[x*.741,z],[-x*.741,z],[-x,z*.635],[-x,-z*.763]],
      -.312,.069,hull,.078,carbon);
    if(detail>0){
      g.box(0,.031,0,w*.821,.121,l*.922,steel,.046);
      const inset=g.at(0,-.055,z*.977);
      inset.box(0,0,0,w*.712,.159,.092,carbon,.028);
      inset.box(0,.062,.047,w*.657,.024,.021,bronze);
      if(detail===2){
        const ports=Math.round(3*w);
        for(let i=0;i<ports;i++){
          const x=w*.523*(i/(ports-1)-.5);
          inset.box(x,-.004,.049,.067,.027,.014,i%4===0?windowLight:steel);
        }
      }
      for(const s of [-1,1]){
        g.box(s*w*.439,.025,0,w*.123,.204,l*.944,steel,.043);
        if(detail===2) {
          const rail=g.at(s*w*.497,.021,0);
          rail.box(0,0,0,.029,.074,l*.761,bronze);
          for(let i=-1;i<=1;i++)rail.box(0,0,i*l*.313,.067,.139,l*.189,coolGray,.024);
        }
        g.box(s*w*.41,.085,l*.472,w*.115,.065,.061,channel);
      }
    }
  }
  for(const point of points){
    const g=mesh.place(point.mount);
    if(point.kind==="weapon"){
      const support=(point.mount.position.y-DECKS[kind][point.section].anchor.position.y-.039)/point.mount.scale;
      g.cylinder(0,.026-support*.5,0,.532,support+.071,hull,detail===2?16:8,.446);
      if(detail===2){
        g.at(0,-support*.396,0).ring(.492,.056,.045,bronze,16);
        g.at(0,-support*.749,0).ring(.51,.048,.057,steel,16);
        for(let i=0;i<8;i++){
          const spine=g.yaw(i*TAU/8);
          spine.box(0,-support*.429,.491,.074,support+.038,.061,steel,.014);
        }
      }
      if(detail>0){
        g.cylinder(0,-.011,0,.457,.089,steel,12,.428);
        g.at(0,.032,0).ring(.351,.049,.043,brass,12);
        g.cylinder(0,.044,0,.281,.036,recess,8);
      }
    }else if(point.kind==="utility" && detail>0){
      g.box(0,-.192,0,.956,.532,1.04,hull,.114);
      if(detail===2)for(const s of [-1,1]){
        g.box(s*.431,-.101,0,.121,.22,.829,coolGray,.048);
        g.box(s*.493,-.061,0,.021,.047,.571,bronze);
      }
      g.box(0,.013,0,.681,.123,.87,steel,.059);
    }
  }
  return mesh.finish(kind+"-sockets-"+points.map(s=>s.size?.[0]??s.kind[0]).join("")+"-"+detail);
}

export interface Equipment {
  model: Model;
  emitter?: Vec3;
}

function projector(g:Geometry,m:ShipModuleDefinition,detail:Detail):Vec3 {
  const size=m.weaponSize==="large"?2:m.weaponSize==="medium"?1:0;
  const advanced=/phase|fusion|torpedo|swarmer|gauss/.test(m.id);
  const lens=advanced?violet:ruby;
  const n=detail===2?16:8;
  const withParts=detail>0;
  g.cylinder(0,.104,0,.38,.161,steel,n,.354);
  g.hull([[-.411,.251,.175,.094],[-.275,.307,.396,.173],[.088,.294,.388,.168],[.277,.227,.259,.115]],advanced?enamel:ceramic);
  if(withParts){
    g.box(0,.431,-.18,.442,.119,.289,advanced?brass:paint,.042);
    for(const s of [-1,1]){
      g.box(s*.362,.279,-.089,.134,.217,.369,carbon,.052);
      g.box(s*.435,.302,-.117,.035,.086,.165,advanced?violet:channel);
      if(detail===2)g.box(s*.383,.399,-.236,.091,.058,.164,copper,.015);
    }
  }
  if(m.weaponKind==="pointDefense"){
    // A rotating geodesic crown with three luminous sentinels.
    g.ellipsoid(0,.398,.041,.262,.275,.267,glass,n,7);
    g.at(0,.484,.041).ring(.273,.054,.041,drive,n);
    for(let i=0;i<3+size;i++){
      const p=g.at(0,.378,.037).yaw(i*TAU/(3+size));
      p.box(0,.045,.307,.115,.294,.132,ceramic,.033);
      p.box(0,.141,.373,.068,.071,.02,whiteLight);
    }
    return new Vec3(0,.532,.4);
  }
  if(m.weaponKind==="missile"){
    const rows=m.id.includes("torpedo")?1:2;
    const cols=m.id.includes("swarmer")?4:2+size;
    const pod=g.at(0,.429,.016).pitch(-.31);
    pod.box(0,0,0,.844,.455,.659,advanced?brass:coolGray,.085);
    pod.box(0,0,.331,.768,.384,.065,carbon,.026);
    if(withParts)for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      const cell=pod.at((i-(cols-1)/2)*.695/cols,(j-(rows-1)/2)*.339/rows,.364).pitch(Math.PI*.5);
      const r=Math.min(.267/cols,.135/rows);
      cell.cylinder(0,0,0,r,.028,advanced?bronze:steel,6);
      cell.cylinder(0,.021,0,r*.618,.022,advanced?violet:windowLight,6);
    }
    pod.box(0,.232,.051,.502,.041,.201,paint);
    if(detail===2)for(const s of [-1,1]){
      pod.box(s*.393,0,.032,.141,.403,.468,advanced?bronze:ceramic,.066);
      pod.box(s*.393,.169,.23,.076,.091,.149,brass,.019);
      pod.box(s*.418,.157,-.061,.071,.11,.122,paint,.019);
    }
    return new Vec3(0,.513,.38);
  }
  const length=.733+size*.088;
  if(m.weaponKind==="railgun"){
    for(const s of [-1,1]){
      const arm=g.at(s*.164,.397,0);
      arm.box(0,0,length*.476,.172,.214,length+.024,steel,.034);
      arm.box(0,.111,length*.47,.147,.05,length*.85,advanced?brass:porcelain);
      arm.box(-s*.089,0,length*.609,.034,.054,length*.761,advanced?emerald:drive);
      if(withParts)for(let i=0;i<(advanced?5:3);i++)
        arm.box(0,.014,.261+i*(advanced?.091:.137),.203,.251,.051,advanced?copper:bronze);
    }
    if(advanced)g.at(0,.405,.696).pitch(Math.PI*.5).ring(.283,.067,.088,steel,n);
    return new Vec3(0,.399,length);
  }
  if(m.weaponKind==="plasma"){
    const core=g.at(0,.431,.384);
    core.ellipsoid(0,0,0,.209,.209,.251,advanced?windowLight:violet,n,7);
    const fins=advanced?5:3;
    for(let i=0;i<fins;i++){
      const p=core.roll(TAU*i/fins);
      p.hull([[-.383,.136,.127,.097],[-.012,.261,.119,.088],[length*.48,.163,.047,.061]],advanced?brass:ceramic);
      if(withParts)p.box(0,.181,.044,.058,.049,.186,advanced?ruby:drive);
    }
    return new Vec3(0,.43,.749);
  }
  // Laser lenses widen into a split prism on the phase variants.
  for(const s of size===0?[0]:[-1,1]){
    const pod=g.at(.148*s,.388,.174).pitch(Math.PI*.5);
    pod.cylinder(0,length*.41,0,.123,length*.823,steel,n,.077);
    pod.cylinder(0,length*.795,0,.104,.129,advanced?brass:carbon,n,.097);
    pod.cylinder(0,length*.879,0,.073,.065,lens,n,.048);
    if(withParts){
      pod.cylinder(0,.134,0,.141,.26,advanced?bronze:ceramic,n,.119);
      pod.cylinder(0,.29,0,.129,.058,lens,n);
      if(advanced)for(const d of [-1,1])pod.box(0,length*.61,d*.113,.058,.38,.059,porcelain,.018);
    }
  }
  if(size===2)g.box(0,.558,.181,.217,.113,.351,advanced?violet:paint,.046);
  return new Vec3(0,.386,.174+length*.91);
}

function defense(g:Geometry,m:ShipModuleDefinition,detail:Detail):void {
  const n=detail===2?16:8;
  g.box(0,.011,0,.966,.339,1.121,hull,.096);
  switch(m.defenseKind){
    case "shield": {
      const phase=m.id.includes("phase");
      g.cylinder(0,.18,0,.431,.132,steel,n,.368);
      g.ellipsoid(0,.237,0,.332,.223,.332,phase?indigo:glass,n,5);
      g.at(0,.312,0).ring(.332,.05,.058,phase?violet:drive,n);
      if(phase)g.at(0,.274,0).roll(Math.PI*.5).ring(.341,.06,.073,brass,n,Math.PI,TAU);
      break;
    }
    case "armor": {
      const composite=m.id.includes("composite");
      for(let i=0;i<(composite?3:2);i++){
        const d=composite?.341:.505;
        g.at(0,.25,-.514+(i+.5)*d).pitch(.169).box(0,0,0,.841,.227,d-.01,composite&&i===1?paint:ceramic,.055);
      }
      break;
    }
    case "hull": {
      g.box(0,.199,0,.815,.228,.983,coolGray,.087);
      for(const s of [-1,1])g.box(s*.32,.322,0,.192,.172,.949,ceramic,.047);
      const reactive=m.id.includes("reactive");
      for(let i=0;i<(reactive?5:3);i++)
        g.box(0,.325,(i/(reactive?4:2)-.5)*.695,.397,.088,.09,reactive?windowLight:bronze);
    }
  }
}

function utility(g:Geometry,id:string,detail:Detail):void {
  const n=detail===2?14:7;
  g.box(0,.119,0,.893,.252,.928,steel,.075);
  switch(id){
    case "utility_ion_propulsors":
    case "utility_gravitic_drive": {
      const grav=id==="utility_gravitic_drive";
      for(const s of [-1,1]){
        const core=g.at(s*.224,.351,0).pitch(-Math.PI*.5);
        core.cylinder(0,0,0,.19,.816,grav?brass:ceramic,n,.219);
        core.cylinder(0,.439,0,.191,.081,carbon,n);
        core.cylinder(0,.48,0,.153,.028,grav?violet:drive,n);
        if(grav)core.ring(.218,.049,.11,violet,n);
      }
      break;
    }
    case "utility_survey_array":
    case "utility_optical_array":
    case "utility_civilian_sensor": {
      const survey=id==="utility_survey_array", civilian=id==="utility_civilian_sensor";
      g.cylinder(0,.323,0,.346,.239,ceramic,n,.227);
      g.ellipsoid(0,.454,0,.252,.231,.253,civilian?glass:indigo,n,6);
      if(survey)g.at(0,.493,0).roll(.58).ring(.418,.067,.063,brass,n);
      if(!civilian)g.at(0,.48,.243).pitch(Math.PI*.5).cylinder(0,0,0,.111,.072,survey?violet:drive,n);
      break;
    }
    case "utility_battle_ai":
    case "utility_fire_control": {
      const ai=id==="utility_battle_ai";
      g.box(0,.35,0,.751,.41,.788,ai?carbon:ceramic,.113);
      for(let i=-1;i<=1;i++)g.box(0,.568,.161*i,.461,.045,.061,ai?ruby:channel);
      if(ai)g.at(0,.595,0).ring(.313,.062,.051,brass,6);
      break;
    }
    case "utility_command_uplink":
      g.box(0,.272,0,.794,.28,.708,ceramic,.07);
      for(const i of [-1,0,1]){
        const h=i===0?.81:.496;
        g.cylinder(i*.243,.381+h*.5,0,.058,h,steel,6,.032);
        g.box(i*.243,h+.39,0,.071,.076,.071,i===0?beacon:whiteLight);
      }
      break;
    case "utility_repair_drones":
    case "utility_armor_nanites":
      for(const i of [-1,0,1]){
        g.box(0,.351,i*.275,.763,.331,.237,id.endsWith("drones")?marking:coolGray,.049);
        g.box(0,.492,i*.275,.178,.08,.173,id.endsWith("drones")?carbon:emerald);
      }
      break;
    case "utility_reactor_capacitor":
    case "utility_shield_capacitor": {
      const reactor=id.includes("reactor");
      for(const i of [-1,1])for(const j of [-1,1]){
        const x=i*.213,z=j*.213;
        g.cylinder(x,.363,z,.178,.309,reactor?copper:steel,n,.14);
        g.cylinder(x,.524,z,.136,.055,reactor?windowLight:drive,n);
      }
      break;
    }
    default: throw new Error("Missing utility model "+id);
  }
}

export function createEquipment(id:string,detail:Detail):Equipment {
  const module=getShipModuleDefinition(id);
  if(!module)throw new Error("Unknown ship equipment "+id);
  const mesh=new Geometry();
  let emitter:Vec3|undefined;
  switch(module.slotType){
    case "weapon": emitter=projector(mesh,module,detail); break;
    case "defense": defense(mesh,module,detail); break;
    case "utility": utility(mesh,id,detail); break;
  }
  return {model:mesh.finish(id+"-"+detail),emitter};
}
