# Balance experiments

## Initial reference on main

Revision `56791536998faaac0f83d9650d159d3c869e651b`, Node 24, Linux. See [measurements and archives](benchmarks/main-5679153/). These pre-fix runs include spurious technologies on restoration. Use them for diagnostics and speed comparisons only.

```sh
npm run ai:simulate -- active --stars 500 --countries 15 --active 15 --days 30 --seed 42 --allow-wars true --out ../opening
node --cpu-prof --cpu-prof-dir=.. --cpu-prof-name=opening.cpuprofile --import tsx server/simulation-cli.ts active --stars 500 --countries 15 --active 15 --days 6 --seed 42 --allow-wars true --checkpoint ../opening/final.checkpoint.json --out ../continued
npm run ai:simulate -- calibrate --out ../calibration.json
```

- The opening took 50.8 seconds for 30 **game days**, equivalent to 12 real minutes. The generator placed 422 systems. All 133 orders were accepted. There were 110 steps, 80 bounded by travel. Timings include setup and recording. Calibration overlapped part of the opening run.
- In the six-day continuation, 13 intervals took 10.5 seconds including setup and profiling. Intelligence refresh is a major cost. Inclusive CPU counts overlap.
- Over the one-game-day calibration fixtures, maximum absolute stockpile error was 0.238 units. The combat fixture used all 240 ticks on both schedules and produced identical ship health and combat reports. Long-run equivalence is untested.
- Fresh production states had six technologies. A save round trip raised this to 13, including all three advanced hulls. A controlled near-completion fixture reached 1,200/1,200 field biochemistry points and stayed incomplete for 720 further hourly research updates.

Each tar.gz contains the full synthetic lab output including checkpoints and viewer. Extract locally into a new directory with `tar -xzf opening.tar.gz`. SHA-256 files verify the compressed archives, raw profile and calibration. The short Markdown findings are also available without extraction.

## M0 research regressions

The five cases in `server/tests/research-progression.test.ts` failed before the fix and passed afterward. The initial template library implied six extra technologies. The upgraded starting capital accounted for a seventh. Records already written with these unlocks retain them because they are indistinguishable from earned progression. Fresh factions begin with the six default technologies in both environments.

The mixed funding test positions a real research project half a passive share below the active completion threshold. The full catalog test uses a fixed synthetic rate of 10 per game hour to exercise auto-selection and caps. This verifies completion, not campaign pacing.

[Corrected starting line](benchmarks/m0/findings.md) at `f0ee685`. The same opening command with a new output directory ran 110 steps in 48.3 seconds (including setup and recording), 133 accepted orders and no rejections. Six starting technologies per country. The [full archive](benchmarks/m0/opening.tar.gz) includes the command stream, exact starting and ending checkpoints and state digests. All 497 server tests passed.

## M1 matched openings

See [benchmarks and recovery instructions](benchmarks/m1/). All durations include setup and logging unless specified. Each run uses 422 systems, 15 active countries, war declarations enabled, adaptive steps, seed 42, 30 game days.

| Revision | Change | Seconds | Orders and final checkpoint vs M0 |
| --- | --- | ---: | --- |
| f0ee685 | M0 reference | 48.3 | reference |
| 4fb836b | Shared spatial indexes | 44.0 | byte identical |
| 340b62e | Dormant worlds and market flow reuse | 40.1 | byte identical |
| 227cec9 | Reuse unchanged intelligence disclosures | 26.1 | byte identical |
| 150b264 | Typed player-visible planner subset | 22.4 | byte identical |
| 8aa7804 | Tactical profiles, local targets, idle MIA | 21.8 | byte identical |

This is a 2.2× improvement on this opening, including fixed setup and recording. A single opening does not predict a 600-year campaign. For example, at the end of this run a missing fleet kept combat busy in a peaceful galaxy. The median time for that specific combat-day fixture fell from 45.0 to 0.53 ms. The full opening spent little time in this state. Production-cadence battles still use the same substeps.

The component benchmark reads the M0 final checkpoint. Run `npm run balance:bench -- --rounds 8 --checkpoint ../m0-opening/final.checkpoint.json --out ../components.json`. All-faction planning input construction in the last benchmark took 52.3 ms vs 127.4 ms for the full compact diagnostic views. The planner tests compare every exposed value, episode state and controller orders after contact and loss of visibility. Keep these full diagnostic views for forensics.

## M2 accuracy and first economic controls

[How to run and recover a batch](LAB.md). Sources and inputs are in each batch manifest. Node 24.22.3. Source `4acff83` for the first pilots, unchanged executable code at `13f9c63`. Runs overlap other workers. Treat wall times as descriptive.

- [Seed 31, 10 systems requested, 2 countries](runs/m2-short-tick/) over three game days. The production interval used 720 updates in 7.79 seconds. [Adaptive](runs/m2-short-adaptive/), [monthly](runs/m2-short-monthly/) and [sweep](runs/m2-short-sweep/) each used three updates. All seven orders and final populations matched. The largest stockpile deviation was 0.1433 minerals.
- Over one game year on the same small seed, [adaptive](runs/m2-year-adaptive/) used 367 updates. [Monthly](runs/m2-year-monthly/) used 20. [Sweep](runs/m2-year-sweep/) used six. The seven orders matched. Maximum absolute differences against adaptive reached 46.25 and 100.69 resource units respectively, and 65,189 and 200,506 people on populations over ten billion.
- [Two mixed 6-country pilots](runs/m2-pilot/) used 168 steps each for two real days. At seed 11, [monthly](runs/m2-monthly/) used 521 steps. Five countries finished with the same system count. Seat 4 ended with four systems at monthly vs two in sweep and showed no sustained shortages at monthly vs around 41% in sweep. This divergence is material. Use sweep for screening and rerun promising settings and sensitive contrasts with finer schedules.
- A simulated interruption and partial final write in `server/tests/balance-experiment.test.ts` reproduced the complete uncompressed trajectory and final state. The same test checks that changing sample and checkpoint frequency leaves the simulation unchanged. All 502 server tests at the end of M1 passed.

[First wartime performance diagnosis](benchmarks/m2/). [Interrupted controls](runs/m2-baseline-14/) preserve their checkpoints. The tactical transit fix changes gameplay when combat takes over navigation. It applies to the actual game as well as simulations.

## M3 initial controls

[First 60-day control and two finer 14-day controls](reports/m3-initial/report.md) with [full distributions and differences](reports/m3-initial/metrics.json.gz). These use four regular check-ins per real day. The 60-day control finished in 201 seconds with 1,910 accepted orders and no rejected attempts. All four ended with a single ship. Famine affected every country. For seed 41 on both schedules, the median number of completed technologies was 21.5 by day 14. In the two monthly runs the median country spent 70.7% of the first 14 days in shortage and 36.8% with at least one world in famine. These are baseline failures to address.

### M3 controls and M4 economic planning

