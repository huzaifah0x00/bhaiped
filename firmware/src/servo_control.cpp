#include "servo_control.h"

#include <Arduino.h>

#ifdef ARDUINO_ARCH_ESP32
#include <NimBLEDevice.h>
#include "gait.h"
#include <mutex>
#ifdef BIPED_OTA
#include <ArduinoOTA.h>
#include <WiFi.h>
#endif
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
float speedDps = 10;

#ifdef ARDUINO_ARCH_ESP32
const char BLE_NAME[] = "Bhai-ped";
const uint32_t BLE_PAIRING_PIN = 638204;
const char SERVICE_UUID[] = "4f994a00-0900-4e16-91e2-1dd106e5f87d";
const char COMMAND_UUID[] = "4f994a01-0900-4e16-91e2-1dd106e5f87d";
const char STATE_UUID[] = "4f994a02-0900-4e16-91e2-1dd106e5f87d";
std::mutex servoMutex;
const char GAIT_UUID[] = "4f994a03-0900-4e16-91e2-1dd106e5f87d";
const uint8_t joints[] = {0, 1, 2, 3, 8, 9, 10, 11};
Gait gait;

#ifdef BIPED_OTA
void startOta()
{
  if (!WiFi.mode(WIFI_AP))
    return;

  const char ssid[] = "biped-ota";
  const char password[] = "bhaiped-ota";
  if (WiFi.softAP(ssid, password))
  {
    Serial.printf("Wi-Fi %s\n", ssid);
    ArduinoOTA.setMdnsEnabled(false);
    ArduinoOTA.onEnd([] {
      // Keep the hotspot up while TCP finishes delivering the final OTA reply.
      delay(2000);
    });
    ArduinoOTA.begin();
  }
}
#endif
#endif

float clampToServoRange(uint8_t ch, float deg)
{
  return constrain(deg, -90 - zero[ch], 90 - zero[ch]);
}

void output(uint8_t ch)
{
  float servo = constrain(90 + current[ch] + zero[ch], 0.0f, 180.0f);
  pca->writeMicroseconds(ch, 500 + 2000 * servo / 180);
}

void moveTo(uint8_t ch, float deg)
{
  target[ch] = clampToServoRange(ch, deg);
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

#ifdef ARDUINO_ARCH_ESP32
void appendList(String &state, const float *values)
{
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      state += ',';
    state += String(values[ch], 1);
  }
}

String readState()
{
  String state = "T ";
  state.reserve(256);
  appendList(state, target);
  state += ';';
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (ch)
      state += ',';
    state += enabled[ch] ? '1' : '0';
  }
  state += ';';
  appendList(state, zero);
  return state;
}

void stopGait()
{
  // Also freeze an in-progress ramp to the start pose.
  if (gait.busy())
    for (auto ch : joints) target[ch] = current[ch];
  gait.state = Gait::Idle;
}

void handleLine(const char *line)
{
  // A release always wins, including while a gait is queued.
  if (gait.busy() && line[0] != 'O') return;
  if (line[0] == 'O') stopGait();
  int ch;
  float v;
  char extra;
  if (sscanf(line, "J %d %f %c", &ch, &v, &extra) == 2)
  {
    if (ch >= 0 && ch < NUM_CH && isfinite(v))
      moveTo(ch, v);
  }
  else if (sscanf(line, "V %f %c", &v, &extra) == 1 && isfinite(v))
  {
    speedDps = constrain(v, 1.0f, 1000.0f);
  }
  else if (sscanf(line, "O %d %c", &ch, &extra) == 1)
  {
    if (ch >= 0 && ch < NUM_CH)
      release(ch);
  }
  else if (strcmp(line, "O") == 0)
  {
    for (uint8_t c = 0; c < NUM_CH; c++)
      release(c);
  }
  updateLed();
}

class ServoCallbacks : public NimBLECharacteristicCallbacks
{
  void onRead(NimBLECharacteristic *characteristic, NimBLEConnInfo &) override
  {
    const std::lock_guard<std::mutex> lock(servoMutex);
    const String state = readState();
    characteristic->setValue(state.c_str());
  }

  void onWrite(NimBLECharacteristic *characteristic, NimBLEConnInfo &) override
  {
    const auto value = characteristic->getValue();
    const std::lock_guard<std::mutex> lock(servoMutex);
    if (strlen(value.c_str()) == value.size())
      handleLine(value.c_str());
  }
};

bool inStartPose()
{
  for (int i = 0; i < 8; ++i)
  {
    const int ch = joints[i];
    const float angle = Gait::stance(i) / 100.f;
    if (!enabled[ch] || target[ch] != angle || current[ch] != angle) return false;
  }
  return true;
}

