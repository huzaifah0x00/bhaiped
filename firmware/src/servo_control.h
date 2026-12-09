// BLE joint control for servo-control/index.html (Web Bluetooth).
//
// Takes over without changing servo outputs and runs until reset.
//
// The page works in JOINT angles, degrees from the calibrated straight pose
// (0 = straight), which is setAngle's angle - 90. Moves are rate-limited to the
// set speed.
//
// The BLE command characteristic accepts one text command per write:
//   J <ch> <deg>   move joint to angle (switches the channel on)
//   O <ch>         switch one channel off (no pulses, servo goes limp)
//   O              switch all channels off
//   V <deg/s>      speed limit for moves
// The state characteristic reads T <target0..15>;<on0..15>;<offset0..15>.
#pragma once

#include <Adafruit_PWMServoDriver.h>

// pca          the servo driver, already set up (begin, oscillator frequency, 50 Hz)
// zeroOffsets  ZERO_OFFSETS, one per channel
// servoAngle   the angle each channel was last set to, 90 = straight (currentAngle)
[[noreturn]] void servoControl(Adafruit_PWMServoDriver &pca, const float zeroOffsets[16],
                               const float servoAngle[16]);
