"""Learn a periodic feedback controller by parallel direct policy search."""

import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"
import argparse
import ctypes as ct
import json
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from biped import DT, Biped, mj, np

HERE = Path(__file__).resolve().parent
OUT = HERE / "runs" / "stride"
NOMINAL = -1
# cos(phi) is +1 as the left foot leaves the ground. Right is half a cycle later.
# Each row gives hip roll, hip pitch, knee, ankle roll in model coordinates.
INITIAL = np.array(
    [
        2,
        0,
        0,
        -2,  # constant corrections from the bent stance
        -4,
        -4,
        5,
        1,  # sin
        0,
        13,
        -10,
        0,  # cos
        0,
        0,
        0,
        0,  # sin(2*phase)
        0,
        0,
        0,
        0,  # cos(2*phase)
        0,
        0,
        0,
        0,  # asymmetric trim
        0.1,
        -0.3,
        -0.2,
        0.25,  # roll / pitch feedback
        0,
        0,
        0,
        0,  # gyro feedback
        0,
        0,
        0.15,
        0,  # heading feedback
        1.9,
        -0.4,
        0.35,  # frequency, initial phase, startup duration
    ],
    float,
)
SCALE = np.array(
    [
        2,
        3,
        3,
        2,
        4,
        4,
        4,
        4,
        4,
        4,
        4,
        4,
        2,
        2,
        2,
        2,
        2,
        2,
        2,
        2,
        1,
        1,
        1,
        1,
        0.2,
        0.2,
        0.2,
        0.2,
        1,
        1,
        1,
        1,
        0.1,
        0.1,
        0.2,
        0.2,
        0.15,
        0.28,
        0.09,
    ]
)


def kernel():
    src = HERE / "stride.cpp"
    OUT.mkdir(parents=True, exist_ok=True)
    root = Path(mj.__file__).parent
    lib = OUT / f"stride-{mj.__version__}-{src.stat().st_mtime_ns}.so"
    if not lib.exists():
        tmp = lib.with_suffix(f".{os.getpid()}.tmp")
        subprocess.run(
            [
                "g++",
                "-std=c++17",
                "-O3",
                "-shared",
                "-fPIC",
                str(src),
                "-I",
                str(root / "include"),
                str(root / f"libmujoco.so.{mj.__version__}"),
                "-o",
                str(tmp),
            ],
            check=True,
        )
        tmp.replace(lib)
    fn = ct.CDLL(str(lib)).run_stride
    fn.argtypes = [
        ct.c_void_p,
        ct.c_void_p,
        np.ctypeslib.ndpointer(np.float64, ndim=1, flags="C_CONTIGUOUS"),
        ct.c_int,
        ct.c_int,
        ct.c_double,
        ct.c_double,
        np.ctypeslib.ndpointer(np.float64, ndim=2, flags="C_CONTIGUOUS"),
        ct.c_int,
        ct.c_void_p,
        ct.c_double,
        ct.c_int,
    ]
    fn.restype = ct.c_int
    return fn


class Simulator:
    def __init__(self, motor_speed=315, slew=240, pwm=False):
        self.run = kernel()
        self.cache = threading.local()
        self.motor_speed = motor_speed
        self.slew, self.pwm = slew, pwm

    def __call__(self, params, frames, seed=NOMINAL, replay=None, *, export_commands=False):
        if not hasattr(self.cache, "envs"):
            self.cache.envs = {}
        envs = self.cache.envs
        varied = seed != NOMINAL
        if varied not in envs:
            envs[varied] = Biped(randomize=varied)
        e = envs[varied]
        e.reset(seed=seed if varied else None)
        p = np.ascontiguousarray(params, dtype=float)
        if (
            p.shape != INITIAL.shape
            or not np.isfinite(p).all()
            or p[38] <= 0
            or frames < 1
        ):
            raise ValueError("Invalid policy or duration")
        if replay is not None:
            replay = np.ascontiguousarray(replay, dtype=float)
            if replay.shape != (frames, 8):
                raise ValueError("Expected eight controls per frame")
        # 0:4 contact fractions, 4:6 COM travel, 6 height, 7:10 attitude,
        # 10:16 sole clearance, up and x, 16 contact speed, 17:20 peak
        # torque, peak dps and squared effort, 20 sole gap, 21 phase,
        # 22:37 qpos, 37:45 controls, 45 abort, 46:86 substep contacts,
        # 86:94 mean squared actuator torque per joint.
        if (e.frames, e.m.nq, e.m.nv, e.m.nu, e.m.ngeom) != (40, 15, 14, 8, 28):
            raise ValueError("Expected v7 model at 2 kHz and 39 controller parameters")
        # Optional 94:102 are pre-PWM target angles in degrees.
        out = np.zeros((frames, 102 if export_commands else 94))
        start = e.d.subtree_com[1, :2].copy()
        n = self.run(
            e.m._address,
            e.d._address,
            p,
            frames,
            e.delay,
            e.rate / DT * 180 / np.pi * (self.slew / 240),
            self.motor_speed,
            out,
            out.shape[1],
            None if replay is None else replay.ctypes.data,
            self.slew,
            self.pwm,
        )
        z = out[:n]
        z[:, 4:6] -= start
        return z


