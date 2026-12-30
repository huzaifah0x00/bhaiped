#pragma once

#include <Arduino.h>
#include <Wire.h>
#include "servo_driver.h"
#include "servo_control.h"

// PCA9685 boards at 0x40 and 0x41. ESP32 I2C pins: SDA=21, SCL=22.
static ServoDriver pca;
static float currentAngle[16]; // last commanded angle per channel (before offset)

constexpr uint8_t LEFT_HIP_ROLL = 0;
constexpr uint8_t LEFT_HIP = 1;
constexpr uint8_t LEFT_KNEE = 2;
constexpr uint8_t LEFT_ANKLE = 3;

constexpr uint8_t RIGHT_HIP_ROLL = 8;
constexpr uint8_t RIGHT_HIP = 9;
constexpr uint8_t RIGHT_KNEE = 10;
constexpr uint8_t RIGHT_ANKLE = 11;

constexpr uint8_t LED_PIN = 2;
constexpr uint8_t BOOT_PIN = 0;

// Defined in main.cpp
extern const float ZERO_OFFSETS[16];

// Joint angles from straight (0 = straight / 90 deg servo center), same convention as Pose Studio.
struct Pose
{
  float leftHipRoll, leftHip, leftKnee, leftAnkle;
  float rightHipRoll, rightHip, rightKnee, rightAnkle;
};

constexpr Pose BASE_POSE = {0, 0, 0, 0, 0, 0, 0, 0};

enum LedMode : uint8_t
{
  LED_OFF,
  LED_SOLID,
  LED_BLINK, // fast 5 Hz blink (IK walk indicator)
};

static bool btnDown = false;
static uint32_t btnDownMs = 0;
static bool switchRequested = false;

[[noreturn]] inline void enterPoseStudio()
{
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

// Single tap (< 1 s) returns true on release. Hold (>= 1 s) enters Pose Studio immediately.
inline bool pollBootButton()
{
  const bool pressed = digitalRead(BOOT_PIN) == LOW;
  const uint32_t now = millis();

  if (pressed)
  {
    if (!btnDown)
    {
      btnDown = true;
      btnDownMs = now;
    }
    else if (now - btnDownMs >= 1000)
    {
      enterPoseStudio();
    }
    return false;
  }

  if (btnDown)
  {
    const uint32_t held = now - btnDownMs;
    btnDown = false;
    return held >= 35 && held < 1000;
  }
  return false;
}

inline void waitMs(uint32_t ms)
{
  const uint32_t start = millis();
  while (millis() - start < ms)
  {
    if (pollBootButton())
      switchRequested = true;
    if (btnDown)
      digitalWrite(LED_PIN, HIGH);
    delay(5);
  }
}

inline void setAngle(uint8_t ch, float deg)
{
  const float offset = ZERO_OFFSETS[ch];
  const float servoAngle = constrain(deg + offset, 0.0f, 180.0f);
  currentAngle[ch] = servoAngle - offset;
  pca.writeMicroseconds(ch, 500 + 2000 * servoAngle / 180);
}

inline void setBasePosition()
{
  const uint8_t ch[8] = {LEFT_KNEE, LEFT_ANKLE, LEFT_HIP, LEFT_HIP_ROLL,
                         RIGHT_KNEE, RIGHT_ANKLE, RIGHT_HIP, RIGHT_HIP_ROLL};
  for (uint8_t c : ch)
    setAngle(c, 90);
}

inline void setPose(const Pose &p, float speedDps = 20, LedMode led = LED_OFF)
{
  const uint8_t ch[8] = {LEFT_HIP_ROLL, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE,
                         RIGHT_HIP_ROLL, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE};
  const float to[8] = {p.leftHipRoll, p.leftHip, p.leftKnee, p.leftAnkle,
                       p.rightHipRoll, p.rightHip, p.rightKnee, p.rightAnkle};
  const float maxDelta = speedDps * 0.01f; // 10 ms tick (100 Hz)
  uint32_t lastTick = millis();

  for (;;)
  {
    if (pollBootButton())
      switchRequested = true;

    if (btnDown || led == LED_SOLID)
      digitalWrite(LED_PIN, HIGH);
    else if (led == LED_BLINK)
      digitalWrite(LED_PIN, (millis() / 100) % 2 == 0 ? HIGH : LOW);
    else
      digitalWrite(LED_PIN, LOW);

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

// Standby at boot (servos off): short heartbeat blip every 1.5 s until tapped.
inline void waitInStandby()
{
  const uint32_t start = millis();
  for (;;)
  {
    if (pollBootButton())
      return;
    if (btnDown)
      digitalWrite(LED_PIN, HIGH);
    else
      digitalWrite(LED_PIN, ((millis() - start) % 1500) < 80 ? HIGH : LOW);
    delay(5);
  }
}

// 1-blink pattern for Walk, 2-blink pattern for IK Walk (exits early if tapped again).
inline void announceMode(int blinks)
{
  for (int i = 0; i < 2 && !switchRequested; i++)
  {
    for (int b = 0; b < blinks && !switchRequested; b++)
    {
      digitalWrite(LED_PIN, HIGH);
      waitMs(150);
      digitalWrite(LED_PIN, LOW);
      waitMs(150);
    }
    waitMs(550);
  }
}

inline void initHardware()
{
  pinMode(LED_PIN, OUTPUT);
  pinMode(BOOT_PIN, INPUT_PULLUP);
  digitalWrite(LED_PIN, LOW);
  Wire.begin();
  pca.begin();
}