- The [slow transit control](runs/m2-transit-14/) completed seed 11 in 959.8 seconds. Removing repeated retreats reduced it to 88.1 seconds in the [corrected mixed control](runs/m3-mixed-14/). These are different campaigns after the first changed retreat. They demonstrate the practical cost of the old behavior.
- The [standard map opening](runs/m3-standard-open/) recorded 43 rejected movement orders and five unaffordable purchases. The [continuous control](runs/m3-continuous/) rejected 75 purchases in one real day on seed 41. The [new forecast and quantity pricing](runs/m4-quotes-continuous/) had 378 accepted and zero rejected orders. Tests compare predicted production and purchase costs with ordinary player commands.
- [Matched monthly runs](reports/m4-economic/report.md) over 14 real days on two four-seat maps, regular visits. Fixing forecast inputs and prices alone left median shortage exposure near 71%. Adding development plans, queues, workers, growth and funding brought it down to 27.05%, from 70.72% originally. Median mobile warships rose from one to seven. Seven of eight empires colonized. Three still ended with famine. The [plan run](runs/m4-plans-14/) had zero rejected orders, 916 accepted and no war.
- Inspecting seed 53 seat 0 at day 14 showed a 74.48B homeworld with 45.62B unemployed and a published capacity of 48.88B. The previous growth curve stayed positive even at twice the nominal capacity. Population and labor supply affect all ship budgets, so test developed capacity before tuning strategic decisions. The new economic planner is a starting point for the next comparisons.

## M6 developed capacity and colony pacing

[Monthly 14-day comparison](reports/m6-frontier/report.md) on seeds 41 and 53. Adding a local growth limit tied to supported jobs and housing brought the median time in shortage down from 27.05% to zero. A separate [30-day peace comparison](reports/m6-peace/report.md) on two other four-country maps used the faster sweep schedule. All eight empires still had a colony in both versions. Median time in shortage fell from 72.66% to zero and time in famine fell from 37.67% to zero.

A completed colony ship stayed in the reinforcement ledger after successful settlement. Clearing the consumed ship let one country in the [unrestricted settlement run](runs/m6-settlement/) reach 13 planets by day 10. Several were very small. The [paced settlement run](runs/m6-frontier/) uses known habitability, affordability and the number of people already in work to decide how many young worlds to support concurrently. These checks guide the AI. Players can choose a different pace.

- Eight countries in two galaxies reached their first new colony at a median of 1.14 days. They held 2–8 worlds each by day 14 with 37.97 billion people at the median. No sampled shortages, famine or rejected orders. No combat either. Only about a third of systems were claimed.
- Seven of eight countries completed all 47 technologies by day 14, including the six starting technologies. Mobile warship count reached a median of 45.5. This leaves little progression and says nothing about the ships' effectiveness. Test the strategic controller and tune research and using unlocks together.

### Mature galaxy replays

Use `npm run balance:replay -- --input docs/balance/runs/m6-support-peace/seed-73 --game-days 3600 --out <new-directory>` to replay the fleet case. For the other case use `m6-settlement/seed-41` for 1,800 game days. The replay starts from a saved simulation. For each column all three revisions have identical starting, order and ending digests in `replay.json`. The two cases use different schedules and durations. Each cell links the CPU sample, orders and final state. Node 24, one timed run per cell, both fixtures run concurrently. Short-run times include JIT costs.

| Revision | 364 ships on day 30, sweep | 33 worlds on day 10, monthly |
| --- | ---: | ---: |
| ab89c2f | [9.28 s](benchmarks/late-fleet/) | [15.84 s](benchmarks/late-settled/) |
| fe89baf | [3.84 s](benchmarks/late-fleet-v2/) | [7.98 s](benchmarks/late-settled-v2/) |
| 3c6e12c | [3.45 s](benchmarks/late-fleet-v3/) | [5.90 s](benchmarks/late-settled-v3/) |

The second row reuses costs, habitability and routes within a calculation. The third combines adjacent weekly loops while retaining the weekly growth calculation in monthly and ordinary play. It avoids recalculating other planets when one recruits crew or makes partial progress on a technology. A fresh unlock still updates the economy. Verify campaigns on more than these two fixtures.

## M5 priorities, scouting and conflict

Six [research strategies](../../server/game/active-policy.ts) choose goals and trace prerequisites using normal research orders. Strategy rotation is independent of visits and geography. [Four-day trial](runs/m5-priorities/). A shortened route and memory of failed targets reduced rejected movement orders on the [large opening](runs/m6-frontier-standard/) from 88 to 3 in the [scouting trial](runs/m5-scout/). The new local nebula entrance rule applies equally to players and controllers. Hidden destinations remain unknown.

On 48-star monthly seeds 41 and 53, the [exploration run](runs/m5-exploration/) encountered 472 rejected commands. After saving for upcoming drains, backing off unavailable outpost locations and handling commercial agreements, the [cooperation run](runs/m5-cooperation/) had 117. All eight avoided measured depletion. Both runs had zero wars, so this is an economic comparison. Seed 53 seat 1 could previously save indefinitely for a farm it could never buy. Compare the same late position [before](benchmarks/failure-53-control/) and [after](benchmarks/failure-53-buffered/) the recovery change.

The [mixed schedule test](runs/m5-navy-mixed/) stalled during a battle on seed 11. Returning fleets had stored months of missed attacks. A newly eligible mount now fires within the current substep while respecting future readiness. **Do not use the earlier wars as balance evidence.** The [day 8 fixture](benchmarks/m5-contact-8/) passed [day 9](benchmarks/m5-contact-day9/). A [fresh paired rerun](runs/m5-navy-retest/) using the earlier AI with only that combat fix completed both fortnights and all 15 wars ended. Four of twelve countries had no inhabited worlds at the end. In the later coarse schedules, wartime movement stops one tick before arrival so fleets cannot fight throughout their approach. This changes outcomes and requires fresh controls.

## M6 overflow and movement

The [soft capacity run](runs/m6-pressure/) supersedes the earlier hard birth limit. At full support, natural growth has 25% of its base pressure multiplier, falling to about 7.4% at 105% and below 1% at 110%. Births cease at 115%. Existing residents survive lost support. Only under-capacity destinations with compatible work may accept migrants. Crowding prioritizes those seeking work and gives employed residents additional reason to move. Food supply, work locks, habitability, intake, rights, wars and treaties still apply.

The [first autonomous pact](runs/m6-pact/) revealed two separate problems. Players could not grant rights to the partner's founding species until after the first arrival. Now, an active pact makes the founding species eligible for local rights in Society. Both sides must explicitly grant free movement. Four normal rights orders in seed 53 enabled 23.805 billion cross-border moves over 140 game years. This is a count of moves, including repeat journeys. The monthly census also exposed an older bug. Growth traits redistributed the entire population on every birth tick, replacing most of one species in less than a real day. Revision 0d03f7a divides only new births. Treat earlier mixed-species demographics as invalid.

### Another performance check

