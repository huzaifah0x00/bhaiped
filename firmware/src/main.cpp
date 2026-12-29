#include <Arduino.h>
#include <Wire.h>
#include "servo_driver.h"
#include "servo_control.h"

// PCA9685 boards at 0x40 and 0x41. ESP32 I2C pins: SDA=21, SCL=22.
ServoDriver pca;

const uint8_t LEFT_ANKLE = 3;
const uint8_t LEFT_KNEE = 2;
const uint8_t LEFT_HIP = 1;
const uint8_t LEFT_HIP_ROLL = 0;

const uint8_t RIGHT_ANKLE = 11;
const uint8_t RIGHT_KNEE = 10;
const uint8_t RIGHT_HIP = 9;
const uint8_t RIGHT_HIP_ROLL = 8;

float currentAngle[16]; // last commanded angle per channel (before offset)

// Calibration offsets in degrees, indexed by logical joint channel.
const float ZERO_OFFSETS[16] = {
    -11, // 0  LEFT_HIP_ROLL
    10,  // 1  LEFT_HIP
    0,   // 2  LEFT_KNEE
    -40, // 3  LEFT_ANKLE (roll)
    0,
    0,
    0,
    0,   // 4-7 unused
    -20, // 8  RIGHT_HIP_ROLL
    -33, // 9  RIGHT_HIP
    -10, // 10 RIGHT_KNEE
    -25, // 11 RIGHT_ANKLE (roll)
};

const uint8_t LED_PIN = 2;
const uint8_t BOOT_PIN = 0;

bool waitBootButton(uint32_t ms)
{
  uint32_t start = millis();
  while (millis() - start < ms)
  {
    if (digitalRead(BOOT_PIN) == LOW)
      return true;
    delay(10);
  }
  return false;
}

[[noreturn]] void enterPoseStudio()
{
  // Double-blink confirmation: entering Pose Studio (BLE + OTA) mode
  for (int i = 0; i < 2; i++)
  {
    for (int j = 0; j < 2; j++)
    {
      digitalWrite(LED_PIN, HIGH);
      delay(80);
      digitalWrite(LED_PIN, LOW);
      delay(80);
    }
    delay(250);
  }
  servoControl(pca, ZERO_OFFSETS, currentAngle);
}

void blinkLed(int count, uint32_t onMs, uint32_t offMs)
{
  for (int i = 0; i < count; i++)
  {
    digitalWrite(LED_PIN, HIGH);
    delay(onMs);
    digitalWrite(LED_PIN, LOW);
    delay(offMs);
  }
}

void setAngle(uint8_t ch, float deg)
{
  const float offset = ZERO_OFFSETS[ch];
  const float servoAngle = constrain(deg + offset, 0.0f, 180.0f);
  currentAngle[ch] = servoAngle - offset;
  pca.writeMicroseconds(ch, 500 + 2000 * servoAngle / 180);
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

// Joint angles from straight (0 = straight), same convention as Pose Studio.
struct Pose
{
  float leftHipRoll, leftHip, leftKnee, leftAnkle;
  float rightHipRoll, rightHip, rightKnee, rightAnkle;
};

void setPose(const Pose &p, float speedDps = 20)
{
  const uint8_t ch[8] = {LEFT_HIP_ROLL, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE,
                         RIGHT_HIP_ROLL, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE};
  const float to[8] = {p.leftHipRoll, p.leftHip, p.leftKnee, p.leftAnkle,
                       p.rightHipRoll, p.rightHip, p.rightKnee, p.rightAnkle};
  const float maxDelta = speedDps * 0.01f; // 10 ms tick (100 Hz)
  uint32_t lastTick = millis();

  for (;;)
  {
    if (millis() - lastTick < 10)
    {
      delay(1);
      continue;
    }
    lastTick = millis();

    bool done = true;
    for (int j = 0; j < 8; j++)
    {
      float target = constrain(90.0f + to[j], -ZERO_OFFSETS[ch[j]], 180.0f - ZERO_OFFSETS[ch[j]]);
      float diff = target - currentAngle[ch[j]];
      if (fabsf(diff) <= maxDelta)
      {
        setAngle(ch[j], target);
      }
      else
      {
        setAngle(ch[j], currentAngle[ch[j]] + (diff > 0 ? maxDelta : -maxDelta));
        done = false;
      }
    }
    if (done)
      break;
  }
}

void walk()
{
  // Right step
  digitalWrite(LED_PIN, LOW);
  setPose({15, 0, 0, -15, 19, -20, 20, -19}, 10); // Shift onto left
  delay(100);
  digitalWrite(LED_PIN, HIGH);
  setPose({0, 0, 0, -15, 4, -20, 20, -12}, 20);   // Lift right
  setPose({0, 0, 0, -15, 4, 35, -35, -12}, 48);   // Step right forward
  setPose({15, 0, 0, -15, 19, 35, -35, -19}, 20); // Lower right
  delay(100);

  // Left step
  digitalWrite(LED_PIN, LOW);
  setPose({-24, 20, -20, 24, -20, 0, 0, 20}, 10); // Shift onto right
  delay(100);
  digitalWrite(LED_PIN, HIGH);
  setPose({-9, 20, -20, 19, -5, 0, 0, 20}, 20);   // Lift left
  setPose({-9, -35, 35, 19, -5, 0, 0, 20}, 48);   // Step left forward
  setPose({-24, -35, 35, 24, -20, 0, 0, 20}, 20); // Lower left
  delay(100);
}

void setup()
{
  pinMode(LED_PIN, OUTPUT);
  pinMode(BOOT_PIN, INPUT_PULLUP);
  digitalWrite(LED_PIN, LOW);

  Wire.begin();
  pca.begin();

  // 1. Boot wait (4 s, servos off): slow blink (1 Hz).
  //    Press BOOT button during this window to enter Pose Studio (BLE + OTA) mode.
  for (int i = 0; i < 4; i++)
  {
    digitalWrite(LED_PIN, HIGH);
    if (waitBootButton(500))
      enterPoseStudio();
    digitalWrite(LED_PIN, LOW);
    if (waitBootButton(500))
      enterPoseStudio();
  }

  // 2. Standalone walk mode (no Wi-Fi/BLE): move to base 0, hold 3 s, 5 fast blinks
  setBasePosition();
  digitalWrite(LED_PIN, HIGH);
  delay(3000);
  blinkLed(5, 100, 100);
}

void loop()
{
  walk();
}
