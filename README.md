# MANTIS

**Multimodal Autonomous Non-Invasive Technical Inspection System.** MANTIS is a portable device that
sticks to a machine with magnets. It measures vibration, sound and temperature without touching the
machine's internals, and streams the results live to a phone or computer over Bluetooth LE.

**Live dashboard:** https://sl11k.github.io/mantis/

<p>
  <img src="preview/3_assembled_usb_switch_side.png" width="49%" alt="Assembled enclosure, USB and switch side">
  <img src="preview/1_internal_layout.png" width="49%" alt="Internal layout: Arduino, 2x18650 cells, piezo, IR and vibration sensor bays">
</p>

| Folder | Contents |
|---|---|
| [`app/`](app/) | Web dashboard (Web Bluetooth / Web Serial). It is deployed to GitHub Pages on every push |
| [`firmware/MANTIS/`](firmware/MANTIS/) | Arduino firmware |
| [`mantis_enclosure.scad`](mantis_enclosure.scad) | Parametric OpenSCAD enclosure (FDM) |
| [`stl/`](stl/) | Ready-to-print top and bottom shells |
| [`preview/`](preview/) | Renders: internal layout, exploded view, sides, machine face, section |

## Groq AI inspection analysis

Potential faults now come from Groq analysis of a captured real inspection, with evidence, qualitative confidence and specific inspection checks. Local calculations remain separate. Configure `GROQ_API_KEY` on the local Node server; no key or fabricated fallback diagnosis is shipped to the browser. See [AI setup guide](AI_SETUP_AR.md).

## Vehicle engines and heavy equipment (firmware 1.3.0)

Vehicle mode is the default. It uses an independently verified healthy reference with matched RPM, load and mounting point instead of assigning stationary-machine ISO zones to vehicle engines. The dashboard shows an experimental vibration condition index, inspection priorities and low-confidence inspection guidance. It does not predict a repair date or remaining engine life. References and assessments live in the browser; the device alone does not diagnose faults. USB reports clipping and quality support; BLE adds clipping/support flag bits without changing packet length. See [Arabic operating guide](HEAVY_ENGINE_AR.md) for setup, limitations and the H0/H1 mode commands.

## What it measures

Thermal telemetry is sent every **100 ms** (10 Hz target). Vibration and the other
sensors update every ~1.1 s; fast packets reuse their latest values. Sensor
conversion/filter response is independent of the sending rate. FFT processing
and diagnostic commands can occasionally delay a packet. USB JSON includes
`ms` (send timestamp) and `ir_ms` (thermal read completion timestamp).

Measurements:

- **Vibration.** The LSM9DS1 accelerometer samples at ~930 Hz and each axis gets a 1024-point FFT. From that the device reports:
  - velocity RMS over 10–475 Hz, with the **ISO 10816** zone (A good, B acceptable, C needs attention, D danger) for machine classes I–IV
  - acceleration RMS and peak
  - the dominant frequency
  - a 64-band velocity spectrum
- **Sound.** A-weighted sound level in dB(A) from the on-board PDM microphone. The calibration comes from the datasheets and is approximate (±3 dB); `MIC_CAL_DB` trims it against a reference meter.
- **Inside the enclosure.** Temperature and humidity (HTS221) and pressure (LPS22HB).
- **Surface temperature** (optional). An MLX90614 IR thermometer looks through the side window and is detected automatically when plugged in.
- **Contact / impacts** (optional). A piezo disc on the machine face.

## Hardware

| Part | Notes |
|---|---|
| Arduino Nano 33 BLE Sense **Rev1** | IMU, environmental sensors, microphone and BLE on board |
| MLX90614 / GY-906 IR module (optional) | I²C on A4 (SDA) / A5 (SCL), address 0x5A |
| Piezo disc, 27 mm (optional) | Analog input A0. Set `PIEZO_ENABLED = true` in the firmware |
| 2 × 18650 cells + spring/plate contacts | 2S into VIN through the power switch |
| KCD11 mini rocker (13 × 8.5 mm) or small slide switch | Left wall |
| 4 × Ø20 × 5 mm magnets | Glued into pockets from the inside, 0.8 mm skin to the machine face |
| 4 × M3 × 16 screws + M3 heat-set inserts | Or self-tapping: set `boss_hole_diameter = 2.5` |
| 5 mm LED or light pipe, Ø10 mm rubber pads, 25 mm hook-and-loop strap | Optional |

## Firmware

1. Install the Arduino IDE. In Boards Manager, add **Arduino Mbed OS Nano Boards** (tested with 4.6.0). In Library Manager, add **ArduinoBLE** (tested with 2.1.0). `PDM` and `Wire` come with the board package.
2. Open `firmware/MANTIS/MANTIS.ino`, choose **Arduino Nano 33 BLE** and the board's port, then upload.
3. Settings are at the top of the file: `PIEZO_ENABLED`, `PIEZO_PIN`, `PIEZO_IMPACT_MV`, the default `isoClass`, and `MIC_CAL_DB`.

