import { NEBULA_KINDS, type NebulaKind } from "../../src/data/Nebula";
import {
  createDefaultShipDesign, getShipDesignLayout, getShipModulesForComponentSlot, getShipSectionModulesForKind,
  type ShipComponentSlotDefinition, type ShipDesign,
} from "../../src/data/ShipDesigns";
import {
  STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS,
  type StarbaseLevel, type StarbaseShipKind,
} from "../../src/data/Starbase";
import { planetTiles, starTiles } from "../../src/data/CelestialAtlas";
import { PlanetType, StarType } from "../../src/data/StarMap";
import type { RGB } from "../../src/engine/math";

export const sections = {
  ships: "Ships", stations: "Stations", planets: "Planets", stars: "Stars", nebulae: "Nebulae",
};
export type Section = keyof typeof sections;

interface EntryInfo {
  name: string;
  options: string[];
}

export type Entry = EntryInfo & (
  | {section:"ships"; kind:StarbaseShipKind}
  | {section:"stations"; kind:StarbaseLevel}
  | {section:"planets"; kind:PlanetType}
  | {section:"stars"; kind:StarType}
  | {section:"nebulae"; kind:NebulaKind}
);

export const catalogue: Record<Section,Entry[]> = {
  ships: STARBASE_SHIP_KINDS.map(kind => ({
    section:"ships",kind,name:kind,options:["Standard","Refit","Empty slots","Shield"],
  })),
  stations: STARBASE_LEVEL_ORDER.map(kind => ({
    section:"stations",kind,name:kind,options:["Operational","Building","Frame","Shield"],
  })),
  planets: planetTiles.map(kind => ({
    section:"planets",kind,name:kind,options:kind===PlanetType.Gaseous||kind===PlanetType.Methane
      ? ["Daylight","Dusk","Night","Eclipse","Rings"] : ["Daylight","Dusk","Night","Eclipse"],
  })),
  stars: starTiles.map(kind => ({section:"stars",kind,name:kind,options:["Corona","Close view"]})),
  nebulae: NEBULA_KINDS.map(kind => ({section:"nebulae",kind,name:kind,options:["Outside","Within"]})),
};

export const paints: {name:string; css:string; rgb:RGB}[] = [
  {name:"Lagoon",css:"#41c9d1",rgb:[.013,.443,.525]},
  {name:"Solar gold",css:"#ffac4d",rgb:[.97,.344,.026]},
  {name:"Crimson",css:"#e96266",rgb:[.79,.036,.065]},
  {name:"Iris",css:"#ad8afa",rgb:[.369,.128,.85]},
  {name:"Cobalt",css:"#538dfb",rgb:[.047,.212,.912]},
];

export function catalogueDesign(kind: StarbaseShipKind, option: number): ShipDesign {
  const d=createDefaultShipDesign(0,kind);
  if(!option||option===3)return d;
  if(option===1){
    const choices=getShipSectionModulesForKind(kind,"weaponSection");
    d.weaponSectionModuleIds.forEach((value,i)=>{
      const section=choices.find(s=>s.id!==value && !!s.pairedDefenseSectionModuleId);
      if(!section)return;
      d.weaponSectionModuleIds[i]=section.id;
      d.defenseSectionModuleIds[i]=section.pairedDefenseSectionModuleId!;
    });
  }
  const layout=getShipDesignLayout(d);
  const fit=(slots:ShipComponentSlotDefinition[],current:string[])=>slots.map((slot,i)=>{
    if(option===2)return "";
    const choices=getShipModulesForComponentSlot(kind,slot);
    const alternatives=choices.filter(m=>m.id!==current[i]);
    return alternatives.length?alternatives[(i+2)%alternatives.length].id:choices[0]?.id??"";
  });
  d.weaponModuleIds=fit(layout.weaponSlots,d.weaponModuleIds);
  d.defenseModuleIds=fit(layout.defenseSlots,d.defenseModuleIds);
  d.utilityModuleIds=fit(layout.utilitySlots,d.utilityModuleIds);
  d.utilityModuleId=d.utilityModuleIds[0]||null;
  return d;
}
