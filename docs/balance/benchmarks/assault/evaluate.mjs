// From repository root: node --import tsx docs/balance/benchmarks/assault/evaluate.mjs m9-cover1
// Evaluate decisions against independently generated trials, without looking
// at individual outcomes while choosing whether to attack.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { combatStrength, assaultRequirement } from "../../../../server/game/active-strategy.ts";
import { MAX_ASSAULT_FLEETS } from "../../../../server/game/active-fleets.ts";
import { STARBASE_LEVEL_DEFINITIONS } from "../../../../src/data/Starbase.ts";
import { BASE_FLEET_COMMAND, getShipCommandCost } from "../../../../src/game/tacticalFormation.ts";

const trial = process.argv[2], rows = [];
for (const suite of ["opening", "line", "late"]) {
  const dir = new URL("../../battles/" + trial + "-" + suite + "/", import.meta.url);
  const settings = JSON.parse(readFileSync(new URL("settings.json", dir)));
  const trials = JSON.parse(gunzipSync(readFileSync(new URL("trials.json.gz", dir))));
  if (!settings.wings || !settings.samples || trials.length !== ({opening:76,line:72,late:78})[suite]) {
    throw new Error("Provide completed command-limited battle suites.");
  }
  for (const r of trials) {
    const fleets = Math.ceil(r.ships / Math.floor(BASE_FLEET_COMMAND / getShipCommandCost(r.attack)));
    if (fleets > MAX_ASSAULT_FLEETS) continue;
    const base = STARBASE_LEVEL_DEFINITIONS[r.station].combat;
    const station = base.maxArmor + base.maxHull + base.maxShield;
    const attack = settings.hulls[r.attack].durability * r.ships;
    const guard = settings.hulls[r.guard].durability * r.guards;
    const available = combatStrength(r.attack, attack);
    const required = assaultRequirement(station + combatStrength(r.guard, guard), false);
    rows.push({ station:r.station, guard:r.guard, guards:r.guards, attack:r.attack, ships:r.ships, fleets,
      old: attack >= 1.5 * (station + guard) + 354, candidate:available >= required, available, required,
      n:r.rows.length, wins:r.wins, draws:r.draws, lost:r.rows.reduce((n,x) => n + r.ships - x.attackers, 0) });
  }
}
function totals(choices) {
  const sum = fn => choices.reduce((n,r) => n + fn(r), 0);
  return { battles:sum(r => r.n), wins:sum(r => r.wins), draws:sum(r => r.draws),
    ships:sum(r => r.ships * r.n), lost:sum(r => r.lost) };
}
// A single campaign generally sends only the smallest group judged sufficient.
// Rerun the tally on that subset to avoid padding success with easy victories.
function evaluate(name) {
  const seen = new Set(), selected = rows.filter(r => r[name]);
  const minimum = selected.filter(r => {
    const key = [r.station,r.guard,r.guards,r.attack].join("/");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { all:totals(selected), first:totals(minimum), declinedUnanimousWins:totals(rows.filter(r => !r[name] && r.wins === r.n)).battles };
}
console.log(JSON.stringify({trial, eligible:totals(rows), old:evaluate("old"), candidate:evaluate("candidate"), rows}, null, 2));