def flights(z):
    # Continuous no-contact >=10 ms directly between opposite stances >=40 ms.
    signal = z[:, 46:86].ravel()
    edges = np.r_[0, np.flatnonzero(np.diff(signal)) + 1, len(signal)]
    lengths = np.diff(edges) * 0.5
    states = signal[edges[:-1]]
    events = []
    streak = longest = 0
    for i in range(1, len(states) - 1):
        if (
            states[i] == 0
            and lengths[i] >= 10
            and {states[i - 1], states[i + 1]} == {1, 2}
            and min(lengths[i - 1], lengths[i + 1]) >= 40
        ):
            events.append(float(lengths[i]))
            streak += 1
            longest = max(longest, streak)
        elif states[i] not in (1, 2):
            streak = 0
    return {
        "flying_steps": len(events),
        "longest": longest,
        "median_ms": float(np.median(events)) if events else 0.0,
    }


def metrics(z):
    # Contact fractions: flight, left only, right only, double support.
    t = len(z) * DT
    c = z[:, :4].mean(0)
    return {
        "seconds": round(t, 2),
        "fall": bool(z[-1, 45]),
        "x": z[-1, 4],
        "speed": z[-1, 4] / t,
        "drift": abs(z[:, 5]).max(),
        "heading": np.degrees(abs(z[:, 9])).mean(),
        "flight": c[0],
        "left": c[1],
        "right": c[2],
        "both": c[3],
        "slip": z[:, 16].mean(),
        "clearance": np.percentile(z[:, 10:12], 95, axis=0) * 1000,
        "knees": np.degrees(z[:, [31, 35]]).mean(0),
        "height": z[:, 6].mean() * 1000,
        "gap": z[:, 20].min() * 1000,
        "peak_torque": z[:, 17].max(),
        "peak_dps": z[:, 18].max(),
    }


def describe(z):
    r = metrics(z)
    return " ".join(
        f"{k}={v if isinstance(v, bool) else np.round(v, 3)}" for k, v in r.items()
    )


def score(z, frames, speed, mode="original"):
    x, y, h, roll, pitch, yaw = z[:, 4:10].T
    wave = np.sin(z[:, 21] - 0.22)
    swing = np.maximum(np.stack((wave, -wave), axis=1), 0)
    stance = z[:, [2, 1]]
    lift = np.clip(z[:, 10:12] / 0.009, 0, 1.2)
    # A lifted foot only counts while the other leg is bearing weight.
    steps = (swing * stance * (1 + lift)).sum(1)
    balance = np.minimum(stance.mean(0), 0.35).sum()
    r = 2.2 + 2.3 * steps - 6 * z[:, 0] - 2 * z[:, 16]
    r -= 5 * roll**2 + 4 * pitch**2 + 3 * yaw**2 + 5 * np.abs(y)
    r -= np.minimum(((h - 0.184) / 0.014) ** 2, 3) * 0.5
    r -= 0.12 * ((np.degrees(z[:, [31, 35]]) - 17 - 12 * swing) ** 2).mean(1) / 225
    r -= np.maximum(0.005 - z[:, 20], 0) * 200
    r -= 0.14 * z[:, 19]
    if mode != "original":
        r -= 0.45 * ((np.degrees(z[:, [31, 35]]) - 16 - 10 * swing) ** 2).mean(1) / 144
        r -= 10 * yaw**2 + 6 * np.abs(y) + 4 * z[:, 16]
        r -= np.maximum(0.012 - z[:, 20], 0) * 200
    if mode == "bend":
        r -= ((np.degrees(z[:, [31, 35]]) - 18 - 12 * swing) ** 2).mean(1) / 110
        r -= 10 * roll**2 + 8 * pitch**2
    if mode in ("run", "sprint", "race", "record"):
        # Reward both soles off the floor around a scheduled support change.
        near = np.clip(1 - np.abs(wave) * 1.6, 0, 1)
        r += (3 + 22 * near) * z[:, 0] - 6 * z[:, 3] + 2 * steps
        r -= 0.012 * np.maximum(0, z[:, 18] - 310)
        r -= np.maximum(0, z[:, 16] - 0.08) * 8
        r -= 7 * roll**2
    if mode in ("sprint", "race", "record"):
        f = flights(z)
        r += 1.25 * f["flying_steps"] / (len(z) * DT) + 4 * z[:, 0] - 8 * z[:, 3]
        r -= 4 * np.maximum(0, np.abs(y) - 0.06)
    total = len(z) * DT
    vx = x[-1] / total
    progress = 4 * min(vx / speed, 1.2) - 2 * abs(vx - speed) / speed
    if mode in ("race", "record"):
        progress += 26 * (min(vx, speed) - 0.30) - 8 * abs(y[-1])
        r -= 6 * z[:, 16] + 0.08 * z[:, 19]
    if mode == "record":
        progress += 55 * (vx - 0.40) - 140 * max(0, z[:, 16].mean() - 0.074)
        progress -= 15 * max(0, abs(y).max() - 0.10)
    return (r.sum() + len(z) * (progress + balance) - 40 * z[-1, 45]) / frames


