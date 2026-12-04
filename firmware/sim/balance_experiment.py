#!/usr/bin/env python3
"""Calculate a left-support weight shift with inverse kinematics, then test it live.

Run: uv run --no-project --with mujoco==4.0.1 --with numpy --with scipy python sim/balance_experiment.py
All angles are model angles, not calibrated servo commands. No firmware is changed.
"""
import time
import numpy as np
import mujoco
import mujoco.viewer
from scipy.optimize import least_squares
import physics

m = physics.model()
d = mujoco.MjData(m)
qadr = m.jnt_qposadr[m.actuator_trnid[:, 0]]
left = m.site('LEFT_sole').id
right = m.site('RIGHT_sole').id
bodies = m.body_mass[:, None]


def pose(q):
    """Forward kinematics in the stance-foot frame, with its sole level at the origin."""
    d.qpos[:] = m.qpos0
    d.qpos[qadr] = q
    mujoco.mj_kinematics(m, d)
    rot = d.site_xmat[left].reshape(3, 3).T.copy()
    mujoco.mju_mat2Quat(d.qpos[3:7], rot.ravel())
    mujoco.mj_forward(m, d)
    d.qpos[:3] -= d.site_xpos[left].copy()
    mujoco.mj_forward(m, d)
    com = (d.xipos * bodies).sum(axis=0) / bodies.sum()
    return com.copy(), d.site_xpos[right].copy(), d.site_xmat[right].reshape(3, 3).copy()


def solve(seed, target_com_y, foot_xyz, *, torque_limit=None):
    # Regularize joint angles and changes while keeping the swing sole nearly level.
    def residual(q):
        com, foot, rot = pose(q)
        w, x, y, z = d.qpos[3:7]
        roll = np.arctan2(2 * (w*x + y*z), 1 - 2 * (x*x + y*y))
        excess_roll = max(0., abs(roll) - np.radians(12)) / .05
        if torque_limit is None:
            torque_residual = 0.
        else:
            eps = 1e-5
            tau = np.empty(m.nu)
            for i in range(m.nu):
                delta = np.zeros(m.nu)
                delta[i] = eps
                tau[i] = bodies.sum() * 9.81 * (pose(q + delta)[0][2] - pose(q - delta)[0][2]) / (2 * eps)
            limits = np.array([torque_limit if i % 4 != 3 else .72 for i in range(m.nu)])
            torque_residual = np.maximum(0., np.abs(tau) - limits) / .005
        return np.r_[(com[1] - target_com_y) / .0015,
                     (foot - foot_xyz) / .0005,
                     rot[2, 1] / .008, rot[2, 0] / .008,
                     excess_roll,
                     torque_residual,
                     (q - seed) / .35,
                     q / 1.5]
    lower = np.full(m.nu, -1.2)
    upper = np.full(m.nu, 1.2)
    # Right hip pitch has a provisional 45-degree physical/firmware limit.
    # Leave one degree for gravity compensation in the command.
    lower[5], upper[5] = np.radians([-44., 44.])
    lower[4], upper[4] = np.radians([-50., 50.])
    lower[2], upper[2] = np.radians([-55., 55.])
    result = least_squares(residual, seed, bounds=(lower, upper), max_nfev=500, xtol=1e-11, ftol=1e-11, gtol=1e-11)
    return result.x

# Shift over the left sole with both feet down; then lift and swing the right foot.
q0 = np.radians([0, -2.49, -13.62, 0] * 2)
_, p0, _ = pose(q0)
q1 = solve(q0, 0.0, p0)
q2 = solve(q1, 0.0, p0 + [0, -.008, .022], torque_limit=.16)
q3 = solve(q2, 0.0, p0 + [.030, -.008, .022], torque_limit=.16)
q_mid = solve(q3, 0.0, p0 + [.030, -.008, .010], torque_limit=.16)
q4 = solve(q_mid, 0.0, p0 + [.030, -.008, 0], torque_limit=.16)
for label, q in [('start', q0), ('shift', q1), ('lift', q2), ('forward', q3), ('lower', q_mid), ('land', q4)]:
    com, foot, _ = pose(q)
    print(f'{label}: angles deg {np.round(np.degrees(q), 2).tolist()}, COM relative left sole mm {np.round(com*1000, 2)}, right sole mm {np.round(foot*1000, 2)}', flush=True)

# Estimate the holding torques from the gradient of gravitational potential with the
# left sole fixed; the servo needs an angular error tau/kp to generate that torque.
def gravity_offset(q):
    eps = 1e-5
    gradient = np.empty(m.nu)
    for i in range(m.nu):
        delta = np.zeros(m.nu)
        delta[i] = eps
        zp = pose(q + delta)[0][2]
        zm = pose(q - delta)[0][2]
        gradient[i] = bodies.sum() * 9.81 * (zp - zm) / (2 * eps)
    kp = np.array([physics.SERVO[physics.servo_of(physics.JOINTS[i % 4])]["kp"] for i in range(m.nu)])
    offset = gradient / kp
    print(f"Gravity compensation deg: {np.round(np.degrees(offset), 2).tolist()}", flush=True)
    return offset

q2_command = q2 + gravity_offset(q2)
q3_command = q3 + gravity_offset(q3)
q_mid_command = q_mid + gravity_offset(q_mid)
q4_command = q4 + gravity_offset(q4)

# First-order sensitivity to independent +/-3 degree joint errors, with the
# stance sole fixed. This is an error bound approximation, not a backlash model.
def metrics(q):
    com, _, _ = pose(q)
    g = m.geom('RIGHT_sole').id
    low = d.geom_xpos[g, 2] - np.abs(d.geom_xmat[g].reshape(3, 3)[2]) @ m.geom_size[g]
    return np.array([com[1], low])

