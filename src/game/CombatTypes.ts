export type CombatStance =
  | "passive"
  | "evade"
  | "holdPosition"
  | "guardArea"
  | "defendSystem"
  | "aggressive"
  | "hunt";

export type FleetBehavior = "artillery" | "line" | "brawler" | "swarm" | "defender";

export type FleetChasePolicy =
  | "none"
  | "system"
  | "friendlySystems"
  | "neutralSystems"
  | "enemySystems";

export type FleetRetreatPolicy = "none" | "low" | "medium" | "high";

export type FleetTacticalOrderType = "move" | "attack" | "hold" | "guard" | "retreat";

export type CombatTargetKind = "fleet" | "starbase";

export type FleetEngagementRule = "avoid" | "defendSystem" | "engageSystem";
export type FleetDoctrine = "artillery" | "line" | "assault" | "escort";
export type FleetRetreatPreset = "fightOn" | "balanced" | "preserveFleet" | "avoidLosses";

export type CombatAttackClass = "beam" | "kinetic" | "plasma" | "missile" | "torpedo" | "pointDefense";
export type CombatCounterClass = "pointDefense" | "beamDiffraction" | "kineticDeflection" | "plasmaDispersion" | "closeDefenseSuppression";
export type CombatProjectileStatus = "inFlight" | "intercepted" | "impacted" | "expired";
export type CombatTrackQuality = "none" | "rough" | "identified" | "precise";

export type RangeBand = "pointBlank" | "close" | "medium" | "long" | "extreme" | "outOfRange";

export const STARBASE_TACTICAL_RADIUS = 7;

export const RANGE_BAND_SYSTEM_DISTANCE: Record<RangeBand, number> = {
  pointBlank: 6,
  close: 16,
  medium: 30,
  long: 46,
  extreme: 64,
  outOfRange: Number.POSITIVE_INFINITY,
};

export const RANGE_BAND_MIN_SYSTEM_DISTANCE: Record<RangeBand, number> = {
  pointBlank: 0,
  close: RANGE_BAND_SYSTEM_DISTANCE.pointBlank,
  medium: RANGE_BAND_SYSTEM_DISTANCE.close,
  long: RANGE_BAND_SYSTEM_DISTANCE.medium,
  extreme: RANGE_BAND_SYSTEM_DISTANCE.long,
  outOfRange: RANGE_BAND_SYSTEM_DISTANCE.extreme,
};

export const RANGE_BANDS: RangeBand[] = ["pointBlank", "close", "medium", "long", "extreme", "outOfRange"];

export const RANGE_BAND_INDEX: Record<RangeBand, number> = {
  pointBlank: 0,
  close: 1,
  medium: 2,
  long: 3,
  extreme: 4,
  outOfRange: 5,
};

export function clampRangeBandIndex(index: number): number {
  return Math.max(0, Math.min(RANGE_BANDS.length - 1, Math.round(index)));
}

export function rangeBandFromIndex(index: number): RangeBand {
  return RANGE_BANDS[clampRangeBandIndex(index)] ?? "outOfRange";
}

export function compareRangeBands(a: RangeBand, b: RangeBand): number {
  return RANGE_BAND_INDEX[a] - RANGE_BAND_INDEX[b];
}
