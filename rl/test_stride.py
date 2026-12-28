import unittest

from audit_stride import flights
from biped import STANCE, mj
from race import audit, valid
from stride import HERE, INITIAL, Biped, Simulator, np


class StrideTest(unittest.TestCase):
    def test_export_before_pwm(self):
        from export_gaits import GAITS, capture

        for name, args in GAITS.items():
            data = capture(name, *args)
            z = Simulator(*args)(np.load(HERE / f"gaits/{name}.npy"), 500)
            # Undo the editor signs and check the actual applied commands
            # against each frame's pre-quantization capture.
            targets = np.array(data["frames"]) / 100 * np.repeat([1, -1], 4)
            error = np.abs(targets - np.rad2deg(z[:, 37:45])).max()
            if args[2]:
                self.assertGreater(error, 0.1)
                self.assertLess(error, 0.54)
            else:
                self.assertLessEqual(error, 0.005001)

    def test_true_transfers(self):
        z = np.zeros((9, 94))
        z[:, 46:86] = np.repeat([1, 0, 2, 0, 1], [100, 30, 100, 30, 100]).reshape(
            -1, 40
        )
        self.assertEqual(flights(z), {"flying_steps": 2, "longest": 2, "median_ms": 15})
        for seq in ([1, 0, 1, 0, 1], [3, 0, 3, 0, 3], [1, 3, 2, 3, 1]):
            z[:, 46:86] = np.repeat(seq, [100, 30, 100, 30, 100]).reshape(-1, 40)
            self.assertEqual(flights(z)["flying_steps"], 0)

    def test_cached_reset(self):
        p = np.load(HERE / "gaits/tempo.npy")
        sim = Simulator(400, pwm=True)
        z = sim(p, 75, seed=15)
        sim(p, 95, seed=16)
        np.testing.assert_array_equal(z, sim(p, 75, seed=15))
        np.testing.assert_allclose(z[:, :4].sum(1), 1, atol=1e-10)

    def test_slew(self):
        z = Simulator(0)(np.load(HERE / "gaits/fastwalk.npy"), 100)
        self.assertLessEqual(
            np.abs(np.diff(np.vstack([STANCE, z[:, 37:45]]), axis=0)).max(),
            np.radians(4.8) + 1e-12,
        )

    def test_torque_speed_and_floor(self):
        # Check C++ against a direct Python loop with both soles pressed together.
        env = Biped()
        env.reset()
        cmd = np.tile(STANCE, (25, 1))
        cmd[:, [0, 4]] = np.radians(8)
        z = Simulator()(INITIAL, len(cmd), replay=cmd)
        contacts = []
        for i, ctrl in enumerate(cmd):
            env.d.ctrl[:] = ctrl
            for _ in range(40):
                ratio = env.d.qvel[6:] / np.radians(315)
                lo = -0.9 * (1 + np.clip(ratio, -1, 0))
                hi = 0.9 * (1 - np.clip(ratio, 0, 1))
                env.m.actuator_forcerange[:] = np.column_stack([lo, hi])
                mj.mj_step(env.m, env.d)
                contacts.append(
                    sum(
                        j
                        for j, g in enumerate(env.feet, 1)
                        if any(
                            set(pair) == {g, env.floor} for pair in env.d.contact.geom
                        )
                    )
                )
            mj.mj_forward(env.m, env.d)
            np.testing.assert_allclose(env.d.qpos, z[i, 22:37], atol=1e-10)
        np.testing.assert_array_equal(contacts, z[:, 46:86].ravel())

    def test_reference_controllers(self):
        for file, motor, slew in [
            ("endurance", 315, 240),
            ("tempo", 400, 240),
            ("dash", 400, 300),
        ]:
            z = Simulator(motor, slew, True)(np.load(HERE / f"gaits/{file}.npy"), 500)
            self.assertTrue(valid(audit(z)), file)
            self.assertLess(z[:, 18].max(), motor)
            self.assertLessEqual(z[:, 17].max(), 0.90)


if __name__ == "__main__":
    unittest.main()
