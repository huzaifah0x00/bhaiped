"""Firmware joint order and sign convention shared by the simulator tools."""

# Model angle = SIGN * (firmware servo angle - 90 degrees).
JOINTS = ["HIP_ROLL", "HIP", "KNEE", "ANKLE"]
LEGS = {"LEFT": 1, "RIGHT": -1}  # +1 left, -1 right (mirrored in y)
SIGN = {"RIGHT_HIP_ROLL": -1, "RIGHT_HIP": -1, "RIGHT_KNEE": -1, "RIGHT_ANKLE": -1}
