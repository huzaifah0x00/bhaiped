# Training Bhai-ped with FlashSAC

See [locomotion results and replays](GAITS.md) for the newer periodic feedback controllers.

Run from `1-biped/rl`. The trainer imports the official PyTorch agent and config directly from [FlashSAC](https://github.com/Holiday-Robot/FlashSAC/tree/87edc9061150ae9e962dd84e6544e27a1554b3ab). It uses the sibling checkout at `../../FlashSAC` or the path in `FLASHSAC_DIR`. The existing shared GPU environment is ready on this laptop.

## Run and watch

```bash
gpu-python train.py --live
```

Eight CPU MuJoCo simulations feed one CUDA learner. The extra viewer runs a deterministic trial with the current policy, at up to 50 frames/s. Its falls and finishes count only the displayed trials. Close the viewer to keep training without graphics. Press Ctrl+C in the training terminal to stop. The default output is a new timestamped directory under `runs/`.

The default run lasts one million transitions. The first 10,000 populate replay with random commands. The viewer holds the bent stance during this period. Training starts at 0.15 m/s and can advance to 0.20, 0.25 and 0.30 m/s. To focus on one speed use `--speed 0.15`.

To advance, two consecutive checkpoints must pass on both the training device and CPU. Each nominal 10-second trial must finish without falling, switch support at least 15 times, achieve speed within 25% of target, stay within 20 cm of the starting line laterally, average under 15° absolute heading error and spend at most 40% of frames above 188 mm. Workers change target on their next reset. Brief flight during a fall does not demonstrate running.

## Inspect the current run

Run `MUJOCO_GL=egl gpu-python replay.py runs/bent/best` from this directory for an independent half-speed viewer. Choose 0.1×, 0.25×, 0.5× or 1×, pause with Space, or advance one 20 ms control step with Right Arrow. The Side, Front and Angle buttons change the camera. Clear **Follow best** to replay the same weights. Otherwise each trial picks up the current best checkpoint and its commanded speed. Closing this window leaves training running.

The bent-knee run starts from scratch. Older 25-input actors in `runs/straight` and `runs/walk` still work with the playback tools. The new 27-input actor uses a different pose and action mapping. Compare physical measurements across runs because the reward scale changed.

```bash
tail -f runs/bent/eval.jsonl
gpu-python play.py runs/bent/best-0.15 --speed 0.15 --watch
gpu-python play.py runs/bent/best-0.15 --export runs/bent/policy.onnx
gpu-python play.py runs/bent/policy.onnx --speed 0.15 --watch
```

Every 1,250 vector steps (10,000 transitions with eight workers), the trainer writes a full checkpoint and two nominal trials. The top-level metrics in `eval.jsonl` come from the training device, and `cpu` contains the playback trial. `latest` always points to the last checkpoint, `best` tracks the best at the current stage, and `best-0.15` and similar links preserve earlier stages. Superseded checkpoints are removed. The score considers survival, speed tracking, alternating support, peak lateral drift, heading, slip, height and foot tilt. The weaker trial carries 70% of the score. These are selection criteria, not independent validation on randomized robots.

For a new training run from saved weights and optimizer state use `gpu-python train.py --live --load runs/bent/best-0.15 --speed 0.15`. Use the same worker count. Replay, step count and curriculum restart.

## Monitor a run

Start `gpu-python monitor.py runs/bent` in a second terminal once the trainer creates its output directory. Start just one monitor per run. It watches completed evaluations until the last checkpoint or four minutes without an evaluation. For a candidate to receive five additional CPU trials, both nominal trials must finish and achieve at least half the commanded forward speed. The same five seeds vary mass, inertia, friction, torque limits, slew and command delay for each candidate. Each validation trial uses the same passing criteria as the curriculum.

`validation.jsonl` contains those trials. When a candidate improves the mean validation score, the monitor saves its actor and metrics under `validation/`. Replay the leader with `MUJOCO_GL=egl gpu-python replay.py runs/bent/validation/best-0.15`. These actors lack optimizer and critic state. Use the top-level checkpoints to resume training. Evaluate the selected actor on fresh seeds before drawing conclusions about robustness.

## Simulation assumptions

- The shared v7 XML uses estimated masses and eight MG996R actuator models. Check the actual build, torque limits and link clearances before considering transfer. The older v6 parts list differs.
- Zero action holds [0°, −20°, 20°, 0°] per leg in model joint order (hip roll, hip pitch, knee, ankle roll). Negative and positive action halves interpolate from that stance to [−18°, −35°, 0°, −22°] and [18°, 15°, 45°, 22°] respectively. Commands ramp at an assumed 240°/s at 50 Hz. Firmware defaults to 10°/s. No Bluetooth commands are sent.
- The posture cost penalizes pelvis heights above 188 mm or below 178 mm, vertical center-of-mass speed, roll and pitch. The knee reference moves from 16° to 32° during swing. The support foot receives a flatness bonus strongest at mid-stance. Swing clearance uses the lowest sole corner. The slip metric is a proxy based on travel of the contacting sole center and includes rocking.
- Training varies mass/inertia, friction, torque limits, slew rate and delay (0–40 ms). Use `--nominal` for fixed parameters.
- ONNX takes one float32 row of 27 values. In order these are body-frame world up, body gyro in rad/s divided by 5, target m/s, phase sine and cosine, two latest rate-limited commanded poses divided by [18°, 35°, 45°, 22°] per leg, newest first, then heading sine and cosine relative to track +X. Phase starts at zero and advances at 1.3 + 2 × target Hz. The critic additionally sees simulated joint states, linear velocity, foot heights, pelvis height and lateral position. Real deployment needs orientation, gyro and track-relative heading estimates, calibration and validation. The current firmware lacks those measurements.

## Reproduce the setup

On a machine with the shared GPU environment and wrappers installed, run these once if the checkout or packages are missing.

```bash
git clone https://github.com/Holiday-Robot/FlashSAC.git ../../FlashSAC
git -C ../../FlashSAC checkout 87edc9061150ae9e962dd84e6544e27a1554b3ab
uv add --project ~/.local/share/gpu-ml torch gymnasium omegaconf onnx onnxscript onnxruntime
gpu-python -m unittest -v
gpu-python train.py --steps 4096 --speed 0.1
```

The short run checks learning and saving. It is too short to assess locomotion.
