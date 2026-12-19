# Galaxy, Map & Intelligence

The galaxy is a deterministic procedural starfield connected by hyperlanes. What a faction knows is
controlled by a field-level intelligence system rather than one all-or-nothing fog radius.
Generation config is [`src/data/GalaxyMap.ts`](../../src/data/GalaxyMap.ts); stars and planets are in
[`src/data/StarMap.ts`](../../src/data/StarMap.ts); lanes in
[`src/data/Hyperlanes.ts`](../../src/data/Hyperlanes.ts); intelligence definitions in
[`src/data/Intelligence.ts`](../../src/data/Intelligence.ts); and evaluation/persistence in
[`server/game/intelligence.ts`](../../server/game/intelligence.ts).

## Generation

`GALAXY_MAP` defines a deterministic 500-star, 4-arm spiral using seed 42, minimum star spacing, and
camera limits. Each star carries planet configs whose types and habitability affect colonization.
`FACTION_COUNT` is 15; `buildFactions` distributes home systems and
`buildHomeSystemOwnership` seeds ownership.

Every `PlanetTypeConfig` declares `colonizableByDefault`. Gaseous, Methane, Barren, Dusty, and
Martian are restricted; the other seven types are ordinary colony candidates. Actual eligibility
also checks owned-system control, habitation, founding-species effective habitability, and fleet
requirements through [`src/data/Colonization.ts`](../../src/data/Colonization.ts).

Stars are linked by undirected `hyperlanes` pairs with a derived `adjacency` list. Fleets cross only
known, enterable lanes; in-system travel is a separate movement segment. System geometry comes from
[`src/data/SystemCoordinates.ts`](../../src/data/SystemCoordinates.ts).

## Field-level intelligence

Intel is stored per faction as `IntelligenceByFaction`. Each entity (`star`, `system`, `planet`,
`starbase`, `fleet`, `ship`, or `faction`) has independently observed fields. A field exposed to the
client is:

- `current` while an active source observes it;
- `stale` when the last observation is remembered but no source currently covers it; or
- absent/`unknown` when the faction has never learned it.

This allows, for example, knowing a star's type without its full planet economy, or remembering a
fleet contact without receiving current telemetry. Known lanes are persisted similarly and become
stale outside current coverage. There is no separate first-contact or `metByFaction` system:
faction identity is public, while foreign government, economy, technology, leadership, and
diplomacy facts are governed by intel bundles.

## Sensors and coverage

Sensor suites are data-driven in `SENSOR_SUITE_DEFINITIONS`. Planetary capitals, listening stations,
online starbases and their sensor buildings, and operational ship modules contribute sources.
Different range bands reveal different bundles; military sensors can be restricted to military
contacts, while science and civilian sensors expose different field sets.

All five authored planetary-capital tiers—from Colony Headquarters through Planetary Nexus—retain
the same `planetaryCapitalSensors` suite; changing tier never silently removes planetary sensing.

Nebula systems block propagation across their boundary, so a remote source covers the near side but
not the system inside. A source located inside a nebula covers only its own system.
Sensors physically present at a nebula lane entrance can plot the local exit.

Radiation erodes 1/7,200 of a ship's maximum combined hull and armor per
exposed game day. Armor takes the loss first. Exposure alone leaves at least
one hull point. At normal speed, a nine-hour absence costs 18.75% of total
plating. An online station shelters ships throughout its system if it grants
them repair access. Field assistance shelters the target during repairs.
Planetary platforms, ships in hyperspace and missing fleets avoid exposure.
Electric nebulae and ion storms suppress shield charge even at a friendly port.
The far end remains an unknown signal. It can be a destination for one exploratory
jump. It cannot be used to route farther until charted. Active AI science ships
use these same visible lanes.

Owned ships, fleets, starbases, and planets always provide current information, regardless of
sensor coverage or ship transit. Orders require ownership and the normal action-specific checks.
Sensors determine observations of foreign assets and surrounding systems.

Ships without sensor modules still report their own position and accept orders, but do not reveal
stars or planets merely by occupying a system. Direct visual contact within the point-blank combat
distance (6 system units on the XZ plane) reveals nearby planets, starbases, and ships. Planetary
private data is excluded. These observations become stale when contact ends, unless another source
still observes them. An owned fleet allows opening its system with unknown objects hidden.

`refreshIntelligence` records newly observed truth into the persistent faction store.
`getKnownStarIds`, `getCurrentStarIds`, `getKnownLanePairs`, and `getKnownSystemOwner` are derived
from those observations. [`server/game/visibility.ts`](../../server/game/visibility.ts) remains as a
compatibility facade for older call sites; new intelligence behavior belongs in `intelligence.ts`.

## Snapshot behavior

Snapshots materialize entities from the requesting perspective. Observers receive current truth;
faction players receive only known fields, marked current or stale. Unknown structured fields are
omitted rather than emitted as empty arrays, because even an array length can leak information.
Client helpers in [`src/game/ClientIntelligence.ts`](../../src/game/ClientIntelligence.ts) interpret
these sparse views for scenes and panels.

## How to extend / rules

- Add or tune sensor behavior in `SENSOR_SUITE_DEFINITIONS`; do not hard-code a new vision radius in a
  scene or command handler.
- Assign new truth fields to an `IntelBundleId`, then grant that bundle or explicit field from the
  intended sensor bands.
- Preserve stored observations when current coverage disappears so values correctly become stale.
- Never enumerate unknown truth-side collection members into a wire view.
- Visibility- or sensor-affecting state changes must invalidate/refresh intelligence before updates
  are broadcast.
- New persistent intelligence fields need bootstrap and normalization defaults.

## Key files

- Map data: [`src/data/GalaxyMap.ts`](../../src/data/GalaxyMap.ts),
  [`src/data/StarMap.ts`](../../src/data/StarMap.ts),
  [`src/data/Hyperlanes.ts`](../../src/data/Hyperlanes.ts).
- Intel model: [`src/data/Intelligence.ts`](../../src/data/Intelligence.ts).
- Server evaluation: [`server/game/intelligence.ts`](../../server/game/intelligence.ts).
- Snapshot materialization: [`server/game/snapshot.ts`](../../server/game/snapshot.ts).
- Client reads: [`src/game/ClientIntelligence.ts`](../../src/game/ClientIntelligence.ts).
- Tests: [`server/tests/intelligence.test.ts`](../../server/tests/intelligence.test.ts).
