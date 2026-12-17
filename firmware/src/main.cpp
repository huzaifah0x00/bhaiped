#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include "servo_control.h"

// PCA9685 at default I2C address 0x40. ESP32 default I2C pins: SDA=21, SCL=22.
Adafruit_PWMServoDriver pca(0x40);

const uint8_t LEFT_ANKLE = 3;
const uint8_t LEFT_KNEE = 2;
const uint8_t LEFT_HIP = 1;
const uint8_t LEFT_HIP_ROLL = 0;

const uint8_t RIGHT_ANKLE = 11;
const uint8_t RIGHT_KNEE = 10;
const uint8_t RIGHT_HIP = 9;
const uint8_t RIGHT_HIP_ROLL = 8;

float currentAngle[16]; // last commanded angle per channel (before offset)

// Calibration offsets in degrees, indexed by PCA9685 channel.
const float ZERO_OFFSETS[16] = {
    -6,  // 0  LEFT_HIP_ROLL
    10,  // 1  LEFT_HIP
    -11, // 2  LEFT_KNEE
    -30, // 3  LEFT_ANKLE (roll)
    0,
    0,
    0,
    0,   // 4-7 unused
    -15, // 8  RIGHT_HIP_ROLL
    -13, // 9  RIGHT_HIP
    -10, // 10 RIGHT_KNEE
    -7,  // 11 RIGHT_ANKLE (roll)
};

const uint8_t LED_PIN = 2;

void setAngle(uint8_t ch, float deg)
{
  const float offset = ZERO_OFFSETS[ch];
  const float servoAngle = constrain(deg + offset, 0.0f, 180.0f);
  currentAngle[ch] = servoAngle - offset;
  pca.writeMicroseconds(ch, 500 + 2000 * servoAngle / 180);
}

void slowMove(uint8_t ch, float to, int durationMs)
{
  float from = currentAngle[ch];
  int steps = max(1, durationMs / 20);
  for (int i = 1; i <= steps; i++)
  {
    setAngle(ch, from + (to - from) * i / steps);
    delay(20);
  }
}

void setBasePosition()
{
  setAngle(LEFT_KNEE, 90);
  setAngle(LEFT_ANKLE, 90);
  setAngle(LEFT_HIP, 90);
  setAngle(LEFT_HIP_ROLL, 90);

  setAngle(RIGHT_KNEE, 90);
  setAngle(RIGHT_ANKLE, 90);
  setAngle(RIGHT_HIP, 90);
  setAngle(RIGHT_HIP_ROLL, 90);
}

// Joint angles from straight (0 = straight), same convention as the
// servo-control web page. setPose adds 90 because setAngle wants 90 = straight.
struct Pose
{
  float leftHipRoll, leftHip, leftKnee, leftAnkle;
  float rightHipRoll, rightHip, rightKnee, rightAnkle;
};

void setPose(const Pose &p, int durationMs = 1500)
{
  const uint8_t ch[8] = {LEFT_HIP_ROLL, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE,
                         RIGHT_HIP_ROLL, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE};
  const float to[8] = {p.leftHipRoll, p.leftHip, p.leftKnee, p.leftAnkle,
                       p.rightHipRoll, p.rightHip, p.rightKnee, p.rightAnkle};
  float from[8];
  for (int j = 0; j < 8; j++)
    from[j] = currentAngle[ch[j]];

  uint32_t start = millis();
  for (;;)
  {
    // Fraction of the move done, by the clock, so the I2C writes don't stretch the move.
    float t = durationMs > 0 ? (millis() - start) / (float)durationMs : 1;
    if (t > 1)
      t = 1;
    for (int j = 0; j < 8; j++)
      setAngle(ch[j], from[j] + (90 + to[j] - from[j]) * t);
    if (t >= 1)
      break;
    delay(20); // one servo frame at 50 Hz
  }
}

const Pose STANDING_POSE = {
    0, -30, 0, 0, // left:  hip roll, hip, knee, ankle
    0, 30, 0, 0   // right: hip roll, hip, knee, ankle
};

void setStandingPosition()
{
  setPose(STANDING_POSE);
}

void setLeanLeftPosition()
{
  setPose({10, -15, 5, -10, 10, 45, -45, -10});
}

void walk()
{
  // Right step
  setPose({15, 0, 0, -15, 20, 0, 0, -20});
  setPose({0, 0, 0, -25, 20, 0, 0, -20});
  setPose({0, 0, 0, -25, 15, 35, -35, -25});
  delay(10000);
  setPose({0, 0, 0, 0, 0, 35, -35, 20});
  setPose({0, 0, 0, 0, 0, 0, 0, 20});
  setPose({});

  // Left step
  setPose({-20, 0, 0, 20, -15, 0, 0, 15});
  setPose({-20, 0, 0, 20, 0, 0, 0, 25});
  setPose({-15, -35, 35, 25, 0, 0, 0, 25});
  delay(10000);
  setPose({0, -35, 35, -20, 0, 0, 0, 0});
  setPose({0, 0, 0, -20, 0, 0, 0, 0});
  setPose({});
}

void setup()
{
  Wire.begin();
  pca.begin();
  pca.setOscillatorFrequency(27000000);
  pca.setPWMFreq(50);

  for (uint8_t ch = 0; ch < 16; ch++)
      pca.setPWM(ch, 0, 4096);

  // delay(1000);
  // setBasePosition();
  // delay(5000);
  // walk();
}

void loop()
{
  servoControl(pca, ZERO_OFFSETS, currentAngle);
}
