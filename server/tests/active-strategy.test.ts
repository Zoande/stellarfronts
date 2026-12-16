import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance, recordActiveRejection } from "../game/active";
import { reviewFrontiers } from "../game/active-scouting";
import { decidePassive } from "../game/passive";
import { getAiCandidates } from "../game/ai-candidates";
import { hasPeaceExpansionGoal, hasVisibleMilitaryThreat } from "../game/active-strategy";

const game = createHeadlessGame({ worldSeed: 22, simulationSeed: 73, initialWorld: { starCount: 12, factionCount: 2 } });
function fixture() {
  const observation = structuredClone(game.observe(0));
  const economy = observation.snapshot.factionEconomies.find((entry) => entry.factionId === 0)!;
  for (const resource of ["food", "energy", "minerals", "goods", "alloys"] as const) { economy.stockpiles[resource] = 10000; economy.monthlyDelta[resource] = 100; }
  for (const entry of observation.planets.planets) {
    if (entry.colonizationEligibility) entry.colonizationEligibility.eligible = false;
    if (entry.planetState.ownerId === 0) {
      entry.planetState.economy.housing = entry.planetState.population * 2;
      entry.planetState.economy.unemployedPopulation = 0;
      entry.planetState.economy.production.energy = entry.planetState.economy.production.alloys = 10000;
    }
  }
  const base = observation.fleets.starbases.find((entry) => entry.ownerId === 0)!;
  base.buildingSlots[0] = "shipyard";
  const own = observation.fleets.ships.find((ship) => ship.ownerId === 0 && ship.shipKind === "corvette")!;
  observation.fleets.ships.push({ ...structuredClone(own), id: "science-present", shipKind: "scienceShip" });
  return { observation, economy, episode: createActiveEpisode(observation, null, 0, 0) };
}
const military = (action: {type:string;shipKind?:string}) => (action.type === "buildStarbaseShip" || action.type === "buildPlanetShip") && action.shipKind === "corvette";

test("peace expansion is ordered before discretionary military ships when funded", () => {
  const { observation, episode } = fixture();
  assert.equal(hasPeaceExpansionGoal(observation), true);
  assert.ok(getAiCandidates(observation).expansion.length);
  const active = decidePassive(observation, structuredClone(episode), true);
  assert.ok(active.some(({ action }) => action.type === "buildStarbase"));
  assert.ok(!active.some(({ action }) => military(action)));
  assert.ok(decidePassive(observation, structuredClone(episode)).some(({ action }) => military(action)));
});

test("one military order is allowed while saving, then savings are protected until an outpost", () => {
  const { observation, economy, episode } = fixture(); economy.stockpiles.minerals = 1900;
  const first = decidePassive(observation, episode, true).find(({ action }) => military(action));
  assert.ok(first);
  recordActiveAcceptance(episode, first.action, observation.snapshot.clock.year);
  assert.equal(episode.militaryOrdersSinceOutpost, 1);
  assert.ok(!decidePassive(observation, episode, true).some(({ action }) => military(action)));
  const saved = structuredClone(episode);
  assert.ok(!decidePassive(observation, saved, true).some(({ action }) => military(action)));
  observation.diplomacy.countries.find((country) => !country.isSelf)!.atWar = true;
  observation.snapshot.clock.year += 0.1;
  assert.ok(decidePassive(observation, episode, true).some(({ action }) => military(action)));
  recordActiveAcceptance(episode, { type: "buildStarbase", fleetId: "builder", targetStarId: 1 }, observation.snapshot.clock.year);
  assert.equal(episode.militaryOrdersSinceOutpost, 0);
});

test("savings do not target territory beyond closed borders", () => {
  const { observation } = fixture();
  const builder = observation.fleets.fleets.find((fleet) => fleet.shipIds.some((id) => observation.fleets.ships.some((ship) => ship.id === id && ship.shipKind === "constructionShip")))!;
  const home = builder.currentStarId, foreign = 10001, exclave = 10002, neutral = 10003;
  observation.snapshot.knownStarIds = [home, foreign, exclave, neutral];
  observation.snapshot.starOwnership = [[home, 0], [foreign, 1], [exclave, 0], [neutral, -1]];
  observation.snapshot.hyperlanes = [[home, foreign], [foreign, exclave], [exclave, neutral]];
  const rival = observation.diplomacy.countries.find((country) => country.faction.id === 1)!;
  rival.theirBorderPolicy = "closed";
  assert.equal(hasPeaceExpansionGoal(observation), false);
  rival.theirBorderPolicy = "open";
  assert.equal(hasPeaceExpansionGoal(observation), true);
});

test("a stronger currently visible border force overrides expansion savings", () => {
  const { observation, economy, episode } = fixture(); economy.stockpiles.minerals = 1900;
  episode.militaryOrdersSinceOutpost = 1;
  const own = observation.fleets.fleets.find((fleet) => fleet.ownerId === 0)!;
  const ship = observation.fleets.ships.find((entry) => own.shipIds.includes(entry.id))!;
  observation.fleets.fleets.push({ ...structuredClone(own), id: "threat", ownerId: 1, shipIds: ["threat-ship"] });
  observation.fleets.ships.push({ ...structuredClone(ship), id: "threat-ship", fleetId: "threat", ownerId: 1, shipKind: "corvette", hull: 100000 });
  const entity = structuredClone(observation.snapshot.intelligence.entities.find((entry) => entry.kind === "fleet")!);
  entity.id = "threat";
  assert.ok(entity.fields.existence && "value" in entity.fields.existence);
  assert.ok(entity.fields.currentStarId && "value" in entity.fields.currentStarId);
  entity.fields.existence.status = "current"; entity.fields.existence.value = true;
  entity.fields.currentStarId.status = "current"; entity.fields.currentStarId.value = own.currentStarId;
  observation.snapshot.intelligence.entities.push(entity);
  assert.equal(hasVisibleMilitaryThreat(observation), true);
  assert.equal(hasPeaceExpansionGoal(observation), false);
  assert.ok(decidePassive(observation, episode, true).some(({ action }) => military(action)));
});

