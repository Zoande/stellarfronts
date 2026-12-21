import { readFileSync } from "node:fs";
import { metrics, type RecordedRun } from "./analysis";

/** A portable browser report. Omit checkpoints, exact designs and full planet
 * breakdowns. No dependency on a server, CDN, account or local filesystem. */
export function explorer(runs: RecordedRun[]) {
  const view = runs.map(({ label, map, summary, samples, orders, warStarts }) => ({
    label, map, settings: summary.experiment, source: summary.source.slice(0, 10),
    samples: samples.map((s) => ({
      day: s.day, realDays: s.realDays, owners: s.owners, wars: s.wars, warsStarted: warStarts.filter((d) => d <= s.day).length,
      countries: s.factions.map((f) => ({
        id: f.id, activity: f.activity, visits: f.visits, ...metrics(f, s.day),
        stockpiles: f.stockpiles, activeTech: f.tech, inFamine: f.famine, queues: f.queues,
      })),
    })),
    orders: orders.map((o) => [o.day, o.factionId, o.ok, o.action.type, o.message ?? "", JSON.stringify(o.action)]),
  }));
  const template = readFileSync(new URL("./explorer.html", import.meta.url), "utf8");
  // A country name or command message can contain HTML, dollar escapes or
  // a script closing tag. Embed inert JSON and render all text via textContent.
  return template.replace("<!--BALANCE_DATA-->", () => JSON.stringify(view).replaceAll("<", "\\u003c"));
}
