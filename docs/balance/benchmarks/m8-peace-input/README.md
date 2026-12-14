# A peaceful day that kept the combat loop busy

Replay the [seed 61](../../runs/m8-horizon/) day 10 sweep checkpoint with `npm run balance:replay -- --input docs/balance/benchmarks/m8-peace-input --game-days 3600 --out <new-directory>`.

- [CPU profile](../m8-settled/) sampled while running the original game. Despite disabled wars, 95% of the five-second sample went into combat.
- [Diagnostic only](../m8-peace-diagnostic/) recorded the positions at internal substep 500 and truncated peaceful movement at that point. All 33 long steps marked movement while the final positions exactly matched their starting points. Do not treat this instrumented run as a gameplay measurement.
- [Full replay](../m8-peace-probe/) at 0d03f7a with an unused diagnostic counter declaration, 108.51 seconds. [Net displacement check](../m8-peace-fixed/) at a572495, 11.24 seconds including CPU profiling. Identical initial state, all 48 orders and complete final state hashes. The timing ratio describes this short slow case under shared load, not a general speed guarantee.

The separate birth allocation fix is present in both replays. Use the same input for comparisons, since a fresh galaxy may play differently.