def optimize(args):
    import cma

    sim = Simulator(args.motor, args.slew, args.pwm)
    stock = Simulator(0)
    base = np.load(args.init) if args.init else INITIAL.copy()
    if args.frequency:
        base[36] = args.frequency
    out = OUT / args.name
    out.mkdir(exist_ok=False)
    (out / "settings.json").write_text(json.dumps(vars(args), indent=2))
    es = cma.CMAEvolutionStrategy(
        np.zeros(len(base)),
        args.sigma,
        {"seed": args.seed, "popsize": args.pop, "verbose": -9},
    )

    def params(x):
        p = base + SCALE * x
        p[36] = np.clip(p[36], 1.1, 4.0 if args.mode in ("race", "record") else 3.0)
        p[38] = np.clip(p[38], 0.12, 0.8)
        return p

    start = time.monotonic()
    best = -np.inf
    with ThreadPoolExecutor(args.workers) as pool:
        for gen in range(args.generations):
            xs = es.ask()
            ps = [params(x) for x in xs]
            seeds = [NOMINAL] + [
                (args.seed * 1000 + gen * args.random + i) for i in range(args.random)
            ]
            cases = [(sim, s) for s in seeds]
            if args.stock:
                cases.append((stock, NOMINAL))
            fs = [
                pool.submit(engine, p, args.frames, s)
                for p in ps
                for engine, s in cases
            ]
            scores = np.array(
                [score(f.result(), args.frames, args.speed, args.mode) for f in fs]
            ).reshape(len(xs), -1)
            fit = 0.6 * scores.mean(1) + 0.4 * scores.min(1)
            es.tell(xs, (-fit).tolist())
            i = int(fit.argmax())
            if fit[i] > best:
                best = fit[i]
                np.save(out / "best.npy", ps[i])
            if gen % 5 == 0 or gen == args.generations - 1:
                mean = params(es.mean)
                np.save(out / f"mean{gen:03d}.npy", mean)
                np.save(out / f"top{gen:03d}.npy", ps[i])
                print(
                    f"gen {gen} {time.monotonic() - start:.0f}s sigma {es.sigma:.2f} "
                    f"fitness {fit.mean():.2f}/{fit[i]:.2f} best {best:.2f} "
                    f"freq {ps[i][36]:.2f} {describe(fs[i * len(cases)].result())}",
                    flush=True,
                )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("name")
    ap.add_argument("--init")
    ap.add_argument("--workers", type=int, default=10)
    ap.add_argument("--pop", type=int, default=32)
    ap.add_argument("--frames", type=int, default=95)
    ap.add_argument("--generations", type=int, default=100)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--speed", type=float, default=0.19)
    ap.add_argument("--frequency", type=float)
    ap.add_argument("--sigma", type=float, default=0.8)
    ap.add_argument("--random", type=int, default=0)
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--slew", type=float, default=240)
    ap.add_argument("--pwm", action="store_true")
    ap.add_argument(
        "--mode",
        choices=["original", "walk", "bend", "run", "sprint", "race", "record"],
        default="original",
    )
    ap.add_argument("--stock", action="store_true")
    optimize(ap.parse_args())
