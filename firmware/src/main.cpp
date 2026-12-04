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

// 4-7 are unused for some reason.
const uint8_t RIGHT_ANKLE = 11; // missing
const uint8_t RIGHT_KNEE = 10;
const uint8_t RIGHT_HIP = 9;
const uint8_t RIGHT_HIP_ROLL = 8;

float currentAngle[16]; // last commanded angle per channel (before offset)

// One entry per PCA9685 channel (0–15), in degrees. Positive or negative.
// Re-tuned 2026-12-01 for the ankle-roll build; same set as servo-control/src/main.cpp.
// LEFT_ANKLE and RIGHT_ANKLE are now ankle ROLL (there is no ankle pitch).
const float ZERO_OFFSETS[16] = {
    +5.0,       // 0  LEFT_HIP_ROLL
    -20,      // 1  LEFT_HIP
    -16.0,      // 2  LEFT_KNEE
    -20.5,      // 3  LEFT_ANKLE (roll)
    0, 0, 0, 0, // 4-7 unused
    15.0,      // 8  RIGHT_HIP_ROLL
    -13.0,      // 9  RIGHT_HIP
    +15.0,      // 10 RIGHT_KNEE
    -22.5,      // 11 RIGHT_ANKLE (roll)
};

// {min, max} in degrees from straight, indexed by PCA9685 channel.
// {-180, 180} leaves the calibrated servo range in effect.
constexpr float JOINT_LIMITS[16][2] = {
    {-180, 180}, // 0  LEFT_HIP_ROLL
    {-180, 180}, // 1  LEFT_HIP
    {-180, 180}, // 2  LEFT_KNEE
    {-180, 180}, // 3  LEFT_ANKLE_ROLL
    {-180, 180}, {-180, 180}, {-180, 180}, {-180, 180}, // 4–7 unused
    {-180, 180}, // 8  RIGHT_HIP_ROLL
    {-45, 45},   // 9  RIGHT_HIP (reverse limit provisional)
    {-180, 180}, // 10 RIGHT_KNEE
    {-180, 180}, // 11 RIGHT_ANKLE_ROLL
    {-180, 180}, {-180, 180}, {-180, 180}, {-180, 180}, // 12–15 unused
};

float limitJointAngle(uint8_t ch, float deg)
{
  return constrain(deg, JOINT_LIMITS[ch][0], JOINT_LIMITS[ch][1]);
}

const uint8_t LED_PIN = 2;

void setAngle(uint8_t ch, float deg)
{
  const float jointAngle = limitJointAngle(ch, deg - 90);
  const float offset = ZERO_OFFSETS[ch];
  const float servoAngle = constrain(90 + jointAngle + offset, 0.0f, 180.0f);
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

void setBasePosition() {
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

// Moves every joint to the pose together: all start now and all arrive after durationMs.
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

// MuJoCo low-load pose: straight knees, top plate tipped 30 degrees toward the toes.
const Pose STANDING_POSE = {
    0, -30, 0, 0,  // left:  hip roll, hip, knee, ankle
    0, 30, 0, 0    // right: hip roll, hip, knee, ankle
};

void setStandingPosition()
{
  setPose(STANDING_POSE);
}

void setLeanLeftPosition() {
  setPose({});
}

void setup()
{
  Wire.begin();
  pca.begin();
  pca.setOscillatorFrequency(27000000);
  pca.setPWMFreq(50);

  setBasePosition();
  delay(1000);
  setStandingPosition();
  // delay(1000);
}

void loop()
{
  // stepLeg(true); // left
  // delay(500);
  // stepLeg(false); // right
  // delay(500);

  // Hand the servos to the BLE controller. This never returns.
  servoControl(pca, ZERO_OFFSETS, currentAngle, limitJointAngle);
}
