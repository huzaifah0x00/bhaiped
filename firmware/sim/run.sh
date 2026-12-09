#!/bin/sh
# Build the firmware for the host and run it into a viewer.
#   sim/run.sh                       pose viewer (view.py: stick figure, CoM, support polygon)
#   sim/run.sh hang                  pose viewer with the pelvis fixed in the air (robot on a stand)
#   sim/run.sh physics               MuJoCo physics, live
#   sim/run.sh physics --demo [n]    MuJoCo low-torque pose comparisons (no firmware)
#   sim/run.sh physics --manual      MuJoCo keyboard control (no firmware)
#   sim/run.sh physics --hang        MuJoCo lowest-load pose with pelvis fixed in air
#   sim/run.sh physics --record step.mp4 12   12 s of firmware -> video + log
cd "$(dirname "$0")/.." || exit 1
if [ "$1" = physics ] && { [ "$2" = --demo ] || [ "$2" = --manual ] || [ "$2" = --hang ]; }; then
  shift
  exec uv run --no-project --with mujoco==4.0.1 --with numpy python sim/physics.py "$@"
fi
mkdir -p .pio
g++ -std=c++17 -DSIM -Isim sim/sim.cpp src/*.cpp -o .pio/sim || exit 1
if [ "$1" = physics ]; then
  shift
  .pio/sim | uv run --no-project --with mujoco==4.0.1 --with numpy --with mediapy python sim/physics.py "$@"
elif [ "$1" = hang ]; then
  .pio/sim | uv run --no-project --with mujoco==4.0.1 --with numpy --with matplotlib python sim/view.py --hang
else
  .pio/sim | uv run --no-project --with mujoco==4.0.1 --with numpy --with matplotlib python sim/view.py
fi
