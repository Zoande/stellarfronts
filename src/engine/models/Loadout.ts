import {
  getShipModuleDefinition, getShipSectionModuleDefinition, SHIP_HULL_DEFINITIONS,
  type ShipComponentSlotType, type ShipDesign, type ShipDesignerModuleType, type WeaponSlotSize,
} from "../../data/ShipDesigns";
import type { StarbaseShipKind } from "../../data/Starbase";
import { Pose, TAU } from "../math";
import { DECKS, type Deck } from "./Hulls";

export interface SlotSelection { kind: ShipDesignerModuleType; index: number }
export interface Hardpoint extends SlotSelection {
  kind: ShipComponentSlotType;
  section: number;
  name: string;
  size?: WeaponSlotSize;
  mount: Pose;
  moduleId: string | null;
}

// Coordinates are fractions of the deck's beam and length. Staggered tiers keep
// the back row above the forward fittings on narrow combat hulls.
type Bay = [number, number, number];
const arrangements: Record<string, Bay[]> = {
  ssm: [[-.211,.217,0],[.211,.217,0],[0,-.214,.157]],
  lm: [[0,-.209,.181],[0,.248,0]],
  lmm: [[0,-.18,.181],[-.202,.254,0],[.202,.254,0]],
  mms: [[-.177,-.104,.094],[.177,-.104,.094],[0,.255,0]],
  lss: [[0,-.157,.143],[-.216,.249,0],[.216,.249,0]],
  lmms: [[-.163,-.196,.136],[.19,-.172,.119],[.152,.218,0],[-.195,.221,0]],
  llm: [[-.192,-.168,.116],[.192,-.168,.116],[0,.219,0]],
  llmm: [[-.185,-.197,.135],[.185,-.197,.135],[-.164,.211,0],[.164,.211,0]],
  lll: [[0,-.192,.134],[-.181,.189,0],[.181,.189,0]],
};

const socket=(x:number,y:number,z:number,scale:number,roll=0,yaw=0) =>
  new Pose().move(x,y,z).yaw(yaw).roll(roll).scaled(scale);
const shoulders=(x:number,y:number,z:number,scale:number,tilt=0) =>
  [-1,1].map(s=>socket(x*s,y,z,scale,-tilt*s));

const serviceRails: Record<StarbaseShipKind,Pose[]> = {
  corvette: [
    ...shoulders(1.184,.522,-1.521,.392),...shoulders(2.139,.218,-1.856,.401),socket(0,.71,-2.962,.369),
  ],
  destroyer: [
    ...shoulders(1.297,.568,-1.199,.46),...shoulders(1.229,.587,-2.049,.466),...shoulders(.852,.687,-3.141,.406),
  ],
  cruiser: [
    ...shoulders(2.962,.404,-.169,.467),...shoulders(3.128,.391,-.816,.428),
    ...shoulders(1.595,.774,-1.461,.349),socket(0,.603,1.51,.411),
  ],
  battleship: [
    ...shoulders(1.789,.886,-1.018,.492),...shoulders(1.706,.988,-2.118,.529),
    ...shoulders(1.91,1.017,-4.203,.455),...shoulders(1.021,1.147,-2.685,.334),
  ],
  defensePlatform: [
    ...Array.from({length:4},(_,i)=>new Pose().yaw(i*TAU/4).move(0,.756,3.187).scaled(.799)),
    socket(0,-1.873,0,.79,Math.PI),
  ],
  scienceShip: [...shoulders(.457,.661,-3.044,.334),...shoulders(.53,.373,2.053,.237,.734)],
  armyShip: [...shoulders(.855,1.102,.825,.535),socket(0,1.052,-3.162,.625)],
  constructionShip: [...shoulders(1.367,.934,-3.756,.518),socket(0,1.036,-1.533,.514)],
  colonizationShip: [...shoulders(.658,.907,-3.776,.463),socket(0,.839,3.02,.424)],
};

const proportions={small:.262,medium:.336,large:.421} as const;
function weaponPoses(deck: Deck,sizes:WeaponSlotSize[]): Pose[] {
  const shape=sizes.map(s=>s[0]).join("");
  const layout=arrangements[shape];
  if (!layout || layout.length!==sizes.length) throw new Error("Unmapped deck shape "+shape);
  const base=Math.min(deck.width,deck.length);
  return layout.map(([x,z,lift],i)=>{
    const cap=sizes.length===4?.351:shape==="lll"||shape==="llm"?.365:1;
    return deck.anchor.move(deck.width*x,.101+lift*base*.48,deck.length*z)
      .scaled(base*Math.min(cap,proportions[sizes[i]]));
  });
}

function defensePose(deck: Deck,index: number,count: number): Pose {
  const side=index%2===0?-1:1;
  const n=Math.ceil((count-(index%2))/2);
  const z=((Math.floor(index/2)+.5)/n-.5)*deck.length*.851;
  const scale=Math.min(deck.width*.213,deck.length*.73/n);
  return deck.anchor.move(side*deck.width*.434,.131,z).roll(-.314*side).scaled(scale);
}

/** Socket indices follow the simulation's flattened section order exactly.
 * Do not normalize a work-in-progress draft here. Empty slots are visible. */
export function shipHardpoints(design: ShipDesign): Hardpoint[] {
  const kind=design.shipKind;
  const result:Hardpoint[]=[];
  const attach=(slot:ShipComponentSlotType,index:number,section:number,mount:Pose,id?:string,size?:WeaponSlotSize)=>{
    const part=getShipModuleDefinition(id);
    const valid=part && part.slotType===slot && part.weaponSize===size
      && (!part.shipKinds || part.shipKinds.includes(kind));
    result.push({ kind:slot,index,section,name:`${slot}.${section+1}.${index+1}${size?"."+size:""}`,
      mount,moduleId:valid?part.id:null,size });
  };
  let weapon=0,defense=0;
  DECKS[kind].forEach((deck,section)=>{
    const sectionDef=getShipSectionModuleDefinition(design.weaponSectionModuleIds[section]);
    if (sectionDef?.slotType==="weaponSection" && sectionDef.shipKinds.includes(kind)) {
      const sizes=sectionDef.slots.map(slot=>slot.size!);
      for(const [i,p] of weaponPoses(deck,sizes).entries()){
        attach("weapon",weapon,section,p,design.weaponModuleIds[weapon],sizes[i]);
        weapon++;
      }
    }
    const plating=getShipSectionModuleDefinition(design.defenseSectionModuleIds[section]);
    if (plating?.slotType==="defenseSection" && plating.shipKinds.includes(kind)) {
      for(let i=0;i<plating.slots.length;i++){
        attach("defense",defense,section,defensePose(deck,i,plating.slots.length),design.defenseModuleIds[defense]);
        defense++;
      }
    }
  });
  const utility=design.utilityModuleIds ?? [design.utilityModuleId];
  for(let i=0;i<SHIP_HULL_DEFINITIONS[kind].utilitySlots;i++){
    attach("utility",i,0,serviceRails[kind][i],utility[i] ?? undefined);
  }
  return result;
}

export function selected(point:Hardpoint,selection?:SlotSelection):boolean {
  if (!selection) return false;
  return (selection.kind===point.kind && selection.index===point.index) ||
    (selection.kind===point.kind+"Section" && selection.index===point.section);
}