Thermal reads use 50 kHz external SMBus, verify CRC-8/PEC, and reject error-flagged or out-of-spec values instead of reporting a false temperature. One verified object/ambient pair is used per thermal update, with up to three attempts. USB diagnostic fields `ir_pec_errors`, `ir_io_errors`, and `ir_range_errors` are cumulative since boot. The read-only `T` command prints sensor registers, emissivity, configuration and ID with PEC status; it never writes EEPROM.

Outputs:

- **BLE:** advertises as `MANTIS`, service `4d414e54-4953-4e53-5045-435400000000`. The full packet layout is documented in the header of `MANTIS.ino`.
- **USB serial (115200):** one JSON line per measurement window. Lines starting with `#` are human-readable.
- **Commands:** over USB, `C1`…`C4` set the ISO class, `I` blinks the LED, and `M` dumps 4096 raw microphone samples for diagnostics. The class and identify commands also go over BLE through the control characteristic. USB `T` reads thermal diagnostic registers; USB `V` runs CRC, FFT and encoding self-tests without publishing synthetic measurements (it discards the partial vibration window).
- **On-board LED:** shows the zone colour. It blinks while waiting for a connection and stays solid once connected. Blue means no data yet.

## Enclosure

The enclosure is 120 × 120 × 45 mm and split at 30 mm. It is fully parametric. Open the file in
OpenSCAD and set `view_mode` to `"bottom"` or `"top"`, then press F6 and export to STL. The `stl/` folder
already contains both shells at the default settings. Assert checks at the end of the file catch parts
that would collide.

The board dimensions in the file come from the Nano 33 BLE Sense **Rev2** datasheet. Rev1 has the same
footprint and mounting holes, but check the microphone port position (`mic_from_usb_end`) against your
board before printing the lid.

## Dashboard

Open https://sl11k.github.io/mantis/ in Chrome or Edge (desktop or Android), or in Bluefy on iPhone.
Then press **Connect Bluetooth** and pick **MANTIS**. It can be added to the home screen and works
offline after the first visit. For USB or local development, run `node app/serve.js` and open
http://localhost:8765. See [`app/README.md`](app/README.md).

Beyond the live view it is an inspection log: add each machine (name, location, ISO class, RPM),
record a steady 10–30 s measurement for it, and the app compares every measurement against that
machine's baseline, flags rises of 25 % or more, gives spectrum-based fault hints, and prints a PDF
report per machine or for the whole route. Data stays on the device; back it up from the Device tab.

After live data arrives, press **Create first reading** to save the next real measurement on this
browser. The completion summary remains after a page reload. Demo data cannot create it.

## Reliability update 1.2.0

- The installed thermal sensor is explicitly MLX90614 on A4/A5. Removed legacy floating-D3 detection and blocking DS18B20/analog fallbacks.
- Thermal reads retain the 100 ms target, PEC and range checks, immediate invalidation on failure, and automatic rediscovery every second after repeated failures. No calibration EEPROM is written.
- USB reports thermal validity, failure reason, age since last success, accepted/rejected update counts and recovery counts. `ir_status`: 0 unavailable, 1 valid transfer, 2 I/O failure, 3 PEC failure, 4 range/error flag. Valid transfer does not establish measurement accuracy.
- Sensor identities and HTS221 calibration denominators are verified. Failed internal sensor reads clear stale values. IMU FIFO reads are bounded to the actual 32-sample buffer and shared ring/counters use atomics. Sample-rate estimation uses a rolling clock that survives uptime rollover.
- Commands reject oversized, malformed and out-of-range input, with bounded work per loop. Raw microphone diagnostics stream in small chunks. Numeric diagnostics preserve full 32-bit counter precision and omit non-finite values.
- BLE notifications never replace an in-flight frame. Spectrum updates follow new analysis windows; bit7/bit3 in the vibration flags let newer dashboards distinguish repeated cached vibration values. Out-of-range scalar encoding returns the existing missing-value sentinel; the legacy BLE centidegree temperature field cannot represent object temperatures above 327.66 C.
- The dashboard validates USB payloads and BLE packet lengths, preserves legitimate negative temperatures, and shows thermal communication health. Measurement capture counts distinct vibration windows and averages thermal updates separately. A bounded recent USB diagnostic log (600 updates) is retained in session storage and downloadable from Device; it is not sent to a server.

Validation:

```powershell
node --test tests/telemetry.test.cjs
python tests/hardware_smoke.py --port COM7 --seconds 60 --output hardware-smoke.json
```

The hardware check verifies control/parser behavior, on-board DSP/CRC/encoding tests, 4096 raw microphone samples, thermal telemetry cadence, IMU overruns, valid temperature bounds and USB reconnection. It does not replace calibration with a known reference, physical disconnect testing, or BLE testing on a central device.
