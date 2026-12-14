# Balance experiments

## Initial reference on main

Revision `56791536998faaac0f83d9650d159d3c869e651b`, Node 24, Linux. See [measurements and archives](benchmarks/main-5679153/). These pre-fix runs include spurious technologies on restoration. Use them for diagnostics and speed comparisons only.

```sh
npm run ai:simulate -- active --stars 500 --countries 15 --active 15 --days 30 --seed 42 --allow-wars true --out ../opening
node --cpu-prof --cpu-prof-dir=.. --cpu-prof-name=opening.cpuprofile --import tsx server/simulation-cli.ts active --stars 500 --countries 15 --active 15 --days 6 --seed 42 --allow-wars true --checkpoint ../opening/final.checkpoint.json --out ../continued
npm run ai:simulate -- calibrate --out ../calibration.json
```

- The opening took 50.8 seconds for 30 **game days**, equivalent to 12 real minutes. The generator placed 422 systems. All 133 orders were accepted. There were 110 steps, 80 bounded by travel. Timings include setup and recording. Calibration overlapped part of the opening run.
- In the six-day continuation, 13 intervals took 10.5 seconds including setup and profiling. Intelligence refresh is a major cost. Inclusive CPU counts overlap.
- Over the one-game-day calibration fixtures, maximum absolute stockpile error was 0.238 units. The combat fixture used all 240 ticks on both schedules and produced identical ship health and combat reports. Long-run equivalence is untested.
- Fresh production states had six technologies. A save round trip raised this to 13, including all three advanced hulls. A controlled near-completion fixture reached 1,200/1,200 field biochemistry points and stayed incomplete for 720 further hourly research updates.

Each tar.gz contains the full synthetic lab output including checkpoints and viewer. Extract locally into a new directory with `tar -xzf opening.tar.gz`. SHA-256 files verify the compressed archives, raw profile and calibration. The short Markdown findings are also available without extraction.

## M0 research regressions

The five cases in `server/tests/research-progression.test.ts` failed before the fix and passed afterward. The initial template library implied six extra technologies. The upgraded starting capital accounted for a seventh. Records already written with these unlocks retain them because they are indistinguishable from earned progression. Fresh factions begin with the six default technologies in both environments.

The mixed funding test positions a real research project half a passive share below the active completion threshold. The full catalog test uses a fixed synthetic rate of 10 per game hour to exercise auto-selection and caps. This verifies completion, not campaign pacing.

[Corrected starting line](benchmarks/m0/findings.md) at `f0ee685`. The same opening command with a new output directory ran 110 steps in 48.3 seconds (including setup and recording), 133 accepted orders and no rejections. Six starting technologies per country. The [full archive](benchmarks/m0/opening.tar.gz) includes the command stream, exact starting and ending checkpoints and state digests. All 497 server tests passed.

## M1 matched openings

See [benchmarks and recovery instructions](benchmarks/m1/). All durations include setup and logging unless specified. Each run uses 422 systems, 15 active countries, war declarations enabled, adaptive steps, seed 42, 30 game days.

| Revision | Change | Seconds | Orders and final checkpoint vs M0 |
| --- | --- | ---: | --- |
| f0ee685 | M0 reference | 48.3 | reference |
| 4fb836b | Shared spatial indexes | 44.0 | byte identical |
| 340b62e | Dormant worlds and market flow reuse | 40.1 | byte identical |
| 227cec9 | Reuse unchanged intelligence disclosures | 26.1 | byte identical |
| 150b264 | Typed player-visible planner subset | 22.4 | byte identical |
| 8aa7804 | Tactical profiles, local targets, idle MIA | 21.8 | byte identical |

This is a 2.2× improvement on this opening, including fixed setup and recording. A single opening does not predict a 600-year campaign. For example, at the end of this run a missing fleet kept combat busy in a peaceful galaxy. The median time for that specific combat-day fixture fell from 45.0 to 0.53 ms. The full opening spent little time in this state. Production-cadence battles still use the same substeps.

The component benchmark reads the M0 final checkpoint. Run `npm run balance:bench -- --rounds 8 --checkpoint ../m0-opening/final.checkpoint.json --out ../components.json`. All-faction planning input construction in the last benchmark took 52.3 ms vs 127.4 ms for the full compact diagnostic views. The planner tests compare every exposed value, episode state and controller orders after contact and loss of visibility. Keep these full diagnostic views for forensics.
