# Bhai-ped: walking biped (RIME 812 course project)

RIME 812 course brief: at most 8 micro servos, two legs with lifted feet, height ≤ 25 cm, and IK-generated walking over six 30 mm strides.

## Current state

- **Design: v6 ankle roll v3.** 2 × MG996R at the ankles and 6 × MG90S at the hips and knees. Thigh 59.625 mm, knee to ankle 74.5 mm, one-piece feet 112.6 mm long.
- **Print files:** current PETG build in `print/v6-ankle-roll-v3/`. See `print/README.md` for the two plates.
- **Electronics:** ESP32 dev board + PCA9685 servo driver (I2C 0x40, SDA 21, SCL 22).
- **Firmware:** starts with straight knees and the top plate tipped 30° toward the toes, then hands off to BLE joint control. The bench sim kept both feet down with no servo saturation; not yet verified on hardware.
- **Simulation (2026-12-03 PKT):** MuJoCo replays firmware commands on the v6 ankle roll v3 bench assembly. Electronics mass and sole friction are estimates.
- Remaining milestones: M4, M5, M6, due one week before the ESE.

## Folders

| Path | What |
|---|---|
| `cad/` | `bp v6 - ankle - roll - mg996r v3.step` and its Fusion `.f3z` source, plus older revisions |
| [`print/`](print/README.md) | Orca projects, per-part STEP/STL, and print settings |
| `firmware/` | PlatformIO project for the ESP32 (`src/main.cpp`) |
| `firmware/sim/` | Kinematic and MuJoCo simulators, including the 24 STL meshes for the current robot |
| `servo-control/` | BLE joint-control page and standalone ESP32 firmware that leaves the servos off at boot |
| `servo-tuner/` | Standalone ESP32 servo tuner with a Chrome Web Serial page |

## Firmware

Install PlatformIO with `uv tool install platformio`. The project configs declare the ESP32 platform and Adafruit PCA9685 library.

```
cd firmware
pio run -t upload      # build and flash (board: esp32dev)
pio device monitor     # 115200 baud
```

PCA9685 channels: left leg 0–3 (hip roll, hip pitch, knee, ankle roll), right leg 8–11 in the same order. Since the ankle-roll build (2026-12-01) there is no ankle pitch.

**BLE joint control.** Open `servo-control/index.html` in Chrome or Chromium, click **Connect**, and select **Bhai-ped**. The page reads the pose the firmware ended in. On Linux, enable **Experimental Web Platform features** in `chrome://flags` and relaunch Chrome. When prompted to pair, enter `638204`. On Linux you can also pair from system Bluetooth settings first.

**Wi-Fi uploads.** From `firmware/`, run `./tools/upload-ota.sh` on Linux with NetworkManager. It builds the firmware, joins the saved `biped-ota` hotspot, uploads, and restores the previous Wi-Fi connection. If you’re already on the hotspot, you can also run `pio run -e esp32-ota -t upload` directly. The board reboots into its startup pose. For a new board, flash over USB first and read its hotspot password from the 115200-baud boot log.

## Physics simulation

From `firmware/`, run `sim/run.sh` for the kinematic viewer, `sim/run.sh physics` for the live MuJoCo viewer, or `sim/run.sh physics --record step.mp4 12` for a video and contact log. The launcher uses `g++` and `uv`, which installs the Python dependencies. Recording also needs FFmpeg. Regenerating the meshes requires FreeCAD with NumPy available to its Python interpreter.

The optional `firmware/work/biped-three-masses.html` uses Three.js from esm.sh.

2026-12-03: `sim/run.sh physics --demo` compares the low-load standing poses and a single-foot hold. Use `[` / `]` to switch, or launch `sim/run.sh physics --demo 5` directly at the lowest-load pose. Each pose resets independently; this is not a walking gait or a firmware mode.

Run `sim/run.sh physics --manual` to control the simulated motors from the keyboard. It starts at the lowest-load pose with both legs selected. Use the left and right arrows to choose a joint group, then up and down to change its targets by 2°. **Crouch** moves hips and knees together. Press `Space` to cycle both legs, left only, and right only. Use `[` or `]` to load a different starting pose, or `Home` to reset the current one. The viewer shows the selected group and its left and right targets in degrees.

2026-12-03: The bench model puts the hip-roll motor mounts on the heel side. MuJoCo rotates the pelvis and swaps/rotates the hip-roll carriers relative to the STEP; both viewers use the updated mass distribution. The asymmetric soles and joint chain are unchanged. The estimated 140 g electronics package moves with the top plate; its actual position and hip-roll command directions still need bench verification. Python callers can use `physics.model(bench=False)` for the original CAD orientation.

The live viewer colors each servo and output horn by its requested torque as a percentage of that servo’s limit. Hip-roll colors appear on the carriers and horns because the motor casings share a mesh. Green is low demand, amber is high, bright red is the limit, and red deepens up to 150% demand. The top-right table shows applied torque and the limit in N·m, plus the requested percentage with **OVER** when it exceeds the limit. `T` toggles the torque table while the colors stay visible. `M` toggles estimated body mass labels at the centres of mass. The MuJoCo side panels start closed. Use `Tab` for the left panel and `Shift+Tab` for the right.
