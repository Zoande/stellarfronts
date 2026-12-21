# Ship fitting trials

The comparison uses production ship data in the isolated tactical simulator. Each battle fields one ship of the same hull on either side. Each pairing uses the same seed twice with the roles reversed. Arrival offsets cycle among +38, −38, +62 and −62. No leaders, repairs, capture, reinforcements, paid benefits or station bonuses apply. Both fleets fight on for up to 75 game days. A draw can include both sides destroyed.

The files contain exact loadouts, material value, entry, survivors, elapsed hours, initial seed and source revision. Trial changes appear in the embedded patch. The comparison fixes hull counts, so the results must be considered alongside price and upkeep. The number of trials includes mirrored battles. Outcomes from the same seed are correlated.

From the repository root, an example command is

```sh
node --import tsx docs/balance/benchmarks/fittings/compare.mjs fresh 901 8 --pairs
```

Choose a new label for each revision. Reusing an interrupted label resumes its completed pairings on the identical source. The optional switches are mutually exclusive.

| Switch | Comparison |
|---|---|
| Omitted | Screen each family against a stock defender, without swapping sides |
| `--pairs` | Specialized loadouts against each other |
| `--models` | Ordinary AI purchases against a range of possible opponents |
| `--defenses` | Fill defensive slots on both sides with the same advanced component |
| `--early` | Compare the earlier plasma research and its upgrade |

## Point defense

The original [screen](screen.json.gz) has 248 battles. It excluded an unsupported corvette combination. In the [mirrored baseline](pairs.json.gz), point-defense-only corvettes and destroyers won all 80 fights against the five other fits tested. Direct damage was resolving every half game hour, so a picket could dominate the line even without anything to intercept.

[Lower](m9-screening.json.gz) and [higher](m9-cover-fire.json.gz) variants compare damage to ships while retaining full interception. The lower variant lost to every mixed design. The higher variant won half the mixed corvette matchups. The lower setting was chosen to give dedicated offensive research a clearer role. The fleet's preferred engagement band also now accounts for the reduced direct damage.

In the [fresh-seed test](m9-screen-holdout.json.gz) of 688 battles, a pure picket won 59 of 64 against missile-only designs. It won none of 64 against phase lasers, none of 64 against Gauss and none of 64 against mixed designs. A mixed design won all 64 against missile-only opponents. These strong counters warrant checking fleet composition and positions in campaigns.

## Active models

The [initial 224 battles](m9-models.json.gz) use the chosen direct damage before the engagement distance correction. A [further 336 battles](m9-fleet-check.json.gz) use fresh seeds after that correction.

| Attacker model | Opposing model | Wins / battles on fresh seeds |
|---|---|---:|
| Patrol | Original hull template | 40 / 48 |
| Patrol | Missile specialization | 47 / 48 |
| Patrol | Rail specialization | 5 / 48 |
| Guard | Patrol | 48 / 48 |
| Guard | Phase specialization | 19 / 48 |
| Guard | Gauss specialization | 13 / 48 |
| Guard | Missile specialization | 48 / 48 |

The Guard costs more. A mixed screen helps against missiles, while a player investing in concentrated direct damage can counter it. No model is tailored using hidden information.

## Plasma and its counters

[Before](m9-protection.json.gz), filling all the defensive slots of both ships with composite armor gave fusion plasma just two wins out of 24 against phase lasers across destroyers, cruisers and battleships. At [24 game hours between shots](m9-containment.json.gz) it won 20 and drew two. Test seeds 1101–1108 then gave the following [fresh results](m9-containment-check.json.gz) with both orientations.

| Defensive slots on both ships | Fusion wins vs phase lasers / 48 | Fusion wins vs Gauss / 48 |
|---|---:|---:|
| Composite armor | 40 | 47 |
| Phase shields | 12 | 0 |
| Reactive hull | 23 | 20 |

The earlier plasma projectors were tested at [24/42](m9-earlier.json.gz), [28/49](m9-middle.json.gz) and [30/52](m9-refined.json.gz) damage per shot on medium and large mounts respectively. The middle option allows a measurable advantage against rail-equipped armor while leaving room for the more expensive fusion research. Against phase shields it performed worse than rail weapons. On [new seeds](m9-middle-check.json.gz), projectors beat rail weapons 48 times out of 48 on composite armor and five times out of 48 on phase shields. Fusion won 91 of 96 against the earlier projectors. All of these trials use matched single-hull encounters. A coordinated fleet can produce different results.
