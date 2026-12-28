"""Compile the same fixed recordings used by Pose Studio into ESP32 flash."""
import json
from pathlib import Path

Import("env")

source = Path(env.subst("$PROJECT_DIR")).parent / "servo-control/web/gaits.json"
gaits = json.loads(source.read_text())
build = Path(env.subst("$BUILD_DIR"))
build.mkdir(parents=True, exist_ok=True)
env.Append(CPPPATH=[str(build)])

rows = ["static const Frame recordings[3][500] = {"]
for name in ("walk", "pace", "rapid"):
    frames = gaits[name]["frames"]
    if len(frames) != 500:
        raise ValueError(f"{name} must contain 500 frames")
    rows.append("  {")
    previous = [0, -2000, 2000, 0, 0, 2000, -2000, 0]
    bounds = [(-1800, 1800), (-3500, 1500), (0, 4500), (-2200, 2200)]
    for frame in frames:
        if len(frame) != 8 or not all(type(v) is int for v in frame):
            raise ValueError(f"Invalid {name} frame")
        for i, v in enumerate(frame):
            low, high = bounds[i % 4]
            if not low <= (v if i < 4 else -v) <= high or abs(v - previous[i]) > 600:
                raise ValueError(f"Unsafe {name} target for joint {i}")
        previous = frame
        rows.append("    {{" + ",".join(map(str, frame)) + "}},")
    rows.append("  },")
rows.append("};")
header = build / "recordings.inc"
content = "\n".join(rows) + "\n"
if not header.exists() or header.read_text() != content:
    header.write_text(content)
