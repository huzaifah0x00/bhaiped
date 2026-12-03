#include "servo_control.h"

#include <Arduino.h>

#ifdef ARDUINO_ARCH_ESP32
#include <ArduinoOTA.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_system.h>
#endif

namespace
{
const uint8_t LED_PIN = 2;
const uint8_t NUM_CH = 16;
const uint32_t TICK_MS = 20; // one servo frame at 50 Hz

Adafruit_PWMServoDriver *pca;
const float *zero; // zero offsets

float target[NUM_CH];  // commanded joint angle
float current[NUM_CH]; // joint angle being output now, ramps toward target
bool enabled[NUM_CH];
float speedDps = 60;

#ifdef ARDUINO_ARCH_ESP32
const char OTA_SSID[] = "biped-ota";
String otaPassword;

void startOta()
{
  Preferences prefs;
  if (!prefs.begin("biped-ota") || !WiFi.mode(WIFI_AP))
    return;

  String password = prefs.getString("password", "");
  if (password.isEmpty())
  {
    char generated[25];
    snprintf(generated, sizeof(generated), "%08lx%08lx%08lx", (unsigned long)esp_random(),
             (unsigned long)esp_random(), (unsigned long)esp_random());
    if (prefs.putString("password", generated) != sizeof(generated) - 1)
      return;
    password = generated;
  }

  if (WiFi.softAP(OTA_SSID, password.c_str()))
  {
    otaPassword = password;
    ArduinoOTA.setMdnsEnabled(false);
    ArduinoOTA.begin();
  }
}
#endif

// Joint range that keeps the servo within 0-180 deg.
float jointMin(uint8_t ch) { return -90 - zero[ch]; }
float jointMax(uint8_t ch) { return 90 - zero[ch]; }

void output(uint8_t ch)
{
  float servo = constrain(90 + current[ch] + zero[ch], 0.0f, 180.0f);
  pca->writeMicroseconds(ch, 500 + 2000 * servo / 180);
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
  pca->setPWM(ch, 0, 4096); // full off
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
  printList(zero);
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
#ifdef ARDUINO_ARCH_ESP32
  else if (line[0] == 'W' && line[1] == '\0')
  {
    if (otaPassword.isEmpty())
      Serial.println("OTA hotspot unavailable");
    else
      Serial.printf("Wi-Fi %s %s\n", OTA_SSID, otaPassword.c_str());
  }
#endif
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
} // namespace

void servoControl(Adafruit_PWMServoDriver &driver, const float zeroOffsets[16], const float servoAngle[16])
{
  pca = &driver;
  zero = zeroOffsets;
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);

  // Take the servos over as they are, without moving anything.
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    // On = the chip is sending pulses on this channel. Bit 12 of its OFF count means "fully off".
    enabled[ch] = !(pca->getPWM(ch, true) & 0x1000);
    // A channel that is off starts at straight, as in the stand-alone firmware: that is where the page's ON sends it.
    float joint = enabled[ch] ? servoAngle[ch] - 90 : 0;
    target[ch] = current[ch] = constrain(joint, jointMin(ch), jointMax(ch));
  }
  updateLed();

#ifdef ARDUINO_ARCH_ESP32
  startOta();
#endif
  char buf[32];
  uint8_t len = 0;
  uint32_t lastTick = millis();
  for (;;)
  {
#ifdef ARDUINO_ARCH_ESP32
    ArduinoOTA.handle();
#endif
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

    if (millis() - lastTick >= TICK_MS)
    {
      lastTick = millis();
      tick();
    }
    delay(1); // let the idle task run
  }
}
