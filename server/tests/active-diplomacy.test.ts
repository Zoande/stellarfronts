import { REAL_MS_PER_GAME_DAY } from "../../src/game/GameTime";
import assert from "node:assert/strict";
import test from "node:test";
import { createHeadlessGame } from "../game/headless-game";
import { createActiveEpisode, recordActiveAcceptance } from "../game/active";
import { peaceAssessment, rememberWarBorders, commercialOffer, acceptsTreaty, migrationRightsOrder } from "../game/active-diplomacy";

function fixture() {
  const checkpoint = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } }).exportCheckpoint();
  checkpoint.state.aiSettings = { allowWarDeclarations: true };
  const game = createHeadlessGame({ checkpoint });
  assert.equal(game.act(game.createAiActor(0), { type: "declareWar", targetFactionId: 1 }).ok, true);
  const observation = structuredClone(game.observe(0));
  const episode = createActiveEpisode(observation, null, 0, 0);
  rememberWarBorders(observation, episode);
  return { observation, episode };
}

test("fair status quo preserves useful conquests, while white peace would return them", () => {
  const { observation, episode } = fixture();
  const rivalSystem = observation.snapshot.starOwnership.find(([, owner]) => owner === 1)!;
  rivalSystem[1] = 0;
  const assessment = peaceAssessment(observation, episode, 1, true, true);
  assert.equal(assessment.gains, 1); assert.equal(assessment.losses, 0);
  assert.equal(assessment.acceptStatusQuo, true); assert.equal(assessment.proposeStatusQuo, true);
  assert.equal(assessment.acceptWhitePeace, false);
});

test("status quo protects an owned colony under occupation even after navy loss", () => {
  const { observation, episode } = fixture();
  const colony = observation.planets.planets.find(({ planetState }) => planetState.ownerId === 0 && planetState.isHabited)!;
  observation.snapshot.starOwnership.find(([id]) => id === colony.starId)![1] = 1;
  const assessment = peaceAssessment(observation, episode, 1, false, false);
  assert.equal(assessment.losses, 1); assert.equal(assessment.exhausted, true);
  assert.equal(assessment.acceptStatusQuo, false); assert.equal(assessment.proposeStatusQuo, false);
  assert.equal(assessment.acceptWhitePeace, true);
});

test("a healthy country declines net territorial loss and remembers its own pre-war borders", () => {
  const { observation, episode } = fixture();
  const war = observation.diplomacy.wars[0];
  episode.warBaselineSystems = { "pending:1": [900, 901] };
  rememberWarBorders(observation, episode);
  assert.deepEqual(episode.warBaselineSystems[war.id], [900, 901]);
  assert.equal(episode.warBaselineSystems["pending:1"], undefined);
  observation.snapshot.starOwnership = [[900, 1], [901, 1], [902, 0]];
  const assessment = peaceAssessment(observation, episode, 1, true, true);
  assert.equal(assessment.gains, 1); assert.equal(assessment.losses, 2);
  assert.equal(assessment.acceptStatusQuo, false); assert.equal(assessment.acceptWhitePeace, true);
});

test("commercial proposals use known partners, respect player handoff and do not repeat", () => {
  const game = createHeadlessGame({ initialWorld: { starCount: 8, factionCount: 2 } });
  const observation = structuredClone(game.observe(0));
  const episode = createActiveEpisode(observation, null, 0, 0);
  episode.strategy = "diplomacy";
  const offer = commercialOffer(observation, episode);
  assert.ok(offer?.type === "proposeTreaty");
  assert.equal(offer.targetFactionId, 1);
  assert.ok(offer.articleIds.includes("tradePrivilege"));
  assert.equal(commercialOffer(observation, { ...episode, source: "afk" }), undefined);
  const blind = structuredClone(observation);
  blind.snapshot.starOwnership = blind.snapshot.starOwnership.filter(([, owner]) => owner === 0);
  assert.equal(commercialOffer(blind, episode), undefined);
  assert.ok(game.act(game.createAiActor(0), offer).ok);
  recordActiveAcceptance(episode, offer, observation.snapshot.clock.year);
  observation.snapshot.clock.year += 10;
  assert.equal(commercialOffer(observation, episode), undefined);
  const receiver = game.observe(1);
  const other = createActiveEpisode(receiver, null, 0, 0);
  const proposal = receiver.diplomacy.proposals.find((p) => p.kind === "treaty")!;
  assert.ok(proposal);
  assert.ok(acceptsTreaty(receiver, other, { ...proposal, articleIds: ["tradePrivilege"] }));
  assert.ok(!acceptsTreaty(receiver, other, { ...proposal, durationYears: 90 }));
  assert.ok(!acceptsTreaty(receiver, other, { ...proposal, replacesTreatyId: "old" }));
  assert.ok(!acceptsTreaty(receiver, { ...other, source: "afk" }, proposal));
});

