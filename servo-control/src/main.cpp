// Standalone joint control starts with every channel off.
#include <Arduino.h>
#include <Wire.h>
#include "servo_control.h"

// Zero offsets, re-tuned 2026-12-01 with the joint-control UI for the
// ankle-roll build (channels 3 and 11 are ankle ROLL, there is no ankle pitch).
// Each is the 2026-11-29 offset + the joint angle the page showed with the leg
// straight.
const float ZERO_OFFSETS[16] = {
    +9.0,       // 0  LEFT_HIP_ROLL     (+19.0 - 10.0)
    +71.5,      // 1  LEFT_HIP          (+1.5 + 70.0)
    -16.0,      // 2  LEFT_KNEE         (-16.0 + 0.0)
    -20.5,      // 3  LEFT_ANKLE_ROLL   (-11.0 - 9.5)
    0, 0, 0, 0, // 4-7 unused
    +12.0,      // 8  RIGHT_HIP_ROLL    (-23.0 + 35.0)
    -13.0,      // 9  RIGHT_HIP         (+27.0 - 40.0)
    +15.0,      // 10 RIGHT_KNEE        (+34.5 - 19.5)
    -22.5,      // 11 RIGHT_ANKLE_ROLL  (+27.5 - 50.0)
};

Adafruit_PWMServoDriver pca(0x40);
const float startupAngle[16] = {};

void setup()
{
  Wire.begin();
  pca.begin();
  pca.setOscillatorFrequency(27000000);
  pca.setPWMFreq(50);
  for (uint8_t ch = 0; ch < 16; ch++)
    pca.setPWM(ch, 0, 4096);
}

void loop()
{
  servoControl(pca, ZERO_OFFSETS, startupAngle);
}