On a [peaceful day 10 checkpoint](benchmarks/m8-peace-input/) opposing fleet pushes exactly cancelled, keeping the combat loop busy. Comparing net displacement after all interactions reduced that replay from 108.51 to 11.24 seconds under shared load. Initial, order and final game hashes matched.

## M7 openings

The [map audit](../../server/balance/openings.ts) measures each empire before its first decision. Repeat with `npm run balance:openings -- --start 100 --maps 24 --stars 80 --countries 6 --out work/survey`. "Short" means starting reserves divided by the current deficit gives less than nine real hours, holding everything else constant. A candidate is an uninhabited world at 50 or better effective habitability in the home system or a neutral system within two jumps. The survey has access to true map data. A controller still has to discover, afford and reach the site.

| Survey | Seats | Goods deficit | Short | No candidate |
| --- | ---: | ---: | ---: | ---: |
| [Original, seeds 100–123](openings/m7-natural/) | 144 | 96 | 2 | 5 |
| [Native species on their homeworld](openings/m7-habitat/) | 144 | 4 | 0 | 4 |
| [Smaller ideal climate premium](openings/m7-premium/) | 144 | 17 | 0 | 4 |
| [Spacing and connectivity](openings/m7-connected/) | 144 | 14 | 0 | 0 |
| [Held out, 321–352](openings/m7-unseen/) | 192 | 33 | 0 | 0 |
| [Large, 501–515](openings/m7-500/) | 225 | 33 | 0 | 0 |

Generated founding species previously missed homeworld benefits keyed to the literal ID "human". Preserve the original native species after conquest. Above 80 habitability, half the production, living cost and happiness bonuses now apply. This keeps beneficial terrain desirable while limiting the combined advantage. Median opening goods fell from +24 to +4.5 on the first 24 maps.

The first [spacing pass](openings/m7-spaced/) left seat 4 on map 123 cut off. Every star is now reachable from each of the 561 tested starts, with rival capitals at least three jumps apart. Dense maps can require closer neighbors. Existing galaxies retain their saved connections and homes. The 500-star setting generated **404–430** stars under the existing minimum spacing constraint. One capital started with 10 billion residents and support for 9.5 billion. Overflow is permitted.

The [14-day premium trial](runs/m7-premium-14/) ran before the new placement rules. All eight countries maintained supplies. Median first colony was at 0.7 days and median alloy reserves reached 88,540. Three wars started on seed 41 and four on seed 53. All seven had ended by the final sample. These campaigns predate the movement fix. Use their stockpile figures as a starting observation only.

## M8 early research trials

Using the original 41 non-starting technologies, the [first science trial](runs/m8-discovery/) applied diminishing returns to monthly research before political multipliers. It retained the old mixed-species bug. The [corrected census](runs/m8-census/) replayed seed 53 after the births fix. Ten wars started and ended during this run. Its four regular players had median research completion of 45.1% on day 14, 61% on day 21 and 75.6% on day 30. All four unlocked battleships between days 19.2 and 29.6. By day 30, 12 of 31 worlds were above local support. There had been 42.54 billion international moves and 24.20 billion moves from crowded worlds, including domestic relocation. The two categories overlap. Rejections included orders issued to fleets already destroyed. A later change clears losses for their owner while retaining stale foreign contacts.

## M9 movement correction

A [day 11 position](benchmarks/m7-orbit-input/) from the habitability trial put an attacking fleet at the exact center of an enemy outpost. A normal tactical step of 0.034 fell inside the 0.05 arrival tolerance regardless of remaining distance. In [36 game days](benchmarks/m7-orbit-stuck/) the fleet registered no further contact and remained stuck. After [checking distance to destination](benchmarks/m7-orbit-mobile/) the same eight orders recaptured the base for seat 3, losing one ship. [Reusing stable profiles](benchmarks/m7-orbit-fast/) reduced the corrected replay from 4.27 to 3.00 seconds, matching the command and state hashes. Times on a shared machine are indicative. Discard pre-fix combat outcomes for cost tuning.

## Trade and the cost of rebuilding

The [market audit](benchmarks/market/) splits each side of an otherwise closed trade over different numbers of orders. At a 5% fee, **121 of 384** inventory-neutral round trips earned energy under the original endpoint estimate. Integrating across the sloped price curve and its bounds reduced this count to **zero**. It still costs more to buy a scarce commodity and there is still a fee on each side.

[Mixed activity, 80 requested stars](runs/m7-maneuvers/) produced 11 declarations, ten settlements and one ongoing war over seeds 11 and 23 by day 14. All 12 countries held at least one inhabited world. This used the approximate sweep profile. In [regular activity, 48 stars](runs/m7-ledger/) four wars began and two were still in progress at day 14. These counts come from accepted orders and the final war list. Final war lists alone miss wars that ended.

All eight regular players learned destroyer hulls, yet none ordered one. The automatic template required three additional optional unlocks. A [design survey](benchmarks/destroyer-designs/) checked starter equipment combinations before enabling a basic template at hull unlock. It leaves specialist designs available. [Repeating the regular campaigns](runs/m8-line/) produced destroyer orders from six of eight players. It also exposed a supply failure for one country on seed 53.

Two separate losses impaired rebuilding.

- In the [silent shipyards replay](benchmarks/m8-silent/) from seed 23, a country counted 16 destroyed hulls as incoming reinforcements. A first missing entry on the current roster starts a check. A second check after a game day releases an unreported loss while retaining actual construction queues. [Both affected countries](benchmarks/m8-rebuild/) ordered colony ships.
- In the [lost shipyard replay](benchmarks/m8-yard-held/) from seed 53, country 0 had three colonies and no ships. Old station reports prevented it from looking for a new yard. [The first replacement](benchmarks/m8-yard-restored/) fell to another country. [The inland rule](benchmarks/m8-yard-inland/) still counted remembered neighbors as controlled. Using the current station roster for supply [restored construction](benchmarks/m8-yard-supplied/) on system 38, followed by a construction ship order.

These are short replays from the same initial conditions within each comparison. They show that a recovery action is possible. Full campaigns are still needed to measure long-term success.

### Finance, shortages and tactical costs

On [the day-nine supply failure](benchmarks/m8-short-input/), repeated sales and purchases of individual ingredients left a project unfinished. Its owner still had no food, minerals or goods [8,500 game days later](benchmarks/m8-short-control/). Pricing all missing inputs at once and protecting the inventory between visits [funded the project](benchmarks/m8-short-supplies/). Final monthly food, minerals, energy, goods and alloy balances were +97, +37, +47, +15 and +90. Use the same input to compare [original](benchmarks/m8-front-original/), [cached sensor permissions](benchmarks/m8-front-roots/) and [field freshness checks](benchmarks/m8-front-status/). For 1,200 days, all 37 orders and the final world digest matched. Times were 43.1, 30.5 and 32.2 seconds with concurrent load. A separate [orbital encounter](benchmarks/pursuit/) reproduced two fleets accidentally retreating in the same direction. Using opposite directions at exact overlap restored contact.

