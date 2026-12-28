"""Measure gait on every physics step, with independent validation seeds."""

from screen_stride import alternations
from stride import (
    INITIAL,
    Biped,
    Path,
    Simulator,
    ThreadPoolExecutor,
    argparse,
    flights,
    json,
    metrics,
    np,
)


def audit(z):
    result = metrics(z)
    for k in ("clearance", "knees"):
        result[k] = result[k].tolist()
    return dict(
        **result,
        **flights(z),
        switches=int(alternations(z)),
        rms_Nm=np.sqrt(z[:, 86:94].mean(0)).tolist(),
        peak_slew=float(
            abs(np.diff(np.degrees(z[:, 37:45]), axis=0)).max(initial=0) * 50
        ),
        air_frames=float(np.mean(z[:, 85] == 0)),
        min_hip_deg=float(np.degrees(z[:, [30, 34]]).min()),
    )


def flash(path):
    from play import load

    policy = load(path, False)
    env = Biped()
    obs, _ = env.reset()
    controls = []
    poses = []
    for _ in range(500):
        obs, _, done, _, _ = env.step(policy(obs[None, : policy.actor_size])[0])
        controls.append(env.d.ctrl.copy())
        poses.append(env.d.qpos.copy())
        if done:
            break
    z = Simulator(0)(INITIAL, len(controls), replay=controls)
    np.testing.assert_allclose(z[:, 22:37], poses[: len(z)], atol=1e-9)
    return z


def evaluate(path, seed, count, motor):
    if path.is_dir():
        return {"flash": audit(flash(path))}
    p = np.load(path)
    report = {}
    for cutoff in dict.fromkeys([0, motor]):
        sim = Simulator(cutoff)
        with ThreadPoolExecutor(8) as pool:
            trials = list(
                pool.map(
                    lambda s, sim=sim: audit(sim(p, 500, s)),
                    [-1, *range(seed, seed + count)],
                )
            )
        label = "stock" if cutoff == 0 else str(cutoff)
        report[label] = {"nominal": trials[0], "randomized": trials[1:]}
        print(label, "nominal", json.dumps(trials[0], default=float))
        if count:
            rows = trials[1:]
            ok = [r for r in rows if not r["fall"] and r["seconds"] == 10]
            print(
                "completed",
                len(ok),
                "walked",
                sum(r["x"] >= 1.5 and r["switches"] >= 25 for r in ok),
                "straight",
                sum(
                    r["x"] >= 1.5 and r["switches"] >= 25 and r["drift"] <= 0.15
                    for r in ok
                ),
                "mean x, drift, flight steps (all trials)",
                np.mean([[r["x"], r["drift"], r["flying_steps"]] for r in rows], 0),
            )
    return {"file": str(path), "seed": seed, "count": count, "cases": report}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("path", type=Path)
    ap.add_argument("--seed", type=int, default=810000)
    ap.add_argument("-n", type=int, default=20)
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    report = evaluate(args.path, args.seed, args.n, args.motor)
    if args.out:
        args.out.write_text(json.dumps(report, indent=2) + "\n")
    elif args.path.is_dir():
        print(report)
