// Servo control: drives the joints from commands on the USB serial port.
// The UI is ../index.html (Chrome, Web Serial).
//
// Angles here are JOINT angles in degrees from the calibrated straight pose:
// 0 = leg straight. The servo gets 90 + joint + ZERO_OFFSETS[ch], with the
// same angle -> pulse mapping as firmware/src/main.cpp (500-2500 us over
// 0-180 deg). Moves are rate-limited to the set speed. Nothing moves at boot:
// a channel outputs no PWM until it is given an angle.
//
// Protocol, 115200 baud, one command per line:
//   J <ch> <deg>   move joint to angle (switches the channel on)
//   O <ch>         switch one channel off (no pulses, servo goes limp)
//   O              switch all channels off
//   V <deg/s>      speed limit for moves
//   ?              report state
// Reply to "?":    T <target0..15>;<on0..15>;<offset0..15>

#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

// Zero offsets, re-tuned 2026-12-01 with the joint-control UI for the
// ankle-roll build (channels 3 and 11 are ankle ROLL, there is no ankle pitch).
// Each is the 2026-11-29 offset + the joint angle the page showed with the leg
// straight. firmware/src/main.cpp has the same set.
const float ZERO_OFFSETS[16] = {
    +9.0,       // 0  LEFT_HIP_ROLL     (+19.0 - 10.0)
    +71.5,      // 1  LEFT_HIP          (+1.5 + 70.0)
    -16.0,      // 2  LEFT_KNEE         (-16.0 + 0.0)
    -20.5,      // 3  LEFT_ANKLE_ROLL   (-11.0 - 9.5)
    0, 0, 0, 0, // 4-7 unused
    +12.0,      // 8  RIGHT_HIP_ROLL    (-23.0 + 35.0)
    -13.0,      // 9  RIGHT_HIP         (+27.0 - 40.0)
    +15.0,      // 10 RIGHT_KNEE        (+34.5 - 19.5)
    -22.5,      // 11 RIGHT_ANKLE_ROLL  (+27.5 - 50.0)
};

const uint8_t LED_PIN = 2;
const uint8_t NUM_CH = 16;
const uint32_t TICK_MS = 20; // one servo frame at 50 Hz

Adafruit_PWMServoDriver pca(0x40);

float target[NUM_CH];  // commanded joint angle
float current[NUM_CH]; // joint angle being output now, ramps toward target
bool enabled[NUM_CH];
float speedDps = 60;

// Joint range that keeps the servo within 0-180 deg.
float jointMin(uint8_t ch) { return -90 - ZERO_OFFSETS[ch]; }
float jointMax(uint8_t ch) { return 90 - ZERO_OFFSETS[ch]; }

void output(uint8_t ch)
{
  float servo = constrain(90 + current[ch] + ZERO_OFFSETS[ch], 0.0f, 180.0f);
  pca.writeMicroseconds(ch, 500 + 2000 * servo / 180);
}

void moveTo(uint8_t ch, float deg)
{
  target[ch] = constrain(deg, jointMin(ch), jointMax(ch));
  if (!enabled[ch])
  {
    // The servo was limp, so its real position is unknown: go straight there.
    enabled[ch] = true;
    current[ch] = target[ch];
    output(ch);
  }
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

void printList(const float *v)
{
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      Serial.print(',');
    Serial.print(v[ch], 1);
  }
}

void printState()
{
  Serial.print("T ");
  printList(target);
  Serial.print(';');
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      Serial.print(',');
    Serial.print(enabled[ch] ? 1 : 0);
  }
  Serial.print(';');
  printList(ZERO_OFFSETS);
  Serial.println();
}

void handleLine(const char *line)
{
  int ch;
  float v;
  if (sscanf(line, "J %d %f", &ch, &v) == 2)
  {
    if (ch >= 0 && ch < NUM_CH)
      moveTo(ch, v);
  }
  else if (sscanf(line, "V %f", &v) == 1)
  {
    speedDps = constrain(v, 1.0f, 1000.0f);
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

// Step every moving joint toward its target, at most speedDps.
void tick()
{
  float step = speedDps * TICK_MS / 1000.0f;
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (!enabled[ch] || current[ch] == target[ch])
      continue;
    float diff = target[ch] - current[ch];
    current[ch] = (fabsf(diff) <= step) ? target[ch] : current[ch] + (diff > 0 ? step : -step);
    output(ch);
  }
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
    release(ch);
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

  static uint32_t lastTick = 0;
  if (millis() - lastTick >= TICK_MS)
  {
    lastTick = millis();
    tick();
  }
}