Across seeds 41 and 53, four daily visits, monthly accounting and wars enabled, one player spent 27% of the [14-day run](runs/m8-receipts/) in shortage. With [multi-input financing](runs/m8-procurement/), all eight retained colonies, all six wars ended and no shortage was sampled. Changes in orders affect wars and colony choices, so the isolated replay is stronger evidence of the financing mechanism.

The [normal 100 ms tick check](benchmarks/shortages/) emptied goods stocks in 30 economies. Six had a deficit. Previously, converting only one side of the ratio to a monthly rate made all six register full severity. Now each penalty builds at the fraction of consumption left unmet. Other changes in this section predate that correction.

### Settlement and research controls

On [one peaceful 60-day map](runs/m8-civic/) the median shares of the 41 non-starting technologies at days 7, 14, 21, 30 and 45 were 30%, 54%, 70%, 91% and 100%. Median destroyer, cruiser and battleship unlocks were at 8.4, 12.5 and 20.5 days. The last technologies finished from 32 to 36 days. At the end, 41 of 56 inhabited planets exceeded support. About 71.1 billion of 158.8 billion cumulative moves originated above capacity. These are moves over 600 game years. This map had no international migration and cannot validate the treaty effect.

[First city staffing](benchmarks/founders/) compared 420 new colony configurations. A city could take all workers out of the founding service jobs, reducing stability from 56 to 6 at 80 habitability in one case. A job lock kept stability near 56. The AI now tests that option before placing the order. The [settlement ledger](../../server/balance/settlements.ts) values income at reference market prices, charges local construction and a standard colony ship, and excludes research, travel, shared outposts and strategic value. Colonies that once repaid these costs can subsequently reinvest and turn negative again.

- [Four visits per day before the lock](runs/m7-payback/) saw 26 of 32 new colonies old enough for a seven-day observation receive construction. Four of 56 new colonies had repaid their costs by day 21.
- [After the lock](runs/m7-staffing/), 65 of 68 such colonies received construction. Thirteen of 91 repaid costs, while two of eight countries encountered shortages. The denominator grew because expansion was faster.
- [After permitting two funded ship orders](runs/m10-queued/), all 73 new colonies old enough for a seven-day observation received construction. Eight had covered costs by age seven days. The fleet median reached 79 mobile combat hulls, up from 48.5. Three of eight countries had a shortage. These two maps are useful for diagnosis, with too few observations to estimate typical player outcomes.

## Visit frequency and new colonies

The [capacity comparison](reports/m10-capacity/report.md) uses seeds 67 and 79 with peace enforced. At day 21 the median country had 57, 79 and 162.5 mobile combat ships at three, four and eight visits per day respectively. Median populations were 59, 70 and 127 billion. Technology counts including starters were 34.5, 32.5 and 34. Frequent visitors still have a large material advantage. A [mixed war check](runs/m10-queue-mixed/) had 12 declarations and ten settlements over 14 days. All 12 retained worlds.

The [founder survey](benchmarks/founders/) varied staffing, habitability and how much of a settlement's service capacity comes from headquarters. On a world with 500 million inhabitants and 80% habitability, a first city could take stability from 56.4 to 5.6. Providing 250 of the existing 375 service units directly through headquarters kept it at 53.3 with the same full-staff budget. In the [matched 21-day rerun](runs/m7-prefab/) the median seven-day balance improved from −50,013 to −28,550 in reference market value. Nineteen of 77 new worlds repaid their founding costs by day 21. None of the eight countries had a shortage.

Two [held-out maps](runs/m7-fresh/) with 48 stars, four regular visitors each, peace and sweep steps ran for 30 days. All eight settled within 2.2 days and avoided shortages. Median research completion excluding starters reached 32.9%, 53.7%, 69.5% and 87.8% at days 7, 14, 21 and 30. All eight reached battleships between days 19.3 and 22.9. Only 11 of 96 eligible new colonies were in the black at age seven days. The two maps had 4,200 accepted orders and 155 rejections, all from unavailable routes or already occupied outpost sites. At day 30, 68 of 115 worlds were above local support. They had recorded 39.2 billion moves away from crowded worlds, including repeat moves. There were no international moves in this peace-only test.

[Before](benchmarks/m10-prefab-profile/) and [after](benchmarks/m10-indexed/) indexing the ship roster, a 702-ship checkpoint took 37.1 and 32.6 seconds over 3,600 game days with 114 identical orders and matching final states. Shared machine timings vary.

## Bankruptcy and recovery

The [recovery fixtures](benchmarks/recovery/) reproduce a collapse in seed 53 and test countries left unattended after multiple shortages. In the historical replay two defaults cut the roster from 24 to eight and then to three, leaving four empty fleets. Processing simultaneous defaults once retained eight ships and cleared the empty fleets. The subsequent design preserves civilian and transport ships, removes half the military and supplies a minimum operating inventory. An 18-hour reconstruction situation at normal speed covers net operating deficits in food, energy, minerals and goods. Project installments, trades and alloys remain the player's responsibility. Research job output is reduced by 25% during reconstruction. Controllers see the same timer as players.

The 72-hour tests check for no active shortages or famine and enough inventory for nine hours at the final rates. The additional column checks the same condition every hour over the final 12 samples.

| Version | At hour 72 | All final 12 samples |
| --- | ---: | ---: |
| [Original overnight cases](benchmarks/recovery/before.json.gz) | 6/12 | 5/12 |
| [Relief alone](benchmarks/recovery/relief.json.gz) | 9/12 | 6/12 |
| [Relief and investment in missing industries](benchmarks/recovery/projects.json.gz) | 12/12 | 11/12 |
| [Six new maps](benchmarks/recovery/holdout.json.gz) | 24/24 | 23/24 |

These are scripted stress cases. The final hour alone can conceal temporary trouble. Test recurrence during natural campaigns too.

## Tactical trials

Run `npm run balance:battles -- --out ../trial --suite opening --samples 8 --start 1`. The other suites are `duels`, `line` and `late`. Use `--wings` to split both mobile forces within the unled command limit. Use `--full` for intermediate sensor refreshes. Each archive in [battles](battles/) records the source, seed sequence, materials, crew, upkeep and per-fight results. Reference values use market prices with no upkeep, labor or travel added. Four approaches alternate at +38, −38, +62 and −62 relative to station center. Both sides fight on for up to 75 game days using the production combat resolver. There are no commanders, running repairs, relief forces, landings or strategic retreats. A mutual loss and a timeout both count as draws. Compare captures, losses and time separately.

- The 2,024 `m9-stock` trials are the control. At distance 62 a destroyer could stay outside the range of its primary equipment for the entire encounter. In `m9-range`, movement uses the fleet's sustained output to set its approach. Draws in 608 opening cases fell from 53 to zero. Total draws across all four suites fell from 129 to 15.
- In the `m9-groups` suites the same unled ships form multiple fleets as needed. Five battleships facing a fortress and 12 platforms won four of eight fights as one fleet and eight as three fleets. Differences include entry geometry as well as over-capacity penalties. Treat these small samples as diagnostics.

