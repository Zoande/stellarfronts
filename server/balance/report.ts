import { cohort, pairedContrast, type RecordedRun } from "./analysis";

export function analyze(batches: RecordedRun[][]) {
  if (!batches.length || batches.some((batch) => !batch.length)) throw new Error("Provide completed batches.");
  return {
    cohorts: batches.map(cohort),
    contrasts: batches.slice(1).map((batch) => pairedContrast(batches[0], batch)).filter((v) => v !== null),
  };
}
export type Analysis = ReturnType<typeof analyze>;

const number = (n: number) => Number(n.toFixed(2)).toLocaleString("en-US");
const pct = (n: number) => number(n) + "%";
const delta = (n: number) => n > 0 ? "+" + number(n) : number(n);
const safe = (s: string) => s.replace(/[|\n\r<>]/g, " ");
export function markdown(report: Analysis) {
  const lines = [
    "# Galaxy balance measurements", "",
    "Time is in real days at default speed. Each row gives the median across all starting countries, including those that lost their last colony. The last column counts wars started, ended and still active across all galaxies. Exposure is the share of elapsed time through that row.", "",
    "Countries in the same game interact. Treat galaxies as the independent experiments. Check the sample sizes before drawing conclusions. A visit profile simulates opportunities to issue orders. It cannot measure enjoyment.", "",
  ];
  for (const group of report.cohorts) {
    const { settings: s, seeds, totals, timeSeries } = group;
    const final = timeSeries.at(-1)!;
    lines.push("## " + safe(group.label), "",
      `Revision \`${group.source.slice(0, 10)}\` · ${s.profile} · ${s.activity} · rotation ${s.rotation} · strategy ${s.strategy ?? "original"} (rotation ${s.strategyRotation ?? 0}) · wars ${s.wars ? "on" : "off"} · ${s.stars} requested systems · ${s.countries} countries per galaxy. Seeds ${seeds.join(", ")}.`, "",
      "| Day | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine | Wars started / ended / active |",
      "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const row of timeSeries) {
      const m = row.stats;
      lines.push(`| ${number(row.realDays)} | ${number(m.systems.median)} | ${number(m.colonies.median)} | ${number(m.billions.median)} | ${number(m.tech.median)} | ${number(m.navy.median)} | ${pct(m.shortagePct.median)} | ${pct(m.faminePct.median)} | ${row.warsStarted} / ${row.warsEnded} / ${row.activeWars} |`);
    }
    const reached = (item: typeof group.firstColony) => item.realDaysAmongReaching
      ? `${item.reached}/${item.of} (median ${number(item.realDaysAmongReaching.median)} days among those reaching it)` : `0/${item.of}`;
    lines.push("", `At the end, ${final.sovereign}/${final.countries} countries retained a colony, ${final.noNavy} had no mobile warships and ${final.inFamine} had an active famine. The typical galaxy had ${pct(final.claimedPct.median)} of its systems claimed.`,
      "", `Second controlled system reached by ${reached(group.firstOutpost)}. Second colony reached by ${reached(group.firstColony)}.`,
      "", `The lab recorded ${number(totals.accepted)} accepted orders, ${number(totals.rejected)} rejected attempts and ${number(totals.reports)} country combat reports. Each battle can produce multiple reports.`, "");
    if (group.invasions && s.wars) {
      const i = group.invasions;
      lines.push(`The ${i.started} distinct invasions included ${i.reinforcements} additional landings. ${i.captured} captures affected ${i.distinct} planets, including ${i.recaptured} recaptures by a previous owner. Defenders held ${i.defended} times, invaders withdrew ${i.withdrawn} times, peace halted ${i.peace}, ${i.cancelled} were cancelled and ${i.active} remained active.`, "");
    }
    if (group.settlements?.founded) {
      const colonies = group.settlements;
      lines.push(`Of ${colonies.founded} new colonies, ${colonies.lost} changed hands or were abandoned. First monthly surplus reached by ${reached(colonies.firstSurplus)}. First material payback reached by ${reached(colonies.firstPayback)}.`,
        "", "| Colony age | Old enough | Still held | Repaid at this age | Median net material value if held |",
        "| --- | ---: | ---: | ---: | ---: |");
      for (const [age, value] of [[3, colonies.three], [7, colonies.seven]] as const) {
        lines.push(`| ${age} days | ${value.mature} | ${value.held} | ${value.positive} | ${value.materials ? number(value.materials.median) : "—"} |`);
      }
      lines.push("", "Local production less consumption at base market prices, minus one standard colony ship and local construction. Research, migrants, shared outposts, travel and strategic benefits are unpriced. Ages use the first simulation step at or after the threshold. Additional construction can reverse a first payback.", "");
    }
    if (final.byActivity.length) {
      lines.push("| Activity | Countries | Systems | Tech | Warships | Shortage | Famine |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
      for (const a of final.byActivity) {
        const m = a.stats;
        lines.push(`| ${a.activity} | ${a.seats} | ${number(m.systems.median)} | ${number(m.tech.median)} | ${number(m.navy.median)} | ${pct(m.shortagePct.median)} | ${pct(m.faminePct.median)} |`);
      }
      lines.push("", "Rotate the same seeds before attributing these differences to activity alone.", "");
    }
    if (final.byStrategy.length > 1) {
      lines.push("| Strategy | Countries | Systems | Colonies | Tech | Warships | Shortage |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
      for (const a of final.byStrategy) {
        const m = a.stats;
        lines.push(`| ${a.strategy} | ${a.seats} | ${number(m.systems.median)} | ${number(m.colonies.median)} | ${number(m.tech.median)} | ${number(m.navy.median)} | ${pct(m.shortagePct.median)} |`);
      }
      lines.push("", "Rotate strategies independently of visits before attributing results to a particular strategy.", "");
    }
    const rejections = Object.entries(group.rejected).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (rejections.length) lines.push("Most frequent rejections", "", ...rejections.map(([why, n]) => `- ${n} × ${safe(why)}`), "");
  }
  for (const pair of report.contrasts) {
    lines.push(`## ${safe(pair.candidate)} compared with ${safe(pair.reference)}`, "",
      `Matched ${pair.pairedSeeds} galaxies by seed, map, lanes and home systems. Each value is the median of individual seat differences, candidate minus reference. Exposure differences use percentage points. Check settings above for simultaneous changes.`, "",
      "| Day | Countries | Systems | Colonies | Population (B) | Tech | Warships | Shortage | Famine |",
      "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const row of pair.timeSeries) {
      const m = row.delta;
      lines.push(`| ${number(row.realDays)} | ${row.countries} | ${delta(m.systems.median)} | ${delta(m.colonies.median)} | ${delta(m.billions.median)} | ${delta(m.tech.median)} | ${delta(m.navy.median)} | ${delta(m.shortagePct.median)} | ${delta(m.faminePct.median)} |`);
    }
    lines.push("");
  }
  lines.push("## Interpretation", "",
    "- Shortage counts intervals ending with an exhausted stockpile and negative flow. Famine counts intervals ending with reported famine on at least one inhabited world. Both can misstate transitions within a step.",
    "- Tech includes starting knowledge. A completed design unlock may still be unaffordable. The accompanying data includes first observed hulls, research and outpost timing.",
    "- Warships are mobile combat hulls. Durability sums their remaining hull, armor and shield, an imperfect proxy for combat ability.",
    "- Monthly and sweep runs use grouped simulation intervals. Recheck sensitive conclusions against finer runs. The compressed metrics include the full spreads, activity groups, pairing and first order divergence.", "");
  return lines.join("\n");
}
