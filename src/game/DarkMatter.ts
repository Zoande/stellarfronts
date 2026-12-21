import { GAME_DAYS_PER_YEAR } from "./GameTime";

export const DARK_MATTER_FLEET_SPEED_MULTIPLIER = 3;
// A pre-change server advertises no rate. A legacy plan that is still in
// flight was already compressed by the old rate and must be undone at 10×.
export const LEGACY_FLEET_BOOST_MULTIPLIER = 10;
export const DARK_MATTER_FLEET_COST_PER_MOVING_DAY = 1;
export const DARK_MATTER_CONSTRUCTION_COST_PER_REMAINING_DAY = 0.05;

export function fleetBoostPrompt(enabled: boolean, multiplier: number | undefined, remainingYears: number): string {
  if (!enabled) return "Disable the Dark Matter fleet boost?\n\nThe fleet will return to normal speed. Prepaid Dark Matter is not refunded.";
  const rate = multiplier ?? LEGACY_FLEET_BOOST_MULTIPLIER;
  const days = Math.max(0, remainingYears * GAME_DAYS_PER_YEAR / rate);
  const cost = Math.max(1, Math.ceil(days - 1e-7)) * DARK_MATTER_FLEET_COST_PER_MOVING_DAY;
  return `Activate ${rate}× travel speed?\n\nThe current route will cost about ${cost} Dark Matter at full boost.\n\nPay ${DARK_MATTER_FLEET_COST_PER_MOVING_DAY} now and ${DARK_MATTER_FLEET_COST_PER_MOVING_DAY} per additional moving day. The boost stops on arrival or when your balance runs out.`;
}

export function getConstructionDarkMatterCost(remainingDays: number): number {
  const days = Math.max(0, Number.isFinite(remainingDays) ? remainingDays : 0);
  return Math.max(1, Math.ceil(days * DARK_MATTER_CONSTRUCTION_COST_PER_REMAINING_DAY));
}

export interface FleetDarkMatterBillingPlan {
  chargesDue: number;
  chargedDays: number;
  darkMatterCost: number;
  nextPaidUntilYear: number;
  exhaustedAtYear: number | null;
}

export function getFleetDarkMatterBillingPlan(
  paidUntilYear: number,
  targetYear: number,
  arrivalYear: number,
  availableDarkMatter: number,
): FleetDarkMatterBillingPlan {
  const oneDayYears = 1 / GAME_DAYS_PER_YEAR;
  const lastBillableYear = Math.min(targetYear, arrivalYear - oneDayYears * 1e-6);
  const chargesDue = lastBillableYear + Number.EPSILON < paidUntilYear
    ? 0
    : Math.max(0, Math.floor((lastBillableYear - paidUntilYear) / oneDayYears + 1 + 1e-7));
  const affordableDays = Math.max(
    0,
    Math.floor(availableDarkMatter / DARK_MATTER_FLEET_COST_PER_MOVING_DAY),
  );
  const chargedDays = Math.min(chargesDue, affordableDays);
  const nextPaidUntilYear = paidUntilYear + chargedDays * oneDayYears;
  return {
    chargesDue,
    chargedDays,
    darkMatterCost: chargedDays * DARK_MATTER_FLEET_COST_PER_MOVING_DAY,
    nextPaidUntilYear,
    exhaustedAtYear: chargedDays < chargesDue ? nextPaidUntilYear : null,
  };
}