## Defense, task forces and captures

We compared two station coverage settings in the `m9-cover1` and `m9-cover2` archives. The chosen setting gives the station one third of the extra coverage. Keep the matching controls and [12 new trials per configuration](battles/m9-holdout-opening/) separate. These fights include the cost of the station and its upgrades. They exclude leaders, yard repairs, ground troops, account spending and the strategic utility of owning the system.

| Defender | Attacking fleet | Attacker wins out of 12 |
| --- | --- | ---: |
| Outpost and two platforms | 8 corvettes | 0 |
| Same | 10 corvettes | 6 |
| Same | 12 corvettes | 9 |
| Same | 14 corvettes | 12 |
| Same | 2 cruisers | 6 |
| Same | 1 battleship | 12 |
| [Star fortress with 12 platforms](battles/m9-holdout-late/) | 5 battleships | 6 |
| Same | 7 battleships | 12 |

On the tested grid, reaching at least six wins against the opening position cost 1.72 times the defense in corvettes. Against the late fortress the corresponding battleship fleet cost 0.76 times the defense. The entry direction and distance matter. These are discrete thresholds on fixed designs. Neither is an interpolated probability of winning a campaign.

The AI groups its ships within command limits, keeps reinforcements from forcing them back into a single fleet, and can send up to three orders together within a visit budget. The [calibration](benchmarks/assault/calibration.json) on 784 eligible trials was followed by [2,352 fresh trials](benchmarks/assault/holdout.json). The prior estimate approved 252 attacks, all wins. The revised estimate approved 828, with 824 wins. Considering only the smallest approved group per matchup gave 428 wins out of 432. These share designs and test geometry, and excess caution remains possible. Visibility, other fleets, changing ownership, hidden defenders, planning time and counterattacks can all change the result.

The regular four-country wars on seeds 41 and 53 ran to day 14 with sweep steps. Each version kept all eight countries in play. [Recreate the comparison](benchmarks/naval-investment/compare.mjs) using the command in the script. Its [data](benchmarks/naval-investment/14.json) includes individual seats, accepted orders, deployed classes and changes of planet owner.

| Run | Wars started / ended | Mobile orders | Cruiser orders | Final mobile ships, median | Observed planet transfers / retakes |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Cautious](runs/m9-cautious/) | 7 / 3 | 330 | 52 | 27 | 5 / 0 |
| [Revised estimate](runs/m9-assault/) | 10 / 8 | 280 | 40 | 23 | 2 / 0 |
| [Frontier station spending](runs/m9-fortified/) | 8 / 7 | 256 | 20 | 9 | 4 / 2 |

The station version ordered 12 upgrades and 27 station buildings. Median remaining mobile hull, armor and shields fell from 14,585 to 7,737. Summed decreases between samples by hull class rose from 65 to 101. Production can mask losses between samples. These early reports also missed fleets that lost their last ship. Use these numbers to investigate fleet budgets, without attributing the difference entirely to spending.

From `9c7836f` the campaign journal distinguishes an invasion from additional landings into that same battle. It records the actual outcome at the simulation step when combat ends, including withdrawals and ceasefires. Historical reports omit these counts. From `cc031cc`, an attacker remembers the strongest defenders it saw while participating in a battle for two real days. It can revise its troop target without access to the opponent's private roster.

## Timing notes for crowded galaxies

- The [four paired sensor replays](benchmarks/fog/matched/timings.json) have identical orders and final state. Their CPU times overlap. Avoid inferring a large speedup from one trial.
- On the [day-20 convoy fixture](benchmarks/fleet-roundoff/delta.json), restoring positions when net separation was within 1e-12 reduced CPU from 82 to 19 seconds and wall time from 120 to 25 seconds. All 57 orders matched. The state hashes differ. The [checker](benchmarks/fleet-roundoff/check.mjs) restricts differences to positions, interpolated travel endpoints and their sightings. The largest difference was 3.27e-11 map units.
- [Seed 11 at day 11](benchmarks/m9-invasion-input/) has 80 systems, six countries, 161 ships and 43 inhabited worlds. Its [next-day replay](benchmarks/m9-invasion-day12/) needed 990 outer steps including 511 engagement steps. Under parallel load, wall time was 239 seconds. The CPU profile attributes about 53% of samples to refreshing observations and 12% to tactical simulation. This is a deliberately difficult interval.
- In a [matched control](benchmarks/m9-through-base/) and [travel optimization](benchmarks/m9-through-lane/) the 990 step lengths, all 219 orders and final state hash matched. CPU time fell from 175.4 to 157.2 seconds. Wall time fell from 400.6 to 347.9 seconds under shared load. Monthly and sweep runs may omit a duplicate observation at the same clock time when every advancing fleet remains within its current segment. A merge, transition, construction or MIA return still requires both passes.

## Ship budgets between outposts

The 60-day seed 41 stress run exposed a peacetime deadlock. One country had 16 systems, ten corvettes and 684,966 alloys at day 30. A known frontier and an unavailable builder could suspend military purchases indefinitely even with more than enough resources for both. The new rule retains 2,000 minerals, 100 goods and 250 alloys for an outpost in addition to construction commitments, ordinary reserves and the extra overnight allowance for a second ship.

The [day-31 save](benchmarks/m5-savings-input/) supplied two 7,200-game-day replays. In the [control](benchmarks/m5-savings-prior/) countries 0 and 3 ordered no mobile combat ships. [With the reserve](benchmarks/m5-savings-surplus/) they ordered five and three respectively. Country 3 still ordered both colony ships. These are accepted orders, not completed deliveries. Discretionary shipbuilding can affect later battles and AI decisions.

From `c1a74d3`, total fleet losses produce after-action reports before the fleet leaves the roster. A station capture closes the prior owner's report. Participants outside a country's current observations are excluded. Compare earlier archives using order and inventory data, since a wipe used to erase its report.

## A first 600-year campaign with wars enabled

[Orbit](runs/m9-orbit-60/) followed seed 41, four regular seats with different priorities, 48 stars, sweep cadence, for the equivalent of 60 real days. It finished in 1,858 seconds under parallel load, including five declarations and five settlements, 3,556 accepted commands and 111 rejections. Of those, 103 had no discovered safe route, seven found an existing station and one involved a disabled engine. This predates the reserve change, the new ship models and the second research curve.

| Seat | Systems on days 21 / 30 / 45 | Colonies at 45 | Population at 45 in billions | Mobile warships on days 21 / 30 / 45 | Mobile warships at 60 |
|---|---|---:|---:|---|---:|
| 0 | 9 / 2 / 9 | 7 | 122.3 | 13 / 0 / 7 | 7 |
| 1 | 8 / 15 / 8 | 13 | 169.1 | 19 / 10 / 119 | 228 |
| 2 | 12 / 12 / 12 | 19 | 159.1 | 86 / 129 / 219 | 330 |
| 3 | 16 / 16 / 16 | 26 | 172.5 | 10 / 10 / 10 | 10 |

