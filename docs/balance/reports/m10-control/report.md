# Galaxy balance measurements

Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. The last column counts wars started, ended and still active across all galaxies. Exposure is the share of elapsed time through that row.

Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.

## m7-payback

Revision `8891a4b2a9` · sweep · regular · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4 | 2 | 11.82 | 7 | 1 | 0% | 0% | 0 / 0 / 0 |
| 3 | 8.5 | 2 | 14.85 | 12 | 6.5 | 0% | 0% | 0 / 0 / 0 |
| 7 | 12 | 3 | 22.93 | 19.5 | 21 | 0% | 0% | 0 / 0 / 0 |
| 14 | 12 | 5.5 | 42.46 | 27.5 | 46 | 0% | 0% | 0 / 0 / 0 |
| 21 | 12 | 9 | 64.35 | 34.5 | 65.5 | 0% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 97.92% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 0.65 days among those reaching it).

The lab recorded 2,697 accepted orders, 154 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 56 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 11/56 (median 3.67 days among those reaching it). First material payback reached by 4/56 (median 14.55 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 48 | 48 | 0 | -12,569.84 |
| 7 days | 32 | 32 | 0 | -60,576.91 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 9 | 8 | 34.5 | 71 | 0% |
| frontier | 2 | 13.5 | 7 | 37 | 66 | 0% |
| industry | 2 | 12 | 9 | 34.5 | 63 | 0% |
| science | 2 | 12.5 | 8 | 33.5 | 65.5 | 0% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 141 × moveFleet: No discovered safe route to target.
- 13 × buildStarbase: System already has a starbase.

## m10-three

Revision `1ce51cdd04` · sweep · three · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4 | 1 | 11.3 | 7 | 1 | 0% | 0% | 0 / 0 / 0 |
| 3 | 7 | 2 | 14.54 | 12 | 3 | 0% | 0% | 0 / 0 / 0 |
| 7 | 12 | 3 | 22.07 | 19.5 | 15 | 0% | 0% | 0 / 0 / 0 |
| 14 | 12 | 4.5 | 38.94 | 27 | 33 | 0% | 0% | 0 / 0 / 0 |
| 21 | 12 | 8 | 54.87 | 34.5 | 49.5 | 0% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 100% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 1.02 days among those reaching it).

The lab recorded 2,092 accepted orders, 109 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 50 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 9/50 (median 3.73 days among those reaching it). First material payback reached by 2/50 (median 11.19 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 40 | 40 | 0 | -10,804.61 |
| 7 days | 31 | 31 | 1 | -27,506.67 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 13.5 | 9 | 35.5 | 50 | 0% |
| frontier | 2 | 9.5 | 6 | 34 | 49.5 | 0% |
| industry | 2 | 15 | 6 | 34.5 | 48.5 | 0% |
| science | 2 | 10 | 8 | 31 | 50.5 | 0% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 88 × moveFleet: No discovered safe route to target.
- 21 × buildStarbase: System already has a starbase.

## m10-eight

Revision `e8afa2ce0f` · sweep · competitive · rotation 0 · strategy mixed (rotation 0) · wars off · 48 requested systems · 4 countries per galaxy. Seeds 67, 79.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 / 0 / 0 |
| 1 | 4.5 | 2 | 11.94 | 7.5 | 2.5 | 0% | 0% | 0 / 0 / 0 |
| 3 | 10 | 3 | 15.7 | 13 | 10 | 0% | 0% | 0 / 0 / 0 |
| 7 | 11.5 | 4 | 24.94 | 19 | 46.5 | 0% | 0% | 0 / 0 / 0 |
| 14 | 11.5 | 7 | 55.63 | 29 | 106 | 0% | 0% | 0 / 0 / 0 |
| 21 | 11.5 | 10.5 | 100.98 | 35 | 161.5 | 0% | 0% | 0 / 0 / 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 95.83% of its systems claimed.

Second controlled system reached by 8/8 (median 0.09 days among those reaching it). Second colony reached by 8/8 (median 0.35 days among those reaching it).

The lab recorded 4,354 accepted orders, 136 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Of 78 new colonies, 0 changed hands or were abandoned. First monthly surplus reached by 29/78 (median 3.8 days among those reaching it). First material payback reached by 13/78 (median 6.25 days among those reaching it).

| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |
| --- | ---: | ---: | ---: | ---: |
| 3 days | 67 | 67 | 1 | -15,843.76 |
| 7 days | 53 | 53 | 7 | -41,501.51 |

Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.

| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| balanced | 2 | 8 | 7 | 36 | 144.5 | 0% |
| frontier | 2 | 17.5 | 12 | 34 | 57 | 0% |
| industry | 2 | 11.5 | 13.5 | 33 | 163.5 | 0% |
| science | 2 | 9 | 10.5 | 35.5 | 171 | 0% |

Rotate strategies independently of visits before attributing results to a particular strategy.

Most frequent rejections

- 129 × moveFleet: No discovered safe route to target.
- 7 × buildStarbase: System already has a starbase.

## m10-three compared with m7-payback

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | 0 | -1 | -0.54 | 0 | 0 | 0 | 0 |
| 3 | 8 | -1.5 | 0 | -0.28 | 0 | -3 | 0 | 0 |
| 7 | 8 | 0 | 0 | -0.77 | 0 | -6 | 0 | 0 |
| 14 | 8 | 0 | 0 | -3.75 | -1 | -12 | 0 | 0 |
| 21 | 8 | 0 | -1 | -6.94 | -0.5 | -15.5 | 0 | 0 |

## m10-eight compared with m7-payback

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | +1 | 0 | +0.16 | 0 | +1.5 | 0 | 0 |
| 3 | 8 | +1.5 | 0 | +0.85 | +1 | +5.5 | 0 | 0 |
| 7 | 8 | 0 | +1 | +2.49 | +0.5 | +30.5 | 0 | 0 |
| 14 | 8 | 0 | +2 | +12.11 | +1 | +65.5 | 0 | 0 |
| 21 | 8 | 0 | +4 | +34.8 | 0 | +90.5 | 0 | 0 |

## Interpretation

- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.
- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.
- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.
- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.
