"""Test fixed motor/controller pairs on identical fresh simulated robots."""

import csv
import json
import sys
from concurrent.futures import ThreadPoolExecutor

from audit_stride import audit
from race import valid
from stride import HERE, Simulator, np

DIR = HERE / "gaits"
SEED = 1201000


def compare(names):
    with ThreadPoolExecutor(9) as pool:
        for name in names:
            cfg = json.loads((DIR / f"{name}.json").read_text())
            p = np.load(DIR / f"{name}.npy")
            sim = Simulator(cfg["motor"], cfg["slew"], cfg["pwm"])
            seeds = range(SEED, SEED + 50)
            cases = list(pool.map(lambda s, sim=sim, p=p: audit(sim(p, 500, s)), seeds))
            print(
                name,
                sum(not c["fall"] for c in cases),
                sum(not c["fall"] and c["flying_steps"] >= 30 for c in cases),
                sum(valid(c) for c in cases),
                round(np.mean([c["x"] for c in cases]), 3),
                flush=True,
            )
            for seed, case in zip(seeds, cases):
                yield {
                    "name": name,
                    "seed": seed,
                    "pass": bool(valid(case)),
                    **{
                        k: case[k]
                        for k in (
                            "seconds",
                            "fall",
                            "x",
                            "drift",
                            "flying_steps",
                            "longest",
                            "flight",
                            "peak_dps",
                            "slip",
                        )
                    },
                }


if __name__ == "__main__":
    rows = list(
        compare(
            sys.argv[1:]
            or ["endurance", "tempo", "pace", "rapid", "record", "lowvoltage"]
        )
    )
    with (DIR / "comparison.csv").open("w") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
