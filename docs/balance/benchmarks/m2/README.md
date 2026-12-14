# A transit stall at first contact

Seed 23, six seats, mixed activity. The first 14-day control encountered a large slowdown after combat. Replay the synthetic interval between game days 7,200 and 9,000 from the fixture in this directory.

```sh
node --cpu-prof --cpu-prof-dir=.cache --import tsx docs/balance/benchmarks/m2/isolate.mts docs/balance/benchmarks/m2/seed23-day7200.v8.gz
```

Source `13f9c63` took 25.30 seconds in the recorded profile. Combat movement had cleared a strategic movement plan, leaving its phase as movingSystem. The legacy fallback recomputed government, leader and shortage modifiers once per scaled millisecond for a phase that only the missing movement plan could finish. A 90-game-day interval meant 2,160,000 iterations per affected fleet.

Source `f88d6b6` took 7.93 seconds under the same concurrent load. A fleet leaving transit for a tactical maneuver clears the former route and becomes available to the tactical simulation. New orders and old interrupted saves have separate regression cases. The final state digest changes intentionally. Timing is local, with startup and CPU instrumentation included. The before script had an 18-second wall budget checked between outer steps, reaching day 9,000. The checked-in reproducer uses that exact endpoint for both runs.

The two original pre-fix 14-day controls were stopped deliberately after saving complete checkpoint boundaries at real days 6 and 3. Their batch log reports signal exits. The seed 23 fixture here is the earlier day 2 image that predates the stall. Fresh corrected runs start from day zero. Do not mix partial controls into balance distributions.
