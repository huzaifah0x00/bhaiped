#include "utils.h"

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

int currentAnim = 0;

void walk()
{
  // Right step
  setPose({15, 0, 0, -15, 19, -20, 20, -19}, 10, LED_OFF);   // Shift onto left
  waitMs(100);
  if (switchRequested) return;
  setPose({0, 0, 0, -15, 4, -20, 20, -12}, 20, LED_SOLID);   // Lift right
  setPose({0, 0, 0, -15, 4, 35, -35, -12}, 48, LED_SOLID);   // Step right forward
  setPose({15, 0, 0, -15, 19, 35, -35, -19}, 20, LED_SOLID); // Lower right
  waitMs(100);
  if (switchRequested) return;

  // Left step
  setPose({-24, 20, -20, 24, -20, 0, 0, 20}, 10, LED_OFF);   // Shift onto right
  waitMs(100);
  if (switchRequested) return;
  setPose({-9, 20, -20, 19, -5, 0, 0, 20}, 20, LED_SOLID);   // Lift left
  setPose({-9, -35, 35, 19, -5, 0, 0, 20}, 48, LED_SOLID);   // Step left forward
  setPose({-24, -35, 35, 24, -20, 0, 0, 20}, 20, LED_SOLID); // Lower left
  waitMs(100);
}

// Precomputed via Craig v7 IK (Option B · 30 mm stride)
void ikWalk()
{
  // Right step
  setPose({14.7f, -11, 11, -14.7f, 14.6f, -11, 11, -14.6f}, 10, LED_OFF);   // Shift onto left
  waitMs(100);
  if (switchRequested) return;
  setPose({3.4f, -11, 11, -14.4f, 2.6f, -11, 11, -13.6f}, 16, LED_BLINK);   // Lift right
  setPose({3.4f, 11, -11, -14.4f, 2.6f, 11, -11, -13.6f}, 24, LED_BLINK);   // Step right forward
  setPose({14.7f, 11, -11, -14.7f, 14.6f, 11, -11, -14.6f}, 16, LED_BLINK); // Lower right
  waitMs(100);
  if (switchRequested) return;

  // Left step
  setPose({-14.6f, 11, -11, 14.6f, -14.7f, 11, -11, 14.7f}, 10, LED_OFF);   // Shift onto right
  waitMs(100);
  if (switchRequested) return;
  setPose({-2.6f, 11, -11, 13.6f, -3.4f, 11, -11, 14.4f}, 16, LED_BLINK);   // Lift left
  setPose({-2.6f, -11, 11, 13.6f, -3.4f, -11, 11, 14.4f}, 24, LED_BLINK);   // Step left forward
  setPose({-14.6f, -11, 11, 14.6f, -14.7f, -11, 11, 14.7f}, 16, LED_BLINK); // Lower left
  waitMs(100);
}

using AnimFn = void (*)();
const AnimFn animations[] = {walk, ikWalk};
constexpr int NUM_ANIMATIONS = sizeof(animations) / sizeof(animations[0]);

void setup()
{
  initHardware();

  // Wait with servos off until tapped (hold >= 1 s for Pose Studio / OTA)
  waitInStandby();
  setBasePosition();
  announceMode(currentAnim + 1);
}

void loop()
{
  if (switchRequested)
  {
    switchRequested = false;
    currentAnim = (currentAnim + 1) % NUM_ANIMATIONS;
    setPose(BASE_POSE, 15, LED_OFF);
    announceMode(currentAnim + 1);
    return;
  }

  animations[currentAnim]();
}
