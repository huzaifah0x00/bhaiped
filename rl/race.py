"""Screen straight runs before validation on held-out variants."""

from audit_stride import audit
from stride import OUT, Simulator, ThreadPoolExecutor, argparse, np


def valid(m):
    return (
        not m["fall"]
        and m["speed"] >= 0.25
        and m["flying_steps"] >= 30
        and m["longest"] >= 10
        and m["drift"] <= 0.15
        and m["slip"] <= 0.08
        and min(m["clearance"]) >= 8
        and m["min_hip_deg"] > -45
    )


def search(paths, sim, count, workers=6, seed=275000):
    def trial(path, s=-1):
        return audit(sim(np.load(path), 500, s))

    with ThreadPoolExecutor(workers) as pool:
        nominal = [
            (path, m) for path, m in zip(paths, pool.map(trial, paths)) if valid(m)
        ]
        nominal.sort(key=lambda pair: -pair[1]["speed"])
        print(len(nominal), "of", len(paths), "meet nominal criteria")
        rows = []
        for path, m in nominal[:16]:
            tests = [pool.submit(trial, path, seed + n) for n in range(count)]
            rows.append((path, m, tests))
        for path, m, tests in rows:
            cases = [f.result() for f in tests]
            print(
                path.relative_to(OUT),
                *(
                    round(m[k], 3)
                    for k in (
                        "speed",
                        "drift",
                        "slip",
                        "flying_steps",
                        "longest",
                        "peak_dps",
                    )
                ),
                "finish",
                sum(not c["fall"] for c in cases),
                "pass",
                sum(map(valid, cases)),
                "mean m",
                round(sum(c["x"] for c in cases) / max(1, count), 2),
                flush=True,
            )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--pwm", action="store_true")
    ap.add_argument("--slew", type=float, default=240)
    ap.add_argument("-n", type=int, default=5)
    a = ap.parse_args()
    paths = [f for name in a.dirs for f in sorted((OUT / name).glob("*.npy"))]
    search(paths, Simulator(a.motor, a.slew, a.pwm), a.n)
