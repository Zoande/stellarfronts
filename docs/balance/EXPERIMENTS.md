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
