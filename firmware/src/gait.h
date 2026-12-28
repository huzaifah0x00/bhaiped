#pragma once

#include <stdint.h>

// Recorded joint targets are in hundredths of a degree, left leg first.
struct Frame { int16_t angle[8]; };
#include "recordings.inc"

class Gait {
public:
  enum State : uint8_t { Idle, Preparing, Playing, Done, Invalid = 5 };
  State state = Idle;
  uint16_t owner = 0;

  bool busy() const { return state == Preparing || state == Playing; }
  static int16_t stance(int i) {
    static const int16_t start[] = {0, -2000, 2000, 0, 0, 2000, -2000, 0};
    return start[i];
  }

  bool start(uint8_t id, uint16_t length, uint16_t handle) {
    if (busy()) return false;
    state = Invalid;
    if (id >= 3 || !length || length > 500) return false;
    frames = recordings[id];
    count = length;
    owner = handle;
    played = 0;
    state = Preparing;
    return true;
  }

  // Allow the physical servos to settle after the commanded ramp completes.
  void atStance(uint32_t now) {
    due = now + 750000;
    state = Playing;
  }

  const Frame *tick(uint32_t now) {
    if (state != Playing || int32_t(now - due) < 0) return nullptr;
    if (played == count) { state = Done; return nullptr; }
    // A delay stretches the gait. Never rush through queued poses to catch up.
    due = now + 20000;
    return &frames[played++];
  }

private:
  const Frame *frames = nullptr;
  uint16_t count = 0, played = 0;
  uint32_t due = 0;
};
