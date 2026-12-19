import test from "node:test";
import assert from "node:assert/strict";
import { intelEntityKey } from "../../src/data/Intelligence";
import { createHeadlessGame, stateDigest } from "../game/headless-game";
import type { GameState } from "../game/types";
import { refreshIntelligence, firstObservedStatus, getIntelEntityView, getGalaxyIntelligenceView, grantOneShotIntelReport, revokeIntelReport, useLaboratoryIntelRoots } from "../game/intelligence";

test("legacy authority maps are removed on load and on ledger replacement, including stale leaves", () => {
  const state = createHeadlessGame({ worldSeed: 11, initialWorld: { starCount: 12, factionCount: 3 } }).exportCheckpoint().state;
  const store = state.intelligenceByFaction["0"];
  const key = intelEntityKey("faction", 0);
  const path = "diplomacy.wars.id:expired.preWarOwnership";
  for (const loading of [true, false]) {
    const ledger = store.entities[key] = structuredClone(store.entities[key]);
    const report = (value: unknown) => ({ value, observedAtYear: state.clock.year, sourceIds: ["internal-authority"] });
    ledger.fields[path] = report([[4, 1]]);
    ledger.fields[path + ".length"] = report(1);
    ledger.fields[path + ".0.1"] = report(1);
    ledger.fields["diplomacy.wars.id:expired"] = report({ preWarOwnership: [[4, 1]] });
    refreshIntelligence(state, loading);
    assert.deepEqual(ledger.fields[path].value, []);
    assert.equal(ledger.fields[path + ".length"].value, 0);
    assert.equal(ledger.fields[path + ".0.1"], undefined);
    assert.deepEqual(ledger.fields["diplomacy.wars.id:expired"].value, { preWarOwnership: [] });
    for (let i = 0; i < 3; i++) {
      state.clock.year += 0.001;
      refreshIntelligence(state);
      assert.equal(ledger.fields["technology"].observedAtYear, state.clock.year);
    }
  }
});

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
    // Repeated coordinates and a field changing shape in the same record.
    // A changed array must also refresh its length and indexed leaves.
    (state) => {
      state.fleets[0].systemPosition.z += 2;
      state.fleets[0].systemPosition.x += 3;
    },
    (state) => {
      state.fleets[0].systemPosition.z += 1;
      state.fleets[0].route = [1, 2];
    },
    (state) => {
      state.fleets[0].systemPosition.z -= 1;
      state.fleets[0].route = [2, 1];
    },
    (state) => { state.fleets[0].route = []; },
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

test("remote jumps neither reveal hidden contacts nor miss entries, departures or a fleet's own coverage", () => {
  const fast = createHeadlessGame({ worldSeed: 139, initialWorld: { starCount: 48, factionCount: 4 } }).exportCheckpoint().state;
  const full = structuredClone(fast);
  for (const state of [fast, full]) useLaboratoryIntelRoots(state);
  const remote = fast.stars.filter(star => !fast.intelligenceByFaction["0"].entities[intelEntityKey("system", star.id)]).slice(0, 2);
  assert.equal(remote.length, 2);
  const target = fast.fleets.find(f => f.ownerId === 1 && !f.stationaryStarbaseId)!;
  const home = fast.fleets.find(f => f.ownerId === 0)!;
  const visit = (star: number, transit: boolean) => {
    for (const state of [fast, full]) {
      const fleet = state.fleets.find(f => f.id === target.id)!;
      fleet.hyperlanePosition = transit ? { fromStarId: fleet.currentStarId, toStarId: star, progress: 0.3 } : null;
      if (!transit) fleet.currentStarId = star;
      fleet.systemPosition = { ...home.systemPosition };
      state.clock.year += 0.01;
      state.ships.find(s => s.fleetId === target.id)!.hull -= 0.5;
      refreshIntelligence(state, false, { disableIncremental: state === full });
    }
    assert.equal(stateDigest(fast), stateDigest(full));
    for (const { id } of fast.factions) {
      assert.deepEqual(getIntelEntityView(fast, id, "fleet", target.id), getIntelEntityView(full, id, "fleet", target.id));
    }
  };
  visit(remote[0].id, false);
  visit(remote[1].id, true);
  visit(remote[1].id, false);
  const known = () => firstObservedStatus(fast, 0, "fleet", target.id, ["existence"]);
  assert.notEqual(known(), "current");
  visit(home.currentStarId, true);
  visit(home.currentStarId, false);
  assert.equal(known(), "current");
  visit(remote[0].id, true);
  visit(remote[0].id, false);
  assert.notEqual(known(), "current");
});
