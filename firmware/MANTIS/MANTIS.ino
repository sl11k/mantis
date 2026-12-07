// ============================================================================
//  MANTIS - Multimodal Autonomous Non-Invasive Technical Inspection System
//  Firmware for Arduino Nano 33 BLE Sense Rev1 (nRF52840)            v1.3.0
// ----------------------------------------------------------------------------
//  Thermal telemetry is published every 100 ms (best effort). Vibration and
//  other sensors update per analysis window (1024 samples, ~1.1 s):
//    vibration  LSM9DS1 accelerometer @ 952 Hz, 1024-point FFT per axis:
//               velocity RMS 10-475 Hz (mm/s) + ISO 10816 zone, acceleration
//               RMS / peak, dominant frequency, 64-band velocity spectrum
//    acoustic   MP34DT05 PDM microphone, A-weighted sound level dB(A) (approx.)
//    internal   HTS221 temperature / humidity, LPS22HB pressure
//    surface    MLX90614 IR thermometer on A4/A5 (optional, hot-plug)
//    contact    piezo disc on an analog pin (optional, see PIEZO_ENABLED)
//
//  Outputs
//    BLE  service 4d414e54-4953-4e53-5045-435400000000 (see BLE PROTOCOL)
//    USB  one JSON line per thermal update @ 115200 baud; lines starting with '#'
//         are human-readable. Commands: "C1".."C4" (ISO class), "I" (identify),
//         "M" (dump 4096 raw microphone samples as "#R" lines, for diagnostics)
//  Libraries: ArduinoBLE (Library Manager); PDM and Wire come with the core.
//
//  BLE PROTOCOL (all little-endian; 0x7FFF / 0xFFFF = not available)
//   ...0001 vibration    read/notify 20 B
//      u16 seq | u16 vel_rms 0.01 mm/s | u16 acc_rms mg | u16 acc_peak mg |
//      u16 dom_freq 0.1 Hz | u16 dom_vel 0.01 mm/s | u16 piezo_peak mV |
//      u16 piezo_rms mV | u16 piezo_impacts | u8 zone 1-4 = A-D (0 = none/heavy mode) |
//      u8 flags: bit0 FIFO overrun, bits1-2 axis, bit3 fresh analysis,
//      bit4 accelerometer clipping, bit5 quality flags supported;
//      bit7 indicates fresh-analysis flag support (older firmware omits it)
//   ...0002 environment  read/notify 20 B
//      u16 seq | i16 temp 0.01 C | u16 humidity 0.01 % | u16 pressure 0.1 hPa |
//      i16 ir_object 0.01 C | i16 ir_ambient 0.01 C | i16 sound 0.1 dB(A) |
//      u32 uptime s | u8 sensors (bit0 HTS221, 1 LPS22HB, 2 IMU, 3 MIC,
//      4 MLX90614, 5 PIEZO) | u8 iso_class 1-4
//   ...0003 spectrum     notify, 4 chunks x 20 B per window
//      u8 seq & 0xFF | u8 chunk 0-3 | u16 fs 0.1 Hz | 16 x u8 band
//      band b (0-63) = velocity RMS over FFT bins K0 + 7b .. K0 + 7b + 6,
//      encoded 40 * log10(v / 0.001 mm/s), 0 = below 1 um/s
//   ...0004 control      write: [1, class 1-4] ISO 10816 class, [2] identify, [3, 0/1] industrial/heavy mode
//   ...0005 info         read: "fw=..;board=..;n=1024;k0=11;bw=7"
// ============================================================================

#include <ArduinoBLE.h>
#include <PDM.h>
#include <Wire.h>
#include <mbed.h>
#include <atomic>
#include <nrf_gpio.h>
using namespace std::chrono_literals;

#define FW_VERSION "1.3.0"

const uint32_t TEMP_INTERVAL_MS = 100; // thermal telemetry at 10 Hz
uint32_t thermalReadMs = 0, thermalGoodMs = 0;
uint32_t analysisMs = 0, analysisSeq = 0;
uint32_t thermalGoodCount = 0, thermalBadCount = 0, thermalRecoveries = 0;
bool thermalWasInvalid = false;
const float IR_SETTLE_C_PER_S = 0.15f;     // package temperature drift limit per second
const uint32_t IR_SETTLE_HOLD_MS = 3000;   // keep withholding this long after drift stops
bool irSettling = false;                   // object reading withheld (package not uniform)
uint8_t thermalStatus = 0; // 0 absent, 1 valid, 2 I/O, 3 PEC, 4 range/error flag
uint32_t serialCommandErrors = 0, bleBusyDrops = 0;

// ---------------------------------------------------------------- settings --
// Active buzzer module: signal D4; active LOW for the installed module.
const int BUZZER_PIN = 4;
const bool BUZZER_ACTIVE_HIGH = false;
const bool BUZZER_ENABLED = false; // hold D4 HIGH: user-confirmed quiet state
const float BUZZER_HOT_C = 60.0f; // configurable surface-temperature alert, not a diagnosis
volatile bool buzzerOn = false;
// The module runs from 5 V; a standard-drive 3.3 V HIGH leaves it faintly on.
// Drive D4 with nRF52 high-drive (H0H1) and write the GPIO directly.
static uint32_t buzzerNrfPin = 0;
// Macro, not a function: Arduino inserts prototypes before the first function.
#define buzzerWrite(high) nrf_gpio_pin_write(buzzerNrfPin, (high) ? 1 : 0)
volatile bool buzzerMicWindow = false;
uint32_t buzzerQuietSince = 0;
bool buzzerDemo = false;
uint32_t buzzerDemoStarted = 0;

const bool  PIEZO_ENABLED   = false;  // set to true once the piezo disc is wired
const int   PIEZO_PIN       = A0;
const float PIEZO_IMPACT_MV = 300;    // impact = rising edge above this level
bool heavyMode = true;               // no stationary-machine verdict for vehicle engines
uint8_t isoClass = 2;                 // ISO 10816 machine class 1-4

// ISO 10816-1 zone limits A/B, B/C, C/D in mm/s RMS
const float ISO_LIMITS[4][3] = {
  {0.71f, 1.8f, 4.5f},    // I   small machines (< 15 kW)
  {1.12f, 2.8f, 7.1f},    // II  medium machines (15-75 kW)
  {1.8f,  4.5f, 11.2f},   // III large machines, rigid foundation
  {2.8f,  7.1f, 18.0f},   // IV  large machines, flexible foundation
};

// ------------------------------------------------------------- I2C devices --
const uint8_t ADDR_LPS22HB  = 0x5C;   // internal bus (Wire1)
const uint8_t ADDR_HTS221   = 0x5F;
const uint8_t ADDR_LSM9DS1  = 0x6B;
const uint8_t ADDR_LSM9DS1_M = 0x1E;   // magnetometer half of the LSM9DS1 (Wire1)
const uint8_t ADDR_APDS9960 = 0x39;   // proximity / ambient light / colour (Wire1)
const uint8_t ADDR_MLX90614 = 0x5A;   // external bus (Wire, A4/A5)

bool hasHTS = false, hasLPS = false, hasIMU = false, hasMic = false, hasMLX = false;
bool hasMag = false, hasAPDS = false;
bool bleOk = false;
TwoWire *mlxBus = &Wire;             // MLX90614 may be wired to either I2C bus
// ------------------------------------------------------- vibration analysis --
const int   FFT_N   = 1024;           // samples per window (power of 2)
const int   K0      = 11;             // first FFT bin used (~10 Hz)
const int   BANDS   = 64;
const int   BAND_W  = 7;              // FFT bins per spectrum band
const float ACC_LSB = 0.122e-3f;      // g per LSB at +/-4 g
const float G0      = 9.80665f;

