# Bhai-ped

An eight-servo biped built for RIME 812. The ESP32 drives the servos through two PCA9685 boards and accepts joint targets over Bluetooth. The servo outputs start off at boot. Pose Studio previews joint targets in MuJoCo and sends them to the robot when instructed.

## Demo

[Watch the demo video](https://huzaifah0x00.github.io/bhaiped/2026-12-13%2016-12-54.mp4) · [Download the MP4](docs/2026-12-13%2016-12-54.mp4?raw=true)

## Repo layout

| Directory | Contents |
|---|---|
| [`cad/`](cad/README.md) | Mechanical designs and assembly exports |
| [`print/`](print/README.md) | OrcaSlicer projects, PETG settings, and print preparation tools |
| [`firmware/`](firmware/) | ESP32 firmware, OTA upload, and the [desktop simulator and shared MuJoCo model](firmware/sim/README.md) |
| [`servo-control/`](servo-control/README.md) | Pose Studio for simulation and Bluetooth control |
| [`docs/design/`](docs/design/) | [v7 hip-link strength analysis](docs/design/hip-link-strength-explained.html), v6 mass estimates ([table](docs/design/biped-part-masses.html), [interactive model](docs/design/biped-three-masses.html)), and [kinematics references](docs/design/kinematics/) |

## Start in simulation

Install `uv` and Node.js 22.12+ (or 20.19+). From the repo root:

```sh
cd servo-control
npm ci
npm run dev
```

Open the printed localhost URL in Chrome or Chromium. Adjust joints in **On stand** or **Floor** mode. [Pose Studio controls](servo-control/README.md)

## Firmware

1. For the v6 ankle-roll v3 build, print both PETG plates in OrcaSlicer using the [v6 ankle-roll v3 project](print/README.md#v6-ankle-roll-v3-plates-2026-11-29-petg). Use two MG996R ankle servos and six MG90S hip/knee servos. See the [CAD index](cad/README.md) for designs by revision.
2. Connect both PCA9685 boards to SDA 21 / SCL 22, at `0x40` (address pads open) and `0x41` (A0 bridged). Use a separate servo supply on V+ with common ground. Left leg uses `0x40` channels 0–3; right leg uses `0x41` channels 0–3, ordered hip roll, hip pitch, knee, ankle roll. Firmware keeps logical IDs 8–11 for the right leg and existing calibration. Both boards boot with outputs off. (Wiring updated 2026-12-29.)
3. Support the robot before powering or flashing it. From the repo root, flash the ESP32 over USB:

```sh
uv tool install platformio
cd firmware
pio run -t upload
```

In Pose Studio, connect to **Bhai-ped** and enter `638204` if prompted. Use **Read robot targets** to copy the commanded angles and **Apply current pose** to move the robot. Live control starts off. If Web Bluetooth is unavailable on Linux, enable **Experimental Web Platform features** in `chrome://flags` and restart Chrome.

### Upload over Wi-Fi

On Linux with NetworkManager, save `biped-ota` with password `bhaiped-ota`. From `firmware/`, run:

```sh
./tools/upload-ota.sh
```

The script builds, uploads, and restores your Wi-Fi. For the first upgrade from older firmware, use its saved Wi-Fi profile or flash over USB, then update the saved password.

## Desktop simulation

For live FlashSAC training, checkpoints and policy playback, see [the biped RL guide](rl/README.md).

From `firmware/`, run `sim/run.sh` for kinematics or `sim/run.sh physics` to replay firmware commands in MuJoCo. Install `g++` and `uv`. See the [simulator guide](firmware/sim/README.md) for manual controls and experiments.
