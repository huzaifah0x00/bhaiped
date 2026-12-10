# Desktop simulation

Run commands from `firmware/`. The launcher uses `g++` for the host firmware build and `uv` to install the Python dependencies.

| Command | Mode |
|---|---|
| `sim/run.sh` | Joint motion, center of mass, and the support polygon |
| `sim/run.sh physics` | Firmware commands driving the free-standing MuJoCo model |
| `sim/run.sh physics --demo` | Preset poses in MuJoCo |
| `sim/run.sh physics --manual` | Keyboard control of the MuJoCo model |
| `sim/run.sh physics --hang` | MuJoCo with the pelvis held above the floor |

The desktop tools and [Pose Studio](../../servo-control/README.md) share [`model.xml`](model.xml) and the meshes in [`meshes/`](meshes/). Run `freecadcmd sim/cad_to_meshes.py` to regenerate the meshes and update the model from the [v7 CAD inputs](../../cad/README.md). The [earlier v6 recordings](videos/README.md) document a different assembly.

## Experiments

- Shallow-knee standing pose and torque estimates: `uv run --no-project --with mujoco==4.0.1 --with numpy --with scipy python sim/standing_experiment.py`
- Inverse kinematics for weight shift and single-foot support: `uv run --no-project --with mujoco==4.0.1 --with numpy --with scipy python sim/balance_experiment.py`
- Mirrored left and right step sequence: `uv run --no-project --with mujoco==4.0.1 --with numpy python sim/alternate_experiment.py`