A settlement returned seven systems to seat 0 between days 30.4 and 30.5. It rebuilt ships separately and still had fewer populated worlds than on day 21. Seat 3 illustrated why the outpost reserve mattered. Even a rich country with many planets could stop replacing its starter ships indefinitely. All four ended with at least seven colonies. Every seat spent under 0.4% of the campaign in shortage. This example demonstrates survival and an investment problem. It cannot establish typical outcomes on other maps.

## Research and usable designs

[Raw output](runs/m8-raw-labs/), [marginal output](runs/m8-usable-labs/) and [opening discounts](runs/m8-foundations/) use seed 139, four regular seats, 48 stars and no declarations. Each percentage is the median share of the 41 nonstarting projects completed by that visit, rounded to the nearest percent.

| Policy | Day 1 | Day 3 | Day 7 | Day 14 | Day 21 |
|---|---:|---:|---:|---:|---:|
| Value labs by their raw production | 2 | 17 | 35 | 57 | 77 |
| Value each lab after diminishing returns | 2 | 17 | 38 | 56 | 73 |
| Also lower the six cheapest prices and reduce late returns | 5 | 17 | 34 | 52 | 65 |

The AI values the additional effective output of a lab after existing labs. Revision `349b644` lowers six opening costs by 25% and changes the monthly lab scale from 7 to 5.25. Existing progress retains active funding first. Passive overflow from a higher old price cannot complete a project. No new prerequisite or filler technology was introduced. The [new seed tests](runs/m8-postgraduate/) also include the later naval controller, so they check generalization independently of the matched comparison.

From `9b2e1de`, changing the equipment of an in-service or ordered design preserves the paid version. A player can order the new one or pay for a shipyard refit. Renaming does not reset damage or cooldowns. Reactivation and refitting each cost resources when combined. A decommissioned design remains valid for existing orders. Administrative editing retains its explicit override.

Unclaimed controllers can save a Patrol and a Guard model for each military hull, using unlocked components and ordinary commands. They leave the original design available for lower budgets. They cannot modify the catalog while covering a player's absence. See the [fitting experiments](benchmarks/fittings/) and [campaign orders](runs/m9-refits/).

## Reusing visibility permissions in accelerated campaigns

The [control](benchmarks/m1-diplomacy/) and [candidate](benchmarks/m1-layout/) cover the same 1,800 game days on the [invasion fixture](benchmarks/m9-invasion-input/). Both recorded the same 165 orders, including their order, and matched initial and final state digests. CPU time fell from 81.06 to 67.46 seconds, about 17%. Elapsed time was 164.62 and 127.87 seconds with parallel work. This comparison uses revision `e38b2dd` with the archived patch applied to the candidate.

The change applies to the laboratory's compact intelligence representation. It compares sensor configurations, ownership, entity fields, galaxy connections and military status before reusing permissions. Direct visual contacts and treaty privileges are checked separately for every observer. Values and timestamps are still updated every time. Production retains full field coverage.

## Account travel and missed visits

The [account trials](benchmarks/accounts/) compare five synthetic balances on eight identical
routes per setting. With 5 Dark Matter the median time saved was 15.55 minutes at 10×,
2 minutes at 2× and 4 minutes at the selected 3×. Revision `79eb064` applies 3× on new
routes. Existing paid routes retain their old rate. The district rush stays at 9 for a
72-minute saving in these trials. No account data or production balances entered the lab.

At revision `13f81fa`, the first 21-day absence runs on maps 257 and 271 kept eight
empires with 7–14 colonies each. Six had temporary shortages during a 33- or 57-hour
gap before the next visit. A seventh had 1.8 hours of shortage after the two-day absence. The longest interval was 37.2 hours without enough minerals.
None of those six intervals included famine. The records are sampled every 2.4 hours,
with elapsed shortage time integrated at laboratory steps. In one case mineral output
fell from 738 to 699 per month against 733 consumption. Merely printing time to exhaustion
at a constant rate would have missed that risk. Revision `9eff0ae` adds a nine-hour HUD
budget with unpaid yard bills and an explicit scenario with 10% lower planet output.
This is a planning aid. Whether players act on it still needs playtesting.

## Cost of a populated galaxy

Replay [the day-29 fixture](benchmarks/m8-mature-input/) from the peaceful 139 campaign
with `server/balance-replay.ts` for 3,600 game days. The starting state has four countries,
48 stars, 50 colonies and 498 ships. Each result includes a CPU profile, exact orders,
source patch when present and final state. The 360-game-day pilot is archived separately
as [m8-mature-profile](benchmarks/m8-mature-profile/).

| Full day | CPU seconds | Wall seconds | Commands |
| --- | ---: | ---: | ---: |
| [Before](benchmarks/m8-mature-day/) | 22.39 | 47.68 | 73 |
| [One set of national inputs per pass and rights per migration month](benchmarks/m8-shared/) | 21.17 | 45.84 | 73 |
| [Also group planet modifiers by target](benchmarks/m8-targets/) | 19.76 | 48.97 | 73 |
| [Also share upkeep, shields and ship design inputs](benchmarks/m8-ledger-costs/) | 15.74 | 25.55 | 73 |

Uncompressed command files and final checkpoints were byte-identical across all four.
CPU time fell about 30% from the first to the fourth trial. Several other batches shared the machine, so
these wall times are unsuitable for estimating standalone throughput. The profile of
this peaceful galaxy does not measure large wars.

## Route retries during a seven-day war replay

Replay [the day-14 save](benchmarks/m5-cutoff-input/) of regular seed 41 from
m9-reserves-60 for 25,200 game days. The [comparison](benchmarks/m5-cutoff-input/comparison.json)
uses the same initial hash and decision schedule. Regenerate it with
`node docs/balance/benchmarks/m5-cutoff-input/compare.mjs m5-isolated m5-detours`.

| Policy | Accepted | Rejected moves | Rejected attacks | Rejected colonizations | Seat 3 accepted colonizations |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Prior](benchmarks/m5-isolated/) | 597 | 78 | 34 | 2 | 2 |
| [Remember inaccessible destinations](benchmarks/m5-detours/) | 627 | 7 | 16 | 0 | 5 |

Rejections fell 80% in this scenario. Seat 3 finished with 13 colonies across 10
systems, compared with 12 across 14. All four empires retained colonies in each run.
The policies create different wars, so this example supports less wasted effort and
does not establish an advantage in territory.

## Sensor layout trial during war

A 1,200-game-day slice from [seed 11 on day 11](benchmarks/m9-invasion-input/)
gave identical final saves and 125 identical commands with [global topology
invalidation](benchmarks/m9-contact-map/) and [observer-specific invalidation](benchmarks/m9-contact-region/).
CPU time went from 53.72 to 55.44 seconds. Kept the first implementation and the
regression test for changed remote lanes. The alternative is archived as a patch.