float bufX[FFT_N], bufY[FFT_N], bufZ[FFT_N];
int   nSamples = 0;
uint32_t overrunCount = 0;

// The accelerometer FIFO (32 samples = 34 ms) is drained by its own thread
// into this ring (1.1 s), so BLE writes or analysis in loop() never lose data
rtos::Thread imuThread(osPriorityAboveNormal, 4096);
rtos::Mutex  wire1Lock;               // Wire1 is shared by the IMU thread and loop()
const int RING_N = 1024;
int16_t ring[RING_N][3];
std::atomic<uint32_t> ringHead{0}, ringTail{0};
std::atomic<bool> imuOverrun{false};
std::atomic<uint32_t> imuIoErrors{0}, imuLastBatchMs{0};
float fftRe[FFT_N], fftIm[FFT_N], hann[FFT_N];
float twCos[FFT_N / 2], twSin[FFT_N / 2];
float msv[FFT_N / 2], bestMsv[FFT_N / 2];  // velocity mean square per bin, (mm/s)^2

std::atomic<uint32_t> fsSamples{0};
float fs = 952.0f;                    // measured accelerometer sample rate

struct {
  float velRms = NAN, accRms = NAN, accPeak = NAN, domFreq = NAN, domVel = NAN;
  uint8_t zone = 0, axis = 0;
  bool overrun = false, clipped = false;
  uint8_t bands[BANDS] = {0};
} vib;

// ------------------------------------------------------------ environment --
struct {
  float temp = NAN, rh = NAN, hPa = NAN, irObj = NAN, irAmb = NAN, sound = NAN;
  // Extra on-board sensors (USB JSON only; BLE packet layout unchanged):
  float tilt = NAN;     // deg between the device Z axis and gravity (mount orientation)
  float magUT = NAN;    // magnetic field magnitude, uT (mount on steel / motor field)
  float lux = NAN;      // APDS9960 clear-channel light, relative counts (enclosure opened)
  int16_t prox = -1;    // APDS9960 proximity 0..255 (object/surface in front of sensor)
} env;

float htsT0, htsT1, htsH0, htsH1;
int16_t htsT0out, htsT1out, htsH0out, htsH1out;
uint8_t mlxFails = 0;
uint32_t lastMlxProbe = 0;

// ------------------------------------------------------------- microphone --
// Sound level in dB(A). The MP34DT05 output is dominated by sub-60 Hz drift,
// so it goes through an A-weighting filter (two biquads, bilinear at 16 kHz;
// the 12.2 kHz poles are above Nyquist and omitted) before the RMS.
// Calibration from datasheets: MP34DT05 -26 dBFS @ 94 dB SPL, nRF52840 PDM
// module gain +3.2 dB ("2500 RMS"), Arduino PDM default gain setting -10 dB:
// 94 dB SPL -> -32.35 dBFS, so dB SPL = dBFS + 126.35. Typical accuracy of an
// uncalibrated MEMS mic is +/-3 dB; MIC_CAL_DB trims it against a reference meter.
const float MIC_FS     = 16000.0f;
const float MIC_REF_DB = 126.35f;
const float MIC_CAL_DB = 0.0f;
short micBuf[256];
volatile float micSumSq = 0;
volatile uint32_t micCount = 0;
uint32_t micSettle = 8000;            // skip the filter start-up (0.5 s)
struct Biquad { float b0, b1, b2, a1, a2, z1, z2; };
Biquad aw[2];
float awGain = 1;

// raw capture for diagnostics (USB command "M"): 4096 samples = 256 ms
const int RAW_N = 4096;
int16_t rawMic[RAW_N];
volatile int rawFill = -1;            // -1 idle, 0..RAW_N-1 filling, RAW_N ready

// ------------------------------------------------------------------ piezo --
float pzPeak = 0, pzSumSq = 0;
uint32_t pzCount = 0, pzImpacts = 0;
bool pzArmed = true;
float pzPeakOut = NAN, pzRmsOut = NAN;
uint32_t pzImpactsOut = 0;

// -------------------------------------------------------------------- BLE --
#define MANTIS_UUID(x) "4d414e54-4953-4e53-5045-43540000" x
BLEService        mantisService(MANTIS_UUID("0000"));
BLECharacteristic vibChar (MANTIS_UUID("0001"), BLERead | BLENotify, 20, true);
BLECharacteristic envChar (MANTIS_UUID("0002"), BLERead | BLENotify, 20, true);
BLECharacteristic specChar(MANTIS_UUID("0003"), BLENotify, 20, true);
BLECharacteristic ctrlChar(MANTIS_UUID("0004"), BLEWrite | BLEWriteWithoutResponse, 4, false);
BLEStringCharacteristic infoChar(MANTIS_UUID("0005"), BLERead, 96);

// Notifications go out one per loop pass: a write can wait for a free
// controller buffer, and a burst of six would stall the accelerometer FIFO
uint8_t txVib[20], txEnv[20], txSpec[4][20];
bool txHasSpectrum = false;
int8_t  txNext = -1;                  // -1 idle, 0 vib, 1 env, 2-5 spectrum chunks

uint16_t seq = 0;
uint32_t identifyUntil = 0;
bool identifyActive = false;
uint32_t procMs = 0;

// ============================================================ I2C helpers ===
bool probe(TwoWire &bus, uint8_t addr) {
  bus.beginTransmission(addr);
  return bus.endTransmission() == 0;
}

bool writeReg(TwoWire &bus, uint8_t addr, uint8_t reg, uint8_t val) {
  bus.beginTransmission(addr);
  bus.write(reg);
  bus.write(val);
  return bus.endTransmission() == 0;
}

bool readRegs(TwoWire &bus, uint8_t addr, uint8_t reg, uint8_t *buf, uint8_t n) {
  bus.beginTransmission(addr);
  bus.write(reg);
  if (bus.endTransmission(false) != 0) return false;
  if (bus.requestFrom(addr, n) != n) {
    while (bus.available()) bus.read();
    return false;
  }
  for (uint8_t i = 0; i < n; i++) buf[i] = bus.read();
  return true;
}

bool sensorIdentity(TwoWire &bus, uint8_t addr, uint8_t expected) {
  uint8_t id = 0;
  return readRegs(bus, addr, 0x0F, &id, 1) && id == expected;
}

// ================================================================ sensors ===
bool initIMU() {
  if (!sensorIdentity(Wire1, ADDR_LSM9DS1, 0x68)) return false;
  if (!writeReg(Wire1, ADDR_LSM9DS1, 0x22, 0x05)) return false;  // CTRL_REG8: soft reset
  delay(10);
  writeReg(Wire1, ADDR_LSM9DS1, 0x22, 0x44);  // block data update + auto-increment
  writeReg(Wire1, ADDR_LSM9DS1, 0x10, 0x00);  // gyro off -> accelerometer-only FIFO
  writeReg(Wire1, ADDR_LSM9DS1, 0x20, 0xD0);  // CTRL_REG6_XL: 952 Hz, +/-4 g, BW 408 Hz
  writeReg(Wire1, ADDR_LSM9DS1, 0x23, 0x02);  // CTRL_REG9: FIFO enable
  writeReg(Wire1, ADDR_LSM9DS1, 0x2E, 0x00);  // FIFO bypass (clears it)
  return writeReg(Wire1, ADDR_LSM9DS1, 0x2E, 0xC0);  // FIFO continuous mode
}

