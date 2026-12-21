// From repository root, using only the tracked synthetic checkpoint:
// node --import tsx docs/balance/benchmarks/fog/check.mjs > ../sensors.json
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readRecovery } from '../../../../server/balance/experiment.ts';
import { refreshIntelligence, useLaboratoryIntelRoots } from '../../../../server/game/intelligence.ts';
import { stateDigest } from '../../../../server/game/headless-game.ts';
import { GAME_DAYS_PER_YEAR } from '../../../../src/game/GameTime.ts';

const fixture = fileURLToPath(new URL('../m9-war-input/checkpoint.v8.gz', import.meta.url));
const { checkpoint: { state }, digest } = readRecovery(fixture);
useLaboratoryIntelRoots(state);
const fleet = state.fleets.find(f => f.ownerId === 0 && !f.stationaryStarbaseId && !f.stationaryPlanetId);
const origin = fleet.currentStarId;
const results = [];
for (let index = 0; index < 56; ++index) {
  // Exercise an evolving clock and economy, stale contacts and a moving scout.
  // Change only a single fixture, never a campaign that will be resumed.
  state.clock.year += 1 / GAME_DAYS_PER_YEAR;
  state.factionEconomies[0].stockpiles.energy += 1;
  if (index % 8 === 2) fleet.currentStarId = (origin + index) % state.stars.length;
  if (index % 8 === 4) fleet.currentStarId = origin;
  const start = performance.now(), cpu = process.cpuUsage();
  refreshIntelligence(state);
  const delta = process.cpuUsage(cpu);
  results.push({ ms: performance.now() - start, cpuMs: (delta.user + delta.system) / 1000 });
}
const measured = results.slice(8);
const median = key => measured.map(r => r[key]).sort((a,b) => a-b)[Math.floor(measured.length / 2)];
console.log(JSON.stringify({ revision: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  runtime: process.version, initial: digest, final: stateDigest(state), ms: median('ms'), cpuMs: median('cpuMs'), results }, null, 2));
