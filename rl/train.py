"""Local FlashSAC trainer. No network logger or hardware I/O."""
import argparse
import copy
import json
import os
import shutil
from pathlib import Path
import sys
import time
from functools import partial

import gymnasium as gym
import numpy as np

from biped import ACTOR, Biped, DT, ROOT

FLASH = Path(os.environ.get("FLASHSAC_DIR", ROOT.parent / "FlashSAC"))
sys.path.insert(0, str(FLASH))
os.environ.setdefault("TORCH_COMPILE_DISABLE", "1")


def create(env, args, warmup):
    import torch
    from omegaconf import OmegaConf
    from flash_rl.agents import create_agent

    torch.set_num_threads(1)
    torch.manual_seed(args.seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"FlashSAC on {device}", flush=True)
    cfg = OmegaConf.load(FLASH / "configs/agent/flashSAC.yaml")
    cfg.update(dict(seed=args.seed, gamma=.99, n_step=1, asymmetric_observation=True,
                    device_type=device, buffer_device_type=device, use_compile=False,
                    use_amp=False, sample_batch_size=min(512, warmup),
                    buffer_min_length=warmup, buffer_max_length=min(300_000, args.steps),
                    learning_rate_warmup_step=0, learning_rate_decay_step=args.steps // args.envs,
                    critic_min_v=-cfg.normalized_G_max, critic_max_v=cfg.normalized_G_max))
    return create_agent(env.observation_space, env.action_space,
                        {"actor_observation_size": (ACTOR,)}, cfg)


def evaluate(policy, env, speed, viewer=None, *, seed=None):
    obs, _ = env.reset(seed=seed, options={"speed": speed})
    total = dx = dy = slip = flight = switches = 0
    last = 0
    samples = []
    drift = 0.
    while True:
        start = time.monotonic()
        action = policy(obs[None, :env.actor_size])[0]
        obs, reward, fell, timeout, info = env.step(action)
        samples.append(info)
        if viewer:
            viewer.cam.lookat[:] = [*env.d.qpos[:2], .1]
            viewer.sync()
            time.sleep(max(0, DT - (time.monotonic() - start)))
        total += reward
        dx += info["vx"] * DT
        dy += info["vy"] * DT
        drift = max(drift, abs(dy))
        slip += info["slip"] * DT
        flight += int(info["flight"])
        if info["support"]:
            switches += int(last == -info["support"])
            last = info["support"]
        if fell or timeout or (viewer and not viewer.is_running()):
            break
    duration = env.steps * DT
    def values(key):
        return np.array([s[key] for s in samples])

    heights = values("height") * 1000
    left, right = np.degrees([values("knee_l"), values("knee_r")])
    return dict(target=speed, seconds=duration, fell=fell, meters=round(dx, 4),
                mps=round(dx / duration, 4), lateral_m=round(dy, 4), slip_m=round(slip, 4),
                max_drift_m=round(drift, 4), heading_deg=round(np.degrees(abs(values("yaw")).mean()), 1),
                roll_deg=round(np.degrees(abs(values("roll")).mean()), 1),
                height_mm=round(heights.mean(), 1), bounce_mm=round(heights.std(), 1),
                high_pct=round(100 * (heights > 188).mean(), 1),
                knees_deg=[round(float(left.mean()), 1), round(float(right.mean()), 1)],
                flat_pct=round(100 * values("flat").sum() / max(1, values("contacts").sum()), 1),
                switches=switches, flight_frames=flight, reward=round(total, 2))


def quality(row):
    """Independent of reward scale. Give credit for forward walking over a full trial."""
    speed = row["target"]
    tracking = max(0., 1. - abs(row["mps"] - speed) / max(.05, speed))
    walking = min(1., row["switches"] / (2 * row["seconds"])) if speed else 1.
    drift = 1 / (1 + row["max_drift_m"] / .15)
    stability = 1 / (1 + row["heading_deg"] / 15 + row["slip_m"] / row["seconds"] / .1)
    posture = (1 - row["high_pct"] / 100 + row["flat_pct"] / 100) / 2
    score = .1 + tracking * walking * (.35 + .25 * drift + .15 * stability + .15 * posture)
    return float(row["seconds"] / 10 * score)


def ready(row):
    return (not row["fell"] and row["switches"] >= 15 and row["max_drift_m"] <= .2
            and abs(row["mps"] - row["target"]) <= .25 * row["target"]
            and row["heading_deg"] < 15 and row["high_pct"] <= 40)


def link_checkpoint(directory, name, checkpoint):
    tmp = directory / ".next"
    tmp.symlink_to(checkpoint.name)
    tmp.replace(directory / name)


