# Galaxy balance measurements

Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. Wars are cumulative counts across galaxies. Exposure is the share of elapsed time through that row.

Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.

## m3-controls

Revision `3adc7f436e` · monthly · regular · rotation 0 · wars on · 48 requested systems · 4 countries per galaxy. Seeds 41, 53.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 2 | 1 | 12.3 | 10 | 1 | 0% | 0% | 0 |
| 3 | 2 | 2 | 18.67 | 15 | 4 | 2.78% | 0% | 0 |
| 7 | 2 | 2 | 28.56 | 19 | 5 | 41.92% | 0% | 0 |
| 14 | 2 | 2 | 28.29 | 21.5 | 1 | 70.72% | 36.82% | 0 |

At the end, 8/8 countries retained a colony, 3 had no mobile warships and 5 had an active famine. The typical galaxy had 29.17% of its systems claimed.

Second controlled system reached by 7/8 (median 0.28 days among those reaching it). Second colony reached by 6/8 (median 1.02 days among those reaching it).

The lab recorded 1,290 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m4-forecast-14

Revision `4292d48ac1` · monthly · regular · rotation 0 · wars on · 48 requested systems · 4 countries per galaxy. Seeds 41, 53.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 2 | 1.5 | 12.47 | 10 | 1 | 0% | 0% | 0 |
| 3 | 2 | 2 | 18.44 | 15 | 2 | 7.92% | 0% | 0 |
| 7 | 2 | 2 | 30.9 | 18.5 | 4 | 42.52% | 0% | 0 |
| 14 | 2 | 2 | 27.95 | 21.5 | 1 | 71.14% | 35.98% | 0 |

At the end, 8/8 countries retained a colony, 3 had no mobile warships and 6 had an active famine. The typical galaxy had 29.17% of its systems claimed.

Second controlled system reached by 7/8 (median 0.28 days among those reaching it). Second colony reached by 5/8 (median 0.63 days among those reaching it).

The lab recorded 1,349 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m4-plans-14

Revision `ee2a533fda` · monthly · regular · rotation 0 · wars on · 48 requested systems · 4 countries per galaxy. Seeds 41, 53.

| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 1 | 10 | 6 | 1 | 0% | 0% | 0 |
| 1 | 2 | 1.5 | 12.54 | 10 | 1 | 0% | 0% | 0 |
| 3 | 3 | 2 | 19.26 | 17 | 1 | 0% | 0% | 0 |
| 7 | 4 | 2 | 41.87 | 26 | 5 | 0% | 0% | 0 |
| 14 | 4 | 2 | 73.31 | 33.5 | 7 | 27.05% | 0% | 0 |

At the end, 8/8 countries retained a colony, 1 had no mobile warships and 3 had an active famine. The typical galaxy had 32.29% of its systems claimed.

Second controlled system reached by 7/8 (median 0.07 days among those reaching it). Second colony reached by 7/8 (median 0.66 days among those reaching it).

The lab recorded 916 accepted orders, 0 rejected attempts and 0 country combat reports. Each battle can produce multiple reports.

## m4-forecast-14 compared with m3-controls

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | -0.01 | 0 | 0 | 0 | 0 |
| 7 | 8 | 0 | 0 | -0.01 | 0 | -0.5 | +0.06 | 0 |
| 14 | 8 | 0 | 0 | -1.02 | 0 | -0.5 | +0.42 | 0 |

## m4-plans-14 compared with m3-controls

Matched 2 galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.

| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 | 8 | 0 | 0 | +0.06 | 0 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | +0.2 | +1 | 0 | -2.78 | 0 |
| 7 | 8 | 0 | 0 | +9.42 | +8 | 0 | -41.92 | 0 |
| 14 | 8 | 0 | 0 | +33.48 | +12 | +5 | -40.51 | -26.96 |

## Interpretation

- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.
- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.
- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.
- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.
