// node --import tsx docs/balance/benchmarks/pursuit/check.mjs
import { execFileSync } from "node:child_process";
import { createHeadlessGame, createMemoryAuth } from "../../../../server/game/headless-game.ts";
import { createGameCore } from "../../../../server/game-runtime.ts";
import { createFleet, createShipFromDesign } from "../../../../server/game/fleet-factory.ts";
import { resolveShipDesign } from "../../../../server/game/ship-designs.ts";
import { processContinuousFleetCombat } from "../../../../server/game/fleet-combat.ts";
import { GAME_DAYS_PER_YEAR } from "../../../../src/game/GameTime.ts";

const checkpoint = createHeadlessGame({ worldSeed: 11, simulationSeed: 43, initialWorld: {
  starCount: 12, factionCount: 2,
} }).exportCheckpoint();
const { context: ctx } = createGameCore(checkpoint.game, createMemoryAuth(), { initialState: checkpoint.state });
const s = ctx.state;
s.fleets = [];
s.ships = [];
s.starbases = [];
for (const owner of [0, 1]) {
  const design = resolveShipDesign(s.shipDesigns, owner, "cruiser");
  const id = "lead-" + owner;
  const ship = createShipFromDesign(ctx, owner, id, design);
  s.ships.push(ship);
  const fleet = createFleet(ctx, owner, 1, [ship.id], id);
  fleet.systemPosition = { x: 10.7, y: 4.8, z: -10.5 };
  fleet.orbitTarget = null;
  fleet.phase = "idle";
  fleet.combatSettings.retreatPreset = "fightOn";
  s.fleets.push(fleet);
}
s.diplomacy.wars.push({ id: "disputed-orbit", attackerFactionId: 0, defenderFactionId: 1,
  startedAtYear: s.clock.year, endedAtYear: null, preWarOwnership: [] });
ctx.refreshDiscovery();
const trajectory = [];
for (let day = 0; day <= 50; day++) {
  if (day > 0) {
    s.clock.year += 1 / GAME_DAYS_PER_YEAR;
    processContinuousFleetCombat(ctx, 24, 1);
  }
  trajectory.push({ day, fleets: s.fleets.map(f => ({ id: f.id, position: f.systemPosition, status: f.combatStatus,
    minimum: f.minWeaponRange })), ships: s.ships.map(m => ({ owner: m.ownerId, shield: m.shield, armor: m.armor, hull: m.hull })),
    contacts: s.recentCombatContacts.length });
  if (s.ships.length < 2) break;
}
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
console.log(JSON.stringify({ source, trajectory }, null, 2));