// IMU thread: drain the FIFO every 10 ms in one burst. In FIFO mode the
// register address wraps from OUT_Z_H_XL (0x2D) back to OUT_X_L_XL (0x28),
// so n samples are read as one 6*n byte transfer.
void imuTask() {
  static uint8_t b[32 * 6];
  while (true) {
    wire1Lock.lock();
    uint8_t src = 0;
    int n = 0;
    if (readRegs(Wire1, ADDR_LSM9DS1, 0x2F, &src, 1)) {
      n = src & 0x3F;
      if (n > 32) { // malformed FIFO status must never overrun b[192]
        imuIoErrors.fetch_add(1);
        imuOverrun = true;
        n = 0;
      }
      if (n > 0 && !readRegs(Wire1, ADDR_LSM9DS1, 0x28, b, n * 6)) {
        imuIoErrors.fetch_add(1);
        n = 0;
      }
    } else {
      imuIoErrors.fetch_add(1);
    }
    wire1Lock.unlock();
    if (src & 0x40) imuOverrun = true;
    for (int i = 0; i < n; i++) {
      uint32_t next = (ringHead + 1) % RING_N;
      if (next == ringTail) {
        imuOverrun = true;
        break;
      }
      const uint8_t *s = b + i * 6;
      ring[ringHead][0] = (int16_t)(s[1] << 8 | s[0]);
      ring[ringHead][1] = (int16_t)(s[3] << 8 | s[2]);
      ring[ringHead][2] = (int16_t)(s[5] << 8 | s[4]);
      ringHead = next;
    }
    if (n > 0) {
      fsSamples.fetch_add(n);
      imuLastBatchMs = millis();
    }
    rtos::ThisThread::sleep_for(10ms);
  }
}

// loop(): move samples from the ring into the analysis window
void pollIMU() {
  while (nSamples < FFT_N && ringTail != ringHead) {
    bufX[nSamples] = ring[ringTail][0] * ACC_LSB;
    bufY[nSamples] = ring[ringTail][1] * ACC_LSB;
    bufZ[nSamples] = ring[ringTail][2] * ACC_LSB;
    nSamples++;
    ringTail = (ringTail + 1) % RING_N;
  }
}

bool initHTS221() {
  if (!sensorIdentity(Wire1, ADDR_HTS221, 0xBC)) return false;
  uint8_t c[16];
  if (!readRegs(Wire1, ADDR_HTS221, 0x30 | 0x80, c, 16)) return false;  // 0x80 = auto-increment
  htsH0 = c[0] / 2.0f;
  htsH1 = c[1] / 2.0f;
  htsT0 = (((uint16_t)(c[5] & 0x03) << 8) | c[2]) / 8.0f;
  htsT1 = (((uint16_t)(c[5] & 0x0C) << 6) | c[3]) / 8.0f;
  htsH0out = (int16_t)(c[7]  << 8 | c[6]);
  htsH1out = (int16_t)(c[11] << 8 | c[10]);
  htsT0out = (int16_t)(c[13] << 8 | c[12]);
  htsT1out = (int16_t)(c[15] << 8 | c[14]);
  if (htsH1out == htsH0out || htsT1out == htsT0out) return false;
  return writeReg(Wire1, ADDR_HTS221, 0x20, 0x85);  // power on, BDU, 1 Hz continuous
}

void readHTS221() {
  uint8_t b[4];
  if (!readRegs(Wire1, ADDR_HTS221, 0x28 | 0x80, b, 4)) {
    env.temp = env.rh = NAN;
    return;
  }
  int16_t hOut = (int16_t)(b[1] << 8 | b[0]);
  int16_t tOut = (int16_t)(b[3] << 8 | b[2]);
  env.temp = htsT0 + (tOut - htsT0out) * (htsT1 - htsT0) / (float)(htsT1out - htsT0out);
  env.rh = constrain(htsH0 + (hOut - htsH0out) * (htsH1 - htsH0) / (float)(htsH1out - htsH0out), 0.0f, 100.0f);
}

bool initLPS22HB() {
  if (!sensorIdentity(Wire1, ADDR_LPS22HB, 0xB1)) return false;
  if (!writeReg(Wire1, ADDR_LPS22HB, 0x11, 0x10)) return false;  // CTRL_REG2: auto-increment
  return writeReg(Wire1, ADDR_LPS22HB, 0x10, 0x12);              // CTRL_REG1: 1 Hz, BDU
}

void readLPS22HB() {
  uint8_t b[3];
  if (!readRegs(Wire1, ADDR_LPS22HB, 0x28, b, 3)) { env.hPa = NAN; return; }
  env.hPa = (((int32_t)b[2] << 16) | ((int32_t)b[1] << 8) | b[0]) / 4096.0f;
  if (env.hPa < 260 || env.hPa > 1260) env.hPa = NAN;
}

uint32_t mlxPecErrors = 0, mlxRangeErrors = 0, mlxIoErrors = 0;
uint8_t mlxCRC(const uint8_t *bytes, uint8_t n) {
  uint8_t crc = 0;
  for (uint8_t i = 0; i < n; i++) {
    crc ^= bytes[i];
    for (uint8_t bit = 0; bit < 8; bit++)
      crc = (crc & 0x80) ? (crc << 1) ^ 0x07 : crc << 1;
  }
  return crc;
}
bool readMLX(uint8_t reg, float &tempC) {
  uint8_t b[3];
  bool internal = mlxBus == &Wire1;
  if (internal) wire1Lock.lock();
  bool ok = readRegs(*mlxBus, ADDR_MLX90614, reg, b, 3);
  if (internal) wire1Lock.unlock();
  if (!ok) { mlxIoErrors++; thermalStatus = 2; return false; }
  const uint8_t packet[] = {uint8_t(ADDR_MLX90614 << 1), reg,
    uint8_t((ADDR_MLX90614 << 1) | 1), b[0], b[1]};
  if (mlxCRC(packet, sizeof(packet)) != b[2]) { mlxPecErrors++; thermalStatus = 3; return false; }
  uint16_t raw = b[0] | (uint16_t)b[1] << 8;
  if (raw & 0x8000) { mlxRangeErrors++; thermalStatus = 4; return false; }
  float value = raw * 0.02f - 273.15f;
  // Reject out-of-spec values, never clamp or offset corrupt measurements.
  float lo = reg == 0x06 ? -40.0f : -70.0f;
  float hi = reg == 0x06 ? 125.0f : 380.0f;
  if (!isfinite(value) || value < lo || value > hi) { mlxRangeErrors++; thermalStatus = 4; return false; }
  tempC = value;
  return true;
}

// Read-only diagnostic: EEPROM is never written. Repeat T to check stability.
void thermalDiagnostic() {
  const uint8_t regs[] = {0x06, 0x07, 0x24, 0x25, 0x2E, 0x3C, 0x3D, 0x3E, 0x3F};
  Serial.print("#T bus="); Serial.println(mlxBus == &Wire ? "Wire A4/A5" : "Wire1");
  for (uint8_t reg : regs) {
    uint8_t b[3] = {0};
    bool internal = mlxBus == &Wire1;
    if (internal) wire1Lock.lock();
    bool ok = readRegs(*mlxBus, ADDR_MLX90614, reg, b, 3);
    if (internal) wire1Lock.unlock();
    const uint8_t packet[] = {uint8_t(ADDR_MLX90614 << 1), reg,
      uint8_t((ADDR_MLX90614 << 1) | 1), b[0], b[1]};
    Serial.print("#T reg=0x"); Serial.print(reg, HEX);
    Serial.print(" ok="); Serial.print(ok);
    Serial.print(" raw=0x"); Serial.print(uint16_t(b[0] | uint16_t(b[1]) << 8), HEX);
    Serial.print(" pec_ok="); Serial.print(ok && mlxCRC(packet, sizeof(packet)) == b[2]);
    if (reg == 0x06 || reg == 0x07) {
      Serial.print(" c="); Serial.print((b[0] | uint16_t(b[1]) << 8) * 0.02f - 273.15f);
    }
    Serial.println();
  }
}

