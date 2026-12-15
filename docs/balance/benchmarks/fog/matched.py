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
out.mkdir(exist_ok=True)
fixture = Path("docs/balance/benchmarks/m9-war-input").resolve()
log = out / "timings.json"
rows = json.loads(log.read_text()) if log.exists() else []
for number in range(4):
    for label, checkout in ([("a", before), ("b", after)][::(-1 if number % 2 else 1)]):
        dest = out / (str(number) + label)
        if any(r["id"] == dest.name for r in rows):
            saved = json.loads((dest / "replay.json").read_text())
            assert all(saved[k] == rows[0][k] for k in ("initialDigest", "orderDigest", "finalDigest"))
            continue
        t = time.monotonic()
        old = resource.getrusage(resource.RUSAGE_CHILDREN)
        subprocess.run(["node", "--import", "tsx", "server/balance-replay.ts",
                        "--out", dest, "--input", fixture, "--game-days", "1200"], cwd=checkout, check=True)
        end = resource.getrusage(resource.RUSAGE_CHILDREN)
        cpu = end.ru_utime + end.ru_stime - old.ru_utime - old.ru_stime
        run = json.loads((dest / "replay.json").read_text())
        rows.append(dict(id=dest.name, cpuSeconds=cpu, elapsedSeconds=time.monotonic()-t, **run))
        log.write_text(json.dumps(rows, indent=2) + "\n")
        assert all(run[k] == rows[0][k] for k in ("initialDigest", "orderDigest", "finalDigest"))
