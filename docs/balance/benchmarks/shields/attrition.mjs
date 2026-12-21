// Isolate shield spending for one real hour in the saved day-53 positions.
// No income, construction, motion, combat, shortages or other repairs.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createGameCore } = await imp("server/game-runtime");
const { createMemoryAuth } = await imp("server/game/headless-game");
const { processShipRepairs, processStarbaseRepairs, processConstructionRepairs, processShipShortageEffects } = await imp("server/game/economy-tick");
const { NEBULA_DEFINITIONS, buildNebulaByStarId } = await imp("src/data/Nebula");
const { sourceArchive } = await imp("server/game/active-lab");
const [label] = process.argv.slice(2);
const out = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(out);
const source = sourceArchive(out);
const fixture = deserialize(gunzipSync(readFileSync(new URL("../runtime/late-313/checkpoint.v8.gz", import.meta.url))));
const { game, accounts, state: saved, nowMs } = fixture.checkpoint;
const { context: ctx } = createGameCore(game, createMemoryAuth(accounts), { initialState: saved, now: () => nowMs });
const state = ctx.state;
const nebulae = buildNebulaByStarId(state.nebulae);
const suppressed = id => nebulae.has(id) && NEBULA_DEFINITIONS[nebulae.get(id).kind].forcesShieldsToZero;
const fleets = new Map(state.fleets.map(f => [f.id, f]));
const fleetSuppressed = s => suppressed(fleets.get(s.fleetId)?.currentStarId);
const reserve = 1e6;
for (const econ of state.factionEconomies) econ.stockpiles.energy = reserve;
state.situations.length = 0;
state.combatProjectiles.length = 0;
for (const target of [...state.ships, ...state.starbases]) {
  target.hull = target.maxHull;
  target.armor = target.maxArmor;
  target.shield = target.maxShield;
  delete target.lastShieldDamageAtYear;
}
processShipShortageEffects(ctx, 0);
const rows = state.factionEconomies.map(({ factionId: id }) => ({
  id,
  stations: state.starbases.filter(b => b.ownerId === id && b.status === "online" && suppressed(b.starId) && b.maxShield > 0).length,
  ships: state.ships.filter(s => s.ownerId === id && fleetSuppressed(s) && s.maxShield > 0).length,
  upfrontEnergy: reserve,
}));
const log = [];
for (let day = 1; day <= 150; day++) {
  state.clock.year += 1 / 360;
  processStarbaseRepairs(ctx, 1);
  processShipRepairs(ctx, 1);
  processConstructionRepairs(ctx, 1);
  processShipShortageEffects(ctx, 0);
  log.push(state.factionEconomies.map(e => e.stockpiles.energy));
}
for (const [i, row] of rows.entries()) {
  row.energySpent = reserve - log.at(-1)[i];
  row.usableShieldsInStorms = state.ships.filter(s => s.ownerId === row.id && fleetSuppressed(s))
    .concat(state.starbases.filter(b => b.ownerId === row.id && suppressed(b.starId))).reduce((sum, s) => sum + s.shield, 0);
}
writeFileSync(resolve(out, "result.json"), JSON.stringify({source, fixture: fixture.digest, rows, log}, null, 2)+"\n");
console.table(rows);
