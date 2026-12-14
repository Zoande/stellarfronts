# Interrupted combat comparison at revision 65be62c

Seed 23 completed. Seed 11 was deliberately stopped after preserving the day 8 checkpoint. The simulation was resolving a very large burst of retroactive shots in a single substep. Both games predate the fix. Exclude these from tuning battle outcomes. The checkpoint and trajectory are synthetic. The source and run configuration are in [batch.json](batch.json).

A debugger attached to the local seed 11 worker sampled the following state in `processCombatProjectiles`.

| Quantity | Observed value |
| --- | ---: |
| Simulated year | 2184.331643518506 |
| Oldest launch year | 2183.5000137423963 |
| Ships | 111 |
| Fleets | 27 |
| Projectiles still in the array | 364,139 |
| Launch dates older than one game hour | 364,054 |
| With a projectile as target | 341,490 |

This is about 299 game days of retroactive fire. A previous readiness timestamp could be arbitrarily far in the past. Each counter also searched the whole array by ID. The [day 8 fixture](../../benchmarks/m5-contact-8/) is from this run. The separate 180-day CPU sample from the start of day 8 ends before the burst and uses later AI code.
