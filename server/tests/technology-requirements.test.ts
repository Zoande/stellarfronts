import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getRequiredTechIdsForArmyType,
  getRequiredTechIdsForBuilding,
  getRequiredTechIdsForBuildingLevel,
  getRequiredTechIdsForPlanetDefenseBuilding,
  getRequiredTechIdsForPlanetDefenseBuildingLevel,
  getRequiredTechIdsForPlanetFeatureRemoval,
  getRequiredTechIdsForShipHull,
  getRequiredTechIdsForShipModule,
  getRequiredTechIdsForShipSection,
  getRequiredTechIdsForStarbaseBuilding,
  TECHNOLOGY_DEFINITIONS,
  type TechnologyEffect,
} from "../../src/data/Technology";

function requirements(effect: TechnologyEffect) {
  switch (effect.type) {
    case "unlock_building": return getRequiredTechIdsForBuilding(effect.building);
    case "unlock_building_level": return getRequiredTechIdsForBuildingLevel(effect.building, effect.level);
    case "unlock_planet_defense_building": return getRequiredTechIdsForPlanetDefenseBuilding(effect.building);
    case "unlock_planet_defense_building_level": return getRequiredTechIdsForPlanetDefenseBuildingLevel(effect.building, effect.level);
    case "unlock_starbase_building": return getRequiredTechIdsForStarbaseBuilding(effect.building);
    case "unlock_planet_feature_removal": return getRequiredTechIdsForPlanetFeatureRemoval(effect.feature);
    case "unlock_ship_hull": return getRequiredTechIdsForShipHull(effect.shipKind);
    case "unlock_ship_module": return getRequiredTechIdsForShipModule(effect.moduleId);
    case "unlock_ship_section": return getRequiredTechIdsForShipSection(effect.sectionModuleId);
    case "unlock_army_type": return getRequiredTechIdsForArmyType(effect.armyTypeId);
    default: return undefined;
  }
}

test("indexed requirements match authored effects in tree order and return independent lists", () => {
  for (const effect of TECHNOLOGY_DEFINITIONS.flatMap((tech) => tech.effects)) {
    const ids = requirements(effect);
    if (!ids) {
      assert.ok(!effect.type.startsWith("unlock_"), effect.type);
      continue;
    }
    const expected = TECHNOLOGY_DEFINITIONS.filter((tech) => tech.effects.some((other) =>
      Object.entries(effect).every(([key, value]) => Reflect.get(other, key) === value),
    )).map((tech) => tech.id);
    assert.deepEqual(ids, expected, JSON.stringify(effect));
    ids.length = 0;
    assert.deepEqual(requirements(effect), expected);
    if (effect.type === "unlock_building") assert.deepEqual(getRequiredTechIdsForBuildingLevel(effect.building, 1), expected);
    if (effect.type === "unlock_planet_defense_building") {
      assert.deepEqual(getRequiredTechIdsForPlanetDefenseBuildingLevel(effect.building, 1), expected);
    }
  }
  assert.deepEqual(getRequiredTechIdsForShipModule("unknown"), []);
  assert.deepEqual(getRequiredTechIdsForShipSection("unknown"), []);
});
