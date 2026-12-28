"""Capture fixed, 50 Hz Pose Studio commands from the existing v7 controllers."""
import json

from stride import HERE, Simulator, np

OUTPUT = HERE.parent / "servo-control/web/gaits.json"
GAITS = {"walk": (315, 240, False), "pace": (400, 300, True), "rapid": (400, 300, True)}
SIGNS = np.array([1] * 4 + [-1] * 4)


def capture(name, motor, slew, pwm):
    params = np.load(HERE / "gaits" / f"{name}.npy")
    sim = Simulator(motor, slew, pwm)
    trace = sim(params, 500, export_commands=True)
    if len(trace) != 500 or trace[-1, 45]:
        raise ValueError(f"{name} failed the nominal run")
    # The ESP32 adds offsets once. Never export measured qpos or quantized PWM angles.
    frames = np.rint(trace[:, 94:102] * SIGNS * 100).astype(int)
    if not np.isfinite(trace).all() or np.max(np.abs(frames)) > 4500:
        raise ValueError(f"{name} has invalid commands")
    return {"motor": motor, "frames": frames.tolist()}


if __name__ == "__main__":
    data = {name: capture(name, *args) for name, args in GAITS.items()}
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")).replace("],[", "],\n[") + "\n")
    print(f"Wrote {len(data)} × 500 frames in hundredths of a degree to {OUTPUT}")
