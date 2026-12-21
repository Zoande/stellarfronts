# Galaxy balance measurements

Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. Wars are cumulative counts across galaxies. Exposure is the share of elapsed time through that row.

Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.

## m4-peace-30

Revision `c49a97579c` · sweep · regular · rotation 0 · wars off · 48 requested systems · 4 countries per galaxy. Seeds 61, 73.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 3 | 1 | 12.37 | 10 | 1 | 0% | 0% | 0 |
| 3 | 4 | 1 | 18.9 | 16.5 | 1 | 0% | 0% | 0 |
| 7 | 5 | 1.5 | 38.13 | 25.5 | 4 | 0% | 0% | 0 |
| 14 | 5 | 1.5 | 63.95 | 32.5 | 4 | 42.53% | 5.45% | 0 |
| 21 | 5 | 1.5 | 57.48 | 35 | 1 | 61.39% | 25.06% | 0 |
| 30 | 5 | 1.5 | 50.56 | 36.5 | 1 | 72.66% | 37.67% | 0 |

At the end, 8/8 countries retained a colony, 1 had no mobile warships and 4 had an active famine. The typical galaxy had 47.92% of its systems claimed.

Second controlled system reached by 8/8 (median 0.07 days among those reaching it). Second colony reached by 4/8 (median 1.52 days among those reaching it).

The lab recorded 1,961 accepted orders, 5 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

Most frequent rejections

- 5 × moveFleet: No discovered safe route to target.

## m6-support-peace

Revision `b1f53dccc5` · sweep · regular · rotation 0 · wars off · 48 requested systems · 4 countries per galaxy. Seeds 61, 73.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 3.5 | 1 | 11.36 | 10 | 1 | 0% | 0% | 0 |
| 3 | 6 | 1.5 | 13.7 | 17 | 2 | 0% | 0% | 0 |
| 7 | 6 | 2 | 17.66 | 31 | 15.5 | 0% | 0% | 0 |
| 14 | 6 | 2 | 25.04 | 44.5 | 43.5 | 0% | 0% | 0 |
| 21 | 6 | 2 | 31.12 | 47 | 71.5 | 0% | 0% | 0 |
| 30 | 6 | 2 | 42.21 | 47 | 107.5 | 0% | 0% | 0 |

At the end, 8/8 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 53.13% of its systems claimed.

Second controlled system reached by 8/8 (median 0.07 days among those reaching it). Second colony reached by 8/8 (median 2.46 days among those reaching it).

The lab recorded 2,569 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m6-support-peace compared with m4-peace-30

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | 0 | 0 | -0.99 | 0 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | -5.33 | 0 | +1 | 0 | 0 |
| 7 | 8 | 0 | +0.5 | -20.16 | +6 | +8 | 0 | 0 |
| 14 | 8 | 0 | +0.5 | -39.99 | +11 | +35.5 | -42.53 | -5.45 |
| 21 | 8 | 0 | +0.5 | -28.62 | +12 | +70 | -61.39 | -25.06 |
| 30 | 8 | 0 | +0.5 | -22.4 | +10.5 | +106.5 | -72.66 | -37.67 |

## Interpretation

- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.
- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.
- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.
- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.