class GaitCallbacks : public NimBLECharacteristicCallbacks
{
  void onWrite(NimBLECharacteristic *characteristic, NimBLEConnInfo &info) override
  {
    const auto data = characteristic->getValue();
    const std::lock_guard<std::mutex> lock(servoMutex);
    if (data.size() == 1 && data[0] == 0) { stopGait(); return; }
    // Distinct opcodes keep old upload packets from starting a gait.
    if (data.size() != 3 || data[0] < 0x10 || data[0] > 0x12) return;
    if (!gait.start(data[0] - 0x10, data[1] | (uint16_t(data[2]) << 8), info.getConnHandle())) return;
    for (int i = 0; i < 8; ++i) moveTo(joints[i], Gait::stance(i) / 100.f);
    updateLed();
  }
  void onRead(NimBLECharacteristic *characteristic, NimBLEConnInfo &) override
  {
    const std::lock_guard<std::mutex> lock(servoMutex);
    uint8_t status[] = {2, gait.state};
    characteristic->setValue(status, sizeof(status));
  }
};

class ConnectionCallbacks : public NimBLEServerCallbacks
{
  void onDisconnect(NimBLEServer *, NimBLEConnInfo &info, int) override
  {
    const std::lock_guard<std::mutex> lock(servoMutex);
    if (gait.owner == info.getConnHandle()) stopGait();
  }
};

void startBle()
{
  NimBLEDevice::setSecurityAuth(true, true, true);
  NimBLEDevice::setSecurityIOCap(BLE_HS_IO_DISPLAY_ONLY);
  NimBLEDevice::setSecurityPasskey(BLE_PAIRING_PIN);

  static ServoCallbacks callbacks;
  auto *server = NimBLEDevice::createServer();
  static ConnectionCallbacks connections;
  static GaitCallbacks gaitCallbacks;
  server->setCallbacks(&connections, false);
  server->advertiseOnDisconnect(true);
  auto *service = server->createService(SERVICE_UUID);
  service->createCharacteristic(GAIT_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::READ_AUTHEN |
                               NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_AUTHEN, 19)->setCallbacks(&gaitCallbacks);
  service->createCharacteristic(COMMAND_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_AUTHEN, 31)->setCallbacks(&callbacks);
  service->createCharacteristic(STATE_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::READ_AUTHEN, 256)->setCallbacks(&callbacks);
  auto *advertising = NimBLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setName(BLE_NAME);
  advertising->start();
}

void startWireless()
{
  const bool bleReady = NimBLEDevice::init(BLE_NAME);
#ifdef BIPED_OTA
  Serial.begin(115200);
  startOta();
#endif
  if (bleReady)
    startBle();
}
#endif

void tick(uint32_t &lastTick)
{
#ifdef ARDUINO_ARCH_ESP32
  const std::lock_guard<std::mutex> lock(servoMutex);
  if (gait.state == Gait::Preparing && inStartPose()) gait.atStance(micros());
  if (gait.state == Gait::Playing)
  {
    const auto *frame = gait.tick(micros());
    if (frame)
      for (int i = 0; i < 8; ++i)
      {
        const int ch = joints[i];
        current[ch] = target[ch] = frame->angle[i] / 100.f;
        output(ch);
      }
    lastTick = millis();
    return;
  }
#endif
  if (millis() - lastTick < TICK_MS) return;
  lastTick = millis();
  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    if (!enabled[ch] || current[ch] == target[ch])
      continue;
    float step = speedDps * TICK_MS / 1000.0f;
    float diff = target[ch] - current[ch];
#ifdef ARDUINO_ARCH_ESP32
    if (gait.state == Gait::Preparing && (ch < 4 || (ch >= 8 && ch < 12)))
      step = 30.f * TICK_MS / 1000.0f;
#endif
    current[ch] = (fabsf(diff) <= step) ? target[ch] : current[ch] + (diff > 0 ? step : -step);
    output(ch);
  }
}
} // namespace

void servoControl(Adafruit_PWMServoDriver &driver, const float zeroOffsets[16],
                  const float servoAngle[16])
{
  pca = &driver;
  zero = zeroOffsets;
  pinMode(LED_PIN, OUTPUT);

  for (uint8_t ch = 0; ch < NUM_CH; ch++)
  {
    // On = the chip is sending pulses on this channel. Bit 12 of its OFF count means "fully off".
    enabled[ch] = !(pca->getPWM(ch, true) & 0x1000);
    float joint = enabled[ch] ? servoAngle[ch] - 90 : 0;
    target[ch] = current[ch] = clampToServoRange(ch, joint);
  }
  updateLed();

#ifdef ARDUINO_ARCH_ESP32
  startWireless();
#endif
  uint32_t lastTick = millis();
  for (;;)
  {
#if defined(ARDUINO_ARCH_ESP32) && defined(BIPED_OTA)
    ArduinoOTA.handle();
#endif
    tick(lastTick);
    delay(1); // let the idle task run
  }
}
