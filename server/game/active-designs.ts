import { createDefaultShipDesign, getShipDesignLayout, type ShipDesign } from "../../src/data/ShipDesigns";
import { STARBASE_SHIP_DEFINITIONS, type StarbaseShipKind } from "../../src/data/Starbase";
import { getRequiredTechIdsForShipHull, getRequiredTechIdsForShipModule,
  getRequiredTechIdsForShipSection } from "../../src/data/Technology";
import type { SaveShipDesignCommand } from "../../src/game/GameProtocol";
import type { PlannerObservation } from "./ai-observation";
import type { ActiveEpisode } from "./types";

const hulls = ["battleship", "cruiser", "destroyer", "corvette", "defensePlatform"] as const;
type Hull = typeof hulls[number];
type Model = "Patrol" | "Guard";
const nameOf = (kind: StarbaseShipKind, model: Model) => model + " " + STARBASE_SHIP_DEFINITIONS[kind].label;
const protection: Record<string, string> = {
  defense_shield_generator: "defense_phase_shield",
  defense_armor_plating: "defense_composite_armor",
  defense_reinforced_hull: "defense_reactive_hull",
};

/** A small catalogue a player could prepare in advance. Keep the original
 * budget design, one escort variant and one later armored variant per hull.
 * The controller never reads another country's designs or edits a template. */
export function navalTemplate(kind: Hull, model: Model): SaveShipDesignCommand {
  const design = createDefaultShipDesign(0, kind);
  const { weaponSlots } = getShipDesignLayout(design);
  // Use one of the smallest slots to cover the group against missiles.
  const small = weaponSlots.findIndex((slot) => slot.size === "small");
  const screen = small >= 0 ? small : weaponSlots.findIndex((slot) => slot.size === "medium");
  const weaponModuleIds = weaponSlots.map(({ size }, i) => {
    if (i === screen) return size === "small" ? "weapon_point_defense" : "weapon_point_defense_medium";
    if (model === "Guard") return "weapon_" + (i % 2 ? "phase_laser_" : "gauss_") + size;
    if (i % 2 === 0) return "weapon_railgun_" + size;
    return size === "small" ? "weapon_laser_cannon" : "weapon_laser_cannon_" + size;
  });
  return { type: "saveShipDesign", name: nameOf(kind, model), shipKind: kind,
    weaponSectionModuleIds: design.weaponSectionModuleIds, defenseSectionModuleIds: design.defenseSectionModuleIds,
    weaponModuleIds, defenseModuleIds: model === "Patrol" ? design.defenseModuleIds
      : design.defenseModuleIds.map((id) => protection[id] ?? id), utilityModuleIds: design.utilityModuleIds };
}

export function prepareNavalDesign(view: PlannerObservation, episode: ActiveEpisode): SaveShipDesignCommand | undefined {
  if (episode.source !== "unclaimed") return;
  const research = view.snapshot.technologies.find((row) => row.factionId === view.factionId);
  if (!research) return;
  const tech = new Set(research.completedTechIds);
  if (!tech.has("point_defense_networks") || !tech.has("kinetic_accelerators")) return;
  const catalog = view.fleets.shipDesigns.filter((d) => d.ownerId === view.factionId);
  for (const kind of hulls) {
    if (!getRequiredTechIdsForShipHull(kind).every((id) => tech.has(id))) continue;
    const models = catalog.filter((d) => d.shipKind === kind);
    if (models.some((d) => d.name === nameOf(kind, "Guard"))) continue;
    const advanced = tech.has("gauss_accelerators") && tech.has("phase_lens_arrays") && tech.has("advanced_defense_matrices");
    if (!advanced && models.some((d) => d.name === nameOf(kind, "Patrol"))) continue;
    const next = navalTemplate(kind, advanced ? "Guard" : "Patrol");
    const sections = [...next.weaponSectionModuleIds!, ...next.defenseSectionModuleIds!];
    const modules = [...next.weaponModuleIds, ...next.defenseModuleIds, ...next.utilityModuleIds!];
    if (sections.every((id) => getRequiredTechIdsForShipSection(id).every((t) => tech.has(t)))
      && modules.every((id) => getRequiredTechIdsForShipModule(id).every((t) => tech.has(t)))) return next;
  }
}

/** Only break ties between affordable orders for the same role. All costs,
 * crew and overnight reserves are checked again by the purchasing policy. */
export function modelPriority(design: ShipDesign): number {
  return design.name === nameOf(design.shipKind, "Guard") ? 2 : design.name === nameOf(design.shipKind, "Patrol") ? 1 : 0;
}
