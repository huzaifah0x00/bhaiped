"""Real-time deterministic rollout alongside accelerated training."""
import time

import mujoco as mj
import mujoco.viewer
import numpy as np

from biped import ACTOR, Biped, DT


class Live:
    def __init__(self):
        self.env = Biped()
        self.viewer = mj.viewer.launch_passive(self.env.m, self.env.d,
                                               show_left_ui=False, show_right_ui=False)
        self.viewer.cam.distance = .56
        self.viewer.cam.azimuth = 120
        self.viewer.cam.elevation = -13
        self.reset = True
        self.next = self.start = time.monotonic()
        self.falls = self.finished = 0
        self.speed = None

    def tick(self, agent, count, total, speed, warmup):
        now = time.monotonic()
        if now < self.next or not self.viewer.is_running():
            return
        self.next = now + DT
        env, v = self.env, self.viewer
        if self.reset or speed != self.speed:
            self.obs, _ = env.reset(options={"speed": speed})
            self.distance = self.score = 0.
            self.reset = False
            self.speed = speed
        if count < warmup:
            label = "Collecting replay  |  bent stance"
            action = np.zeros(8)
        else:
            label = "Policy evaluation"
            action = agent.sample_actions(count, {"next_observation": self.obs[None, :ACTOR]},
                                          training=False)[0]
        self.obs, reward, fell, timeout, info = env.step(action)
        self.distance += info["vx"] * DT
        self.score += reward
        elapsed = env.steps * DT
        if fell or timeout:
            self.reset = True
            self.falls += int(fell)
            self.finished += int(not fell)
            label = "Fall" if fell else "Completed 10 seconds"
            self.next += .55
        rate = count / max(now - self.start, .01)
        lines = [f"Bhai-ped   /   FlashSAC     {count / total:.2%}",
                 f"{count:,} / {total:,} steps    {rate:.0f} steps/s",
                 label, f"Target   {speed:.2f} m/s     Mean   {self.distance / elapsed:+.2f} m/s",
                 f"Time   {elapsed:.2f} s     Distance   {self.distance * 100:+.1f} cm",
                 f"Height   {1000*info['height']:.0f} mm     Heading   {np.degrees(info['yaw']):+.0f} deg",
                 f"Knees   {np.degrees(info['knee_l']):.0f} / {np.degrees(info['knee_r']):.0f} deg",
                 f"Return   {self.score:.1f}     Falls   {self.falls}     Finished   {self.finished}"]
        with v.lock():
            v.cam.lookat[:] = [*env.d.qpos[:2], .1]
        v.set_texts([(mj.mjtFontScale.mjFONTSCALE_150, mj.mjtGridPos.mjGRID_TOPLEFT,
                      "\n".join(lines), "" )])
        v.sync()

    def close(self):
        self.viewer.close()
