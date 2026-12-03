#!/usr/bin/env python3
"""Live 3D stick figure of the biped. Reads "S <servo name> <degrees>" lines from stdin.

The figure stands on the floor: whichever foot is lower is drawn flat at z = 0 and the rest follows from it.
With --hang the pelvis is held fixed in the air (robot on a stand) and each ankle leaves a trail.
Otherwise the centre of mass (mass.py) is drawn with its drop line to the floor, and the support polygon (the hull of the soles
on the floor) in green while the CoM is over it, red when it is not. The title gives the CoM margin to the polygon edge.
"""
import sys
import threading
from collections import deque

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.animation import FuncAnimation

import mass
from fk import HIP_Y, JOINTS, LEGS, SIGN, SOLE_BACK, SOLE_FRONT, SOLE_HALF_W, frames

# DH frame 0 -> pelvis (x forward, y left, z up): the leg hangs down and the hip roll axis (z0) points backward.
R0 = np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]])
# Sole outline in the foot frame (DH frame 5: x up, y outward, z backward), mm.
SOLE = np.array([[0, y, z, 1] for y, z in ((-SOLE_HALF_W, SOLE_BACK), (-SOLE_HALF_W, -SOLE_FRONT), (SOLE_HALF_W, -SOLE_FRONT),
                                           (SOLE_HALF_W, SOLE_BACK), (-SOLE_HALF_W, SOLE_BACK))])
ON_FLOOR = 1.0  # mm: a sole this close to z = 0 counts as supporting

angles = {}  # latest commanded angle per servo name; 90 until commanded
HANG = "--hang" in sys.argv
HANG_Z = 190.0  # mm, hip height when hanging


def leg_frames(name, thetas=None):
    """Poses of one leg's DH frames in the pelvis frame."""
    if thetas is None:
        thetas = [np.radians(SIGN.get(f"{name}_{j}", 1) * (angles.get(f"{name}_{j}", 90) - 90)) for j in JOINTS]
    B = np.eye(4)
    B[:3, :3] = np.diag([1, LEGS[name], 1]) @ R0
    B[1, 3] = LEGS[name] * HIP_Y
    return frames(thetas, B)


def _leg_masses(name):
    """[(DH frame index, mass, homogeneous point in that frame)] for one leg, from its zero-pose frames."""
    F0 = leg_frames(name, [0, 0, 0, 0])
    return [(k, m, np.linalg.inv(F0[k]) @ np.append(p, 1)) for k, m, p in mass.leg_points(LEGS[name])]


LEG_MASSES = {name: _leg_masses(name) for name in LEGS}
PELVIS_MASSES = [(m, np.append(p, 1)) for m, p in mass.pelvis_points()]


def com(T, G):
    """World centre of mass for leg frames T (pelvis frame) and pelvis-to-world transform G."""
    total = sum(m * (G @ p) for m, p in PELVIS_MASSES)
    total = total + sum(m * (G @ T[name][k] @ p) for name in LEGS for k, m, p in LEG_MASSES[name])
    return total[:3] / mass.TOTAL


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
    T = {name: leg_frames(name) for name in LEGS}
    if HANG:
        G = np.eye(4)
        G[2, 3] = HANG_Z
        legs = {name: (np.array([(G @ F)[:3, 3] for F in T[name]]), (SOLE @ (G @ T[name][5]).T)[:, :3]) for name in LEGS}
        return legs, com(T, G), None, None
    stance = min(T, key=lambda name: T[name][5][2, 3])
    # Rotation that puts the stance foot back in its straight-leg orientation, then lift so its sole is at z = 0.
    G = np.eye(4)
    G[:3, :3] = leg_frames(stance, [0, 0, 0, 0])[5][:3, :3] @ T[stance][5][:3, :3].T
    G[2, 3] = -(G[:3, :3] @ T[stance][5][:3, 3])[2]
    legs = {name: (np.array([(G @ F)[:3, 3] for F in T[name]]), (SOLE @ (G @ T[name][5]).T)[:, :3]) for name in LEGS}
    c = com(T, G)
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
ax.set(xlim=(-120, 120), ylim=(-120, 120), zlim=(0, 240), xlabel="x forward", ylabel="y left", zlabel="z up")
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
            pts.append(leg[4])  # ankle
            line.set_data_3d(*np.array(pts).T)
        ax.set_title("hanging: ankle trails dotted")
        return
    com_drop.set_data_3d([c[0], c[0]], [c[1], c[1]], [c[2], 0])
    support_line.set_data_3d(support[:, 0], support[:, 1], np.zeros(len(support)))
    support_line.set_color("green" if m > 0 else "red")
    ax.set_title(f"CoM x {c[0]:+.0f}  y {c[1]:+.0f}  z {c[2]:.0f} mm   margin {m:+.0f} mm   ({mass.TOTAL:.0f} g)")

if __name__ == "__main__":
    threading.Thread(target=read_stdin, daemon=True).start()
    anim = FuncAnimation(fig, update, interval=50, cache_frame_data=False)
    plt.show()
