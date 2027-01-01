# MuJoCo videos of the earlier build (hip-roll MG996R, ankle pitch)

**Historical recordings, 2026-11-29.** These videos describe the earlier v6 build (ankle pitch, TPU soles). Its CAD lives in the RMC archive. The current desktop and web simulators use the shared [v7 model](../model.xml).

Firmware recorded: `src/main.cpp` at md5 `ed4133525ed0b642f94f7d459b442f73` (uncommitted, on top of a4591f2).
`setup()` goes straight (`setBasePosition`), waits 1 s, then runs `setWalkStance()` (a 4 s crouch). `loop()` runs
`stepLeg(true)`, waits 500 ms, runs `stepLeg(false)` and waits 500 ms, so one cycle takes 5 s. Each step takes 2 s:
the foot slides back 15 mm, swings 30 mm forward with a 20 mm lift, then slides back to stance.

Every video covers firmware t = 0 to 15 s: straight legs, the crouch, then left step (5.0-7.0 s), right step
(7.5-9.5 s), left (10-12 s) and right (12.5-14.5 s). All are 1280x720 at 30 fps. Each frame shows the firmware
time and phase. The floor checker is 1 cm.

The robot is drawn with its CAD parts (`sim/meshes/`, from `cad/archive/bhaiped-v6-hip-roll.step` via `sim/cad_to_meshes.py`):
orange = printed PLA, dark = servos, white = servo horns and MG996R arms, teal = TPU soles. They are visual only;
the physics still uses the mass.py inertials and box soles. The red/blue dots trace the left/right ankle axis over
the last 2.6 s. The ankle sits inside the CAD brackets, so the dots are drawn on top of the image (not hidden by
the legs).

| file | what it shows |
|---|---|
| `hang_3quarter.mp4` | **Hanging**: the pelvis is clamped 60 mm above the floor (the bench test; the grey stand grips the back of the base plate). The camera is in front and to the left, so both legs show. Grey dots mark the ankle path that `stepLeg()` commands. |
| `hang_side.mp4` | Hanging, seen from the robot's left side, so the swing arc is in the image plane. The right leg is behind the left one. |
| `hang_3quarter_steps_slowmo.mp4` | Hanging, the first left step and the first right step at 4x slow motion. |
| `floor_3quarter.mp4` | **On the floor**: the `physics.py` model as it is, with a free pelvis. |
| `floor_front.mp4` | On the floor, from the front. This view shows the sideways tip toward the swinging leg best. |
| `floor_side.mp4` | On the floor, from the left side. This view shows the foot slip and the backward creep. |
| `floor_3quarter_steps_slowmo.mp4` | On the floor, the first left step and the first right step at 4x slow motion. |

## Results

These are unchanged from the first recording (capsule visuals): the meshes are visual only, and the per-step
simulation logs of both runs are byte-identical to that recording's.

**Hanging.** The soles never touch the floor; the lowest a sole gets is 60 mm above it. Each step reaches a
29.4-29.5 mm stride (30 commanded) and a 20.0 mm lift (20 commanded). The foot returns to within 0.1 mm of
stance. The largest joint tracking error is 3.9 deg (MG90S model: 0.2 N m, kp 4).

**On the floor.** The robot does not fall, but it does not walk either. Each step does the same thing:

- **Slide back (feet fight).** Both soles stay on the floor, so the 15 mm the stepping foot is pulled back gets
  shared out. The stepping sole slips back about 5 mm, the other sole slips forward about 3 mm, and the pelvis yaws
  about 3 deg.
- **Lift-off (tips toward the lifted leg).** With no ankle roll and no hip-roll shift, the CoM stays between the
  feet. So when one foot lifts, the robot rolls toward that side within about 0.25 s:
  - max roll is 16.6 deg;
  - max pitch is 2.7 deg;
  - the pelvis drops from 136.5 to 128.7 mm;
  - the pelvis lurches up to 38 mm sideways.
- **Swing (foot drags).** The swing foot is in the air for only about 24% of the 0.8 s swing. It catches the
  robot on its sole edge and drags forward for the rest of the swing. Both soles end up tilted on their edges
  (sole-centre heights of 7-10 mm while touching).
- **Recovery.** The robot rolls back level when the swing ends, at about 6.4 s for the first step.
- **Net result: it creeps backward.** Over the four steps the robot moves about 4 mm backward per step. Both soles
  and the pelvis end up 17 mm behind where they were after the crouch. Yaw settles back to about 0 deg.

## How it was made

The scripts are in the session scratchpad (`.../scratchpad/mujoco-videos/`), not in the project:

1. A copy of `sim/Arduino.h` with a virtual clock: `delay()` advances simulated time instead of sleeping, and each
   servo line is printed as `<t> S <servo> <deg>`. The stream is then deterministic, with exact 20 ms ticks.
   Commands: `g++ -std=c++17 -O2 -DSIM -Isim sim/sim.cpp src/*.cpp -o sim_vclock`, then
   `SIM_END_MS=17000 ./sim_vclock > timeline.txt`. A real-time capture of the stock host build gave the same
   values, about 38 ms late after 8 s.
2. Meshes: `freecadcmd sim/cad_to_meshes.py` (from `firmware/`) writes `sim/meshes/*.stl`, which `physics.py` loads.
3. `physics_hang.py` (in `.../scratchpad/meshvid/`) imports the project's `physics.py` unchanged and edits its XML:
   - no freejoint;
   - the pelvis is fixed 144.85 + 60 mm up;
   - `settle()` does not drop the robot;
   - a visual-only stand.
4. `record.py hang|floor timeline.txt out 15` (same folder). It imports the project's `physics.py`. It applies the
   commands exactly as `physics.run_timeline` does: initial pose, 0.5 s settle, then each command at its stamp.
   It renders fixed cameras with `mujoco.Renderer` (`MUJOCO_GL=egl`), draws the ankle paths on top by projecting
   them through the render camera, and writes the videos with `mediapy`. For the floor run, its log matches what
   `physics.run_timeline` + `print_log` prints for the same stream.

## Modelling caveats

- The servos are ideal position servos (kp, damping and a torque cap). They have no deadband, backlash, gear
  compliance or 20 ms PWM update, so the real ones will be softer and sloppier.
- `main.cpp` marks `RIGHT_ANKLE` (channel 11) as "missing". The sim assumes it works.
- The `ELECTRONICS` 140 g mass in `mass.py` is a guess, and the floor result depends strongly on where the CoM is.
- The legs are planar: the DH sideways offsets are dropped, and the soles are boxes with friction 0.8. The joint
  axes are the CAD's, so the CAD parts move correctly; only the collision boxes ignore the offsets. Each box is
  centred on the leg's hip line (y = +-37.9 mm), 1.7 mm inboard of the CAD sole (which spans y = 10.3-68.9 mm).
- The meshes cover every CAD part except a 26 mm3 sliver in the servo holder (a CAD leftover). There is no mesh
  for the assumed 140 g `ELECTRONICS` mass, so the videos show the base plate empty.
- Render time only: the floor grid was set to 1 cm squares (`m.mat_texrepeat`). The physics is the `physics.py`
  model as it is.
