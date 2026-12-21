# Galaxy balance measurements

Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. The last column counts wars started, ended and still active across all galaxies. Exposure is the share of elapsed time through that row.

Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.

## m10-queued

Revision `d831236a4e` · sweep · regular · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4.5 | 2 | 11.82 | 7 | 1.5 | 0% | 0% | 0 / 0 / 0 |
| 3 | 8.5 | 3 | 15.27 | 12 | 3.5 | 0% | 0% | 0 / 0 / 0 |
| 7 | 11.5 | 6 | 26.36 | 19 | 10.5 | 0% | 0% | 0 / 0 / 0 |
| 14 | 11.5 | 10 | 47.86 | 27 | 37 | 0% | 0% | 0 / 0 / 0 |
| 21 | 11.5 | 11.5 | 70.04 | 32.5 | 79 | 0% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 94.79% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 0.65 days among those reaching it).

The lab recorded 2,964 accepted orders, 124 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 86 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 29/86 (median 2.17 days among those reaching it). First material payback reached by 15/86 (median 6.8 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 82 | 82 | 3 | -19,761.54 |
| 7 days | 73 | 73 | 8 | -50,013.23 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 9 | 8.5 | 35 | 81.5 | 0.18% |
| frontier | 2 | 12 | 10 | 33 | 73.5 | 0.3% |
| industry | 2 | 16 | 18 | 32 | 40.5 | 0.18% |
| science | 2 | 8.5 | 10.5 | 34.5 | 105.5 | 0% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 109 × moveFleet: No discovered safe route to target.
- 15 × buildStarbase: System already has a starbase.

## m10-queue-three

Revision `d831236a4e` · sweep · three · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4 | 1 | 11.27 | 7 | 1 | 0% | 0% | 0 / 0 / 0 |
| 3 | 6 | 3 | 15.13 | 12 | 2.5 | 0% | 0% | 0 / 0 / 0 |
| 7 | 12.5 | 5.5 | 23.44 | 19.5 | 10 | 0% | 0% | 0 / 0 / 0 |
| 14 | 13 | 7.5 | 41.4 | 27.5 | 30 | 0% | 0% | 0 / 0 / 0 |
| 21 | 13 | 9 | 59.08 | 34.5 | 57 | 0% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 93.75% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 1.02 days among those reaching it).

The lab recorded 2,431 accepted orders, 136 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 66 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 29/66 (median 4.63 days among those reaching it). First material payback reached by 5/66 (median 7.33 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 58 | 58 | 0 | -16,353.79 |
| 7 days | 54 | 54 | 2 | -39,933.2 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 9 | 8 | 34.5 | 67 | 0% |
| frontier | 2 | 12 | 8 | 35.5 | 74 | 0.06% |
| industry | 2 | 8 | 7.5 | 34.5 | 65.5 | 0% |
| science | 2 | 16 | 13.5 | 33.5 | 57 | 0% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 121 × moveFleet: No discovered safe route to target.
- 15 × buildStarbase: System already has a starbase.

## m10-queue-eight

Revision `d831236a4e` · sweep · competitive · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 5 | 2 | 11.99 | 7.5 | 2 | 0% | 0% | 0 / 0 / 0 |
| 3 | 7 | 4 | 17.47 | 12 | 7.5 | 0% | 0% | 0 / 0 / 0 |
| 7 | 9 | 7.5 | 33.56 | 20 | 26.5 | 0.89% | 0% | 0 / 0 / 0 |
| 14 | 10.5 | 13 | 75.96 | 28 | 85 | 0.45% | 0% | 0 / 0 / 0 |
| 21 | 10.5 | 13 | 126.79 | 34 | 162.5 | 0.3% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 100% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 0.35 days among those reaching it).