def cpu_policy(agent):
    # Match play.py inference without consuming the learner's RNG or changing its device.
    import torch
    actor = copy.deepcopy(agent._actor.network).cpu().eval()

    @torch.no_grad()
    def policy(x):
        return actor.get_mean_and_std(torch.from_numpy(x), training=False)[0].tanh().numpy()
    return policy


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", type=int, default=1_000_000)
    parser.add_argument("--envs", type=int, default=8)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=Path("runs") / time.strftime("%Y%m%d-%H%M%S"))
    parser.add_argument("--load", type=Path)
    parser.add_argument("--live", action="store_true", help="show policy in MuJoCo during training")
    parser.add_argument("--speed", type=float, help="fixed target in m/s instead of curriculum")
    parser.add_argument("--nominal", action="store_true", help="disable parameter randomization")
    args = parser.parse_args()
    if args.envs < 1 or args.steps % args.envs or args.steps < args.envs * 4:
        parser.error("steps must be a multiple of envs and allow at least four batches")
    if args.load and not (args.load / "evaluation.json").is_file():
        parser.error("Use a new heading-aware checkpoint for training. Older policies support playback only.")
    args.out.mkdir(parents=True, exist_ok=False)
    (args.out / "args.json").write_text(json.dumps(vars(args), default=str, indent=2))
    warmup = min(10_000, args.steps // 4)
    env = gym.vector.AsyncVectorEnv([partial(Biped, randomize=not args.nominal)] * args.envs,
                                    autoreset_mode=gym.vector.AutoresetMode.SAME_STEP)
    live = None
    try:
        agent = create(env, args, warmup)
        if args.load:
            agent.load(str(args.load))
        test = Biped()
        if args.live:
            from live import Live
            live = Live()
        env.action_space.seed(args.seed)
        start = time.monotonic()
        speeds = [args.speed] if args.speed is not None else [.15, .20, .25, .30]
        stage = streak = 0
        speed = speeds[stage]
        env.set_attr("speed", speed)
        obs, _ = env.reset(seed=args.seed)
        best = {}
        previous = None
        def policy(x):
            return agent.sample_actions(0, {"next_observation": x}, training=False)

        for step in range(0, args.steps, args.envs):
            if agent.can_start_training():
                actions = agent.sample_actions(step, {"next_observation": obs}, training=True)
            else:
                actions = env.action_space.sample()
            nxt, rewards, term, trunc, info = env.step(actions)
            end = nxt.copy()
            for i in np.flatnonzero(term | trunc):
                end[i] = info["final_obs"][i]
            agent.process_transition(dict(observation=obs, action=actions, reward=rewards.astype("f"),
                                          terminated=term, truncated=trunc, next_observation=end))
            obs = nxt
            if agent.can_start_training():
                metrics = agent.update()
                if not np.isfinite(list(metrics.values())).all():
                    raise FloatingPointError(metrics)
            count = step + args.envs
            if live:
                live.tick(agent, count, args.steps, speed, warmup)
            if count % (250 * args.envs) == 0:
                print(f"{count:,}/{args.steps:,} steps, target {speed} m/s, {count / (time.monotonic()-start):.0f} steps/s", flush=True)
            if count % (1250 * args.envs) == 0 or count == args.steps:
                native = evaluate(policy, test, speed)
                cpu = evaluate(cpu_policy(agent), test, speed)
                score = round(.7 * min(quality(native), quality(cpu)) + .3 * max(quality(native), quality(cpu)), 5)
                improved = speed not in best or bool(score > best[speed][0])
                row = dict(steps=count, **native, cpu=cpu, score=score, improved=improved)
                checkpoint = args.out / f"step-{count}"
                agent.save(str(checkpoint))
                (checkpoint / "evaluation.json").write_text(json.dumps(row, indent=2))
                link_checkpoint(args.out, "latest", checkpoint)
                retiring = {previous}
                if improved:
                    if speed in best:
                        retiring.add(best[speed][1])
                    best[speed] = (score, checkpoint)
                    link_checkpoint(args.out, f"best-{speed:.2f}", checkpoint)
                    link_checkpoint(args.out, "best", checkpoint)
                for old in retiring - {None} - {path for _, path in best.values()}:
                    shutil.rmtree(old)
                previous = checkpoint
                print(f"GPU / CPU at {speed} m/s   score {score:.3f}" + ("   NEW BEST" if improved else ""))
                for trial in (native, cpu):
                    print(f"  {trial['seconds']:.2f}s   {trial['meters']:+.2f}m forward   "
                          f"{trial['max_drift_m']:.2f}m drift   {trial['height_mm']:.1f}mm pelvis   "
                          f"knees {trial['knees_deg']}   {'fall' if trial['fell'] else 'finished'}", flush=True)
                with (args.out / "eval.jsonl").open("a") as f:
                    print(json.dumps(row), file=f)
                streak = streak + 1 if ready(native) and ready(cpu) else 0
                if streak >= 2 and stage + 1 < len(speeds) and count < args.steps:
                    stage += 1
                    streak = 0
                    speed = speeds[stage]
                    # Switch at each worker's next episode boundary.
                    env.set_attr("speed", speed)
    finally:
        if live:
            live.close()
        env.close()


if __name__ == "__main__":
    main()
