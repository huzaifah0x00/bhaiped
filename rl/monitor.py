"""Watch completed checkpoints and test promising walks on randomized robots."""
import argparse
import json
import os
from pathlib import Path
import tempfile
import time

import numpy as np

from biped import Biped
from play import load
from train import evaluate, link_checkpoint, quality, ready


def validate(checkpoint, seeds):
    speed = json.loads((checkpoint / "evaluation.json").read_text())["target"]
    policy = load(checkpoint, None)
    env = Biped(randomize=True)
    trials = [dict(seed=s, **evaluate(policy, env, speed, seed=s)) for s in seeds]
    return dict(checkpoint=checkpoint.name, target=speed, trials=trials,
                finished=sum(not t["fell"] for t in trials),
                passed=sum(bool(ready(t)) for t in trials),
                score=round(float(np.mean([quality(t) for t in trials])), 5))


def check(run, row, seeds):
    # Hard links keep files stable if the trainer rotates a checkpoint mid-test.
    path = run / f"step-{row['steps']}"
    saved = run / "validation"
    saved.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=saved) as temp:
        snapshot = Path(temp) / path.name
        snapshot.mkdir()
        try:
            for source in (path / "evaluation.json", path / "actor.pt"):
                os.link(source, snapshot / source.name)
        except FileNotFoundError:
            print(f"Already rotated: {path.name}", flush=True)
            return
        result = validate(snapshot, seeds)
        with (run / "validation.jsonl").open("a") as log:
            print(json.dumps(result), file=log)
        print(f"{path.name}  {result['finished']}/{len(seeds)} finished, "
              f"{result['passed']}/{len(seeds)} passed, score {result['score']:.3f}", flush=True)
        name = f"best-{row['target']:.2f}"
        link = saved / name
        previous = link.resolve() if link.is_symlink() else None
        if previous and json.loads((previous / "validation.json").read_text())["score"] >= result["score"]:
            return
        # Retain the actor for playback even if the nominal leader changes later.
        (snapshot / "validation.json").write_text(json.dumps(result, indent=2))
        winner = saved / snapshot.name
        snapshot.rename(winner)
        link_checkpoint(saved, name, winner)


def watch(run, seeds):
    total = json.loads((run / "args.json").read_text())["steps"]
    log = run / "eval.jsonl"
    last = 0
    while last < total:
        if log.exists():
            rows = [json.loads(s) for s in log.read_text().splitlines(keepends=True) if s.endswith("\n")]
            for row in rows:
                if row["steps"] <= last:
                    continue
                last = row["steps"]
                nominal = [row, row["cpu"]]
                print(f"{last:,}/{total:,}  {row['target']} m/s   "
                      f"min time {min(t['seconds'] for t in nominal):.2f}s   "
                      f"max drift {max(t['max_drift_m'] for t in nominal):.2f}m", flush=True)
                # Only test candidates with meaningful forward movement on both devices.
                if all(not t["fell"] and t["mps"] >= .5 * row["target"] for t in nominal):
                    check(run, row, seeds)
        if last == total:
            print("Final evaluation recorded.", flush=True)
            break
        if time.time() - (log if log.exists() else run / "args.json").stat().st_mtime > 240:
            raise SystemExit("No new evaluation for four minutes. Check the training log.")
        time.sleep(3)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    parser.add_argument("--seeds", type=int, default=5)
    args = parser.parse_args()
    if args.seeds < 1:
        parser.error("At least one seed is required")
    watch(args.run, range(1000, 1000 + args.seeds))
