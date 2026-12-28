import unittest

import gymnasium as gym
import mujoco
import numpy as np

from biped import ACTOR, Biped, DT, HORIZON, RATE, SCALE, STANCE, knee_reference, posture_cost
from train import evaluate, quality, ready


class BipedTests(unittest.TestCase):
    def test_stand(self):
        env = gym.make("Biped-v0", speed=0.)
        obs, _ = env.reset(seed=0)
        self.assertTrue(env.observation_space.contains(obs))
        for i in range(HORIZON):
            obs, reward, fell, timeout, info = env.step(np.zeros(8, np.float32))
            self.assertFalse(fell)
            self.assertEqual(timeout, i == HORIZON - 1)
            self.assertTrue(np.isfinite(reward))
        self.assertAlmostEqual(env.unwrapped.d.time, HORIZON * DT)
        self.assertLess(abs(env.unwrapped.d.qpos[0]), .002)
        self.assertAlmostEqual(env.unwrapped.d.qpos[2], .184, delta=.001)
        np.testing.assert_allclose(np.degrees(env.unwrapped.d.qpos[[9, 13]]), 20., atol=1)
        env.close()

    def test_commands_and_fall(self):
        env = Biped()
        env.reset()
        obs, *_ = env.step(np.ones(8))
        np.testing.assert_allclose(env.d.ctrl, STANCE + RATE)
        np.testing.assert_allclose(obs[9:17], (STANCE + RATE) / SCALE)
        np.testing.assert_allclose(obs[17:25], STANCE / SCALE)
        env.d.qpos[2] = .08
        self.assertTrue(env.step(np.zeros(8))[2])

    def test_heading_and_legacy(self):
        env = Biped()
        obs, _ = env.reset()
        self.assertEqual(obs.shape, (50,))
        env.d.qpos[3:7] = [np.sqrt(.5), 0, 0, np.sqrt(.5)]
        mujoco.mj_forward(env.m, env.d)
        np.testing.assert_allclose(env.observe()[25:27], [1, 0], atol=1e-6)
        old = Biped(legacy=True)
        self.assertEqual(old.reset()[0].shape, (46,))
        np.testing.assert_equal(old.d.ctrl, 0)

    def test_bending_and_height(self):
        self.assertEqual(posture_cost(.184, 0, 0, 0), 0)
        self.assertAlmostEqual(posture_cost(.194, 0, 0, 0), .25)
        self.assertEqual(posture_cost(.207, 0, 0, 0), 1.)
        self.assertGreater(posture_cost(.165, 0, 0, 0), 0.)
        self.assertGreater(posture_cost(.184, .1, .2, .1), 0.)
        np.testing.assert_allclose(np.degrees(knee_reference(np.pi / 2, True)), [32, 16])
        np.testing.assert_allclose(np.degrees(knee_reference(3 * np.pi / 2, True)), [16, 32])

    def test_speed_gate(self):
        idle = evaluate(lambda x: np.zeros((1, 8)), Biped(), .15)
        self.assertFalse(ready(idle))
        walk = dict(idle, switches=30, mps=.15)
        self.assertTrue(ready(walk))
        self.assertGreater(quality(walk), quality(idle))
        self.assertIs(type(quality(walk)), float)
        self.assertFalse(ready(dict(walk, max_drift_m=.5)))
        self.assertFalse(ready(dict(walk, fell=True)))

    def test_track_reward(self):
        env = Biped(speed=.3)

        def reward_at(x, y):
            env.reset()
            env.d.qpos[:2] += [x, y - env.d.subtree_com[1, 1]]
            mujoco.mj_forward(env.m, env.d)
            return env.step(np.zeros(8))[1]

        center = reward_at(0, 0)
        self.assertAlmostEqual(center, reward_at(.2, 0), places=5)
        for side in (-1, 1):
            self.assertGreater(center - reward_at(0, side * .1), .6)
            self.assertAlmostEqual(center - reward_at(0, side * .5), 1., places=5)

    def test_seed_and_actor_inputs(self):
        env = Biped(randomize=True)
        def rollout():
            env.reset(seed=1)
            return [env.step(np.ones(8))[0] for _ in range(3)]
        np.testing.assert_allclose(rollout(), rollout())
        obs = env.observe()
        env.d.qvel[6:] += 1
        changed = env.observe()
        np.testing.assert_equal(obs[:ACTOR], changed[:ACTOR])
        self.assertFalse(np.array_equal(obs, changed))


if __name__ == "__main__":
    unittest.main()
