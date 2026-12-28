"""Bhai-ped v7, 50 Hz position control. Positive X is forward."""
from pathlib import Path
import sys

import gymnasium as gym
import mujoco as mj
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "firmware/sim"))
import physics

DT = 0.02
HORIZON = 500
SCALE = np.deg2rad([18, 35, 45, 22] * 2)
RATE = np.deg2rad(240) * DT
LEGACY_ACTOR = 25  # up, gyro, speed, phase sin/cos, two commanded poses
ACTOR = LEGACY_ACTOR + 2  # sin/cos of heading relative to the track
STANCE = np.deg2rad([0, -20, 20, 0] * 2)
LOW = np.deg2rad([-18, -35, 0, -22] * 2)
HIGH = np.deg2rad([18, 15, 45, 22] * 2)


def posture_cost(height, vz, roll, pitch):
    high = max(0., height - .188) / .012
    low = max(0., .178 - height) / .012
    return min(1., high**2 + low**2) + 2 * vz**2 + 2 * roll**2 + pitch**2


def knee_reference(phase, moving):
    # Smoothly flex the swing leg and extend it before touchdown.
    if not moving:
        return STANCE[[2, 6]]
    wave = np.sin(phase)
    return np.deg2rad(16. + 16. * np.maximum([wave, -wave], 0.)**2)