The lab recorded 5,304 accepted orders, 177 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 95 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 43/95 (median 2.33 days among those reaching it). First material payback reached by 22/95 (median 4.87 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 95 | 95 | 7 | -28,279.12 |
| 7 days | 93 | 93 | 16 | -56,256.45 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 13 | 13 | 34.5 | 142 | 0.3% |
| frontier | 2 | 15 | 13 | 35 | 116.5 | 0.89% |
| industry | 2 | 11 | 13 | 35 | 193.5 | 0% |
| science | 2 | 9 | 12.5 | 33.5 | 168.5 | 0.36% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 151 × moveFleet: No discovered safe route to target.
- 26 × buildStarbase: System already has a starbase.

## m10-queue-mixed

Revision `d831236a4e` · sweep · mixed · rotation 0 · strategy mixed (rotation 0) · wars on · 80 requested systems · 6 countries per galaxy. Seeds 11, 23.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4.5 | 2 | 11.78 | 7 | 1 | 0% | 0% | 0 / 0 / 0 |
| 3 | 7.5 | 3 | 15.89 | 12 | 4 | 0% | 0% | 1 / 1 / 0 |
| 7 | 9.5 | 6 | 24.6 | 19 | 10 | 0% | 0% | 2 / 1 / 1 |
| 14 | 10 | 9.5 | 46.43 | 27.5 | 18.5 | 0% | 0% | 12 / 10 / 2 |

At the end, 12/12 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 86.88% of its systems claimed.

Second controlled system reached by 12/12 (median 0.07 days among those reaching it). Second colony reached by 12/12 (median 0.68 days among those reaching it).

The lab recorded 3,773 accepted orders, 164 rejected attempts and 31,181 country combat reports. Each battle can produce multiple reports.

Of 114 new colonies, 4 changed hands or were abandoned. First monthly surplus reached by 37/114 (median 2.32 days among those reaching it). First material payback reached by 17/114 (median 5.17 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 97 | 97 | 5 | -17,458.59 |
| 7 days | 58 | 56 | 9 | -43,174.24 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Activity | Countries | Systems | Tech | Warships | Shortage | Famine |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| three | 4 | 9.5 | 27.5 | 21 | 0.29% | 0% |
| regular | 4 | 15 | 26.5 | 17.5 | 0% | 0% |
| competitive | 4 | 11.5 | 28.5 | 28.5 | 0.54% | 0% |

Rotate the same seeds before attributing these differences to activity alone.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 6.5 | 7.5 | 27.5 | 27.5 | 0.36% |
| frontier | 2 | 8 | 7.5 | 27 | 44 | 0.45% |
| industry | 2 | 12.5 | 14.5 | 28.5 | 37.5 | 2.23% |
| science | 2 | 10.5 | 8 | 27.5 | 16 | 0.29% |
| security | 2 | 20.5 | 10 | 26.5 | 16.5 | 0% |
| diplomacy | 2 | 11.5 | 15.5 | 28 | 25 | 0.54% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 139 × moveFleet: No discovered safe route to target.
- 21 × buildStarbase: System already has a starbase.
- 4 × attackSystem: No discovered safe route to target.

## m10-queue-three compared with m10-queued

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | -0.5 | -1 | -0.54 | 0 | -0.5 | 0 | 0 |
| 3 | 8 | -1 | 0 | +0.08 | 0 | -1 | 0 | 0 |
| 7 | 8 | 0 | -1.5 | -2.52 | +0.5 | +0.5 | 0 | 0 |
| 14 | 8 | 0 | -3 | -6.06 | +1 | +0.5 | 0 | 0 |
| 21 | 8 | 0 | -0.5 | -10.89 | +1.5 | -15 | 0 | 0 |

## m10-queue-eight compared with m10-queued

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | 0 | 0 | +0.17 | 0 | +1 | 0 | 0 |
| 3 | 8 | 0 | +1 | +2.03 | 0 | +3 | 0 | 0 |
| 7 | 8 | -0.5 | +1 | +7.82 | +0.5 | +16 | +0.54 | 0 |
| 14 | 8 | +0.5 | +2.5 | +29.37 | +0.5 | +46 | +0.27 | 0 |
| 21 | 8 | +0.5 | +2 | +58.22 | +1 | +68 | +0.18 | 0 |

## Interpretation

- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.
- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.
- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.
- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.
