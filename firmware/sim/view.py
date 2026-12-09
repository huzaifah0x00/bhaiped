#!/usr/bin/env python3
"""Live 3D stick figure of the biped. Reads "S <servo name> <degrees>" lines from stdin.

The figure stands on the floor: whichever foot is lower is drawn flat at z = 0 and the rest follows from it.
With --hang the pelvis is held fixed in the air (robot on a stand) and each ankle leaves a trail.
Otherwise the shared model’s centre of mass is drawn with its drop line to the floor, and the support polygon (the hull of the soles
on the floor) in green while the CoM is over it, red when it is not. The title gives the CoM margin to the polygon edge.
"""
import sys
import threading
from collections import deque

import matplotlib.pyplot as plt
import mujoco
import numpy as np
from matplotlib.animation import FuncAnimation

import physics
from fk import LEGS

ON_FLOOR = 1.0  # mm: a sole this close to z = 0 counts as supporting
angles = {}
HANG = "--hang" in sys.argv
model = physics.model(hanging=True)
data = mujoco.MjData(model)
joint_addresses = model.jnt_qposadr[model.actuator_trnid[:, 0]]
actuators = [model.actuator(i).name for i in range(model.nu)]
body_ids = {name: [model.body(f"{name}_{link}").id for link in ("roll", "thigh", "shank", "foot")] for name in LEGS}
sole_ids = {name: model.geom(f"{name}_sole").id for name in LEGS}
total_mass = model.body_mass.sum()
sole_corners = np.array([[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1]])


def hull(points):
    """Counter-clockwise convex hull of 2D points (monotone chain), closed (first point repeated)."""
    pts = sorted(map(tuple, points))
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for seq, out in ((pts, lower), (pts[::-1], upper)):
        for p in seq:
            while len(out) >= 2 and cross(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
    h = lower[:-1] + upper[:-1]
    return np.array(h + h[:1])


def margin(poly, p):
    """Signed distance from 2D point p to the edge of closed CCW polygon poly: positive inside."""
    d = []
    for a, b in zip(poly[:-1], poly[1:]):
        e = b - a
        d.append((e[0] * (p[1] - a[1]) - e[1] * (p[0] - a[0])) / np.hypot(*e))
    return min(d)


def scene():
    """Leg joints and sole outlines in the world, with the lower foot flat on the floor.
    Returns ({name: (leg, sole)}, CoM, support polygon in xy, CoM margin in mm)."""
    data.qpos[joint_addresses] = [physics.servo_to_ctrl(name, angles.get(name, 90)) for name in actuators]
    mujoco.mj_forward(model, data)
    legs = {}
    rotations = {}
    for name, sole_id in sole_ids.items():
        rotation = data.geom_xmat[sole_id].reshape(3, 3)
        rotations[name] = rotation
        sole = (sole_corners * model.geom_size[sole_id]) @ rotation.T + data.geom_xpos[sole_id]
        joints = np.vstack((data.xpos[body_ids[name]], sole[:-1].mean(axis=0)))
        legs[name] = (joints * 1000, sole * 1000)
    c = np.average(data.xipos, axis=0, weights=model.body_mass) * 1000
    if HANG:
        return legs, c, None, None

    stance = min(legs, key=lambda name: legs[name][1][:, 2].min())
    rotation = rotations[stance]
    lift = np.array([0, 0, -(legs[stance][1] @ rotation)[0, 2]])
    legs = {name: (joints @ rotation + lift, sole @ rotation + lift) for name, (joints, sole) in legs.items()}
    c = c @ rotation + lift
    support = hull(np.vstack([sole[:-1, :2] for _, sole in legs.values() if sole[:, 2].max() < ON_FLOOR]))
    return legs, c, support, margin(support, c[:2])


def read_stdin():
    for line in sys.stdin:
        p = line.split()
        if len(p) == 3 and p[0] == "S":
            angles[p[1]] = float(p[2])
        else:
            print(line, end="")  # pass Serial output through


fig = plt.figure()
ax = fig.add_subplot(projection="3d")
ax.set(xlim=(-120, 120), ylim=(-120, 120), zlim=(0, 360), xlabel="x forward", ylabel="y left", zlabel="z up")
ax.set_box_aspect((1, 1, 1))
pelvis = ax.plot([], [], [], "k-", lw=3)[0]
legs = {name: ax.plot([], [], [], "-o", lw=3, label=name)[0] for name in LEGS}
soles = {name: ax.plot([], [], [], "-", lw=1.5, color=legs[name].get_color())[0] for name in LEGS}
ax.quiver(0, 0, 0, 100, 0, 0, color="gray", arrow_length_ratio=0.15)  # walking direction: the long end of the feet
ax.text(105, 0, 0, "front", color="gray")
com_dot = ax.plot([], [], [], "ko", ms=8, label="CoM")[0]
com_drop = ax.plot([], [], [], "k:", lw=1)[0]
support_line = ax.plot([], [], [], "-", lw=2)[0]
trails = {name: (deque(maxlen=200), ax.plot([], [], [], ":", lw=1, color=legs[name].get_color())[0]) for name in LEGS}
ax.legend()


def update(_=None):
    s, c, support, m = scene()
    pelvis.set_data_3d(*np.array([s["LEFT"][0][0], s["RIGHT"][0][0]]).T)
    for name, (leg, sole) in s.items():
        legs[name].set_data_3d(*leg.T)
        soles[name].set_data_3d(*sole.T)
    com_dot.set_data_3d([c[0]], [c[1]], [c[2]])
    if HANG:
        for name, (leg, _) in s.items():
            pts, line = trails[name]
            pts.append(leg[3])  # ankle
            line.set_data_3d(*np.array(pts).T)
        ax.set_title("hanging: ankle trails dotted")
        return
    com_drop.set_data_3d([c[0], c[0]], [c[1], c[1]], [c[2], 0])
    support_line.set_data_3d(support[:, 0], support[:, 1], np.zeros(len(support)))
    support_line.set_color("green" if m > 0 else "red")
    ax.set_title(f"CoM x {c[0]:+.0f}  y {c[1]:+.0f}  z {c[2]:.0f} mm   margin {m:+.0f} mm   ({total_mass * 1000:.0f} g)")

if __name__ == "__main__":
    threading.Thread(target=read_stdin, daemon=True).start()
    anim = FuncAnimation(fig, update, interval=50, cache_frame_data=False)
    plt.show()