class Biped(gym.Env):
    def __init__(self, speed=.15, randomize=False, legacy=False):
        self.speed, self.randomize = speed, randomize
        self.legacy = legacy
        self.actor_size = LEGACY_ACTOR if legacy else ACTOR
        self.stance = np.zeros(8) if legacy else STANCE
        self.m = m = physics.model()
        self.d = mj.MjData(m)
        names = [f"{leg}_{joint}" for leg in physics.LEGS for joint in physics.JOINTS]
        assert [m.actuator(i).name for i in range(m.nu)] == names
        self.frames = round(DT / m.opt.timestep)
        assert np.isclose(self.frames * m.opt.timestep, DT)
        self.feet = [m.geom(f"{leg}_sole").id for leg in physics.LEGS]
        self.floor = m.geom("floor").id
        self.mass = m.body_mass.copy()
        self.inertia = m.body_inertia.copy()
        self.force = m.actuator_forcerange.copy()
        self.d.ctrl[:] = self.stance
        physics.settle(m, self.d)
        self.start = self.d.qpos.copy()
        self.action_space = gym.spaces.Box(-1., 1., (8,), np.float32)
        size = self.actor_size + (21 if legacy else 23)
        self.observation_space = gym.spaces.Box(-np.inf, np.inf, (size,), np.float32)

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        m, d = self.m, self.d
        self.target = (options or {}).get("speed", self.speed)
        self.delay = 0
        self.rate = RATE
        if self.randomize:
            rng = self.np_random
            factor = rng.uniform(.9, 1.1, m.nbody)
            m.body_mass[:] = self.mass * factor
            m.body_inertia[:] = self.inertia * factor[:, None]
            m.geom_friction[self.feet, 0] = rng.uniform(.65, 1.2)
            m.actuator_forcerange[:] = self.force * rng.uniform(.75, 1., (8, 1))
            self.delay = int(rng.integers(3))
            self.rate *= rng.uniform(.8, 1.)
            mj.mj_setConst(m, d)
        mj.mj_resetData(m, d)
        d.qpos[:] = self.start
        d.ctrl[:] = self.stance
        mj.mj_forward(m, d)
        self.history = np.tile(self.stance, (2, 1))
        self.steps = 0
        self.phase = 0.
        return self.observe(), {}

    def observe(self):
        d = self.d
        # FlashSAC's asymmetric actor only sees the prefix.
        actor = np.r_[d.xmat[1, 6:9], d.qvel[3:6] / 5, self.target,
                      np.sin(self.phase), np.cos(self.phase), self.history.ravel() / np.tile(SCALE, 2)]
        critic = np.r_[d.qpos[7:], d.qvel[6:] / 5, d.qvel[:3], d.geom_xpos[self.feet, 2] * 10]
        if not self.legacy:
            yaw = np.arctan2(d.xmat[1, 3], d.xmat[1, 0])
            actor = np.r_[actor, np.sin(yaw), np.cos(yaw)]
            critic = np.r_[critic, (d.qpos[2] - .184) * 50, d.subtree_com[1, 1] * 10]
        return np.r_[actor, critic].astype(np.float32)

    def step(self, action):
        d = self.d
        action = np.clip(action, -1, 1)
        if self.legacy:
            goal = action * SCALE
        else:
            # Zero action holds the bent pose. Both knees flex forward in model space.
            goal = STANCE + action * np.where(action >= 0, HIGH - STANCE, STANCE - LOW)
        change = np.clip(goal - self.history[0], -RATE, RATE)
        command = self.history[0] + change
        delayed = self.history[self.delay - 1] if self.delay else command
        d.ctrl[:] += np.clip(delayed - d.ctrl, -self.rate, self.rate)
        self.history[1] = self.history[0]
        self.history[0] = command
        before = d.subtree_com[1].copy()
        feet = d.geom_xpos[self.feet].copy()
        mj.mj_step(self.m, d, nstep=self.frames)
        mj.mj_forward(self.m, d)
        self.steps += 1
        self.phase += 2 * np.pi * DT * (1.3 + 2 * self.target)
        vx, vy, vz = (d.subtree_com[1] - before) / DT
        up = d.xmat[1, 8]
        fallen = bool(up < .65 or d.qpos[2] < .12)
        touching = set()
        for a, b in d.contact.geom:
            if self.floor in (a, b):
                g = b if a == self.floor else a
                if g not in self.feet:
                    fallen = True
                touching.add(g)
        contact = np.array([g in touching for g in self.feet])
        delta = d.geom_xpos[self.feet] - feet
        slip = np.linalg.norm(delta[contact, :2], axis=1).sum() / DT
        # Alternate swing feet. Require clearance and support to earn the bonus.
        swing = int(np.sin(self.phase) < 0)
        lift = d.geom_xpos[self.feet[swing], 2] > .009
        gait = float(self.target > 0 and lift and not contact[swing] and contact[1-swing])
        # World +X follows the track. Bound the cost of leaving the centerline.
        yaw = np.arctan2(d.xmat[1, 3], d.xmat[1, 0])
        lateral_offset = d.subtree_com[1, 1]
        roll = np.arctan2(d.xmat[1, 7], up)
        pitch = np.arcsin(np.clip(-d.xmat[1, 6], -1., 1.))
        knees = d.qpos[[9, 13]]
        sole_up = d.geom_xmat[self.feet, 8]
        if not self.legacy:
            # Use the lowest corner, so merely rotating a toe up earns no lift.
            g = self.feet[swing]
            clearance = d.geom_xpos[g, 2] - np.abs(d.geom_xmat[g, 6:9]) @ self.m.geom_size[g]
            gait = float(self.target > 0 and not contact[swing] and contact[1-swing]
                         and clearance > .005)
        reward = (4 * np.exp(-((vx - self.target) / .15)**2) + up
                  + .7 * gait - 8 * vy**2 - .2 * d.qvel[5]**2
                  - 1.5 * (1 - np.cos(yaw)) - np.tanh((lateral_offset / .10)**2)
                  - .05 * np.mean((change / RATE)**2) - .001 * (d.actuator_force @ d.actuator_force)
                  - 2 * slip - 5 * fallen)
        if not self.legacy:
            reward -= posture_cost(d.qpos[2], vz, roll, pitch)
            knee_error = (knees - knee_reference(self.phase, self.target > 0)) / np.deg2rad(12)
            reward += .7 * np.exp(-knee_error**2).mean()
            # Load the supporting sole most at mid-stance, allow rocking at transfer.
            stance = 1 - swing
            if contact[stance] and self.target > 0:
                flat = np.exp(-max(0., 1 - sole_up[stance]) / .006)
                reward += .5 * abs(np.sin(self.phase)) * flat
        info = dict(vx=vx, vy=vy, slip=slip, support=int(contact[0]) - int(contact[1]),
                    height=d.qpos[2], yaw=yaw, roll=roll, knee_l=knees[0], knee_r=knees[1],
                    flat=int(np.sum(contact & (sole_up > np.cos(np.deg2rad(5))))),
                    contacts=int(contact.sum()),
                    flight=not touching, gait=gait)
        return self.observe(), float(reward), fallen, self.steps >= HORIZON, info


gym.register("Biped-v0", entry_point=Biped)
