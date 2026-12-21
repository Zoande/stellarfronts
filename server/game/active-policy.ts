import { TECHNOLOGY_BY_ID, type TechId } from "../../src/data/Technology";
import type { GameAction } from "./actions";
import type { PlannerObservation } from "./ai-observation";
import type { ActiveEpisode } from "./types";

export const STRATEGIES = ["balanced", "frontier", "industry", "science", "security", "diplomacy"] as const;
export type Strategy = typeof STRATEGIES[number];
export type StrategyChoice = "mixed" | Strategy;

/** Public seat IDs produce a repeatable mix. Laboratory runs can rotate the mix
 * independently of visit times and geography or play one strategy in all seats. */
export function seatStrategy(id: number, choice: StrategyChoice = "mixed", rotation = 0): Strategy {
  return choice === "mixed" ? STRATEGIES[(id + rotation) % STRATEGIES.length] : choice;
}

export function strategyOf(episode: ActiveEpisode): Strategy {
  return episode.strategy ?? "balanced";
}

// Each strategy has a preferred investment at the beginning and after the
// basics. The paths below may share prerequisites, with no free unlocks.
const researchGoals: Record<Strategy, readonly [TechId, TechId, TechId]> = {
  balanced: ["civilian_fabrication_models", "industrial_building_upgrades", "planetary_arcologies"],
  frontier: ["logistics_accounting", "integrated_fleet_logistics", "automated_resource_complexes"],
  industry: ["industrial_tooling", "industrial_building_upgrades", "automated_planetary_industry"],
  science: ["applied_research_methods", "applied_lab_expansion", "research_megacampuses"],
  security: ["point_defense_networks", "destroyer_hulls", "mechanized_ground_warfare"],
  diplomacy: ["urban_service_upgrades", "vertical_city_planning", "planetary_arcologies"],
};

export function researchPriority(view: PlannerObservation, episode: ActiveEpisode): GameAction | undefined {
  const research = view.snapshot.technologies.find((row) => row.factionId === view.factionId);
  if (!research) return;
  const completed = new Set(research.completedTechIds);
  const current = research.technologies.find((s) => s.id === research.activeTechId && !s.completed);
  if (current && (episode.source === "afk" || current.id === episode.chosenTechId
    || current.progress.activeProgress >= TECHNOLOGY_BY_ID[current.id].cost * 0.35)) return;

  const available = new Set(research.technologies.filter((s) => s.available && !s.completed).map((s) => s.id));
  const nextStep = (goal: TechId): TechId | undefined => {
    if (completed.has(goal)) return;
    if (available.has(goal)) return goal;
    for (const id of TECHNOLOGY_BY_ID[goal].prerequisites) {
      const step = nextStep(id);
      if (step) return step;
    }
  };
  const goals: TechId[] = [];
  const economy = view.snapshot.factionEconomies.find((row) => row.factionId === view.factionId);
  if (economy) {
    for (const [resource, id] of [
      ["food", "field_biochemistry"], ["energy", "grid_harmonics"],
      ["goods", "civilian_fabrication_models"], ["minerals", "industrial_tooling"],
      ["alloys", "industrial_building_upgrades"],
    ] as const) {
      const drain = -economy.monthlyDelta[resource];
      if (drain > 0 && economy.stockpiles[resource] < drain * 36) goals.push(id);
    }
  }
  const [opening, investment, specialization] = researchGoals[strategyOf(episode)];
  const atWar = view.diplomacy.countries.some((country) => country.atWar);
  if (atWar) goals.push("destroyer_hulls", "ground_warfare_doctrine", "cruiser_hulls");
  goals.push(opening, "applied_research_methods", "field_biochemistry", "industrial_tooling",
    "grid_harmonics", "civilian_fabrication_models", investment, "destroyer_hulls",
    "urban_service_upgrades", "applied_lab_expansion", "industrial_building_upgrades",
    "ground_warfare_doctrine", "point_defense_networks", "cruiser_hulls", specialization,
    "automated_resource_complexes", "fleet_command_systems", "research_megacampuses",
    "mechanized_ground_warfare", "battleship_hulls", "advanced_defense_matrices",
    "planetary_megastructure_methods");
  for (const goal of goals) {
    const next = nextStep(goal);
    if (next) return current?.id === next ? undefined : { type: "setActiveTechnology", techId: next };
  }
  // With the major goals complete let normal automatic progression finish.
  if (!current) {
    const remaining = [...available].sort((a, b) => TECHNOLOGY_BY_ID[a].cost - TECHNOLOGY_BY_ID[b].cost || a.localeCompare(b))[0];
    if (remaining) return { type: "setActiveTechnology", techId: remaining };
  }
}
