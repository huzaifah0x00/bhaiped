# Bhai-ped v7 locomotion

Run from `rl/` with the existing shared environment. Install any missing dependencies with `uv add --project ~/.local/share/gpu-ml cma mujoco gymnasium python-fcl pillow numpy`. The system also needs g++, DejaVu Sans and FFmpeg. The C++ kernel builds locally against the Python MuJoCo wheel on first use. Playback files, controllers and independent trial results are in [gaits](gaits). All results are simulation only.

## Pose Studio playback

Run `gpu-python export_gaits.py` here to record ten nominal seconds of Walk, Pace and Rapid for [Pose Studio](../servo-control/README.md#play-an-extracted-gait). The exporter takes rate-limited joint targets before PWM conversion, reverses the right leg into editor coordinates and stores signed hundredths of a degree. The calibrated output stage runs on the ESP32. Only the nominal recording uses simulated body feedback. Replaying fixed commands on hardware cannot reproduce the feedback corrections in the randomized results below.

## Running results

Open [the local replay](gaits/index.html) with a desktop browser. Pick a gait, slow down to 0.1× or step one control frame at a time. The MP4s play at half speed by default. [Fast run](gaits/rapid.mp4) is my pick for speed with reliable finishes. [Straight run](gaits/pace.mp4) holds the line better. The [speed record](gaits/record.mp4) is a fragile nominal result.

The six finalists below use the same [50 fresh randomized robots](gaits/comparison.csv), seeds 1201000–1201049. Speeds and peak drift are from one nominal 10 s trial including startup. “30 s” is distance and peak drift on an extended nominal trial. The two limit columns give the motor curve's no-load speed and pre-quantization command slew in °/s.

| Gait | Motor | Slew | m/s | Drift | 30 s | Finished | ≥30 flying transfers and finished | Full pass |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| Rapid | 400 | 300 | 0.466 | 6.1 cm | 13.96 m / 20.1 cm | 49 | 49 | 30 |
| Pace | 400 | 300 | 0.412 | 4.1 cm | 12.50 m / 4.1 cm | 47 | 47 | 37 |
| Tempo | 400 | 240 | 0.373 | 4.4 cm | 11.27 m / 6.2 cm | 46 | 44 | 38 |
| Endurance | 315 | 240 | 0.348 | 10.9 cm | 10.22 m / 20.3 cm | 50 | 48 | 33 |
| Record | 400 | 300 | 0.553 | 5.0 cm | 16.92 m / 11.7 cm | 2 | 1 | 1 |
| Lowvoltage | 315 | 300 | 0.489 | 6.3 cm | 15.07 m / 13.1 cm | 9 | 0 | 0 |

Each flying transfer requires ≥10 ms continuously airborne between opposite single stances of ≥40 ms each. A full pass requires finishing 10 s with speed ≥0.25 m/s, at least 30 such transfers including a streak of 10, peak drift ≤15 cm, average contact slip ≤0.08 m/s, 95th percentile lift ≥8 mm per foot and measured hip pitch above −45°. These are engineering selection thresholds. The per-controller JSON files report a **different**, earlier 30-trial audit with a sensitivity check and nominal CAD screening. The original walks use 20 trials. The MP4s show nominal trials.

Rapid and Record each made 53 consecutive flying transfers in 10 s. Rapid's median qualifying flight was 52.5 ms and Record's was 46.5 ms. Peak joint speeds were 253°/s and 262°/s. Both hit the 0.90 N·m actuator limit. The most heavily loaded individual servos saw 0.619 and 0.606 N·m RMS respectively. The runners lean forward and average about 9° of knee bend, less than the walk. Some foot slip remains, especially at speed. No new visual mesh intersections were detected for the six nominal finalists relative to the starting pose.

## Physical assumptions and limits

The v7 XML models eight MG996Rs. [TowerPro's published specifications](https://towerpro.com.tw/product/mg996r/) give 0.19 s/60° and 9.4 kgf·cm at 4.8 V, and 0.15 s/60° and 11 kgf·cm at 6 V. These are separate speed and stall endpoints. The two simulated curves use rounded no-load speeds of 315 and 400°/s. We keep the XML torque ceiling of 0.90 N·m in both. Every 0.5 ms we reduce available drive torque linearly to zero at the chosen no-load speed. For motion opposite the drive we retain the stall cap. The original 0.15 joint damping remains, which may double-count some motor losses. Inertia and backdriving can move a joint faster than its driven speed. Stock mode (`--motor 0`) leaves the XML alone.

The PWM option applies the firmware trims, mirrored right side, pulse range, integer microseconds and an ideal 4096-tick, 50 Hz PCA9685 clock. At 300°/s command slew, rounding can turn a 6° update into 6.15°. We have no measurements of loaded motor response, power rail sag, thermal limits, backlash, compliance or IMU error. The policy uses perfect simulated attitude and gyro. Hardware needs actual measurements, an IMU and calibrated timing. No firmware was uploaded. The stock and derated models can disagree sharply. See the sensitivity section of each JSON.

## Search and replication

Using short trials to train and 10 s to screen, we raised speed targets through 0.45, 0.55, 0.61, 0.70 and 0.80 m/s. The faster stages reward repeated flying transfers, penalize double support and increase the weight on measured forward speed. The record stage tightens slip and drift penalties. The nominal 400°/s search advanced from 0.539 to 0.549 to 0.553 m/s on selected checkpoints. Restarting around 3.1 cycles/s with 360°/s commands produced more slip and slower qualifying trials. The [154-case sweep](gaits/sweep.csv) across eleven controllers and two motor curves peaked at 0.553 m/s with 300°/s commands. Separate randomized searches produced Rapid and Pace. A further randomized restart (v9/top040) reached 0.462 m/s with 31 cm drift over 30 s. These results suggest diminishing returns in this policy family. They do not establish a global maximum or physical impossibility.

[Training settings](gaits/recipes.json) and [input checkpoints](gaits/sources) let you rerun individual stages. A new output name is required. Record uses v7/mean000, Rapid v8/top010, Pace v6/mean050, Tempo v3/top075, Endurance r3/top080, Lowvoltage v7/mean005. Intermediate controllers include run (r2/mean080), sprint (s1/mean045 on stock dynamics) and dash (v2/top095). The stage names v1 through v9 are search iterations, all on the same robot.

```sh
gpu-python retrain.py v8 repeat-rapid
gpu-python retrain.py v7 repeat-record
gpu-python race.py repeat-rapid --motor 400 --slew 300 --pwm -n 8
gpu-python validate_run.py gaits/rapid.npy --motor 400 --slew 300 --pwm --seed 982000
gpu-python compare_runs.py
gpu-python sweep_stride.py
MUJOCO_GL=egl gpu-python film_stride.py gaits/rapid.npy runs/stride/rapid.mp4 --motor 400 --slew 300 --pwm
gpu-python -m unittest test_biped test_stride
```

The comparison and sweep commands regenerate their respective CSVs. Use rapid's motor and slew settings for Record as well. Use the values in the table for the other runs.

## Walking

[Fast walk](gaits/fastwalk.mp4) covers 3.154 m in 10 s in stock v7 with 5.7 cm peak lateral drift, no flight, 45 support switches, 19/20 mm left/right 95th percentile lowest-corner clearance and 20/21° mean knee bend. It finishes 19 of 20 randomized trials, 16 within the 15 cm drift target. Under the additional 315°/s torque derating it covers 2.38 m nominally and finishes 12 of 20 randomized trials, 8 reaching 1.5 m with at least 25 switches. [Slower walk](gaits/walk.mp4) is tuned for that extra derating. It covers 2.59 m and reaches the same walking thresholds on 17/20 trials with derating, but finishes only 1/20 with randomized stock dynamics. These controllers are sensitive to the actuator model.

The [FlashSAC reference](gaits/flash.json) is the bent run at 790k transitions, commanded 0.15 m/s. It travels 1.496 m in stock v7 with 4.6 cm peak drift and 34.24% flight. It never switches between sustained single supports. This compares the saved gaits at their own speed settings. The old actor's exact control stream is replayed, verifying every pose against the original environment. Only its replay bypasses the extra abort for projected foot overlap and large yaw.

## Reproduce the walking runs

Use fresh names in `runs/stride`. Seeds control CMA-ES and shared training cases per generation. The two fixed checkpoint arrays in `gaits/` allow immediate independent replay. Parallel workers each own their MuJoCo model. Exact optimisation trajectories can vary with the toolchain.

```sh
gpu-python stride.py bend --motor 0 --mode bend --seed 97 --speed .19 --generations 160 --sigma .65 --frames 110
gpu-python stride.py stable --init runs/stride/bend/mean159.npy --motor 0 --frames 140 --random 2 --mode bend --speed .23 --generations 105 --sigma .24 --pop 24 --seed 141
gpu-python audit_stride.py gaits/fastwalk.npy --seed 811200 -n 20
gpu-python interference.py --motor 0 gaits/fastwalk.npy
MUJOCO_GL=egl gpu-python film_stride.py gaits/fastwalk.npy runs/stride/fastwalk.mp4 --motor 0
gpu-python audit_stride.py runs/bent/step-790000
```

Fast walk uses `stable/mean050.npy`. The extra-derated walk uses `d/mean025.npy` from the following lineage. Its independent tests start at seed 810000. FlashSAC playback requires the setup in [README](README.md).

```sh
gpu-python stride.py a
gpu-python stride.py b --init runs/stride/a/best.npy --frames 120 --sigma .39 --random 2 --speed .21 --generations 90 --seed 71
gpu-python stride.py c --init runs/stride/b/mean089.npy --frames 130 --sigma .32 --random 1 --stock --mode walk --speed .24 --generations 115 --seed 83
gpu-python stride.py d --init runs/stride/c/mean100.npy --frames 160 --sigma .19 --random 1 --stock --mode bend --speed .26 --generations 90 --seed 113 --pop 24
gpu-python audit_stride.py gaits/walk.npy
```

## Method

CMA-ES searches 39 coefficients of a periodic feedback controller directly, without a critic. It generates mirrored hip roll, hip pitch, knee and ankle roll targets from two harmonics, posture offsets, side trims, roll, pitch, relative heading and body gyro. The last three parameters set cycles per second, initial phase and startup ramp. The controller gets no foot contacts, COM position or joint measurements. It starts in a settled bent stance, updates at 50 Hz and limits commands to 4.8° per tick, or 240°/s. Real firmware would need configured slew and an orientation and angular rate source including relative heading.

Fitness rewards forward speed and phase-matched single support with actual swing clearance. It penalizes slip, drift, tilt, excessive height, effort, feet too close, flight and early termination. The bend stage increases knee tracking and tilt penalties. We screen saved means and generation winners on full trials because short-episode fitness can hide eventual failures. Variation uses the existing Biped reset with independent link mass/inertia factors of 0.9–1.1, grip 0.65–1.2, per-motor torque 75–100%, extra command delay of 0–40 ms in 20 ms steps, and slew of 192–240°/s.

Support is sampled at 2 kHz from active floor contacts. A switch requires opposite single supports each lasting at least three consecutive 20 ms frames by dominant contact state. Slip is the time average of maximum contact point horizontal speed, sampled every 2 ms including zeros in flight. Clearance uses each sole's lowest corner. Peak drift is absolute COM displacement across the track. Trials abort on body impact, low or tilted pelvis, yaw over 1.1 rad or projected sole overlap. Aborted distances are measured to termination. The offline CAD check samples visual meshes every 20 ms and excludes pairs already intersecting in the starting pose, including horns and mating parts. It cannot certify physical clearance.
