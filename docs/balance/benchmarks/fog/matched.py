"""Measure four AB/BA replay pairs using checkouts of the cited revisions.

Run from repository root with arguments pointing to detached trees at 2b22c7d
and 5984a1c, both with dependencies installed. Supply a new destination.
"""
import json
from pathlib import Path
import resource
import subprocess
import sys
import time

before, after, out = map(Path, sys.argv[1:])
out = out.resolve()
out.mkdir()
fixture = Path("docs/balance/benchmarks/m9-war-input").resolve()
rows = []
for number in range(4):
    for label, checkout in ([("a", before), ("b", after)][::(-1 if number % 2 else 1)]):
        dest = out / (str(number) + label)
        t = time.monotonic()
        old = resource.getrusage(resource.RUSAGE_CHILDREN)
        subprocess.run(["node", "--import", "tsx", "server/balance-replay.ts",
                        "--out", dest, "--input", fixture, "--game-days", "1200"], cwd=checkout, check=True)
        end = resource.getrusage(resource.RUSAGE_CHILDREN)
        cpu = end.ru_utime + end.ru_stime - old.ru_utime - old.ru_stime
        run = json.loads((dest / "replay.json").read_text())
        rows.append(dict(id=dest.name, cpuSeconds=cpu, elapsedSeconds=time.monotonic()-t, **run))
        (out / "timings.json").write_text(json.dumps(rows, indent=2) + "\n")
        assert all(run[k] == rows[0][k] for k in ("initialDigest", "orderDigest", "finalDigest"))
