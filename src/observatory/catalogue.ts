import { NEBULA_DEFINITIONS, NEBULA_KINDS, type NebulaKind } from "../data/Nebula";
import {
  createDefaultShipDesign, getShipDesignLayout, getShipModulesForComponentSlot, getShipSectionModulesForKind,
  SHIP_HULL_DEFINITIONS, type ShipComponentSlotDefinition, type ShipDesign,
} from "../data/ShipDesigns";
import {
  STARBASE_LEVEL_DEFINITIONS, STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS,
  type StarbaseLevel, type StarbaseShipKind,
} from "../data/Starbase";
import { planetTiles, starTiles } from "../data/CelestialAtlas";
import { PlanetType, StarType } from "../data/StarMap";
import type { RGB } from "../engine/math";

export const sections = {
  ships: "Ships", stations: "Stations", planets: "Planets", stars: "Stars", nebulae: "Nebulae",
};
export type Section = keyof typeof sections;

interface EntryInfo {
  name: string;
  caption: string;
  label: string;
  description: string;
  options: string[];
}

export type Entry = EntryInfo & (
  | {section:"ships"; kind:StarbaseShipKind}
  | {section:"stations"; kind:StarbaseLevel}
  | {section:"planets"; kind:PlanetType}
  | {section:"stars"; kind:StarType}
  | {section:"nebulae"; kind:NebulaKind}
);

const ships:Record<StarbaseShipKind,string> = {
  corvette: "Swept wings shelter a pair of blue drives. Small enough to turn inside the wake of a larger ship.",
  destroyer: "A long escort with a raised command deck and two banks of service rails along the central spine.",
  cruiser: "Twin decks flank the bridge of this heavy cruiser. Each accepts its own section and fittings.",
  battleship: "Three armoured decks rise in steps from the prow to the massive drive bank at the stern.",
  defensePlatform: "A fourfold orbital platform with a clear field of view around the central command deck.",
  scienceShip: "Long instrument booms keep sensitive receivers clear of the drive. The dish sweeps the sky above them.",
  constructionShip: "Two articulated arms reach beyond the bow to assemble orbital structures in open space.",
  colonizationShip: "A pair of rotating habitats carries a travelling city through the long dark between stars.",
  armyShip: "A deep transport hull carries its passengers behind a reinforced bow and a hinged landing ramp.",
};

const stations: Record<StarbaseLevel,string> = {
  outpost: "A solitary control spire and two docks mark the first permanent foothold in a system.",
  starbase: "A crescent of new decks connects four berths, leaving an open approach for arriving ships.",
  starhold: "The promenade closes into a continuous ring. Six radial docks link it to the original spire.",
  starFortress: "An orbital city on two levels. Three deep ports pierce its outer rim, with nine berths above.",
};

const worlds: Record<PlanetType,[string,string]> = {
  [PlanetType.Grassland]: ["Aurelia", "Shallow seas trace the edges of broad continents. The night side reveals chains of coastal cities."],
  [PlanetType.Gaseous]: ["Halcyon", "Storms turn in the seams between belts of cloud. A pale ring casts a narrow shadow over the weather below."],
  [PlanetType.Methane]: ["Nereid", "Cold blue bands wrap around a turbulent atmosphere. Fine ice particles scatter sunlight above the equator."],
  [PlanetType.Martian]: ["Ferra", "Rust-coloured highlands give way to dark basins and a thin veil of dust."],
  [PlanetType.Snowy]: ["Iskra", "A white world under a low sun. Blue shadows reveal the fractures in its ice."],
  [PlanetType.Jungle]: ["Viridia", "Rain clouds gather over a green canopy that runs almost to the sea."],
  [PlanetType.Dusty]: ["Morrow", "Fine dust hangs over the lowlands, softening the divide between sunlight and shadow."],
  [PlanetType.Sandy]: ["Sirocco", "Winds sweep fine grains across bright plains and leave dark stone exposed along the ridges."],
  [PlanetType.Arid]: ["Caldera", "The last traces of surface water gather in the lowest reaches of a sunburnt landscape."],
  [PlanetType.Marshy]: ["Delta", "Low islands break the surface of an inland sea beneath a thick layer of cloud."],
  [PlanetType.Tundra]: ["Boreal", "Pale frost pushes south over the highlands. A narrow band of open ground survives near the equator."],
  [PlanetType.Barren]: ["Vesper", "Without a thick atmosphere to slow down incoming debris, the crust preserves a long record of impacts."],
};