void readMLX90614() {
  if (!hasMLX) {
    env.irObj = env.irAmb = NAN;
    thermalStatus = 0;
    if (millis() - lastMlxProbe < 1000) return;
    lastMlxProbe = millis();
    // This device uses MLX90614 on A4/A5 only. Never reinterpret a floating D3
    // as a different sensor or share the 400 kHz internal IMU bus with SMBus.
    if (!probe(Wire, ADDR_MLX90614)) return;
    mlxBus = &Wire;
    hasMLX = true;
    mlxFails = 0;
  }
  float o = 0, a = 0;
  uint8_t good = 0;
  for (uint8_t i = 0; i < 3; i++) {
    float oi, ai;
    if (readMLX(0x07, oi) && readMLX(0x06, ai)) {
      o += oi;
      a += ai;
      good++;
      break; // one verified pair per 100 ms; retry only on a failed transaction
    }
    delay(2);
  }
  if (good >= 1) {
    env.irObj = o / good;
    env.irAmb = a / good;
    // Thermal-gradient guard. The MLX90614 assumes a uniform package
    // temperature; touching it or holding something hot/cold close heats or
    // cools the can unevenly and the object reading swings tens of degrees
    // (measured: finger 33 C read 51 C, ice read -62 C). Compare the package
    // (ambient) temperature with its value ~1 s ago; while it moves faster
    // than IR_SETTLE_C_PER_S, and for IR_SETTLE_HOLD_MS after, withhold the
    // object reading (null over USB/BLE) instead of reporting a false value.
    static float ambHist[10];
    static uint8_t ambIdx = 0, ambFill = 0;
    static uint32_t settleUntil = 0;
    const float ambOld = ambHist[ambIdx];
    ambHist[ambIdx] = env.irAmb;
    ambIdx = (ambIdx + 1) % 10;
    if (ambFill < 10) ambFill++;
    else if (fabsf(env.irAmb - ambOld) > IR_SETTLE_C_PER_S) settleUntil = millis() + IR_SETTLE_HOLD_MS;
    irSettling = (int32_t)(settleUntil - millis()) > 0;
    if (irSettling) env.irObj = NAN;
    if (thermalWasInvalid) thermalRecoveries++;
    thermalWasInvalid = false;
    thermalStatus = 1;
    thermalGoodMs = millis();
    thermalGoodCount++;
    mlxFails = 0;
  } else {
    thermalBadCount++;
    thermalWasInvalid = true;
    env.irObj = env.irAmb = NAN; // do not present stale data as a fresh read
    if (++mlxFails >= 3) hasMLX = false;
  }
}

// Analog high-pass section s^2 / (s^2 + a1 s + a0) -> digital biquad (bilinear)
// (computed in double once: the 20 Hz poles sit at r = 0.992, close to z = 1)
Biquad bilinearHP(double a1, double a0) {
  const double K = 2.0 * MIC_FS, d = K * K + a1 * K + a0;
  return { (float)(K * K / d), (float)(-2 * K * K / d), (float)(K * K / d),
           (float)((2 * a0 - 2 * K * K) / d), (float)((K * K - a1 * K + a0) / d), 0, 0 };
}

float biquadGainAt(const Biquad &q, float f) {
  float w = 2 * PI * f / MIC_FS, c1 = cosf(w), s1 = sinf(w), c2 = cosf(2 * w), s2 = sinf(2 * w);
  float nr = q.b0 + q.b1 * c1 + q.b2 * c2, ni = -(q.b1 * s1 + q.b2 * s2);
  float dr = 1 + q.a1 * c1 + q.a2 * c2, di = -(q.a1 * s1 + q.a2 * s2);
  return sqrtf((nr * nr + ni * ni) / (dr * dr + di * di));
}

void initAWeighting() {
  const double w1 = 2 * PI * 20.598997, w2 = 2 * PI * 107.65265, w3 = 2 * PI * 737.86223;
  aw[0] = bilinearHP(2 * w1, w1 * w1);
  aw[1] = bilinearHP(w2 + w3, w2 * w3);
  awGain = 1 / (biquadGainAt(aw[0], 1000) * biquadGainAt(aw[1], 1000));  // 0 dB at 1 kHz
}

inline float biquadRun(Biquad &q, float x) {  // transposed direct form II
  float y = q.b0 * x + q.z1;
  q.z1 = q.b1 * x - q.a1 * y + q.z2;
  q.z2 = q.b2 * x - q.a2 * y;
  return y;
}

// PDM callback (interrupt context): A-weight every sample, accumulate energy
void onPDMdata() {
  int bytes = PDM.available();
  if (bytes > (int)sizeof(micBuf)) bytes = sizeof(micBuf);
  PDM.read(micBuf, bytes);
  int n = bytes / 2;
  if (n <= 0) return;
  if (rawFill >= 0 && rawFill < RAW_N) {
    int k = min(n, RAW_N - rawFill);
    memcpy(rawMic + rawFill, micBuf, k * sizeof(int16_t));
    rawFill += k;
  }
  float s = 0;
  for (int i = 0; i < n; i++) {
    float y = biquadRun(aw[1], biquadRun(aw[0], micBuf[i])) * awGain;
    s += y * y;
  }
  // Discard the entire sound-level window if it includes our own alarm,
  // including 500 ms of acoustic/filter settling after the last pulse.
  if (buzzerOn || millis() - buzzerQuietSince < 500) buzzerMicWindow = true;
  if (micSettle > 0) {
    micSettle = micSettle > (uint32_t)n ? micSettle - n : 0;
    return;
  }
  micSumSq += s;
  micCount += n;
}

void readMic() {
  noInterrupts();
  float s = micSumSq;
  bool contaminated = buzzerMicWindow;
  buzzerMicWindow = false;
  uint32_t n = micCount;
  micSumSq = 0;
  micCount = 0;
  interrupts();
  env.sound = (!contaminated && n > 0 && s > 0) ? 10.0f * log10f(s / n / (32768.0f * 32768.0f)) + MIC_REF_DB + MIC_CAL_DB : NAN;
}

void pollPiezo() {
  if (!PIEZO_ENABLED) return;
  float mv = analogRead(PIEZO_PIN) * (3300.0f / 4095.0f);
  if (mv > pzPeak) pzPeak = mv;
  pzSumSq += mv * mv;
  pzCount++;
  if (pzArmed && mv > PIEZO_IMPACT_MV) {
    pzImpacts++;
    pzArmed = false;
  } else if (mv < PIEZO_IMPACT_MV / 2) {
    pzArmed = true;
  }
}

void takePiezo() {
  if (!PIEZO_ENABLED) return;
  pzPeakOut = pzPeak;
  pzRmsOut = pzCount ? sqrtf(pzSumSq / pzCount) : NAN;
  pzImpactsOut = pzImpacts;
  pzPeak = pzSumSq = 0;
  pzCount = pzImpacts = 0;
}

// =============================================================== analysis ===
void initTables() {
  for (int i = 0; i < FFT_N / 2; i++) {
    twCos[i] = cosf(2 * PI * i / FFT_N);
    twSin[i] = -sinf(2 * PI * i / FFT_N);
  }
  for (int i = 0; i < FFT_N; i++) hann[i] = 0.5f - 0.5f * cosf(2 * PI * i / FFT_N);  // periodic Hann
}

