# Balance laboratory

Use Node 24, install the locked dependencies and run from the project root. Experiments create isolated synthetic galaxies with the ordinary command validators and costs. The batch launcher does not need a database, account, socket or live game. Keep player saves, credentials and account files out of experiment directories.

```sh
npm run balance:run -- --out .cache/balance/control --real-days 14 --stars 80 --countries 6 --seeds 11,23 --workers 2 --activity mixed
npm run balance:run -- --out .cache/balance/check --game-days 3 --stars 10 --countries 2 --seeds 31 --profile tick --sample-game-days 1
```

Specify either real or game days. One real day is 3,600 game days at the default speed. World generation can place fewer stars than requested. The CLI reports actual systems and will fail if the requested country seats are missing. Wars default to enabled in this laboratory only. Use `--wars false` for a peaceful contrast. Normal AI war settings, ownership checks and the prohibition on AI account spending remain in force.

## Model of player attention

All factions use active AI with identical rules. An activity profile limits when orders can be issued. It does not change income, visibility, time, research, queue speed or combat. One decision opportunity can attempt several orders. An order that fails counts against the limit.

| Activity | Real-world visit times | Opportunities per visit | Attempt limit per opportunity |
| --- | --- | --- | --- |
| three | 07, 13, 21 | 3 | 3 |
| regular | 07, 12, 18, 22 | 3 | 3 |
| competitive | 07, 09, 11, 13, 15, 17, 20, 22 | 10 on first and last, 3 otherwise | 5 in longer sessions, 3 otherwise |
| continuous | Every 24 real seconds | 1 | 5 |
| absent | Regular except days 7, 13 and 14 of each fortnight | 3 | 3 |
| mixed | Cycle three, regular and competitive through starting positions | As above | As above |

A session starts at the stated hour with subsequent opportunities every 24 real seconds. Day zero is the first 07:00. A sample at 0 is taken before orders. Later samples include any orders at that exact boundary. Report visits actually observed, including any first visit of the next day at a horizon. Vary `--rotation 0`, `1` and `2` on identical mixed seeds to separate location advantages from attention. A mixed run alone cannot do this. These are models for comparison. People vary in skill, timing, duration and willingness to manage their colonies.

## Accuracy profiles

| Profile | Stepping and uses |
| --- | --- |
| tick | The production 100 ms outer cadence with the laboratory's visit schedule. Use short checks and event windows. |
| adaptive | The existing travel, project, research and battle scheduler. At most one game day between updates. Preserves weekly population updates. |
| monthly | Up to 30 game days between updates, divided at travel boundaries and visits. Weekly population and monthly migration and famine updates. |
| sweep | Up to 90 game days, divided at visits and wartime travel boundaries. Groups weekly growth at the beginning rate through each monthly boundary. Preserves monthly migration and famine checks. |

In both coarse profiles, the last 100 ms of a wartime arrival runs separately so the arriving fleet cannot fight through the entire approach. Base damage intel refreshes once per outer combat update, with immediate updates on capture. Use production ticks for authoritative timing and for tests that depend on incidental visibility.

All modes use the game engine. The last three omit redundant UI tooltip copies while retaining complete disclosed roots and stale knowledge. Monthly and sweep omit the market graph history, refresh discovery when moving, in war, on command effects and before decisions, and can leave settled tactical orders for the next update. Combat still executes ordinary internal substeps. Existing ground fighting, projectiles, targets and battle snapshots bound the next outside update to a game day. **These faster profiles are approximations.** Timing affects market price impact, stockpile exhaustion, construction completion, surveys, combat entry, growth, event probabilities, auto-trades and leader random draws. Different choices can compound the differences. Validate sensitive findings on shorter, finer runs. Replicate on independent seeds. No profile implies equivalence over two months.

## Recovery and inspection

