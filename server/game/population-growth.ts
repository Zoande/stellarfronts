import { applyPopulationGrowth, applyPopulationGrowthFraction } from "../../src/data/Economy";
import { applyPlanetStatesToStars } from "../../src/data/StarMap";
import {
  getPlanetDistrictLimitsFromState,
  getPlanetSpeciesContext,
  getPlanetTechnologyModifiers,
} from "./state-queries";
import type { RuntimeContext } from "./types";

export function processWeeklyPopulationGrowth(ctx: RuntimeContext, weeks = 1, approximate = false): boolean {
  let changed = false;
  ctx.state.planetStates = ctx.state.planetStates.map((planet) => {
    if (!planet.isHabited) return planet;
    // Sweep runs integrate at the beginning rate for at most one month.
    // The usual path still recomputes jobs and demographics every week.
    const grow = approximate && weeks > 1 ? applyPopulationGrowthFraction : applyPopulationGrowth;
    const next = grow(
      planet,
      getPlanetDistrictLimitsFromState(ctx.state, planet),
      weeks,
      getPlanetTechnologyModifiers(ctx.state, planet),
      getPlanetSpeciesContext(ctx.state, planet),
    );
    if (next.population === planet.population) return next;
    changed = true;
    ctx.queuePlanetDetailRefresh(planet.id);
    return next;
  });
  if (changed) {
    applyPlanetStatesToStars(ctx.state.stars, ctx.state.planetStates);
    ctx.hasDirtyState = true;
  }
  return changed;
}
