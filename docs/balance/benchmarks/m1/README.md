# Matched opening campaigns

The runs here use the seed-42 30-game-day command in the [index](../../EXPERIMENTS.md) with a different output directory each time. To recover a run, first unpack `../m0/opening.tar.gz` into a fresh directory, then unpack its M1 archive there. Each M1 tarball contains all changed files relative to M0. The sibling JSON manifest lists the files in the result and their SHA-256 hashes, tick time, total time, source revision and final gameplay digest. Identical checkpoints and order histories are stored once. The opening period is peaceful. Cold-start wall times include map generation, output and scheduling variation on the shared machine.

## Components

Use `npm run balance:bench -- --rounds 8 --checkpoint path/to/m0-opening/final.checkpoint.json --out .cache/components.json` for component runs. Timings are wall milliseconds, after one warm-up per component. Projection prepares sensor coverage without updating memories. Remembering includes the projection plus recording. Observing and planning each cover all empires. The benchmark uses a frozen clock with synthetic economy cursor increments at the end. Use its times for profiling, not for estimating progression.
