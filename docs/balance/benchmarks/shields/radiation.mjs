// Hold the day-60 port and repair order fixed. Only field assistance and
// environmental damage advance here. Compare to the exposed ship in isolation.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { deserialize } from "node:v8";
const imp = path => import(pathToFileURL(resolve(path + ".ts")).href);
const { createGameCore } = await imp("server/game-runtime");
const { createMemoryAuth } = await imp("server/game/headless-game");
const { processConstructionRepairs, processShipShortageEffects } = await imp("server/game/economy-tick");
const { sourceArchive } = await imp("server/game/active-lab");
const [label] = process.argv.slice(2);
const out = fileURLToPath(new URL(label + "/", import.meta.url));
mkdirSync(out);
const source = sourceArchive(out);
const fixture = deserialize(gunzipSync(readFileSync(new URL("../../runs/m11-fronts/seed-163/checkpoint.v8.gz", import.meta.url))));
const { game, accounts, state: saved, nowMs } = fixture.checkpoint;
const { context: ctx } = createGameCore(game, createMemoryAuth(accounts), { initialState: saved, now: () => nowMs });
const { state } = ctx;
const region = state.nebulae.find(n => n.kind === "radiation" && n.starIds.includes(4));
const builder = state.fleets.find(f => f.ownerId === 0 && f.repairOrder && region.starIds.includes(f.currentStarId));
const ship = state.ships.find(s => s.id === builder.repairOrder.targetShipId);
const target = state.fleets.find(f => f.id === ship.fleetId);
const funds = state.factionEconomies.find(e => e.factionId === ship.ownerId).stockpiles;
state.ships = state.ships.filter(s => [builder.id, target.id].includes(s.fleetId));
state.fleets = [builder, target];
const initial = { position: target.currentStarId, repairingSince: builder.repairOrder.startedAtYear, year: state.clock.year,
  order: structuredClone(builder.repairOrder), maxHull: ship.maxHull, maxArmor: ship.maxArmor, hull: ship.hull, armor: ship.armor };
const log = [];
for (let day = 0; day <= 14400; day += 30) {
  log.push([day, ship.hull, ship.armor, builder.repairOrder?.stage ?? null, funds.alloys, funds.minerals]);
  if (!builder.repairOrder || day === 14400) break;
  state.clock.year += 30 / 360;
  processConstructionRepairs(ctx, 30);
  processShipShortageEffects(ctx, 30);
}
const ended = !builder.repairOrder;
const exposed = [];
builder.repairOrder = null;
state.starbases = [];
ship.hull = ship.maxHull;
ship.armor = ship.maxArmor;
let previous = 0;
for (const day of [0, 1, 5, 150, 450, 900, 1350, 1800, 3600, 5400, 7200]) {
  processShipShortageEffects(ctx, day - previous);
  exposed.push([day, ship.hull, ship.armor]);
  previous = day;
}
writeFileSync(resolve(out, "result.json"), JSON.stringify({source, fixture: fixture.digest, initial, ended, exposed, log},null,2)+"\n");
console.log({ initial, last: log.at(-1), ended, exposed });
