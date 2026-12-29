// Compile after pio run with -I.pio/build/esp32-ota for the recorded frames.
#include "../src/gait.h"
#include <cassert>
#include <cstdio>
#include <initializer_list>
#include <cmath>

static void checkRates() {
  Gait g;
  uint8_t packet[] = {0x10, 50, 0, 50};
  assert(!g.command(packet, 2, 8));
  assert(!g.command(packet, 5, 8));
  packet[0] = 0x13;
  assert(!g.command(packet, 4, 8));
  packet[0] = 0x10;
  for (int bad : {0, 19, 101, 255}) {
    packet[3] = bad;
    assert(!g.command(packet, 4, 8) && !g.busy());
  }
  assert(g.command(packet, 3, 8)); // Legacy, no speed byte.
  g.atStance(0);
  assert(g.tick(750000) == &recordings[0][0]);
  g.state = Gait::Idle;
  for (int id = 0; id < 3; ++id) {
    for (int percent = 20; percent <= 100; ++percent) {
      for (int length : {1, 25, 50, 100, 250, 500}) {
        packet[0] = 0x10 + id;
        packet[1] = length & 255;
        packet[2] = length >> 8;
        packet[3] = percent;
        assert(g.command(packet, 4, 8) && g.owner == 8);
        const uint32_t start = UINT32_MAX - 1000000;
        g.atStance(start - 750000);
        const int ticks = (length * 100 + percent - 1) / percent;
        for (int i = 0; i < ticks; ++i) {
          const uint32_t now = start + i * 20000;
          assert(!g.tick(now - 1));
          const Frame *frame = g.tick(now);
          assert(frame);
          const double position = fmin((i + 1) * percent, length * 100) / 100.0;
          const int to = int(ceil(position)) - 1;
          for (int j = 0; j < 8; ++j) {
            const int a = to ? recordings[id][to - 1].angle[j] : Gait::stance(j);
            const int b = recordings[id][to].angle[j];
            const int expected = int(floor(a + (position - to) * (b - a) + .5 + 1e-8));
            assert(frame->angle[j] == expected);
          }
        }
        assert(!g.tick(start + ticks * 20000) && g.state == Gait::Done);
      }
    }
  }
}

int main() {
  checkRates();
  Gait g;
  assert(!g.start(3, 50, 1));
  assert(!g.start(0, 0, 1));
  assert(!g.start(0, 501, 1));
  for (int id = 0; id < 3; ++id) {
    for (int length : {25, 50, 100, 250, 500}) {
      assert(g.start(id, length, 1));
      assert(g.state == Gait::Preparing && !g.tick(100));
      assert(!g.start(2, 50, 2) && g.owner == 1);
      const uint32_t start = UINT32_MAX - 30000;
      g.atStance(start - 750000);
      assert(!g.tick(start - 1));
      for (int i = 0; i < length; ++i) {
        assert(g.tick(start + i * 20000) == &recordings[id][i]);
        assert(!g.tick(start + i * 20000 + 19999));
      }
      assert(!g.tick(start + length * 20000) && g.state == Gait::Done);
    }
  }
  assert(g.start(2, 3, 1));
  g.atStance(0);
  assert(g.tick(770000) == &recordings[2][0]);
  assert(!g.tick(789999));
  assert(g.tick(990000) == &recordings[2][1]);
  assert(!g.tick(990000) && !g.tick(1009999));
  assert(g.tick(1010000) == &recordings[2][2]);
  assert(!g.tick(1030000) && g.state == Gait::Done);
  puts("All three gaits passed at 20-100% speed.");
}