[The fleet ledger change](benchmarks/m9-combat-ledger/) also produced the same 125
commands and final save on the combat fixture. CPU time was 54.35 seconds versus 53.72.
The improvement on a mature peaceful empire did not carry over to this war.

## Exposure between visits

Run `node docs/balance/benchmarks/visits/compare.mjs m10-casual m10-checkins m10-weekend`
to rebuild [the seat and absence measurements](benchmarks/visits/routine.json).
The same eight peaceful seats on seeds 257 and 271 ran for 21 real days each under
sweep. All retained colonies and none experienced famine. Time columns sum over all
eight seats. The remaining columns give medians. Mobile warships exclude platforms,
civilian hulls and transports. Technologies include starting unlocks.

| Daily visits | Seats with any shortage | Hours of shortage | Colonies | Population in billions | Mobile warships | Technologies |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Three](runs/m10-casual/) | 1 | 7.8 | 11.5 | 58.7 | 58 | 34.5 |
| [Four](runs/m10-checkins/) | 1 | 1.2 | 11.5 | 71.9 | 85 | 34.5 |
| [Four except missed days](runs/m10-weekend/) | 7 | 106.8 | 11.5 | 62.7 | 60 | 35 |

A missed day adds 24 hours to the usual nine overnight. In week two, two missed
days extend the gap to 57 hours. Samples are 2.4 hours apart. Six of 24 gaps
contained 105 hours of combined shortage. Three were minerals and three goods.
Four of six had positive net output at the first sample after the last visit.
Hours use the simulation's integrated counters and are approximate at sweep cadence.
Visits can include the decision on the end boundary.

## Resumable engagement tests

A duel suite with one sample starting at seed index zero and command-sized wings
completed 27 matchups. A second copy was cut after matchup four, then resumed with
the same settings. The [uninterrupted](battles/m9-reload-duels/) and
[resumed](battles/m9-reload-duels-interrupted/) compressed trials were byte-identical.
An [older interrupted battle suite](battles/m9-patrol-prefix/) has 248 fights. It
predates the resume option. Its records are a reproducibility check and should
be excluded from independent sample counts.

## Long research test on a new map

[Seed 197](runs/m8-postgraduate/seed-197/) ran four regular peaceful countries in
48 systems under sweep, with the revised starting costs and laboratory returns.
At days 1, 3, 7, 14, 21, 30 and 45 the median share of the 41 nonstarting advances
was 5%, 18%, 35%, 55%, 71%, 89% and 100%. All four built a battleship by day 22.4
and finished research between days 34.4 and 37.6. The 60-day run recorded neither
famine nor shortage. Its 48 colonies included 37 above support at the end.
An estimated 51.6 billion of the 147.4 billion internal moves originated above
capacity. Multiple moves by the same population count separately.

## Capital upgrade economics

The [counterfactual development audit](benchmarks/development/) holds each of 258
worlds at its saved population and compares 13 alternative capital schedules.
It includes 85 first upgrades and 32 separate new homeworlds. [Control](runs/m8-estates/),
[reassigned staff](runs/m8-departments/) and [lower administrative costs](runs/m8-offices/)
use two new seeds 379 and 383 to measure full campaigns.

## Longer supply buffers and ordinary AI defaults

Two more peaceful seeds, 353 and 359, repeated the 21-day missed-visit schedule.
[Control](runs/m10-reserve-control/) versus [the trial](runs/m10-reserve-pilot/)
increased median accepted market orders from 5.5 to 12.5. The trial bought extra
inventory when a projected 10% output decrease would leave nine hours of supply
or less. [Eight seats per policy](benchmarks/visits/reserve.json) retained colonies.
Shortage exposure rose from two seats and 66 hours to five seats and 77.2 hours.
This purchasing policy stays in the archive. People still have the HUD forecast.

The [complete Patrol late suite](battles/m9-patrol-late/) exactly reproduced all
248 previously saved results, including the individual combat streams.

## Platform investment

[Repricing 5,128 individual fights](benchmarks/platforms/) led to a 20% reduction
in fixed platform construction costs. The stock and two fitted pairs now cost
about 90% of four corvettes. The same six Patrol battleships that won four of
eight engagements against the fully staffed fortress cost 97% of the new defense
bill. Firepower and maximum garrison sizes stay unchanged.

## Competitive sessions and material accounts

The [four schedules](benchmarks/visits/activity.json) use the same two maps.
Each has eight seats over three weeks in peace. Median technology counts
(including six starting technologies) are 34.5 at three visits, 34.5 at four
visits and 34 at eight visits. The eight-visit policy gives more planning time
to the first and last visits. It fields a median of 170 warships compared with
58 and 85. The competitive sample had no shortage time. This comparison varies
the number of orders as well as visit frequency. It estimates the benefit of
activity under this controller and does not measure human play speed.

The [settlement accounts](benchmarks/development/earlier.json) separate newly
founded worlds at least seven real days old by founding habitability (below 50,
50–69, 70 or higher). In [two regular campaigns](runs/m7-fresh/) only one of
30 in the first group ever repaid the colony ship and construction at market
reference prices, versus 19 of 45 in the third group. The first group also
produced research and added population. Neither is included in this accounting.
The [selective planner](runs/m7-selective/) tests a higher minimum after the first
settlement on the same maps as the lower administrative cost trial.

## Default AI and sensor costs

The [opening driver](benchmarks/runtime/opening.mjs) creates a standard seed 42
galaxy with 422 stars and 15 unclaimed seats, enables both standard controllers
and lets production scheduling choose roles and actions. No laboratory profile
or time compression is used. It measures process CPU for 720 outer ticks (72
seconds at normal speed), excluding map generation, database, network and
serialization. Worker contention makes elapsed times unsuitable here.
The [older default](benchmarks/runtime/default-passive/) started 15 passive
controllers and issued 45 orders. The [full default](benchmarks/runtime/default-active/)
started 15 active controllers and issued 82 orders with no refusals. Its CPU
profile attributed about 84% of samples inside simulation and commands to
intelligence refreshes. The profiler adds some overhead.

The full default took 123.5 CPU seconds. [Uninterrupted travel](benchmarks/runtime/default-travel/)
took 73.9. [Ledger screening on load and observation timestamp reuse](benchmarks/runtime/default-ledger/)
took 63.8. The active runs agree on every order, every acceptance, initial state
and final state. The [comparison](benchmarks/runtime/compare.mjs) checks those
invariants. These are opening measurements. Orders from all factions on the
same tick remain expensive.

[Two](benchmarks/runtime/default-layout/) [trials](benchmarks/runtime/default-inline/)
reusing coarse sensor layout data cost 62.2 and 69.6 CPU seconds. They stay
in the archive. [Updating scalar leaves](benchmarks/runtime/default-scalars/)
while preserving full field paths took 53.0 CPU seconds, with a 64.8 ms
median and 54 of 720 ticks above 100 ms. All active variants reproduced
every decision and the same complete state digest. The fast path falls
back to rebuilding grants on collection and shape changes.