const stars:Record<StarType,[string,string]> = {
  [StarType.K]: ["Ember", "An orange dwarf. Rising plasma forms a constantly shifting pattern of bright cells and dark seams."],
  [StarType.G]: ["Solenne", "A yellow star with a mottled surface. Magnetic activity traces bright loops beyond the limb."],
  [StarType.B]: ["Rigelion", "An intense blue-white star. Its brilliant photosphere fades into a halo of hot gas."],
  [StarType.A]: ["Saros", "A white star with a cool blue rim and a fine boiling pattern near its centre."],
  [StarType.F]: ["Lucent", "A pale yellow-white star. Darker regions drift across the surface as the star rotates."],
  [StarType.M]: ["Cinder", "A cool red dwarf. Bright eruptions briefly light the gas above its surface."],
  [StarType.MRedGiant]: ["Anthea", "An evolved star with an enormous outer envelope and deep red convection cells."],
  [StarType.TBrownDwarf]: ["Umber", "A substellar object glowing with residual heat. Its cool atmosphere settles into dark bands."],
  [StarType.NeutronStar]: ["Vela", "The dense remnant of a collapsed star. A brilliant point of light marks the compact stellar core."],
  [StarType.Pulsar]: ["Beacon", "A rotating neutron star. Beams from its magnetic poles sweep through the surrounding haze."],
  [StarType.BlackHole]: ["Umbra", "A hot accretion disc bends over its own shadow. Light from the far side reaches you along curved paths."],
};

const clouds:Record<NebulaKind,[string,string]> = {
  standard: ["The Veil","Blue dust reflects the light of nearby stars. Systems enveloped by the cloud are hidden from outside sensors."],
  electric: ["Arc Light","Charge builds along bright cyan filaments. Ships and stations inside the cloud cannot sustain shields."],
  dustCloud: ["Ochre Sea","Dark folds of mineral dust gather around young systems. An orbital harvester can extract their minerals."],
  toxic: ["Verdigris","Exotic chemistry colours the cloud green. It offers rich opportunities for research at a cost to local farming."],
  radiation: ["Red Tide","A wash of energetic radiation reaches through the cloud and into its neighbouring systems."],
  stellarNursery: ["The Cradle","New stars light up dense knots of gas from within. Cooler dust in front of them carves dark channels through the glow."],
  ionStorm: ["Aftershock","A moving front of charged particles breaks into bright filaments along its leading edge."],
};

export const catalogue: Record<Section,Entry[]> = {
  ships: STARBASE_SHIP_KINDS.map(kind => {
    const hull=SHIP_HULL_DEFINITIONS[kind];
    return {section:"ships",kind,name:hull.baseClassName,caption:hull.label,label:hull.label,
      description:ships[kind],options:["Standard","Refit","Empty slots","Shield"]};
  }),
  stations: STARBASE_LEVEL_ORDER.map((kind,i) => {
    const def=STARBASE_LEVEL_DEFINITIONS[kind];
    return {section:"stations",kind,name:def.label,caption:"Level "+(i+1)+" · "+def.buildingSlots+" berths",label:def.label,
      description:stations[kind],options:["Operational","Building","Frame","Shield"]};
  }),
  planets: planetTiles.map(kind => ({
    section:"planets",kind,name:worlds[kind][0],caption:kind+" world",label:kind,description:worlds[kind][1],
    options:kind===PlanetType.Gaseous||kind===PlanetType.Methane
      ? ["Daylight","Dusk","Night","Eclipse","Rings"] : ["Daylight","Dusk","Night","Eclipse"],
  })),
  stars: starTiles.map(kind => {
    const label=kind.length===1?"Class "+kind:kind;
    return {section:"stars",kind,name:stars[kind][0],caption:label,label,description:stars[kind][1],
      options:["Corona","Close view"]};
  }),
  nebulae: NEBULA_KINDS.map(kind => ({
    section:"nebulae",kind,name:clouds[kind][0],caption:NEBULA_DEFINITIONS[kind].label,label:NEBULA_DEFINITIONS[kind].label,
    description:clouds[kind][1],options:["Outside","Within"],
  })),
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
