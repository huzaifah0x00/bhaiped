"""Evaluate saved finalists across slew rates. Save failed trials as well."""

import csv

from race import audit, valid
from stride import HERE, Simulator, ThreadPoolExecutor, np

SOURCES = HERE / "gaits" / "sources"


def sweep():
    paths = [
        SOURCES / name
        for name in [
            "r3/top080.npy",
            "v3/top075.npy",
            "v6/mean050.npy",
            "v2/top095.npy",
            "v4/top070.npy",
            "v4/mean095.npy",
            "v4/top104.npy",
            "v5/top065.npy",
            "v7/mean000.npy",
            "v7/mean005.npy",
            "v7/mean084.npy",
        ]
    ]
    with ThreadPoolExecutor(8) as pool:
        for motor, rates in [(315, range(220, 301, 20)), (400, range(220, 381, 20))]:
            for slew in rates:
                sim = Simulator(motor, slew, True)
                for path, z in zip(
                    paths,
                    pool.map(lambda path, sim=sim: sim(np.load(path), 500), paths),
                ):
                    m = audit(z)
                    yield dict(
                        checkpoint=str(path.relative_to(SOURCES)),
                        motor=motor,
                        slew=slew,
                        passes=bool(valid(m)),
                        **{
                            k: m[k]
                            for k in (
                                "seconds",
                                "fall",
                                "speed",
                                "drift",
                                "slip",
                                "flying_steps",
                                "longest",
                                "peak_dps",
                                "min_hip_deg",
                            )
                        },
                    )


if __name__ == "__main__":
    rows = list(sweep())
    with (HERE / "gaits/sweep.csv").open("w") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    for motor in (315, 400):
        ok = [r for r in rows if r["motor"] == motor and r["passes"]]
        for r in sorted(ok, key=lambda row: -row["speed"])[:4]:
            print(motor, r["checkpoint"], r["slew"], r["speed"], r["drift"], r["slip"])
