#!/usr/bin/env python3
"""Visibly test returning each swing foot before mirroring the step.

Run: uv run --no-project --with mujoco==4.0.1 --with numpy python sim/alternate_experiment.py
The timings and targets match main.cpp. This does not send commands to hardware.
"""
import threading
import time

import mujoco
import mujoco.viewer
import numpy as np

import physics

# Firmware joint angles, ordered L then R (hip roll, hip pitch, knee, ankle).
stand = np.array([0, -2.49, -13.62, 0, 0, 2.49, 13.62, 0])
shift = np.array([23.62, 2.80, -17.41, -24.40, 23.43, 4.82, 9.76, -24.18])
lift = np.array([12.11, -33.89, -18.52, -23.27, 23.70, 43.83, 14.02, -28.11])


def model_angles(servo_angles, mirror=False):
    if mirror:
        servo_angles = -np.r_[servo_angles[4:], servo_angles[:4]]
    # Exactly match firmware's right-hip joint limit, before servo conversion.
    servo_angles = servo_angles.copy()
    servo_angles[5] = np.clip(servo_angles[5], -45, 45)
    return np.radians(servo_angles * [1, 1, 1, 1, -1, -1, -1, -1])


phases = []
end = 0.


def add(duration, angles, label, mirror=False):
    global end
    end += duration
    phases.append((end, model_angles(angles, mirror), label))


add(4, stand, 'stand')
add(1, stand, 'hold stand')
for mirror, side in [(False, 'right foot'), (True, 'left foot')]:
    for duration, target, label in [(4, shift, 'shift'), (3, shift, 'hold shift'), (3, lift, 'lift'),
                                    (7, lift, 'hold lift'), (3, shift, 'place foot'),
                                    (4, stand, 'return to stand'), (1, stand, 'hold stand')]:
        add(duration, target, f'{side}: {label}', mirror)

m = physics.model()
d = mujoco.MjData(m)
physics.settle(m, d)
print('Testing right then left, including returning both feet to standing.', flush=True)
threads_before = set(threading.enumerate())
with mujoco.viewer.launch_passive(m, d, show_left_ui=False, show_right_ui=False) as v:
    viewer_threads = set(threading.enumerate()) - threads_before
    v.cam.azimuth, v.cam.elevation, v.cam.distance = 225, -12, .48
    v.cam.lookat[:] = [0, 0, .1]
    start = time.monotonic()
    last = -1
    while v.is_running() and d.time < end:
        elapsed = time.monotonic() - start
        with v.lock():
            while d.time < elapsed:
                previous_t, previous = 0., np.zeros(8)
                for finish, target, label in phases:
                    if d.time <= finish:
                        t = np.clip((d.time - previous_t) / (finish - previous_t), 0, 1)
                        d.ctrl[:] = previous + t*t*(3-2*t)*(target-previous)
                        break
                    previous_t, previous = finish, target
                mujoco.mj_step(m, d)
            height, roll, pitch, contacts = physics.status(m, d)
            clearances = []
            for leg in ('LEFT', 'RIGHT'):
                g = m.geom(f'{leg}_sole').id
                clearances.append((d.geom_xpos[g, 2] - np.abs(d.geom_xmat[g].reshape(3, 3)[2]) @ m.geom_size[g]) * 1000)
            if int(d.time / 2) != last:
                last = int(d.time / 2)
                print(f'{d.time:.1f}s {label}: height={height:.0f}mm roll={roll:.1f} pitch={pitch:.1f} contacts={contacts} sole_clearance_L/R={np.round(clearances,1)} mm', flush=True)
        v.set_texts([(mujoco.mjtFontScale.mjFONTSCALE_150, mujoco.mjtGridPos.mjGRID_TOPLEFT, label, f'{d.time:.0f} / {end:.0f} s\nContacts: {contacts}')])
        v.sync()
        time.sleep(.01)
for thread in viewer_threads:
    thread.join(5)
print('Test finished; viewer closed.', flush=True)
