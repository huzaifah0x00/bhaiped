"""Forward kinematics of one leg from the modified (Craig) DH table. Lengths in mm.

Ankle-roll build (`cad/bp v6 - ankle - roll - mg996r v3.step`): hip roll, hip pitch, knee, ankle roll.
There is no ankle pitch, so in pitch the foot is square to the shank.
"""
import numpy as np

MODEL_REVISION = "v6-ankle-roll-v3"
CAD_STEP = "bp v6 - ankle - roll - mg996r v3.step"

# Servo side: names as printed by the firmware sim, and how a servo angle maps to the model's joint angle:
# model = SIGN * (servo - 90). ANKLE is the ankle ROLL servo (the firmware still calls the channel ANKLE).
# The right leg is the mirror image of the left. Every servo turns the same way seen from its horn, so:
#   hip pitch, knee  horns face outward on both legs      -> the right leg's sign flips
#   hip roll, ankle  horns face backward on both legs     -> a mirrored joint again flips the right leg's sign
# Hip roll, hip pitch and knee are as measured on the earlier build (same servo orientations in CAD).
# The ankle roll signs follow from the CAD by the same rule; they have not been checked on the robot.
JOINTS = ["HIP_ROLL", "HIP", "KNEE", "ANKLE"]
LEGS = {"LEFT": 1, "RIGHT": -1}  # +1 left, -1 right (mirrored in y)
HIP_Y = 37.875  # mm from the centre line to a hip roll axis (from CAD); the ankle roll axis is straight below it
SIGN = {"RIGHT_HIP_ROLL": -1, "RIGHT_HIP": -1, "RIGHT_KNEE": -1, "RIGHT_ANKLE": -1}

# One row per frame: (a_{i-1}, alpha_{i-1} in degrees, d_i, joint index or None for a fixed frame).
# Measured from the servo shaft axes in the STEP. x points up the leg, so the lengths are negative.
# Every d is 0: the hip roll and ankle roll axes lie in one fore-aft plane, both cross the plane of the pitch axes
# at the same sideways position, and where a pitch joint sits along its own axis does not change the kinematics.
# Positive roll (hip or ankle) swings the part below the joint inward, toward the other leg.
DH = [
    [0,       0,   0, 0],     # 1 hip roll
    [0,       -90, 0, 1],     # 2 hip pitch
    [-59.625, 0,   0, 2],     # 3 knee
    [-74.5,   90,  0, 3],     # 4 ankle roll
    [-31.0,   0,   0, None],  # 5 sole: the point on the floor face under frame 4, fixed
]

# Sole = the flat floor face of the one-piece foot, from CAD: 112.6 x 62.5 mm, centred sideways under the ankle
# roll axis. Measured from frame 5: how far it reaches forward and back, and its half width.
SOLE_FRONT, SOLE_BACK, SOLE_HALF_W = 66.5, 46.1, 31.2


def mdh(a, alpha, d, theta):
    """Modified DH transform from frame i-1 to i: Rx(alpha) Tx(a) Rz(theta) Tz(d). Angles in radians."""
    ca, sa, ct, st = np.cos(alpha), np.sin(alpha), np.cos(theta), np.sin(theta)
    return np.array([
        [ct,      -st,     0,   a],
        [st * ca, ct * ca, -sa, -sa * d],
        [st * sa, ct * sa, ca,  ca * d],
        [0,       0,       0,   1],
    ])


def frames(thetas, base=np.eye(4)):
    """thetas: 4 joint angles in radians. Returns the 4x4 pose of frames 0..5."""
    T, out = base, [base]
    for a, alpha, d, joint in DH:
        theta = 0 if joint is None else thetas[joint]
        T = T @ mdh(a, np.radians(alpha), d, theta)
        out.append(T)
    return out


def fk(thetas, base=np.eye(4)):
    """Returns a 6x3 array: the origin of frames 0..5."""
    return np.array([T[:3, 3] for T in frames(thetas, base)])


if __name__ == "__main__":
    np.set_printoptions(precision=2, suppress=True)
    print(fk([0, 0, 0, 0]))
