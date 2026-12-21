import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { sourceArchive } from "./game/active-lab";
import { atomicWrite, json } from "./balance/experiment";
import { openingSeats, openingStats } from "./balance/openings";

const { values } = parseArgs({ options: {
  out: { type: "string" }, start: { type: "string", default: "100" }, maps: { type: "string", default: "24" },
  stars: { type: "string", default: "80" }, countries: { type: "string", default: "6" },
} });
const [start, maps, stars, countries] = [values.start, values.maps, values.stars, values.countries].map(Number);
if (!values.out || ![start, maps, stars, countries].every(Number.isSafeInteger) || start < 0 || maps < 1 ||
    start + maps > 2 ** 32 || countries < 2 || stars < countries) {
  throw new Error("Specify --out <new-directory> [--start 100 --maps 24 --stars 80 --countries 6].");
}
mkdirSync(path.dirname(values.out), { recursive: true });
mkdirSync(values.out);
const source = sourceArchive(values.out);
const seats = Array.from({ length: maps }, (_, i) => openingSeats(start + i, stars, countries)).flat();
const summary = { source, runtime: process.version, settings: { start, maps, stars, countries }, ...openingStats(seats) };
atomicWrite(path.join(values.out, "openings.json.gz"), gzipSync(json(seats)));
atomicWrite(path.join(values.out, "summary.json"), json(summary));
console.log(json(summary));
