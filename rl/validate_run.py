"""Audit a full run, plus thirty seconds, actuator sensitivity and held-out cases."""

from collections import Counter

from audit_stride import audit
from interference import Screen
from race import valid
from stride import Path, Simulator, ThreadPoolExecutor, argparse, json, np


def validate(path, motor, slew, pwm, seed, n):
    p = np.load(path)
    sim = Simulator(motor, slew, pwm)
    z = sim(p, 500)
    screen = Screen()
    rest = screen.check(screen.env.start)
    extra = Counter(str(pair) for q in z[:, 22:37] for pair in screen.check(q) - rest)
    nominal = audit(z)
    longer = audit(sim(p, 1500))
    with ThreadPoolExecutor(7) as pool:
        trials = list(pool.map(lambda i: audit(sim(p, 500, i)), range(seed, seed + n)))
    summary = {
        "finish": sum(not c["fall"] for c in trials),
        "transfers30": sum(not c["fall"] and c["flying_steps"] >= 30 for c in trials),
        "straight_runs": int(sum(valid(c) for c in trials)),
        "mean_distance_m": np.mean([c["x"] for c in trials]),
        "median_peak_drift_m": np.median([c["drift"] for c in trials]),
    }
    print(
        path,
        motor,
        slew,
        pwm,
        "nominal meets criteria",
        valid(nominal),
        "new mesh pairs",
        extra,
    )
    for case in [nominal, longer]:
        print(
            *(
                f"{k}={v:.3f}"
                for k, v in case.items()
                if k
                in (
                    "seconds",
                    "x",
                    "speed",
                    "drift",
                    "flight",
                    "slip",
                    "flying_steps",
                    "longest",
                    "peak_dps",
                )
            )
        )
    print(summary)
    probe = {}
    for cap, rate, quant in [
        (0, 240, False),
        (315, 240, True),
        (400, 240, True),
        (400, 300, True),
        (motor, slew, False),
    ]:
        probe[f"{cap}/{rate}/pwm={quant}"] = audit(Simulator(cap, rate, quant)(p, 500))
    return {
        "file": str(path),
        "motor": motor,
        "slew": slew,
        "pwm": pwm,
        "seed": seed,
        "count": n,
        "nominal": nominal,
        "new_mesh_pairs": extra,
        "longer": longer,
        "summary": summary,
        "sensitivity": probe,
        "randomized": trials,
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("path", type=Path)
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--slew", type=float, default=240)
    ap.add_argument("--pwm", action="store_true")
    ap.add_argument("--seed", type=int, default=941000)
    ap.add_argument("-n", type=int, default=30)
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()
    result = validate(a.path, a.motor, a.slew, a.pwm, a.seed, a.n)
    if a.out:
        a.out.write_text(json.dumps(result, indent=2) + "\n")
