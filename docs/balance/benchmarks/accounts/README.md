# Account timing and fleet travel

Eight opening worlds, one adjacent trip per world, five account balances on the same saved route.
The tests use synthetic human actors, the normal command handlers and a memory account store.
No strategic AI was given an account. Each sample waits past arrival and checks the final bill.
Run `node --import tsx docs/balance/benchmarks/accounts/measure.mjs new-label` from the repository root.
Files include the source commit and any local source patch. The archived trials are
`baseline` (10×), `speed2`, `speed3` and `current` (3× including save compatibility).
The last two produced identical measurements.

Median real minutes saved at normal speed, by starting balance

| Rate | 0 | 1 | 5 | 15 | Fully funded | Median full cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10× | 0 | 3.6 | 15.55 | 15.55 | 15.55 | 5 |
| 2× | 0 | 0.4 | 2 | 6 | 8.64 | 22 |
| 3× | 0 | 0.8 | 4 | 11.52 | 11.52 | 14.5 |

The median ordinary trip took 17.28 minutes. Individual prices are whole numbers.
At 10× one three-day quest set could fund the median trip in under two minutes.
The selected 3× retains a useful emergency response while leaving a larger window to intercept.
A player completing all five quests in a rotation can earn 5 Dark Matter per three-day set
and 12 or 15 per weekly set. Lifetime achievements currently sum to 112. These are possible
rewards, with no assumption that players collect them all or spend them in one galaxy.

The first district cost 9 Dark Matter to finish immediately after placing the order on all
eight worlds. It saved 72 minutes and consumed the usual materials. This price is unchanged.
The trials measure timing, not win probability or the distribution of live balances.
