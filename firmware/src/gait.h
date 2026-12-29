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

  // Protocol 2 sends three bytes. Protocol 3 optionally adds a speed percentage.
  bool command(const uint8_t *data, unsigned size, uint16_t handle) {
    if ((size != 3 && size != 4) || data[0] < 0x10 || data[0] > 0x12) return false;
    return start(data[0] - 0x10, data[1] | (data[2] << 8), handle, size == 4 ? data[3] : 100);
  }

  bool start(uint8_t id, uint16_t length, uint16_t handle, uint8_t percent = 100) {
    if (busy()) return false;
    state = Invalid;
    if (id >= 3 || !length || length > 500 || percent < 20 || percent > 100) return false;
    frames = recordings[id];
    end = length * 100;
    rate = percent;
    owner = handle;
    phase = 0;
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
    if (phase == end) { state = Done; return nullptr; }
    // A delay stretches the gait. Never rush through queued poses to catch up.
    due = now + 20000;
    // Each 20 ms output tick advances 20..100 hundredths of a recorded frame.
    phase = phase + rate < end ? phase + rate : end;
    const unsigned index = phase / 100;
    const int fraction = phase % 100;
    if (!fraction) return &frames[index - 1];
    for (int j = 0; j < 8; ++j) {
      const int from = index ? frames[index - 1].angle[j] : stance(j);
      const int delta = (frames[index].angle[j] - from) * fraction;
      // Match Math.round, including negative half-centidegrees.
      interpolated.angle[j] = from + (delta + (delta < 0 ? -49 : 50)) / 100;
    }
    return &interpolated;
  }

private:
  const Frame *frames = nullptr;
  Frame interpolated{};
  uint16_t end = 0, phase = 0;
  uint8_t rate = 100;
  uint32_t due = 0;
};