test("observed peace puts only that rival on a temporary cooldown and retires the old map", () => {
  const { observation, episode } = fixture();
  const id = observation.diplomacy.wars[0].id;
  assert.ok(episode.warBaselineSystems?.[id]);
  observation.diplomacy.wars.length = 0;
  rememberWarBorders(observation, episode);
  assert.equal(episode.warBaselineSystems?.[id], undefined);
  assert.equal(episode.truceUntilYear?.[1], observation.snapshot.clock.year + 20);
  assert.equal(episode.truceUntilYear?.[2], undefined);
  observation.snapshot.clock.year += 21;
  rememberWarBorders(observation, episode);
  assert.equal(episode.truceUntilYear?.[1], undefined);
});

test("a pact can move its first residents through normal bilateral rights without revealing another census", () => {
  const checkpoint = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 16, factionCount: 3 } }).exportCheckpoint();
  const [ours, theirs, other] = checkpoint.state.factions.map((f) => f.foundingSpeciesId!);
  for (const p of checkpoint.state.planetStates.filter((p) => p.isHabited)) {
    const population = p.ownerId === 0 ? 30e9 : 1e9;
    p.population = population;
    p.speciesPopulations = [{ speciesId: p.speciesPopulations[0].speciesId, population }];
  }
  const game = createHeadlessGame({ checkpoint, stepMs: 30 * REAL_MS_PER_GAME_DAY });
  const a = game.createAiActor(0), b = game.createAiActor(1);
  const allow = (speciesId: string) => ({ type: "setSpeciesRights" as const, speciesId, rights: { migration: "free" as const } });
  assert.equal(game.act(b, allow(ours)).ok, false);
  assert.ok(game.act(a, { type: "proposeTreaty", targetFactionId: 1, articleIds: ["migrationPact"], durationYears: 10 }).ok);
  const proposal = game.observe(1).diplomacy.proposals[0];
  assert.ok(game.act(b, { type: "respondDiplomacyProposal", proposalId: proposal.id, response: "accept" }).ok);
  const view = game.observe(1);
  assert.deepEqual(view.society.species.map((species) => species.id).sort(), [ours, theirs].sort());
  assert.equal(view.society.planets.some((p) => p.speciesPopulations.some((s) => s.speciesId === ours)), false);
  assert.equal(game.act(b, allow(other)).ok, false);
  const episode = createActiveEpisode(view, null, 0, 0);
  assert.equal(migrationRightsOrder(view, { ...episode, source: "afk" }), undefined);
  const blocked = structuredClone(view);
  blocked.society.legalOptions.migration.find((o) => o.id === "free")!.allowed = false;
  assert.equal(migrationRightsOrder(blocked, episode), undefined);
  game.step();
  assert.ok(!game.observe(1).society.planets.some((p) => p.speciesPopulations.some((s) => s.speciesId === ours)));
  for (const [id, actor] of [[0, a], [1, b]] as const) {
    for (let n = 0; n < 2; n++) {
      const order = migrationRightsOrder(game.observe(id), episode);
      assert.ok(order?.type === "setSpeciesRights");
      assert.ok(game.act(actor, order).ok);
    }
    assert.equal(migrationRightsOrder(game.observe(id), episode), undefined);
  }
  game.step();
  assert.ok(game.observe(1).society.planets.some((p) => p.speciesPopulations.some((s) => s.speciesId === ours && s.population > 0)));
  const treatyId = game.diagnosticState().diplomacy.treaties[0].id;
  assert.ok(game.act(a, { type: "cancelTreaty", treatyId }).ok);
  assert.equal(game.act(a, allow(theirs)).ok, false);
  assert.equal(game.act(b, allow(ours)).ok, true); // Current residents retain their rights.
});