- `batch.json` holds the revision, source digest, Node version, parameters and worker count. `source.patch` and `untracked-source.json` capture local changes to the game and server. Prefer a clean commit. Each worker owns a separate seed directory. Allow memory for each simultaneous world.
- `trajectory.jsonl.gz` is a concatenated gzip stream containing the map, orders and rejections, diplomacy changes, battle reports, unlocks, ownership and sampled state. Read with `gzip -dc` or Node's `gunzipSync`. A row is identified by its game day and type.
- `summary.json` includes the final state metrics, cumulative shortages, first occurrences, runtime, intervals, controller counts and digests. `results.json` indexes the batch. A failed worker is reported and the batch exits with failure after the remaining runs. Depleted days count intervals ending at zero stock with negative income. This can over- or underestimate exposure by an interval.
- `progress.json` and `checkpoint.v8.gz` are updated on the first natural step at or after each checkpoint boundary (default every 3,600 game days). Sampling defaults to every 360 game days plus each real-day boundary. Use `--sample-game-days` and `--checkpoint-game-days` for different recording frequencies. Neither changes the simulation steps.
- Restart with the same command plus `--resume`. Use the same Node version, exact source and experiment settings. Only the worker count may differ. Completed seeds are skipped. A journal tail written after the last committed checkpoint is truncated during recovery. The recovery image includes the counters and deterministic RNG. Use only your own trusted local checkpoint. This is a batch format, unsuitable for server import.

## Analysis

```sh
npm run balance:report -- --out .cache/report .cache/balance/control .cache/balance/candidate
```

The report accepts one or more complete batch directories. It rejects missing seeds or mismatched summaries. It writes Markdown and gzip-compressed JSON containing distributions, time to reach milestones and per-activity breakdowns. The first directory is the reference. For each additional directory it pairs common seeds with the same star coordinates, lanes and home systems. Pairing is by seat, including countries with no colonies left. Any differences in settings or code can influence a contrast. Times among successful countries must be read with the number reaching each milestone. The first differing order compares decision day, issuing seat, command and acceptance, ignoring arbitrary message formatting.

Add `--html` to the report command for an offline `explorer.html`. Use the selector to switch between seeds and versions. Select a country in the ledger or on the map. The chart and time slider select an observed instant, including the latest 12 order attempts for that seat. Open an order to inspect the submitted command. The timeline shows real days, with game days underneath. The complete trajectory data remains in the run directory.

## Timing late-game work

Use an existing synthetic seed as a fixed starting position for a short performance replay.

```sh
npm run balance:replay -- --input docs/balance/runs/m6-support-peace/seed-73 --game-days 3600 --out .cache/day31
```

The replay uses the current source, starting from the last durable state of the input. It never writes to the original batch. Use only a trusted local V8 checkpoint from this lab and a compatible game schema. This intentionally allows a change of source, unlike resume. Keep the fixture, day count, schedule, Node version and hardware fixed. Compare initial, final and order digests in `replay.json` before using timings as evidence of an equivalent optimization. The timer excludes load, startup and final serialization. A replay is a diagnostic continuation, unsuitable for measuring unlock times from a fresh start.

### Reading population flows

From the migration instrumentation onward, each seat and sample includes cumulative people who moved internally, arrived across a border, or departed across a border. `fromCrowded` overlaps internal and departing moves and counts people leaving a world above support at the start of the month. These are moves, so an individual can count more than once. Totals include each monthly settlement even in the sweep profile. Compare the sum of all arrivals with the sum of all departures as a conservation check. Worlds also record support and populations by species. Missing fields on historical runs mean unmeasured.

### Starting opportunities

Run `npm run balance:openings -- --out docs/balance/openings/<name> --start 100 --maps 24 --stars 80 --countries 6`. This evaluates the initial state before any orders, outside controller observations. The compressed data includes monthly production net of costs, stocks, support, terrain, traits, neighbors and the best unsettled site in the home system or within two jumps (excluding rival-owned systems). A site needs 50 effective habitability for the nearby count. Access, competition, hazards and surveying can still prevent settlement. The morning risk counts seats that would exhaust any stock with unchanged flows in less than nine real hours, or 45 game months. Use campaign tests to measure actual depletion.

## Replaying battles

```sh
npm run balance:battles -- --out .cache/balance/late --suite late --attacker Patrol --defender Guard --samples 8 --start 101 --wings
```

Choose opening, line, late or duels. Each completed matchup writes a compressed
record containing the individual trials, entry directions, seeds, survivors,
combat hours, station results and prices. Entry cycles repeat every four trials.
The default aggregates observer updates. Use `--full` to include intermediate
observer updates or `--wings` to split ships into fleets within the unled command
limit. The engagements omit repairs, diplomacy and leader effects.

After interruption, repeat the same command with `--resume`. The original settings
and source archive stay in place. Resume checks the code fingerprint, Node version,
settings and completed matchup order. A partially completed matchup is rerun
from the first seed. A complete suite is left intact.
