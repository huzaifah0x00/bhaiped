# Bhai-ped

An eight-servo biped built for RIME 812. The ESP32 drives the servos through a PCA9685, moves into a standing pose at boot, then accepts joint targets over Bluetooth. Pose Studio previews those targets in MuJoCo and sends them to the robot when instructed.

## Start in simulation

Install `uv` and Node.js 22.12+ (or 20.19+). From the repo root:

```sh
cd servo-control
npm ci
npm run dev
```

Open the printed localhost URL in Chrome or Chromium. Adjust joints in **On stand** or **Floor** mode. [Pose Studio controls](servo-control/README.md)

## Firmware

1. Print both PETG plates in OrcaSlicer using the [v6 ankle roll v3 project](print/README.md). Use two MG996R ankle servos and six MG90S hip/knee servos. See [CAD](cad/) for assembly.
2. Connect the ESP32 to the PCA9685 at address `0x40` (SDA 21, SCL 22). Use a separate servo supply on V+ with common ground. Wire channels 0–3 for the left leg and 8–11 for the right, ordered hip roll, hip pitch, knee, ankle roll.
3. Support the robot before powering or flashing it. From the repo root, flash the ESP32 over USB:

```sh
uv tool install platformio
cd firmware
pio run -t upload
```

In Pose Studio, connect to **Bhai-ped** and enter `638204` if prompted. Use **Read robot targets** to copy the commanded angles and **Apply current pose** to move the robot. Live control starts off. If Web Bluetooth is unavailable on Linux, enable **Experimental Web Platform features** in `chrome://flags` and restart Chrome.

For later uploads on Linux with NetworkManager, run `pio device monitor` once to read the `biped-ota` password from the boot log and save the hotspot connection. Run `./tools/upload-ota.sh` from `firmware/` to build, upload, and restore your Wi-Fi.

## How we iterate

Early MuJoCo gait tests showed tipping and foot drag. The current PETG build uses ankle roll for sideways weight shifts. [Early gait tests](firmware/sim/videos/README.md)

Try poses in MuJoCo to check foot contact and estimated servo torque. With the robot supported, verify joint directions, zero offsets, and travel. To make a tested pose the startup pose, use **Copy current**, update `STANDING_POSE` in [`main.cpp`](firmware/src/main.cpp), and reflash.

Standing and balance are the current focus. The course goal is six 30 mm strides using inverse kinematics.

## Other tools

- From `firmware/`, run `sim/run.sh` for kinematics or `sim/run.sh physics` to replay firmware commands in MuJoCo. Install `g++` and `uv`. Add `--demo` or `--manual` after `physics` to try poses directly.
- To calibrate servos, flash the separate project with `pio run -d servo-tuner -t upload` from the repo root. Open [the tuner](servo-tuner/index.html) locally in Chrome and connect over USB. Reflash the main firmware afterward.
- To boot with servos off, flash the alternate BLE firmware with `pio run -d servo-control -t upload`.
