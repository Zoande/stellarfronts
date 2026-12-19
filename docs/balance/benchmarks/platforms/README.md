# The price of a defended system

[First screen](first.json) covers 5,128 seeded engagements. It changes the price
of a fixed deployment using the original catalogue at each revision. Damage,
crew, time in the yard, platform slots, maintenance and replacement times stay
fixed. Changes in how many defenses players order need separate campaigns.

```sh
node docs/balance/benchmarks/platforms/compare.mjs m9-{holdout,patrol}-{opening,line,late} m9-guard-opening > first.json
```

The price ratio below divides the attacker's material cost at the first tested
force size that won at least half the fights by the cost of the station and
its guards. It is a point on a coarse grid. It includes the cost to upgrade
from an outpost and excludes optional station buildings. Entry alternates between
two sides and two distances. There are 12 samples per composition for stock and
eight per fitted model. The raw grid is attacker count, attacker wins, defender
wins and draws. No leaders or repairs participate.

| Loadout and comparison | Before | 10% off | 20% off | 30% off |
| --- | ---: | ---: | ---: | ---: |
| Stock pair of platforms divided by four corvettes | 1.13 | 1.02 | 0.90 | 0.79 |
| Patrol pair divided by four corvettes | 1.12 | 1.01 | 0.90 | 0.79 |
| Guard pair divided by four corvettes | 1.11 | 1.00 | 0.89 | 0.78 |
| Stock corvettes against outpost and two platforms | 1.72 | 1.87 | 2.04 | 2.25 |
| Patrol corvettes against outpost and two platforms | 1.74 | 1.89 | 2.06 | 2.27 |
| Guard corvettes against outpost and two platforms | 1.45 | 1.58 | 1.73 | 1.91 |
| Stock battleships against fortress and 12 platforms | 0.76 | 0.79 | 0.82 | 0.86 |
| Patrol battleships against fortress and 12 platforms | 0.89 | 0.93 | 0.97 | 1.02 |

At 10% off the immobile option still costs at least as much as four mobile
escorts in each opening. At 30% off a fortress would be cheaper than the first
Patrol battleship group winning half its trials. The 20% trial gives a useful
early advantage and leaves that late force cheaper than the fortress. Each
platform still requires 10,000 crew and a stock pair occupies 180 yard days,
the same time as four corvettes in one queue.
