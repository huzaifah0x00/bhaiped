"""Rank checkpoints on 10 s trials. Reserve separate seeds for reporting."""

from itertools import groupby, pairwise

from stride import OUT, Simulator, ThreadPoolExecutor, argparse, metrics, np


def alternations(z):
    # Count only single-leg stances with at least 60 ms of majority contact.
    legs = [
        i for i, g in groupby(z[:, :4].argmax(1)) if i in (1, 2) and len(list(g)) >= 3
    ]
    return sum(a != b for a, b in pairwise(legs))


def brief(z):
    m = metrics(z)
    return np.array(
        [
            not m["fall"],
            m["x"] / 10,
            m["drift"],
            m["flight"],
            min(m["left"], m["right"]),
            min(m["clearance"]),
            min(m["knees"]),
            m["slip"],
            alternations(z),
            m["peak_dps"],
        ]
    )


def batch(paths, count, seed=100, motor=315, stock=True, workers=10):
    sim = Simulator(motor)
    cases = [(sim, -1)]
    if stock:
        cases.append((Simulator(0), -1))
    cases.extend((sim, s) for s in range(seed, seed + count))
    with ThreadPoolExecutor(workers) as pool:
        jobs = [
            [pool.submit(engine, p, 500, s) for engine, s in cases]
            for p in map(np.load, paths)
        ]
        for path, row in zip(paths, jobs):
            yield path, np.array([brief(f.result()) for f in row])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("-n", type=int, default=4)
    ap.add_argument("--seed", type=int, default=100)
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--no-stock", action="store_true")
    args = ap.parse_args()
    paths = [f for name in args.dirs for f in sorted((OUT / name).glob("*.npy"))]
    print(
        "name | finish, speed, drift, air, single, lift, knee, slip, switches, dps | stock | randomized mean"
    )
    for path, a in batch(paths, args.n, args.seed, args.motor, not args.no_stock):
        rows = list(a[: -args.n]) + [a[-args.n :].mean(0)] if args.n else a
        print(
            path.relative_to(OUT),
            *(" ".join(f"{v:.3f}" for v in row) for row in rows),
            flush=True,
        )
