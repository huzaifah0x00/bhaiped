// Servo tuner: drives the servos from commands on the USB serial port, for
// finding the ZERO_OFFSETS of the main firmware. The UI is ../index.html
// (Chrome, Web Serial).
//
// Same hardware setup and angle -> pulse mapping as firmware/src/main.cpp
// (PCA9685 at 0x40, SDA 21, SCL 22, 500-2500 us over 0-180 deg), with no
// offsets applied. Nothing moves at boot: a channel outputs no PWM until it
// is given an angle.
//
// Protocol, 115200 baud, one command per line:
//   S <ch> <deg>   set channel to angle (switches it on)
//   O <ch>         switch one channel off (no pulses, servo goes limp)
//   O              switch all channels off
//   ?              report state
// Reply to "?":    T <deg0>,...,<deg15>;<on0>,...,<on15>

#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

const uint8_t LED_PIN = 2;
const uint8_t NUM_CH = 16;

Adafruit_PWMServoDriver pca(0x40);

float angle[NUM_CH];
bool enabled[NUM_CH];

void writeAngle(uint8_t ch, float deg)
{
  deg = constrain(deg, 0.0f, 180.0f);
  angle[ch] = deg;
  enabled[ch] = true;
  pca.writeMicroseconds(ch, 500 + 2000 * deg / 180);
}

void release(uint8_t ch)
{
  enabled[ch] = false;
  pca.setPWM(ch, 0, 4096); // full off
}

void updateLed()
{
  bool any = false;
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
    any |= enabled[ch];
  digitalWrite(LED_PIN, any);
}

void printState()
{
  Serial.print("T ");
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      Serial.print(',');
    Serial.print(angle[ch], 1);
  }
  Serial.print(';');
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      Serial.print(',');
    Serial.print(enabled[ch] ? 1 : 0);
  }
  Serial.println();
}

void handleLine(const char *line)
{
  int ch;
  float deg;
  if (sscanf(line, "S %d %f", &ch, &deg) == 2)
  {
    if (ch >= 0 && ch < NUM_CH)
      writeAngle(ch, deg);
  }
  else if (sscanf(line, "O %d", &ch) == 1)
  {
    if (ch >= 0 && ch < NUM_CH)
      release(ch);
  }
  else if (line[0] == 'O')
  {
    for (uint8_t c = 0; c < NUM_CH; c++)
      release(c);
  }
  else if (line[0] == '?')
  {
    printState();
  }
  updateLed();
}

void setup()
{
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);

  Wire.begin();
  pca.begin();
  pca.setOscillatorFrequency(27000000);
  pca.setPWMFreq(50);
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    angle[ch] = 90;
    release(ch);
  }
}

void loop()
{
  static char buf[32];
  static uint8_t len = 0;
  while (Serial.available())
  {
    char c = Serial.read();
    if (c == '\n' || c == '\r')
    {
      buf[len] = 0;
      if (len)
        handleLine(buf);
      len = 0;
    }
    else if (len < sizeof(buf) - 1)
    {
      buf[len++] = c;
    }
  }
}
