import type { GroundBattleObserver, GroundOutcome } from "../game/ground-combat";

export interface Invasion {
  planet: string;
  attacker: number;
  defender: number;
  start: number;
  attackingUnits: number;
  defendingUnits: number;
  reinforcements: number;
  end?: number;
  outcome?: GroundOutcome;
}
export type InvasionHistory = Record<string, Invasion>;

/** Record once per battle, even if a second army lands before it ends.
 * Times are simulation step boundaries. No game objects enter the archive. */
export function invasionObserver(history: InvasionHistory, now: () => number,
  append: (record: { id: string; event: "landing" | GroundOutcome } & Invasion) => void): GroundBattleObserver {
  return (battle, event) => {
    let row = history[battle.id];
    if (event === "landing") {
      if (!row) {
        row = history[battle.id] = {
          planet: battle.planetId, attacker: battle.attackerFactionId, defender: battle.defenderFactionId,
          start: now(), attackingUnits: battle.attackerArmyIds.length, defendingUnits: battle.defenderArmyIds.length,
          reinforcements: 0,
        };
      } else row.reinforcements++;
    } else {
      if (!row || row.outcome) throw new Error("Unmatched ground battle result " + battle.id);
      row.end = now();
      row.outcome = event;
    }
    append({ id: battle.id, event, ...row });
  };
}

export function invasionTotals(galaxies: InvasionHistory[]) {
  const all = galaxies.flatMap(history => Object.values(history));
  const outcomes = (outcome: GroundOutcome) => all.filter(i => i.outcome === outcome).length;
  let recaptured = 0, distinct = 0;
  for (const galaxy of galaxies) {
    const formerOwners = new Map<string, Set<number>>();
    for (const row of Object.values(galaxy).filter(r => r.outcome === "captured").sort((a,b) => a.end! - b.end!)) {
      const owners = formerOwners.get(row.planet) ?? new Set<number>();
      if (owners.has(row.attacker)) recaptured++;
      owners.add(row.defender);
      formerOwners.set(row.planet, owners);
    }
    distinct += formerOwners.size;
  }
  return { started: all.length, reinforcements: all.reduce((n, r) => n + r.reinforcements, 0),
    captured: outcomes("captured"), recaptured, distinct, defended: outcomes("defended"),
    withdrawn: outcomes("withdrawn"), peace: outcomes("peace"), cancelled: outcomes("cancelled"),
    active: all.filter(r => !r.outcome).length };
}
