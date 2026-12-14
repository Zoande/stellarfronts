# Galaxy balance measurements

Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. Wars are cumulative counts across galaxies. Exposure is the share of elapsed time through that row.

Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.

## m2-baseline-60

Revision `13f9c6354a` · sweep · regular · rotation 0 · strategy original (rotation 0) · wars on · 48 requested systems · 4 countries per galaxy. Seeds 41.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 2 | 1 | 12.32 | 10 | 1 | 0% | 0% | 0 |
| 3 | 6 | 2 | 18.75 | 16 | 2 | 7.5% | 0% | 0 |
| 7 | 6 | 2 | 28.92 | 19.5 | 3.5 | 48.27% | 8.04% | 0 |
| 14 | 6 | 2 | 27.48 | 21.5 | 0.5 | 73.68% | 37.05% | 0 |
| 21 | 6 | 2 | 27.81 | 24.5 | 0.5 | 82% | 45.65% | 0 |
| 30 | 6 | 2 | 43.2 | 26.5 | 0.5 | 85.19% | 46.06% | 0 |
| 45 | 6 | 2 | 38.26 | 31.5 | 0.5 | 89.77% | 53.29% | 0 |
| 60 | 6 | 2 | 36.77 | 34 | 0.5 | 92.03% | 56.63% | 0 |

At the end, 4/4 countries retained a colony, 2 had no mobile warships and 2 had an active famine. The typical galaxy had 45.83% of its systems claimed.

Second controlled system reached by 4/4 (median 0.28 days among those reaching it). Second colony reached by 4/4 (median 2.15 days among those reaching it).

The lab recorded 1,910 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m6-frontier-60

Revision `2fb7351a8e` · sweep · regular · rotation 0 · strategy original (rotation 0) · wars on · 48 requested systems · 4 countries per galaxy. Seeds 41.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 2.5 | 1 | 11.41 | 10 | 1 | 0% | 0% | 0 |
| 3 | 6 | 2 | 14.56 | 17 | 3 | 0% | 0% | 0 |
| 7 | 6 | 2.5 | 22.11 | 33.5 | 19 | 0% | 0% | 0 |
| 14 | 6 | 6.5 | 40.51 | 47 | 45 | 0% | 0% | 0 |
| 21 | 6 | 9 | 61.21 | 47 | 71.5 | 0% | 0% | 0 |
| 30 | 6 | 9 | 86.71 | 47 | 105 | 0% | 0% | 0 |
| 45 | 6 | 9 | 131.96 | 47 | 163.5 | 0% | 0% | 0 |
| 60 | 6 | 9 | 185.03 | 47 | 223.5 | 0% | 0% | 0 |

At the end, 4/4 countries retained a colony, 0 had no mobile warships and 0 had an active famine. The typical galaxy had 45.83% of its systems claimed.

Second controlled system reached by 4/4 (median 0.07 days among those reaching it). Second colony reached by 4/4 (median 1.85 days among those reaching it).

The lab recorded 3,028 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m6-frontier-60 compared with m2-baseline-60

Matched 1 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 4 | 0 | 0 | -0.97 | 0 | 0 | 0 | 0 |
| 3 | 4 | 0 | 0 | -4.02 | +3.5 | 0 | -7.5 | 0 |
| 7 | 4 | 0 | +1 | -6.81 | +13.5 | +14 | -48.27 | -8.04 |
| 14 | 4 | 0 | +4.5 | +8.31 | +25.5 | +41.5 | -73.68 | -37.05 |
| 21 | 4 | 0 | +7 | +18.24 | +22.5 | +70.5 | -82 | -45.65 |
| 30 | 4 | 0 | +7 | +25.71 | +20.5 | +105 | -85.19 | -46.06 |
| 45 | 4 | 0 | +7 | +77.81 | +15.5 | +163 | -89.77 | -53.29 |
| 60 | 4 | 0 | +7 | +129.2 | +13 | +223 | -92.03 | -56.63 |

## Interpretation

- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.
- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.
- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.
- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.
