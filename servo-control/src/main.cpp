// Standalone joint control starts with every channel off.
#include <Arduino.h>
#include <Wire.h>
#include "servo_control.h"

// Zero offsets for the ankle-roll build, matching firmware/src/main.cpp.
const float ZERO_OFFSETS[16] = {
    -6,         // 0  LEFT_HIP_ROLL
    10,         // 1  LEFT_HIP
    -11,        // 2  LEFT_KNEE
    -30,        // 3  LEFT_ANKLE (roll)
    0, 0, 0, 0, // 4-7 unused
    -15,        // 8  RIGHT_HIP_ROLL
    -13,        // 9  RIGHT_HIP
    -10,        // 10 RIGHT_KNEE
    -7,         // 11 RIGHT_ANKLE (roll)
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