// In-place iterative radix-2 FFT
void fft(float *re, float *im) {
  for (int i = 1, j = 0; i < FFT_N; i++) {
    int bit = FFT_N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      float t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (int len = 2; len <= FFT_N; len <<= 1) {
    int half = len >> 1, step = FFT_N / len;
    for (int i = 0; i < FFT_N; i += len) {
      for (int k = 0; k < half; k++) {
        float wr = twCos[k * step], wi = twSin[k * step];
        int a = i + k, b = a + half;
        float tr = re[b] * wr - im[b] * wi;
        float ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// Velocity mean square per bin for one axis; returns velocity RMS in mm/s
float analyzeAxis(const float *buf, float mean, float *out) {
  for (int i = 0; i < FFT_N; i++) {
    fftRe[i] = (buf[i] - mean) * G0 * hann[i];  // m/s^2
    fftIm[i] = 0;
  }
  fft(fftRe, fftIm);
  // one-sided mean square per bin, Hann window: sum(w^2) = 3N/8
  const float norm = 2.0f / (FFT_N * (3.0f * FFT_N / 8.0f));
  const float df = fs / FFT_N;
  float sum = 0;
  for (int k = 0; k < FFT_N / 2; k++) {
    if (k < K0) {
      out[k] = 0;
      continue;
    }
    float w = 2 * PI * k * df;
    float v = (fftRe[k] * fftRe[k] + fftIm[k] * fftIm[k]) * norm / (w * w) * 1e6f;  // (mm/s)^2
    out[k] = v;
    sum += v;
  }
  return sqrtf(sum);
}

void processVibration() {
  vib.overrun = imuOverrun.exchange(false);
  if (vib.overrun) overrunCount++;

  // A rolling clock keeps sample-rate precision and survives millis rollover.
  static uint32_t previousMs = 0, previousSamples = 0;
  const uint32_t now = millis(), samples = fsSamples.load();
  if (!previousMs) { previousMs = now; previousSamples = samples; }
  if (now - previousMs >= 3000) {
    float measured = (samples - previousSamples) * 1000.0f / (now - previousMs);
    if (measured > 850 && measured < 1050) fs = measured;
    previousMs = now;
    previousSamples = samples;
  }

  float *bufs[3] = {bufX, bufY, bufZ};
  vib.clipped = false;
  for (int a = 0; a < 3; a++) for (int i = 0; i < FFT_N; i++)
    if (fabsf(bufs[a][i]) >= 3.9f) vib.clipped = true; // near +/-4g input rail, before DC removal
  float mean[3];
  for (int a = 0; a < 3; a++) {
    float s = 0;
    for (int i = 0; i < FFT_N; i++) s += bufs[a][i];
    mean[a] = s / FFT_N;
  }
  float sumSq = 0, peak2 = 0;
  for (int i = 0; i < FFT_N; i++) {
    float dx = bufX[i] - mean[0], dy = bufY[i] - mean[1], dz = bufZ[i] - mean[2];
    float d2 = dx * dx + dy * dy + dz * dz;
    sumSq += d2;
    if (d2 > peak2) peak2 = d2;
  }
  vib.accRms = sqrtf(sumSq / FFT_N);
  vib.accPeak = sqrtf(peak2);

  // ISO 10816 uses the direction with the highest reading
  float best = -1;
  for (int a = 0; a < 3; a++) {
    float v = analyzeAxis(bufs[a], mean[a], msv);
    if (v > best) {
      best = v;
      vib.axis = a;
      memcpy(bestMsv, msv, sizeof(msv));
    }
  }
  vib.velRms = best;

  // dominant frequency (parabolic interpolation on magnitude)
  int kMax = K0;
  for (int k = K0 + 1; k < FFT_N / 2; k++)
    if (bestMsv[k] > bestMsv[kMax]) kMax = k;
  float sumLobe = 0;
  for (int k = kMax - 2; k <= kMax + 2; k++)
    if (k >= K0 && k < FFT_N / 2) sumLobe += bestMsv[k];
  vib.domVel = sqrtf(sumLobe);
  float delta = 0;
  if (kMax > K0 && kMax < FFT_N / 2 - 1) {
    float m1 = sqrtf(bestMsv[kMax - 1]), m2 = sqrtf(bestMsv[kMax]), m3 = sqrtf(bestMsv[kMax + 1]);
    float den = m1 - 2 * m2 + m3;
    if (den < 0) delta = constrain(0.5f * (m1 - m3) / den, -0.5f, 0.5f);
  }
  vib.domFreq = (kMax + delta) * fs / FFT_N;

  for (int b = 0; b < BANDS; b++) {
    float s = 0;
    for (int k = K0 + b * BAND_W; k < K0 + (b + 1) * BAND_W; k++) s += bestMsv[k];
    float v = sqrtf(s);
    float code = v > 0.001f ? 40.0f * log10f(v / 0.001f) : 0;
    vib.bands[b] = (uint8_t)constrain(code + 0.5f, 0.0f, 255.0f);
  }

  const float *lim = ISO_LIMITS[isoClass - 1];
  vib.zone = vib.velRms < lim[0] ? 1 : vib.velRms < lim[1] ? 2 : vib.velRms < lim[2] ? 3 : 4;
}

// ---- LSM9DS1 magnetometer: +/-16 gauss so the enclosure's mount magnets
// do not saturate it; 0.58 mgauss/LSB = 0.058 uT/LSB.
bool initMag() {
  if (!sensorIdentity(Wire1, ADDR_LSM9DS1_M, 0x3D)) return false;
  writeReg(Wire1, ADDR_LSM9DS1_M, 0x20, 0x7C);  // CTRL_REG1_M: temp comp, XY ultra-high perf, 80 Hz
  writeReg(Wire1, ADDR_LSM9DS1_M, 0x21, 0x60);  // CTRL_REG2_M: +/-16 gauss
  writeReg(Wire1, ADDR_LSM9DS1_M, 0x23, 0x0C);  // CTRL_REG4_M: Z ultra-high perf
  writeReg(Wire1, ADDR_LSM9DS1_M, 0x24, 0x40);  // CTRL_REG5_M: block data update
  return writeReg(Wire1, ADDR_LSM9DS1_M, 0x22, 0x00);  // CTRL_REG3_M: continuous
}
void readMag() {
  uint8_t b[6];
  if (!readRegs(Wire1, ADDR_LSM9DS1_M, 0x28 | 0x80, b, 6)) { env.magUT = NAN; return; }
  const float k = 0.058f;
  const float x = (int16_t)(b[1] << 8 | b[0]) * k, y = (int16_t)(b[3] << 8 | b[2]) * k, z = (int16_t)(b[5] << 8 | b[4]) * k;
  env.magUT = sqrtf(x * x + y * y + z * z);
}

// ---- APDS9960: proximity + clear light. ~100 ms ALS integration.
bool initAPDS() {
  uint8_t id = 0;
  if (!readRegs(Wire1, ADDR_APDS9960, 0x92, &id, 1) || (id != 0xAB && id != 0x9C && id != 0xA8)) return false;
  writeReg(Wire1, ADDR_APDS9960, 0x80, 0x00);   // ENABLE off while configuring
  writeReg(Wire1, ADDR_APDS9960, 0x81, 0xDB);   // ATIME: 37 cycles (~100 ms)
  writeReg(Wire1, ADDR_APDS9960, 0x8F, 0x01);   // CONTROL: ALS gain 4x, LED 100 mA
  writeReg(Wire1, ADDR_APDS9960, 0x8E, 0x87);   // PPULSE: 8 pulses
  return writeReg(Wire1, ADDR_APDS9960, 0x80, 0x07);  // PON | AEN | PEN
}
void readAPDS() {
  uint8_t b[2], p = 0;
  env.lux = readRegs(Wire1, ADDR_APDS9960, 0x94, b, 2) ? float(b[0] | b[1] << 8) : NAN;
  env.prox = readRegs(Wire1, ADDR_APDS9960, 0x9C, &p, 1) ? p : -1;
}

// ---- Tilt from the gravity component of the latest ~64 accelerometer samples
// (read-only peek at the ring; the analysis consumer is unaffected).
void computeTilt() {
  if (!hasIMU) { env.tilt = NAN; return; }
  const uint32_t head = ringHead.load();
  double sx = 0, sy = 0, sz = 0;
  for (int i = 1; i <= 64; i++) {
    const uint32_t k = (head + RING_N - i) % RING_N;
    sx += ring[k][0]; sy += ring[k][1]; sz += ring[k][2];
  }
  const double g = sqrt(sx * sx + sy * sy + sz * sz);
  env.tilt = g > 0 ? float(acos(fabs(sz) / g) * 57.29578) : NAN;
}

void readEnvironment() {
  wire1Lock.lock();
  if (hasHTS) readHTS221();
  if (hasLPS) readLPS22HB();
  if (hasMag) readMag();
  if (hasAPDS) readAPDS();
  wire1Lock.unlock();
  if (!isfinite(env.temp) || env.temp < -40 || env.temp > 120) env.temp = NAN;
  computeTilt();
  if (hasMic) readMic();
  takePiezo();
}

// ================================================================ outputs ===
uint16_t u16(float v) {
  if (!isfinite(v) || v < 0 || v > 65534) return 0xFFFF;
  return (uint16_t)constrain(v + 0.5f, 0.0f, 65534.0f);
}

int16_t i16(float v) {
  if (!isfinite(v) || v < -32767 || v > 32766) return 0x7FFF;
  return (int16_t)lroundf(constrain(v, -32767.0f, 32766.0f));
}

void put16(uint8_t *p, uint16_t v) {
  p[0] = v & 0xFF;
  p[1] = v >> 8;
}

uint8_t sensorMask() {
  return hasHTS | hasLPS << 1 | hasIMU << 2 | hasMic << 3 | hasMLX << 4 | PIEZO_ENABLED << 5;
}

void publishBLE() {
  static uint32_t lastSpectrumAnalysis = 0, lastVibrationAnalysis = 0;
  if (txNext >= 0) { bleBusyDrops++; return; }
  txHasSpectrum = BLE.connected() && analysisSeq != lastSpectrumAnalysis;
  if (txHasSpectrum) lastSpectrumAnalysis = analysisSeq;
  uint8_t *p = txVib;
  put16(p, seq);
  put16(p + 2, u16(vib.velRms * 100));
  put16(p + 4, u16(vib.accRms * 1000));
  put16(p + 6, u16(vib.accPeak * 1000));
  put16(p + 8, u16(vib.domFreq * 10));
  put16(p + 10, u16(vib.domVel * 100));
  put16(p + 12, u16(pzPeakOut));
  put16(p + 14, u16(pzRmsOut));
  put16(p + 16, PIEZO_ENABLED ? (uint16_t)(pzImpactsOut > 65534 ? 65534 : pzImpactsOut) : 0xFFFF);
  p[18] = heavyMode ? 0 : vib.zone; // no stationary ISO verdict in vehicle mode
  p[19] = vib.overrun | vib.axis << 1 | 0x80 | 0x20 | (vib.clipped ? 0x10 : 0) | (analysisSeq != lastVibrationAnalysis ? 0x08 : 0);
  lastVibrationAnalysis = analysisSeq;

  uint32_t up = millis() / 1000;
  p = txEnv;
  put16(p, seq);
  put16(p + 2, (uint16_t)i16(env.temp * 100));
  put16(p + 4, u16(env.rh * 100));
  put16(p + 6, u16(env.hPa * 10));
  put16(p + 8, (uint16_t)i16(env.irObj * 100));
  put16(p + 10, (uint16_t)i16(env.irAmb * 100));
  put16(p + 12, (uint16_t)i16(env.sound * 10));
  put16(p + 14, up & 0xFFFF);
  put16(p + 16, up >> 16);
  p[18] = sensorMask();
  p[19] = isoClass;

  for (int c = 0; c < 4; c++) {
    p = txSpec[c];
    p[0] = seq & 0xFF;
    p[1] = c;
    put16(p + 2, u16(fs * 10));
    memcpy(p + 4, vib.bands + c * 16, 16);
  }
  txNext = 0;
}

// Called every loop pass; sends at most one characteristic update
void sendPendingBLE() {
  if (txNext < 0) return;
  if (txNext == 0) vibChar.writeValue(txVib, 20);
  else if (txNext == 1) envChar.writeValue(txEnv, 20);
  else if (BLE.connected()) specChar.writeValue(txSpec[txNext - 2], 20);
  const int8_t last = txHasSpectrum && BLE.connected() ? 5 : 1;
  txNext = txNext < last ? txNext + 1 : -1;
}

// The line is built in RAM and sent with one write: many small USB writes
// each wait for a transfer and would stall the accelerometer FIFO.
String json;

void jsonNum(const char *key, float v, int dec) {
  json += ",\"";
  json += key;
  json += "\":";
  if (!isfinite(v)) json += "null";
  else json += String(v, dec);
}

void jsonUInt(const char *key, uint32_t value) {
  json += ",\""; json += key; json += "\":"; json += String(value);
}

void publishSerial() {
  if (!Serial) return;
  json = "{\"seq\":";
  json += seq;
  jsonUInt("up", millis() / 1000);
  jsonUInt("ms", millis());
  jsonUInt("ir_ms", thermalReadMs);
  jsonUInt("ir_pec_errors", mlxPecErrors);
  jsonUInt("ir_range_errors", mlxRangeErrors);
  jsonUInt("ir_io_errors", mlxIoErrors);
  jsonUInt("ir_status", thermalStatus);
  jsonUInt("ir_settling", irSettling);
  jsonUInt("ir_ok", thermalStatus == 1);
  jsonUInt("ir_good", thermalGoodCount);
  jsonUInt("ir_bad", thermalBadCount);
  jsonUInt("ir_recoveries", thermalRecoveries);
  jsonUInt("ir_age_ms", thermalGoodCount ? millis() - thermalGoodMs : UINT32_MAX);
  jsonUInt("analysis_seq", analysisSeq);
  jsonUInt("analysis_ms", analysisMs);
  jsonUInt("imu_io_errors", imuIoErrors.load());
  jsonUInt("imu_age_ms", millis() - imuLastBatchMs.load());
  jsonUInt("cmd_errors", serialCommandErrors);
  jsonUInt("ble_busy_drops", bleBusyDrops);
  jsonNum("vel", vib.velRms, 3);
  jsonNum("arms", vib.accRms * 1000, 1);
  jsonNum("apk", vib.accPeak * 1000, 1);
  jsonNum("f", vib.domFreq, 1);
  jsonNum("fv", vib.domVel, 3);
  jsonNum("axis", vib.axis, 0);
  jsonNum("zone", heavyMode ? 0 : vib.zone, 0);
  jsonNum("iso_zone", vib.zone, 0); // reference only, not vehicle condition
  jsonNum("cls", isoClass, 0);
  jsonNum("t", env.temp, 2);
  jsonNum("rh", env.rh, 1);
  jsonNum("p", env.hPa, 1);
  jsonNum("tilt", env.tilt, 1);
  jsonNum("mag", env.magUT, 1);
  jsonNum("lux", env.lux, 0);
  jsonNum("prox", env.prox < 0 ? NAN : float(env.prox), 0);
  jsonNum("ir", env.irObj, 2);
  jsonNum("ira", env.irAmb, 2);
  jsonNum("snd", env.sound, 1);
  jsonNum("pzp", pzPeakOut, 0);
  jsonNum("pzr", pzRmsOut, 0);
  jsonNum("pzi", PIEZO_ENABLED ? pzImpactsOut : NAN, 0);
  jsonNum("sens", sensorMask(), 0);
  jsonNum("fs", fs, 1);
  jsonUInt("ovr", overrunCount);
  jsonUInt("overrun", vib.overrun);
  jsonUInt("clipped", vib.clipped);
  jsonUInt("quality_version", 1);
  jsonUInt("heavy_mode", heavyMode);
  jsonUInt("proc", procMs);
  jsonNum("ble", BLE.connected(), 0);
  json += ",\"spec\":[";
  for (int b = 0; b < BANDS; b++) {
    if (b) json += ',';
    json += vib.bands[b];
  }
  json += "]}\r\n";
  Serial.write((const uint8_t *)json.c_str(), json.length());
}

// Explicit diagnostic only: checks the real DSP/encoding code without
// publishing synthetic readings or changing sensor calibration.
void runSelfTest() {
  const uint8_t crcVector[] = {'1','2','3','4','5','6','7','8','9'};
  bool crcOk = mlxCRC(crcVector, sizeof(crcVector)) == 0xF4;
  for (int i = 0; i < FFT_N; i++) bufX[i] = 0.4f;
  float dc = analyzeAxis(bufX, 0.4f, msv);
  const float frequency = fs * 128 / FFT_N;
  for (int i = 0; i < FFT_N; i++)
    bufX[i] = 0.4f + 0.01f * sinf(2 * PI * 128 * i / FFT_N);
  float actual = analyzeAxis(bufX, 0.4f, msv);
  float expected = 0.01f * G0 * 1000 / (2 * PI * frequency * sqrtf(2.0f));
  bool fftOk = dc < 0.00001f && fabsf(actual / expected - 1) < 0.01f;
  bool encodingOk = i16(NAN) == 0x7FFF && i16(38000) == 0x7FFF &&
    i16(-1500) == -1500 && u16(NAN) == 0xFFFF && u16(-1) == 0xFFFF;
  nSamples = 0; // discard the partial window touched by this explicit test
  Serial.print("#V crc="); Serial.print(crcOk);
  Serial.print(" fft="); Serial.print(fftOk);
  Serial.print(" encoding="); Serial.print(encodingOk);
  Serial.print(" measured="); Serial.print(actual, 6);
  Serial.print(" expected="); Serial.println(expected, 6);
}

void printBanner() {
  Serial.println();
  Serial.println("# MANTIS fw " FW_VERSION " - Arduino Nano 33 BLE Sense Rev1");
  Serial.print("# sensors: IMU=");
  Serial.print(hasIMU);
  Serial.print(" HTS221=");
  Serial.print(hasHTS);
  Serial.print(" LPS22HB=");
  Serial.print(hasLPS);
  Serial.print(" MIC=");
  Serial.print(hasMic);
  Serial.print(" MLX90614=");
  Serial.print(hasMLX);
  Serial.print(" PIEZO=");
  Serial.println(PIEZO_ENABLED);
  Serial.print("# BLE: ");
  Serial.println(bleOk ? "advertising as MANTIS" : "FAILED to start");
}

// ====================================================== commands and LED ===
void runCommand(uint8_t cmd, uint8_t arg) {
  if (cmd == 1 && arg >= 1 && arg <= 4) {
    isoClass = arg;
    if (isfinite(vib.velRms)) {
      const float *lim = ISO_LIMITS[isoClass - 1];
      vib.zone = vib.velRms < lim[0] ? 1 : vib.velRms < lim[1] ? 2 : vib.velRms < lim[2] ? 3 : 4;
    }
  }
  else if (cmd == 3 && arg <= 1) { heavyMode = arg; }
  else if (cmd == 2) { identifyUntil = millis() + 3000; identifyActive = true; }
}

void onControl(BLEDevice, BLECharacteristic chr) {
  const uint8_t *d = chr.value();
  int n = chr.valueLength();
  if (n >= 1) runCommand(d[0], n >= 2 ? d[1] : 0);
}

void handleSerial() {
  static char line[16];
  static uint8_t len = 0;
  static bool overflow = false;
  static uint32_t lastDiagnostic = 0;
  uint8_t budget = 64; // command floods cannot monopolize acquisition
  while (budget-- && Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      line[len] = 0;
      if (overflow) serialCommandErrors++;
      else if (len == 0) { /* CRLF or empty command */ }
      else if ((line[0] == 'C' || line[0] == 'c') && len == 2 && line[1] >= '1' && line[1] <= '4') runCommand(1, line[1] - '0');
      else if ((line[0] == 'H' || line[0] == 'h') && len == 2 && (line[1] == '0' || line[1] == '1')) runCommand(3, line[1] - '0');
      else if ((line[0] == 'I' || line[0] == 'i') && len == 1) runCommand(2, 0);
      else if ((line[0] == 'B' || line[0] == 'b') && len == 1) {
        buzzerDemo = true; buzzerDemoStarted = millis();
        Serial.println("#B demo: waiting, ready, warning, danger, quality, identify (4 s each)");
      }
      else if ((line[0] == 'T' || line[0] == 't') && len == 1) {
        if (millis() - lastDiagnostic >= 1000) { lastDiagnostic = millis(); thermalDiagnostic(); }
      }
      else if ((line[0] == 'V' || line[0] == 'v') && len == 1) {
        if (millis() - lastDiagnostic >= 1000) { lastDiagnostic = millis(); runSelfTest(); }
      }
      else if ((line[0] == 'M' || line[0] == 'm') && len == 1 && rawFill < 0) rawFill = 0;
      else serialCommandErrors++;
      len = 0; overflow = false;
    } else if (len < sizeof(line) - 1 && !overflow) {
      line[len++] = c;
    } else overflow = true;
  }
}

void setRGB(bool r, bool g, bool b) {  // RGB LED is active-low
  digitalWrite(LEDR, r ? LOW : HIGH);
  digitalWrite(LEDG, g ? LOW : HIGH);
  digitalWrite(LEDB, b ? LOW : HIGH);
}

// Fixed status colour: blue = no data, green = good, yellow = warning,
// red = danger, white = identify. No blinking.
void updateLed() {
  if (identifyActive && (int32_t)(identifyUntil - millis()) > 0) {
    setRGB(true, true, true);
    return;
  }
  identifyActive = false;
  if (heavyMode) { setRGB(vib.clipped || vib.overrun, vib.clipped || vib.overrun, !(vib.clipped || vib.overrun)); return; }
  switch (vib.zone) {
    case 1: case 2: setRGB(false, true, false); break;
    case 3:         setRGB(true, true, false); break;
    case 4:         setRGB(true, false, false); break;
    default:        setRGB(false, false, true); break;
  }
}

// Active buzzers have a fixed pitch: distinguish states with pulse rhythms.
// All timing is non-blocking and uses unsigned elapsed time (uptime wrap safe).
void updateBuzzer() {
  if (!BUZZER_ENABLED) {
    buzzerWrite(!BUZZER_ACTIVE_HIGH);
    return;
  }
  const uint32_t now = millis();
  // 0 waiting, 1 ready (stationary A/B or vehicle data available),
  // 2 warning, 3 danger, 4 invalid/poor measurement, 5 identify.
  const bool fresh = hasIMU && analysisSeq > 0 &&
    now - imuLastBatchMs.load() <= 2500 && isfinite(vib.velRms);
  static bool hot = false;
  const bool thermalFresh = thermalStatus == 1 && isfinite(env.irObj) &&
    now - thermalGoodMs <= 1000;
  hot = thermalFresh && env.irObj >= (hot ? BUZZER_HOT_C - 2.0f : BUZZER_HOT_C);
  uint8_t state;
  if (hot || (fresh && !heavyMode && vib.zone == 4)) state = 3;
  else if ((!hasIMU || (analysisSeq > 0 && !fresh)) ||
           (fresh && (vib.clipped || vib.overrun)) || thermalWasInvalid) state = 4;
  else if (fresh && !heavyMode && vib.zone == 3) state = 2;
  else if (identifyActive && (int32_t)(identifyUntil - now) > 0) state = 5;
  else state = fresh ? 1 : 0;

  // USB B auditions six rhythms, 3 seconds each plus a 1-second gap.
  // Real danger preempts the audition; measurements and BLE keep running.
  const uint32_t demoElapsed = now - buzzerDemoStarted;
  if (buzzerDemo && (demoElapsed >= 24000 || state == 3)) {
    buzzerDemo = false;
    Serial.println(state == 3 ? "#B interrupted by danger" : "#B demo complete");
  }
  if (buzzerDemo) state = demoElapsed / 4000;

  static uint8_t previous = 255;
  static uint32_t started = 0;
  if (state != previous) { previous = state; started = now; }
  const uint32_t elapsed = buzzerDemo ? demoElapsed % 4000 : now - started;
  bool on = false;
  switch (state) {
    case 0: on = elapsed % 10000 < 60; break; // waiting: short tick / 10 s
    case 1: on = elapsed < 100; break;        // ready: one beep on entry
    case 2: {                               // warning: double beep / 5 s
      uint32_t t = elapsed % 5000;
      on = t < 150 || (t >= 300 && t < 450); break;
    }
    case 3: on = elapsed % 1000 < 500; break; // danger: repeated long beep
    case 4: {                               // quality: three ticks / 10 s
      uint32_t t = elapsed % 10000;
      on = t < 80 || (t >= 160 && t < 240) || (t >= 320 && t < 400); break;
    }
    case 5: on = elapsed % 300 < 80; break;  // identify: fast ticks
  }
  if (buzzerDemo && elapsed >= 3000) on = false;
  if (on != buzzerOn) {
    // Mark contamination before energizing the pin (PDM can interrupt here).
    buzzerMicWindow = true;
    buzzerOn = on;
    if (!on) buzzerQuietSince = now;
    buzzerWrite(on == BUZZER_ACTIVE_HIGH);
  }
}

// ================================================================== main ===
void setup() {
  buzzerNrfPin = digitalPinToPinName(BUZZER_PIN);
  nrf_gpio_pin_write(buzzerNrfPin, BUZZER_ACTIVE_HIGH ? 0 : 1);
  nrf_gpio_cfg(buzzerNrfPin, NRF_GPIO_PIN_DIR_OUTPUT, NRF_GPIO_PIN_INPUT_DISCONNECT,
               NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_H0H1, NRF_GPIO_PIN_NOSENSE);
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);
  pinMode(LEDR, OUTPUT);
  pinMode(LEDG, OUTPUT);
  pinMode(LEDB, OUTPUT);
  setRGB(false, false, true);

  Serial.begin(115200);
  json.reserve(1536);
  analogReadResolution(12);
  Wire.begin();
  Wire.setClock(50000); // conservative SMBus timing on external sensor wiring
  Wire1.begin();
  Wire1.setClock(400000);
  initTables();

  hasHTS = probe(Wire1, ADDR_HTS221) && initHTS221();
  hasLPS = probe(Wire1, ADDR_LPS22HB) && initLPS22HB();
  hasIMU = probe(Wire1, ADDR_LSM9DS1) && initIMU();
  hasMag = probe(Wire1, ADDR_LSM9DS1_M) && initMag();
  hasAPDS = probe(Wire1, ADDR_APDS9960) && initAPDS();
  hasMLX = probe(Wire, ADDR_MLX90614);
  if (hasIMU) imuThread.start(imuTask);

  initAWeighting();
  PDM.onReceive(onPDMdata);
  hasMic = PDM.begin(1, 16000);

  bleOk = BLE.begin();
  if (bleOk) {
    // name + service UUID in the advertisement itself (3 + 18 + 8 = 29 of 31 bytes):
    // ArduinoBLE otherwise puts the name only in the scan response, which
    // passive scanners never see
    BLEAdvertisingData adv;
    adv.setFlags(BLEFlagsGeneralDiscoverable | BLEFlagsBREDRNotSupported);
    adv.setAdvertisedService(mantisService);
    adv.setLocalName("MANTIS");
    BLE.setAdvertisingData(adv);
    BLE.setLocalName("MANTIS");
    BLE.setDeviceName("MANTIS");
    mantisService.addCharacteristic(vibChar);
    mantisService.addCharacteristic(envChar);
    mantisService.addCharacteristic(specChar);
    mantisService.addCharacteristic(ctrlChar);
    mantisService.addCharacteristic(infoChar);
    BLE.addService(mantisService);
    ctrlChar.setEventHandler(BLEWritten, onControl);
    infoChar.writeValue("fw=" FW_VERSION ";board=Nano 33 BLE Sense Rev1;n=1024;k0=11;bw=7");
    BLE.advertise();
  }
}

void loop() {
  static bool wasConnected = false;
  static uint32_t lastAnalysis = 0;
  static uint32_t lastThermal = 0;
  static bool wasBleConnected = false;
  static uint32_t lastAdvertise = 0;

  if (bleOk) {
    BLE.poll();
    const bool isBleConnected = BLE.connected();
    // Some central devices leave the radio undiscoverable after a disconnect.
    // Refresh advertising only while idle; an active connection is untouched.
    if (!isBleConnected && (wasBleConnected || millis() - lastAdvertise >= 15000)) {
      BLE.advertise();
      lastAdvertise = millis();
    }
    wasBleConnected = isBleConnected;
    pollIMU();
    sendPendingBLE();
  }
  pollIMU();
  pollPiezo();
  handleSerial();
  updateLed();

  bool usb = Serial;
  if (usb && !wasConnected) printBanner();
  wasConnected = usb;

  // Stream one small raw diagnostic chunk per loop, not a 4096-sample burst.
  static int rawDumpAt = 0;
  if (!usb && rawFill >= 0) { rawFill = -1; rawDumpAt = 0; }
  if (usb && rawFill == RAW_N) {
    json = "#R ";
    const int end = min(rawDumpAt + 64, RAW_N);
    for (int j = rawDumpAt; j < end; j++) {
      if (j > rawDumpAt) json += ',';
      json += rawMic[j];
    }
    json += "\r\n";
    Serial.write((const uint8_t *)json.c_str(), json.length());
    rawDumpAt = end;
    if (rawDumpAt == RAW_N) { rawFill = -1; rawDumpAt = 0; }
  }

  // Vibration retains its full 1024-sample window. Its latest result is
  // reused in fast thermal packets; environmental sensors update per window.
  bool windowReady = hasIMU ? nSamples >= FFT_N : millis() - lastAnalysis >= 1000;
  if (windowReady) {
    uint32_t t0 = millis();
    if (hasIMU) {
      processVibration();
      nSamples = 0;
    }
    readEnvironment();
    procMs = millis() - t0;
    lastAnalysis = millis();
    analysisMs = lastAnalysis;
    analysisSeq++;
  }

  if (hasIMU && millis() - imuLastBatchMs.load() > 2500) {
    vib.velRms = vib.accRms = vib.accPeak = vib.domFreq = vib.domVel = NAN;
    vib.zone = 0;
    memset(vib.bands, 0, sizeof(vib.bands));
    nSamples = 0;
  }

  // Start a thermal read every 100 ms independently of the FFT window.
  // Long diagnostics or analysis can delay a tick; never emit catch-up bursts.
  if (millis() - lastThermal >= TEMP_INTERVAL_MS) {
    lastThermal = millis();
    readMLX90614();
    thermalReadMs = millis();
    seq++;
    if (bleOk) publishBLE();
    publishSerial();
  }
  updateBuzzer();
}