## Deciding whether to try another landing

[Seed 11 at day 14](benchmarks/naval-investment/memory.json) had 54 landing
attempts, 50 withdrawals, two captures, one successful defense and one
unresolved landing [without reports](runs/m9-forgotten/). Fifty-two attempts
targeted one planet. [With reports](runs/m9-reports/) there were four
attempts, one withdrawal and three captures. The controller remembers its
own battles and cannot inspect a hidden garrison. The two campaign histories
diverge after the first withdrawal. This is one map and both sides changed.

## Early day 21 and 45 snapshots

[Eight regular countries](benchmarks/empires/preview.json) on seeds 163 and 313
had median populations of 72 and 159 billion at days 21 and 45 respectively.
The median mobile navy grew from 67 to 183 ships. The highest combined current
hull, armor and shields belonged to a 264-ship country with just seven systems
at day 45. These snapshots predate the final validation campaigns.
The [extractor](benchmarks/empires/compare.mjs) reports individual economies,
alloys, population, colonies, technology, territory, and mobile and fixed
forces. A representative is the actual country closest to the medians on
five measures. The largest navy by durability and the highest producer can
be different countries. Durability excludes static platforms and does not
measure firepower.

## Large fleets on the server clock

[Day 53 of seed 313](benchmarks/runtime/late-313/) has 973 ships, 139 fleets and
69 colonies. The opening driver restores this fixture through the ordinary
loader, enables full AI and runs 60 production ticks. No decision came due in
this six-second window. The first update rebuilds indexed intel from a compact
laboratory save. The times include that update and CPU profiling.

| Version | CPU seconds | Median ms per tick |
| --- | ---: | ---: |
| [Scalar updates](benchmarks/runtime/late-scalars/) | 25.14 | 380 |
| [Reusing unchanged sensor grants](benchmarks/runtime/late-layout/) | 15.14 | 209 |
| [Also matching collection entries](benchmarks/runtime/late-queues/) | 17.40 | 221 |

Keep the grant change. All three produced identical saves. The [opening](benchmarks/runtime/default-grants/)
remained about 54 CPU seconds. [The per-tick change log](benchmarks/runtime/late-changes/)
showed unchanged ship records and four progressing planetary queues between
economy updates. The current late-game measurement still exceeds the server's
100 ms budget.

## Capital services across two galaxies

[Eight countries per variant](benchmarks/development/capitals-30.json) in peace,
using four daily sessions over 30 days. The two maps use the same positions and
strategies. The opening capital no longer loses housing on its first upgrade.
Higher levels provide one, two, 3.5 and six billion places in total and raise
job output 2% compared to a frontier headquarters. Tier two also reduces ruler
job energy and goods upkeep. This first permanent government hands off to the
more expensive tier three, which grants stability and construction speed.

| Policy | Median population, billions | Median alloy income | Median techs | Hours short across seats | Colonies that ever repaid their cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 102 | 270 | 40.5 | 0 | 23 |
| Reassigned staff | 101 | 295 | 42 | 1.2 | 20 |
| Lower administration costs | 102 | 299 | 43 | 0 | 24 |

The latter is the selected schedule. Twenty-five of 40 worlds with at least
five billion residents still used the first tier. The [investment trial](runs/m8-returns/)
values more productive upgrades in an economy that can cover a long absence.

## Founding species

The [survey](benchmarks/species/survey.mjs) evaluates all 3,399 legal builds on
six fresh homeworlds and 15 single-species worlds of differing size and
habitability. In the [controlled results](benchmarks/species/offices/comparison.json)
the original defaults left one to three points unspent. The Varkon penalty
reduced opening growth about 10%. The Aurelian research bonus came with an
average opening net cost of 42 material units per month. [Full-budget presets](runs/m8-presets/)
are tested separately in play. Static tests hold population, rights, external
modifiers and construction fixed.

## Frequent orders and fleet movement

The [day-four fixture](benchmarks/m10-fast-input/) replays one game year
with a planning visit each game day. [Scanning research effects](benchmarks/m10-fast-control/)
took 47.1 CPU seconds. [Indexing the effects](benchmarks/m10-fast-index/) took
45.2. The 64 orders and both final save files match byte for byte.

On the day 53 fixture the new capital rules change economies on load.
A [fresh control](benchmarks/runtime/late-offices/) took 15.24 CPU seconds
including the initial reconstruction. [Checking visual range before a local
rendezvous](benchmarks/runtime/late-rendezvous/) took 13.33. Both runs
produced the same final state. A fleet joining another still takes a separate
sighting on entry to visual range, loss of contact, interaction with another
merge in the same system or arrival. The median tick fell from 197 to 189 ms.
This is a small sample with profiling overhead and concurrent workers.

## Shield charge and endurance

The [day 53 shield replay](benchmarks/shields/attrition.mjs) isolates 150 game
days of repair spending at fixed positions with full hulls and armor, no
combat, no shortages and sufficient energy. Thirteen online stations and
three ships had shields inside electric or ion regions. The four countries and
their stations [spent 191.48 energy](benchmarks/shields/storm-before/result.json)
in total for zero usable charge. [After the change](benchmarks/shields/storm-after/result.json)
they spend zero. This removes a recurring cost, including in otherwise quiet systems.

Fleet shield endurance now acts on the damage absorbed at impact. Previously
positive modifiers increased a repair target that the physical charge limit
prevented ships from reaching. Energy shortage and storm caps apply independently.
Older combat results predate this change. In the previous [Guard line](battles/m9-guard-line/)
two battleships took four of eight engagements against a starbase with four
platforms. The [late Guard setup](battles/m9-guard-late/) needed six for four
wins against a fortress and twelve platforms.

## Rescue and radiation

Of the 578 refusals on [seed 163](runs/m11-fronts/seed-163/), 426 concerned
disabled drives. The last save still contained a stranded scout. Replay two
more real days from this save. The [old controller](benchmarks/m9-stranded/)
repeated the same failed interstellar order 19 times. With [rescue priority](benchmarks/m9-tow/)
a builder arrived, restored the engine and the scout visited two more systems.
Eight orders still failed. The replays start from identical observations.

A separate builder had been repairing a scout since year 2132 in a radiation
cloud. The [controlled replay](benchmarks/shields/radiation.mjs) advances only
repair work and hazard exposure. The [old rate](benchmarks/shields/radiation-before/result.json)
removed 40 points per game day. In isolation the ship fell from 35 armor and
149 hull to one hull in less than two real minutes. A further four real days
at port left the repair stuck. With [proportional exposure and shelter](benchmarks/shields/radiation-after/result.json)
the original order completed after 9,600 game days (64 hours). The exposed
ship still had 149 hull and 0.5 armor after nine hours and 92 hull after a day.
