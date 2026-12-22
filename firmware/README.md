# OCC-RGB Controller Firmware

ESP32 firmware for the OCC RGB LED car controller. Pairs with the companion mobile app via BLE.

## Hardware Requirements

- ESP32 dev board (any variant)
- WS2812B / NeoPixel addressable LED strip
- Optional: microphone module on GPIO 36 (ADC) for music sync
- GPIO inputs (active LOW, internal pull-up):
  - **GPIO 25** - Left blinker signal
  - **GPIO 26** - Right blinker signal
  - **GPIO 27** - Brake signal
  - **GPIO 5** - LED data pin

All pin assignments and LED count are configurable in `src/config.h`.

## Building

Requires [PlatformIO](https://platformio.org/).

```bash
cd firmware
pio run            # compile
pio run -t upload  # flash to ESP32
pio device monitor # serial monitor (115200 baud)
```

## Architecture

```
src/
  main.cpp              - Setup, main loop, state machine, NVS persistence
  config.h              - Pin definitions, enums, structs
  ble_service.h/.cpp    - NimBLE GATT server with all characteristics
  animations.h/.cpp     - 12 built-in scene animations (FastLED)
  driving.h/.cpp        - DRL, blinker, brake GPIO logic with debounce
  animation_player.h/.cpp - Custom animation JSON parser and playback engine
  friend_sync.h/.cpp    - ESP-NOW broadcast for multi-controller sync
```

## BLE Characteristics

| Characteristic | UUID suffix | Type | Description |
|---|---|---|---|
| Scene | `ab1` | Write | Scene ID byte (0=off, 1-12=scenes, 13=solid) |
| Brightness | `ab2` | Write | 0-100 |
| Speed | `ab3` | Write | 1-10 |
| Color | `ab4` | Write | 3 bytes (R, G, B) |
| Driving Config | `ab5` | Write | JSON matching app's `buildDrivingPayload()` |
| Animation Data | `ab6` | Write | Chunked upload (0x01=start, 0x02=data, 0x03=end) |
| Status | `ab7` | Read/Notify | Connection status byte |
| Device Name | `ab8` | Read | "OCC-RGB-XXXX" |
| Friend Sync | `ab9` | Write | 0x01+4-byte code / 0x02=enable / 0x03=disable |

## Scenes

Rainbow Wave, Breathing, Knight Rider, Strobe, Color Cycle, Music Sync, Underglow Pulse, Fire, Ocean Wave, Police, Comet, Twinkle

## Driving Modes

- **Startup**: Fade in, sequential fill, flash intro, rainbow sweep
- **DRL**: Solid or breathing, configurable color
- **Blinkers**: Sequential sweep, standard flash, or chase. 1-touch mode with 3 or 4 auto-cycles
- **Brake**: Triple flash on press then solid, configurable color

Driving signals (GPIO) override scene animations when active.

## Custom Animations

Accepts the JSON format exported by the animation editor. Supports keyframe interpolation with easing functions: linear, easeIn, easeOut, easeInOut, cubicIn, cubicOut.

## Friend Sync

ESP-NOW broadcast lets paired controllers play the same animation. Pair via 6-digit code exchanged over BLE.

## Configuration Defaults

| Setting | Default |
|---|---|
| LED count | 120 |
| LED pin | GPIO 5 |
| Brightness | 80% |
| Speed | 5 |
| DRL style | Solid white |
| Blinker style | Sequential, orange |
| Brake | Triple flash, red |