test("failed claims no longer consume the next visit or keep the navy saving for an occupied site", () => {
  const { observation, episode } = fixture();
  const candidates = getAiCandidates(observation);
  const claims = candidates.expansion.filter((action) => action.type === "buildStarbase");
  assert.ok(claims.length);
  const before = structuredClone(observation);
  for (const action of claims) recordActiveRejection(episode, action, observation.snapshot.clock.year, "System already has a starbase.");
  assert.deepEqual(observation, before);
  const saved = structuredClone(episode);
  observation.snapshot.clock.year += 5;
  assert.ok(!decidePassive(observation, saved, true).some((d) => d.action.type === "buildStarbase"));
  assert.equal(hasPeaceExpansionGoal(observation, saved.outpostRetryYearByStar), false);
  observation.snapshot.clock.year += 100;
  // The last report of an empty frontier predates the rejected claim.
  reviewFrontiers(observation, saved);
  assert.equal(hasPeaceExpansionGoal(observation, saved.outpostRetryYearByStar), false);
  const owners = new Map(observation.snapshot.starOwnership);
  const target = claims.find(c => observation.snapshot.hyperlanes.some(([a, b]) =>
    a === c.targetStarId && owners.get(b) === 0 || b === c.targetStarId && owners.get(a) === 0))!.targetStarId;
  const intelligence = observation.snapshot.intelligence;
  intelligence.entities = intelligence.entities.filter(e => e.kind !== "system" || e.id !== String(target));
  const fresh = { status: "current" as const, value: -1, observedAtYear: observation.snapshot.clock.year, sourceIds: ["survey"] };
  intelligence.entities.push({ kind: "system", id: String(target), fields: { ownerId: fresh } });
  reviewFrontiers(observation, saved);
  assert.equal(saved.outpostRetryYearByStar?.[target], undefined);
  assert.equal(hasPeaceExpansionGoal(observation, saved.outpostRetryYearByStar), true);
});

test("repeated survey refusals wait for fresh access and never reveal hidden owners", () => {
  const { observation, episode } = fixture();
  const year = observation.snapshot.clock.year;
  const survey = { type: "moveFleet" as const, fleetId: "science-1", targetStarId: 1000 };
  const fail = () => recordActiveRejection(episode, survey, observation.snapshot.clock.year,
    "No discovered safe route to target.", observation);
  const owners = structuredClone(observation.snapshot.starOwnership);
  fail();
  observation.snapshot.clock.year += 11;
  reviewFrontiers(observation, episode);
  assert.equal(episode.scoutRetryYearByStar?.[1000], undefined);
  fail();
  const saved = JSON.parse(JSON.stringify(episode));
  observation.snapshot.clock.year = year + 200;
  reviewFrontiers(observation, saved);
  assert.ok(saved.scoutRetryYearByStar[1000] > year + 200);
  const origin = observation.fleets.fleets.find(f => f.ownerId === observation.factionId)!.currentStarId;
  observation.snapshot.hyperlanes.push([origin, 1000]);
  reviewFrontiers(observation, saved);
  assert.equal(saved.scoutRetryYearByStar[1000], undefined);
  assert.deepEqual(observation.snapshot.starOwnership, owners);
  const other = observation.diplomacy.countries.find(c => !c.isSelf)
    ?? { ...observation.diplomacy.countries[0], isSelf: false, faction: { ...observation.diplomacy.countries[0].faction, id: 1 } };
  observation.diplomacy.countries = [other];
  other.theirBorderPolicy = "closed";
  other.atWar = false;
  fail();
  other.theirBorderPolicy = "open";
  reviewFrontiers(observation, episode);
  assert.ok(episode.scoutRetryYearByStar![1000] > observation.snapshot.clock.year, "unrelated access is not a new approach");
  other.theirBorderPolicy = "closed";
  observation.snapshot.starOwnership.push([1000, other.faction.id]);
  fail();
  other.theirBorderPolicy = "open";
  reviewFrontiers(observation, episode);
  assert.equal(episode.scoutRetryYearByStar?.[1000], undefined, "a known owner's permission unlocks the route");
});

test("waiting for a builder reserves the next outpost without leaving substantial naval funds idle", () => {
  const { observation, economy, episode } = fixture();
  episode.militaryOrdersSinceOutpost = 1;
  episode.nextOutpostYear = observation.snapshot.clock.year + 2;
  const decide = () => decidePassive(observation, structuredClone(episode), true);
  assert.ok(hasPeaceExpansionGoal(observation));
  assert.ok(decide().some(({ action }) => military(action)), "surplus can fund a ship while construction waits");
  // Reserving just the 2,000 minerals is insufficient. Leave the 550
  // mineral working balance intact too, plus the ship's entire cost.
  economy.stockpiles.minerals = 2550;
  assert.ok(!decide().some(({ action }) => military(action)));
  economy.stockpiles.minerals = 10000;
  economy.stockpiles.alloys = 700;
  assert.ok(!decide().some(({ action }) => military(action)));
  economy.stockpiles.alloys = 10000;
  episode.nextOutpostYear = observation.snapshot.clock.year;
  assert.ok(decide().some(({ action }) => action.type === "buildStarbase"), "funded outposts still get priority");
});
