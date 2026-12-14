import { explorer } from "./balance/explorer";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { readBatch } from "./balance/analysis";
import { analyze, markdown } from "./balance/report";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  out: { type: "string" }, html: { type: "boolean" }, help: { type: "boolean" },
} });
if (!values.out || !positionals.length || values.help) {
  console.log("npm run balance:report -- --out DIRECTORY [--html] BATCH [CANDIDATE ...]");
  process.exit(values.help ? 0 : 1);
}
const batches = positionals.map((input) => readBatch(input));
const report = analyze(batches);
mkdirSync(values.out, { recursive: true });
function save(name: string, value: string | Buffer) {
  const output = path.join(values.out!, name);
  writeFileSync(output, value, { flag: "wx" });
  console.log(output);
}
save("report.md", markdown(report));
save("metrics.json.gz", gzipSync(JSON.stringify(report) + "\n"));
if (values.html) save("explorer.html", explorer(batches.flat()));
