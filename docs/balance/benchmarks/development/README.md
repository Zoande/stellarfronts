# First capital upgrade

The [audit](baseline/) compares actions available in the owner's planning view
across 258 worlds on five saved maps. It relaxes the cost gate only while listing
choices. The `affordable` field checks actual stock and outstanding payments. Each
estimate applies one upgrade at fixed population using the economy and job rules.
It measures the immediate change, excluding construction time, subsequent arrivals,
diplomatic effects and any output value of research. Output is the reference-price
basket from the settlement ledger per game month.

The [controlled study](services.json.gz) includes the same observations, alternative
tiers and 32 starting worlds. [The comparison](comparison.json) verifies that the
unmodified first upgrade reproduces the audit exactly. Of 85 possible first
upgrades, 81 were affordable with reserves. The old rules removed 750 million
housing places. Six upgrades reduced population support. All variants retained at
least that much housing, eliminating the decreases here.

| First upgrade | Output improves | Median output change | Median stability change |
| --- | ---: | ---: | ---: |
| Original | 20 / 85 | −53.73 | +8.3 |
| Keep the initial housing | 23 / 85 | −47.35 | +10.2 |
| Increase housing with each level | 25 / 85 | −43.41 | +10.7 |
| Departments | 45 / 85 | +1.45 | +9.3 |
| Efficient | 54 / 85 | +12.27 | +10.7 |

The second upgrade comparison conditions on population, including hypothetical
intermediate administrations. Starting and existing columns compare the proposed
tier two directly against the original. These are separate from the 85 first
upgrades. The earlier seven-variant pilot is preserved in [capitals.json.gz](capitals.json.gz).
The expanded trial defines all variants in [capitals.mjs](capitals.mjs). The simulated
campaign labels m8-estates, m8-departments and m8-offices correspond to original,
departments and efficient respectively.

Use Node 24 with the engine at `1ecf543`, the five checked-in saves and the current
scripts. A separate detached checkout can supply the engine by running the scripts
from that directory with absolute paths. Give new labels to avoid overwriting data.

```sh
D=docs/balance/benchmarks/development
node --import tsx "$D/audit.mjs" audit-copy m7-fresh/139 m7-fresh/157 m10-checkins/257 m10-checkins/271 m8-postgraduate/197
node --import tsx "$D/capitals.mjs" audit-copy trial-copy
node "$D/compare.mjs" audit-copy trial-copy
```
