// Compile after pio run with -I.pio/build/esp32-ota for the recorded frames.
#include "../src/gait.h"
#include <cassert>
#include <cstdio>
#include <initializer_list>

int main() {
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
  puts("All three gaits passed at all five durations.");
}
