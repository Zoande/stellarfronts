import test from "node:test";
import assert from "node:assert/strict";
import { createHeadlessGame, stateDigest } from "../game/headless-game";
import type { GameState } from "../game/types";
import { refreshIntelligence, firstObservedStatus, getIntelEntityView, getGalaxyIntelligenceView, grantOneShotIntelReport, revokeIntelReport, useLaboratoryIntelRoots } from "../game/intelligence";

for (const mode of ["full", "roots"]) test(`incremental sensors match fresh disclosure through contact changes, in-place updates and lost sight (${mode})`, () => {
  const fast = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 12, factionCount: 3 } }).exportCheckpoint().state;
  const full = structuredClone(fast);
  if (mode === "roots") for (const state of [fast, full]) useLaboratoryIntelRoots(state);
  const changes: Array<(state: GameState) => void> = [
    () => {},
    () => {}, // unchanged values must still get new observation timestamps
    (state) => {
      state.planetStates.find((p) => p.ownerId === 0)!.economy.production.energy -= 10;
      state.ships[0].hull -= 1;
    },
    (state) => {
      const home = state.planetStates.find((p) => p.ownerId === 0)!;
      home.economy.production.food += 2;
      state.factionTechnologies[0].progressByTechId.field_biochemistry.totalProgress = 13;
      state.fleets[0].currentStarId = state.factions[1].homeStarId;
      state.fleets[0].systemPosition.x += 8;
    },
    // Inside the same system, direct contact can change while long-range
    // coverage, identities, treaty permissions and ownership stay the same.
    (state) => {
      const target = state.fleets.find((f) => f.ownerId === 1)!;
      state.fleets[0].systemPosition = { ...target.systemPosition };
    },
    (state) => { state.fleets[0].systemPosition.x += 60; },
    (state) => { state.stars[state.factions[1].homeStarId].nebulaId = 8; },
    (state) => { delete state.stars[state.factions[1].homeStarId].nebulaId; },
    (state) => {
      const star = state.factions[1].homeStarId;
      state.adjacency[star] = [...state.adjacency[star]].reverse();
      state.hyperlanes.reverse();
    },
    (state) => {
      state.fleets[0].currentStarId = state.factions[0].homeStarId;
      state.starbases[1].ownerId = 2;
      state.diplomacy.treaties.push({ id: "visibility", factionIds: [0, 1], articleIds: ["tradePrivilege"],
        proposedByFactionId: 0, acceptedByFactionId: 1, startedAtYear: 2100, minimumEndYear: 2105 });
    },
    (state) => {
      state.diplomacy.treaties = [];
      state.leaders = state.leaders.filter((l) => l.status !== "pool");
      state.fleets[0].shipIds = [];
      state.ships = state.ships.filter((s) => s.fleetId !== state.fleets[0].id);
    },
    (state) => { grantOneShotIntelReport(state, 1, "faction", 0, ["leaders.length"]); },
    (state) => { revokeIntelReport(state, 1, "faction", 0); },
    () => {},
  ];
  for (const [index, mutate] of changes.entries()) {
    for (const state of [fast, full]) {
      state.clock.year += 0.00001;
      mutate(state);
      refreshIntelligence(state, false, { disableIncremental: state === full });
    }
    assert.equal(stateDigest(fast), stateDigest(full), `authoritative state at change ${index}`);
    for (const { id } of fast.factions) {
      const perspective = { mode: "faction" as const, factionId: id };
      assert.deepEqual(getGalaxyIntelligenceView(fast, perspective), getGalaxyIntelligenceView(full, perspective));
      for (const fleet of fast.fleets) {
        const view = getIntelEntityView(full, id, "fleet", fleet.id);
        for (const ids of [["existence"], ["systemPosition", "combatStatus", "shipIds"], ["ownerId", "formation"]]) {
          const expected = ids.map((key) => view?.fields[key]).find(Boolean)?.status ?? "unknown";
          assert.equal(firstObservedStatus(fast, id, "fleet", fleet.id, ids), expected);
        }
      }
    }
  }
});
