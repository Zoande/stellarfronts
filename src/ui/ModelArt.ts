import {
  STARBASE_BUILDING_KINDS, STARBASE_LEVEL_ORDER, STARBASE_SHIP_KINDS,
  type StarbaseBuildingKind, type StarbaseLevel, type StarbaseShipKind,
} from "../data/Starbase";

type Kind=StarbaseShipKind|StarbaseLevel|StarbaseBuildingKind;
const portraits=new Map<Kind,string>();

// The atlas generator and the Observatory use this exact order. Never put
// a free-form name from a player's design into CSS.
function strip(name:string,kinds:readonly Kind[]):void {
  const size=kinds.length*100;
  kinds.forEach((kind,index)=>{
    const x=index*100/(kinds.length-1);
    portraits.set(kind,`background-image:url(/observatory/${name}.webp);`+
      `background-position:${x}% 50%;background-size:${size}% 100%;background-repeat:no-repeat`);
  });
}
strip("ships",STARBASE_SHIP_KINDS);
strip("stations",STARBASE_LEVEL_ORDER);
strip("facilities",STARBASE_BUILDING_KINDS);

export function modelArt(kind:Kind):string {
  return portraits.get(kind)??"";
}
