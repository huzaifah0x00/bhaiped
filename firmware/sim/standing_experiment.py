#!/usr/bin/env python3
"""Find a shallow-knee two-foot stand from static geometry, then test it visibly."""
import time

import mujoco
import mujoco.viewer
import numpy as np
from scipy.optimize import least_squares

import physics

m = physics.model()
d = mujoco.MjData(m)
qadr = m.jnt_qposadr[m.actuator_trnid[:, 0]]
site = m.site('LEFT_sole').id
weights = m.body_mass[:, None]


def standing_kinematics(a):
    """Symmetric hip/knee angles, left sole fixed flat, CoM in sole frame."""
    d.qpos[:] = m.qpos0
    d.qpos[qadr] = [0, a[0], a[1], 0] * 2
    mujoco.mj_kinematics(m, d)
    rot = d.site_xmat[site].reshape(3, 3).T.copy()
    mujoco.mju_mat2Quat(d.qpos[3:7], rot.ravel())
    mujoco.mj_forward(m, d)
    d.qpos[:3] -= d.site_xpos[site].copy()
    mujoco.mj_forward(m, d)
    return (d.xipos * weights).sum(axis=0) / weights.sum()


def gravity_torque(a):
    # A symmetric perturbation moves both hips or knees together. Dividing the
    # potential-energy derivative by two gives the load per symmetric servo.
    eps = 1e-5
    result = []
    for i in range(2):
        step = np.zeros(2)
        step[i] = eps
        zp = standing_kinematics(a + step)[2]
        zm = standing_kinematics(a - step)[2]
        result.append(weights.sum() * 9.81 * (zp - zm) / (4 * eps))
    return np.array(result)


def residual(a):
    com = standing_kinematics(a)
    tau = gravity_torque(a)
    # The sole center is +10.2 mm from the ankle; prefer a small knee bend and
    # a level-ish base, while discouraging gravity loads near motor stall.
    return [(com[0] - .0102) / .012, (a[1] - np.radians(-10)) / .35,
            (a[0] + a[1] + np.radians(10)) / .5, *(tau / .10)]


opt = least_squares(residual, np.radians([0, -10]), bounds=(np.radians([-40, -35]), np.radians([35, -3])))
a = opt.x
com = standing_kinematics(a)
torques = gravity_torque(a)
command = a + torques / physics.SERVO['MG90S']['kp']
print(f'Model pose hip/knee: {np.degrees(a).round(2)} deg; compensated targets: {np.degrees(command).round(2)} deg', flush=True)
print(f'COM from sole origin: {np.round(com * 1000, 2)} mm; estimated hip/knee load each: {np.round(torques, 4)} N m', flush=True)

d = mujoco.MjData(m)
physics.settle(m, d)
targets = np.array([0, command[0], command[1], 0] * 2)
start = time.monotonic()
last = -1
print('Headed standing test, 12 seconds.', flush=True)
threads_before = set(__import__('threading').enumerate())
with mujoco.viewer.launch_passive(m, d, show_left_ui=False, show_right_ui=False) as v:
    viewer_threads = set(__import__('threading').enumerate()) - threads_before
    v.cam.azimuth, v.cam.elevation, v.cam.distance = 225, -12, .48
    v.cam.lookat[:] = [0, 0, .1]
    while v.is_running() and d.time < 12:
        elapsed = time.monotonic() - start
        with v.lock():
            while d.time < elapsed:
                t = np.clip((d.time - 1) / 4, 0, 1)
                d.ctrl[:] = targets * (t*t*(3-2*t))
                mujoco.mj_step(m, d)
            height, roll, pitch, contacts = physics.status(m, d)
            com_now = (d.xipos * weights).sum(axis=0) / weights.sum()
            sole = d.site_xpos[site]
            forces = d.actuator_force.copy()
            if int(d.time) != last:
                last = int(d.time)
                print(f't={d.time:.1f} height={height:.1f}mm roll={roll:.1f} pitch={pitch:.1f} feet={contacts} COMx={(com_now[0]-sole[0])*1000:.1f}mm torque={np.round(forces,3)}', flush=True)
        v.set_texts([(mujoco.mjtFontScale.mjFONTSCALE_150, mujoco.mjtGridPos.mjGRID_TOPLEFT, f'Shallow-knee stand\n{d.time:.1f} / 12 s', f'Feet: {contacts}\nPelvis pitch: {pitch:.1f} deg')])
        v.sync()
        time.sleep(.01)
for thread in viewer_threads:
    thread.join(5)
print('Standing test finished; viewer closed.', flush=True)
