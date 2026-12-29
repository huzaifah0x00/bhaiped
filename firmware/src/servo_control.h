// BLE joint control for servo-control/index.html (Web Bluetooth).
//
// Takes over without changing servo outputs and runs until reset.
//
// The page works in JOINT angles, degrees from the calibrated straight pose
// (0 = straight), which is setAngle's angle - 90. Moves are rate-limited to the
// set speed.
//
// The BLE command characteristic accepts one text command per write:
//   P <v> <a0..7>  set speed and move all 8 leg joints together (protocol 4+)
//   J <ch> <deg>   move joint to angle (switches the channel on)
//   O <ch>         switch one channel off (no pulses, servo goes limp)
//   O              switch all channels off
//   V <deg/s>      speed limit for moves
//   Z <ch> <deg>   set and save zero offset in NVS flash (protocol 4+)
//   Z              reset all zero offsets to firmware defaults (protocol 4+)
// The state characteristic reads T <target0..15>;<on0..15>;<offset0..15>.
//
// Gait characteristic 4f994a03 accepts 0 to stop and hold, or an opcode
// (0x10 Walk, 0x11 Pace, 0x12 Rapid) followed by a little-endian u16
// frame count (1..500). Reads return two bytes, version 4 and Gait::State.
#pragma once

#include "servo_driver.h"

// pca          both servo boards, already initialized at 50 Hz
// zeroOffsets  ZERO_OFFSETS, one per channel
// servoAngle   the angle each channel was last set to, 90 = straight (currentAngle)
[[noreturn]] void servoControl(ServoDriver &pca, const float zeroOffsets[16],
                               const float servoAngle[16]);
