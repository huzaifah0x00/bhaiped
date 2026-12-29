#pragma once

#include <Adafruit_PWMServoDriver.h>

// Logical joints: left 0..3, right 8..11. Each board uses pins 0..3.
class ServoDriver
{
  Adafruit_PWMServoDriver left{0x40};
  Adafruit_PWMServoDriver right{0x41};

  static bool isRight(uint8_t ch) { return ch >= 8 && ch <= 11; }
  static uint8_t pin(uint8_t ch) { return isRight(ch) ? ch - 8 : ch; }
  Adafruit_PWMServoDriver &board(uint8_t ch) { return isRight(ch) ? right : left; }

public:
  void begin()
  {
    Adafruit_PWMServoDriver *drivers[] = {&left, &right};
    for (auto *driver : drivers)
    {
      driver->begin();
      driver->setOscillatorFrequency(27000000);
      driver->setPWMFreq(100);
      for (uint8_t ch = 0; ch < 16; ch++)
        driver->setPWM(ch, 0, 4096);
    }
  }

  void writeMicroseconds(uint8_t ch, uint16_t us)
  {
    board(ch).writeMicroseconds(pin(ch), us);
  }
  void setPWM(uint8_t ch, uint16_t on, uint16_t off)
  {
    board(ch).setPWM(pin(ch), on, off);
  }
  uint16_t getPWM(uint8_t ch, bool off = false)
  {
    return board(ch).getPWM(pin(ch), off);
  }
};
