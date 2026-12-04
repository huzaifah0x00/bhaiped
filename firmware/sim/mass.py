"""Point-mass model of the robot, from the ankle-roll CAD (`cad/bp v6 - ankle - roll - mg996r v3.step`), for the
centre of mass in view.py and the inertias in physics.py.

Positions are part centroids read from the STEP with FreeCAD, in CAD coordinates (mm) for the LEFT leg:
x sideways (left leg at -x), y down, z towards the long end of the feet. The right leg is the x-mirror.
Masses: servos from datasheets (MG996R 55 g, MG90S 13.4 g, horns included). Printed parts are PETG: the shank sides
from Orca's plate 02 (43.6 g for the pair), the rest as volume x 0.905 g/cm3 (Orca's plate 01: 147.6 g without
supports for 163.0 cm3). Screws and wiring in the legs are not counted.
"""
import numpy as np

# CAD point on the hip pitch axis: the view's pelvis origin (z) and DH frame 0 height (y).
HIP_Y, HIP_Z = 30.27, -24.08

# Rigid with the pelvis (both legs' shares included). ELECTRONICS is a guess: battery (2S, 10 x 6 cm), ESP32,
# PCA9685, buck, wiring, on top of the base plate at its centre. Move or reweigh it once it is mounted.
PELVIS = [
    (20.3, (0, 1.5, -10.4)),        # base plate
    (7.8, (-32.4, 21.3, 21.0)),     # hip-roll servo mounts (the right one is 0.2 cm3 bigger in CAD)
    (8.0, (32.5, 21.4, 21.0)),
    (2.7, (-37.9, 19.0, -40.8)),    # rear supports
    (2.7, (37.9, 19.0, -40.8)),
    (13.4, (-33.0, 30.2, 20.2)),    # MG90S hip roll servos
    (13.4, (33.0, 30.2, 20.2)),
    (300.0, (0, -15, -10.4)),       # ELECTRONICS: estimated mass; position still assumed
]

# One leg, by the DH frame the part moves with: 1 hip roll link, 2 thigh, 3 shank, 4 foot.
LEG = [
    (1, 6.2, (-32.4, 30.3, -17.1)),    # hip casing
    (1, 13.4, (-38.5, 30.3, -19.2)),   # hip pitch servo
    (2, 5.9, (-53.8, 66.8, -24.1)),    # thigh side
    (2, 4.3, (-34.2, 50.7, -24.1)),    # thigh yoke
    (2, 13.4, (-56.0, 85.0, -24.0)),   # knee servo
    (3, 21.8, (-36.4, 147.6, -15.7)),  # shank side (MG996R housing)
    (3, 3.4, (-61.6, 105.5, -24.1)),   # shank yoke
    (3, 55.0, (-37.9, 154.4, -23.6)),  # MG996R ankle roll servo
    (4, 33.4, (-36.5, 184.1, -16.5)),  # foot (one piece, sole included)
]

TOTAL = sum(m for m, _ in PELVIS) + 2 * sum(m for _, m, _ in LEG)


def to_view(p, side=1):
    """CAD point -> pelvis frame of view.py (x forward = long end of the feet, y left, z up, origin between the hip
    pitch axes). side=-1 mirrors a left-leg point to the right leg."""
    x, y, z = p
    return np.array([z - HIP_Z, -side * x, HIP_Y - y])


def pelvis_points(*, bench=True):
    """(g, view-frame mm) for the pelvis. The electronics are assumed to turn with the base plate."""
    rotation = np.array([-1, -1, 1]) if bench else 1  # 180° about vertical through the midpoint of the hips
    return [(m, to_view(p) * rotation) for m, p in PELVIS]


def leg_points(side, *, bench=True):
    """(frame, g, view-frame mm) in the zero pose of one leg."""
    # The bench roll carrier comes from the opposite CAD side and is turned 180° about its hip pivot.
    # The side swap and turn cancel laterally, leaving only the fore-aft change for these mirrored points.
    return [(k, m, to_view(p, side) * ([-1, 1, 1] if bench and k == 1 else 1)) for k, m, p in LEG]
