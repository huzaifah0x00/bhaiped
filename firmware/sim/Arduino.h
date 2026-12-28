// Host-side stand-in for the Arduino core, Wire and the PCA9685 driver.
// Servo commands are printed as "S <servo name> <joint degrees>" for view.py (calibration offsets removed).
#pragma once
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <poll.h>
#include <thread>

using std::max;
using std::min;
#define constrain(x, lo, hi) ((x) < (lo) ? (lo) : ((x) > (hi) ? (hi) : (x)))
#define PI 3.14159265358979f
#define RAD_TO_DEG (180.0f / PI)
#define DEG_TO_RAD (PI / 180.0f)
#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT 0

inline const auto simStart = std::chrono::steady_clock::now();
inline unsigned long micros()
{
  return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - simStart).count();
}
inline unsigned long millis() { return micros() / 1000; }
// Stop once the viewer on the other end of the stdout pipe has gone. Idle firmware prints nothing, so it would
// never get SIGPIPE and run.sh would hang after the viewer closes.
inline void simExitIfViewerGone()
{
  pollfd out{1, 0, 0};
  if (poll(&out, 1, 0) > 0 && (out.revents & (POLLERR | POLLHUP)))
    std::exit(0);
}
inline void delayMicroseconds(unsigned long us)
{
  simExitIfViewerGone();
  std::this_thread::sleep_for(std::chrono::microseconds(us));
}
inline void delay(unsigned long ms) { delayMicroseconds(ms * 1000); }
inline void pinMode(int, int) {}
inline void digitalWrite(int, int) {}
inline long map(long x, long a, long b, long c, long d) { return (x - a) * (d - c) / (b - a) + c; }

struct SimSerial
{
  void begin(long) {}
  int available() { return 0; }
  int read() { return -1; }
  template <class T> void print(T v) { std::cout << v << std::flush; }
  void print(double v, int digits) { std::printf("%.*f", digits, v), std::fflush(stdout); }
  template <class T> void println(T v) { std::cout << v << std::endl; }
  void println() { std::cout << std::endl; }
  template <class... A> void printf(const char *f, A... a) { std::printf(f, a...), std::fflush(stdout); }
};
inline SimSerial Serial;

struct SimWire
{
  void begin(int = 0, int = 0) {}
};
inline SimWire Wire;

// Channel names for the printout. Keep in sync with the constants in main.cpp.
inline const char *const SERVO_NAMES[16] = {
    "LEFT_HIP_ROLL", "LEFT_HIP", "LEFT_KNEE", "LEFT_ANKLE", "CH4", "CH5", "CH6", "CH7",
    "RIGHT_HIP_ROLL", "RIGHT_HIP", "RIGHT_KNEE", "RIGHT_ANKLE", "CH12", "CH13", "CH14", "CH15"};

// The firmware's per-servo calibration (main.cpp). It corrects how each horn sits on its shaft, so the
// joint's true angle is the servo angle minus this offset. Declared here so the sim can undo it.
extern const float ZERO_OFFSETS[16];

struct Adafruit_PWMServoDriver
{
  uint16_t offCount[16]; // the chip's OFF count per channel; bit 12 = fully off (no pulses), its state after reset
  uint8_t address;
  Adafruit_PWMServoDriver(uint8_t addr = 0x40) : address(addr) { std::fill(offCount, offCount + 16, 4096); }
  void begin() {}
  void setOscillatorFrequency(uint32_t) {}
  void setPWMFreq(float) {}
  void writeMicroseconds(uint8_t ch, float us)
  {
    offCount[ch & 15] = uint16_t(us * 4096 / 20000); // assumes 50 Hz
    uint8_t logical = address == 0x41 && ch < 4 ? ch + 8 : ch & 15;
    std::printf("S %s %.1f\n", SERVO_NAMES[logical], (us - 500) * 180 / 2000 - ZERO_OFFSETS[logical]);
    std::fflush(stdout);
  }
  void setPWM(uint8_t ch, uint16_t on, uint16_t off)
  {
    if (off & 0x1000)
      offCount[ch & 15] = 4096; // fully off: the servo goes limp. Nothing is printed, the viewers keep its last angle.
    else
      writeMicroseconds(ch, (off - on) * 20000.0f / 4096); // assumes 50 Hz
  }
  uint16_t getPWM(uint8_t ch, bool off = false) { return off ? offCount[ch & 15] : 0; }
};
