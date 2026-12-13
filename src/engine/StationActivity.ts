import type { ShipDesign } from "../data/ShipDesigns";
import { STARBASE_LEVEL_DEFINITIONS } from "../data/Starbase";
import type { ServerStarbase, ServerStarbaseSummary } from "../game/GameProtocol";
import type { StationStyle, Yard } from "./SystemAssetRegistry";
import { clamp } from "./math";

function completed(work: {remainingDays:number; totalDays:number}):number {
  return clamp(1-work.remainingDays/Math.max(1,work.totalDays));
}

/** The live scene and inspection view consume the same authorized detail.
 * Each operating yard receives one of the concurrent orders in queue order.
 * During an upgrade a summary can arrive before the corresponding slots. */
export function stationActivity(
  summary:ServerStarbaseSummary|undefined,
  detail:ServerStarbase|undefined,
  design:(id:string)=>ShipDesign|undefined,
):StationStyle {
  const base=summary??detail;
  if(!base)return {};
  const style:StationStyle={
    progress:base.status==="building"?clamp(base.buildProgress):1,
    damage:base.maxHull>0?clamp(1-base.hull/base.maxHull):0,
  };
  if(!detail || base.id!==detail.id)return style;
  const slots=STARBASE_LEVEL_DEFINITIONS[base.level].buildingSlots;
  style.buildings=detail.buildingSlots;
  const project=detail.constructionQueue?.[0];
  if(project && (project.slotIndex===undefined || project.slotIndex<slots)){
    style.construction={slot:project.slotIndex,building:project.buildingKind,fraction:completed(project)};
  }
  if(!detail.shipQueue?.length || !detail.buildingSlots)return style;
  const yards:Yard[]=[];
  for(let i=0;i<slots;i++){
    if(detail.buildingSlots[i]!=="shipyard")continue;
    const order=detail.shipQueue[yards.length];
    if(!order)break;
    const id=order.targetDesignId??order.designId;
    yards.push({slot:i,kind:order.shipKind,fraction:completed(order),design:id?design(id):undefined});
  }
  style.shipyards=yards;
  return style;
}