for label, q in [('lift', q2), ('forward', q3)]:
    nominal = metrics(q)
    eps = 1e-5
    jac = np.column_stack([(metrics(q + np.eye(m.nu)[i]*eps) - metrics(q - np.eye(m.nu)[i]*eps)) / (2*eps) for i in range(m.nu)])
    uncertainty = np.abs(jac).sum(axis=1) * np.radians(3)
    margin = physics.SOLE_HALF_W / 1000 - abs(nominal[0])
    print(f'{label} first-order +/-3 deg all joints: nominal lateral margin {margin*1000:.1f} mm, estimated CoM error bound {uncertainty[0]*1000:.1f} mm; nominal sole clearance {nominal[1]*1000:.1f} mm, estimated clearance error bound {uncertainty[1]*1000:.1f} mm', flush=True)

# Start straight, move through the firmware standing pose, then the calculated crouch.
d = mujoco.MjData(m)
straight = np.zeros(m.nu)
standing = q0
d.ctrl[:] = straight
physics.settle(m, d)
phases = [(1., straight, 'settle'), (5., standing, 'shallow-knee standing pose'), (6., standing, 'hold standing'), (10., q1, 'shift COM to left foot'), (13., q1, 'hold shift'), (16., q2_command, 'lift right foot'), (23., q2_command, 'hold one foot'), (26., q3_command, 'move right foot forward'), (27.5, q_mid_command, 'lower right foot'), (29., q4_command, 'land right foot'), (34., q4_command, 'hold landing')]
initial_stance = d.site_xpos[left].copy()
right_sole_geom = m.geom('RIGHT_sole').id
left_leg_geoms = [i for i in range(m.ngeom) if m.geom(i).name.startswith(('LEFT_roll_', 'LEFT_thigh_', 'LEFT_shank_'))]
minimum_leg_clearance = float('inf')
last_clearance_sample = -1

def smooth(a):
    a = np.clip(a, 0, 1)
    return a*a*(3-2*a)

print('Headed physics test running; leave the window open.', flush=True)
with mujoco.viewer.launch_passive(m, d, show_left_ui=False, show_right_ui=False) as v:
    v.cam.azimuth, v.cam.elevation, v.cam.distance = 225, -12, .48
    v.cam.lookat[:] = [0, 0, .1]
    start = time.monotonic()
    last = -1
    while v.is_running() and d.time < phases[-1][0]:
        elapsed = time.monotonic() - start
        with v.lock():
            while d.time < elapsed:
                t = d.time
                previous_t, previous_q = 0., straight
                for end, target, label in phases:
                    if t <= end:
                        d.ctrl[:] = previous_q + smooth((t-previous_t)/(end-previous_t))*(target-previous_q)
                        break
                    previous_t, previous_q = end, target
                mujoco.mj_step(m, d)
            com = (d.xipos * bodies).sum(axis=0) / bodies.sum()
            foot = d.site_xpos[right].copy()
            stance = d.site_xpos[left].copy()
            relative = d.site_xmat[left].reshape(3, 3).T @ (foot - stance)
            g = m.geom('RIGHT_sole').id
            clearance = d.geom_xpos[g, 2] - np.abs(d.geom_xmat[g].reshape(3, 3)[2]) @ m.geom_size[g]
            height, roll, pitch, contacts = physics.status(m, d)
            if int(d.time * 10) != last_clearance_sample:
                last_clearance_sample = int(d.time * 10)
                leg_clearance = min(mujoco.mj_geomDistance(m, d, right_sole_geom, g, .1, None) for g in left_leg_geoms)
                minimum_leg_clearance = min(minimum_leg_clearance, leg_clearance)
            if int(d.time) != last:
                last = int(d.time)
                print(f't={d.time:4.1f}s {label}: pelvis={height:.0f}mm roll={roll:+.1f} pitch={pitch:+.1f} contacts={contacts} COM_y_from_left={(com[1]-stance[1])*1000:+.1f}mm right_x_from_left={relative[0]*1000:.1f}mm sole_clearance={clearance*1000:.1f}mm', flush=True)
        v.set_texts([(mujoco.mjtFontScale.mjFONTSCALE_150, mujoco.mjtGridPos.mjGRID_TOPLEFT, f'{label}\n{d.time:.1f} / {phases[-1][0]:.0f} s', f'Contacts: {contacts}\nFoot clearance: {clearance*1000:.1f} mm')])
        v.sync()
        time.sleep(.01)
    print(f'Final actual angles: {np.round(np.degrees(d.qpos[qadr]), 2).tolist()}', flush=True)
    left_toe = d.site_xpos[left] + d.site_xmat[left].reshape(3, 3) @ [0.0665, 0, 0]
    right_toe = d.site_xpos[right] + d.site_xmat[right].reshape(3, 3) @ [0.0665, 0, 0]
    print(f'Toe displacement right minus left (world mm): {np.round((right_toe-left_toe)*1000, 2).tolist()}', flush=True)
    print(f'Stance sole displacement (world mm): {np.round((d.site_xpos[left]-initial_stance)*1000, 2).tolist()}', flush=True)
    print(f'Minimum right sole to left leg convex-geometry distance: {minimum_leg_clearance * 1000:.2f} mm (sampled at 10 Hz)', flush=True)
    for c in d.contact[:d.ncon]:
        print(f'contact: {m.geom(c.geom1).name} / {m.geom(c.geom2).name}, distance {c.dist * 1000:.2f} mm', flush=True)
    print('Test finished; closing the viewer.', flush=True)
