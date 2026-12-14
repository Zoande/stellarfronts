# Active AI campaign

Seed 42; 422 systems; 15 active and 0 passive countries; AI wars enabled.
30 game days in 50.8 seconds; 110 ticks; virtual step 24000 ms (1.000 game days). No wall-clock waits.

Schedule: adaptive, daily peace maximum with transition boundaries and production combat cadence. This uses normal production rules. Tick size can affect combat, movement, and economic outcomes; compare balance only against the same schedule. Sampled stockout/famine durations are approximate. 15 active countries are fixed for this laboratory run; remaining countries stay passive regardless of virtual real time.

Accepted/rejected actions: 133/0. Ownership changes: 0. Wars already active at start: 0; wars started/ended during this segment: 0/0. New combat reports: 0; recorded ship losses: 0. Inherited combat reports are excluded from segment events and losses.

| Country | AI | Systems | Colonies | Ships | Techs | Food/month | Famine days | Accepted/rejected |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | active | 1 | 1 | 2 | 13 | 119.4 | 0.0 | 10/0 |
| 1 | active | 1 | 1 | 2 | 13 | 18.7 | 0.0 | 9/0 |
| 2 | active | 1 | 1 | 2 | 13 | 6.7 | 0.0 | 12/0 |
| 3 | active | 1 | 1 | 2 | 13 | 48.2 | 0.0 | 7/0 |
| 4 | active | 1 | 1 | 2 | 13 | 4.5 | 0.0 | 8/0 |
| 5 | active | 1 | 1 | 2 | 13 | 39.1 | 0.0 | 9/0 |
| 6 | active | 1 | 1 | 2 | 13 | -26.1 | 0.0 | 9/0 |
| 7 | active | 1 | 1 | 2 | 13 | 43.8 | 0.0 | 12/0 |
| 8 | active | 1 | 1 | 2 | 13 | 78.2 | 0.0 | 9/0 |
| 9 | active | 1 | 1 | 2 | 13 | 13.3 | 0.0 | 6/0 |
| 10 | active | 1 | 1 | 2 | 13 | 63.3 | 0.0 | 9/0 |
| 11 | active | 1 | 1 | 2 | 13 | -18.2 | 0.0 | 8/0 |
| 12 | active | 1 | 1 | 2 | 13 | -40.3 | 0.0 | 5/0 |
| 13 | active | 1 | 1 | 2 | 13 | 9.5 | 0.0 | 8/0 |
| 14 | active | 1 | 1 | 2 | 13 | 45.4 | 0.0 | 12/0 |

## Rejected commands


## Files

Open timelapse.html in a browser for the animated border map and economy history. timeline.jsonl contains monthly snapshots; events.jsonl records ownership, war, and combat events at tick resolution; actions.jsonl contains every attempted command and its outcome. decisions.jsonl records every controller turn including idle turns, visible opportunity assessments, resource runway and stressed trade budgets. development.jsonl tracks queue changes, technologies, ship creation/removal and colonies; removal is not automatically a combat loss. market.jsonl records actual transactions, fees and energy flows. economies.jsonl and planets.jsonl preserve monthly production, consumption, crew, research, jobs, housing and construction. performance.jsonl records every integration interval, reason and measured runtime. Initial, yearly, and final checkpoints preserve the complete isolated game. run.json and source archives identify the implementation. ticks.jsonl contains sampled state digests. These files are diagnostic history, not the scripted-scenario replay format.
