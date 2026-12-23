#pragma once
#include <Arduino.h>
#include <FastLED.h>

#define FW_VERSION         "1.5.0"
#define PROTO_VERSION      2

// ---------------------------------------------------------------- pins
// Inputs are ACTIVE LOW with the internal pull-up: pull the pin to GND to
// signal. They are 3.3V pins. Never wire 12V car signals to them directly;
// use an optocoupler per input.
#if defined(CONFIG_IDF_TARGET_ESP32S3)
  // Avoid on the S3: 0/3/45/46 (boot straps), 19/20 (USB), 26-32 (flash),
  // 22-25 (do not exist).
  #define LED_PIN            5
  #define BLINKER_LEFT_PIN   6
  #define BLINKER_RIGHT_PIN  7
  #define BRAKE_PIN          8
  #define MIC_PIN            1
#else
  #define LED_PIN            5
  #define BLINKER_LEFT_PIN   25
  #define BLINKER_RIGHT_PIN  26
  #define BRAKE_PIN          27
  #define MIC_PIN            36
#endif

// ---------------------------------------------------------------- LEDs
#define LED_TYPE           WS2812B
#define COLOR_ORDER        GRB
#define MAX_LEDS           300
#define DEFAULT_LEDS       120
// The strip is dimmed as needed to stay under this estimate. The default is
// safe on a USB cable; raise it from the Studio once a real 5V supply is wired.
#define DEFAULT_MAX_MA     500
#define FRAME_MS           16

// ---------------------------------------------------------------- timing
#define DEBOUNCE_MS        30
#define BLINK_PERIOD_MS    500
#define STARTUP_MS         2000
#define LIVE_TIMEOUT_MS    3000   // no live frames for this long = go back
#define SAVE_DELAY_MS      1500   // settle time before writing flash

// ---------------------------------------------------------------- limits
#define MAX_ANIM_BYTES     49152
#define MAX_ANIMS          32
#define MAX_NAME           32
#define RX_LINE_MAX           4096

// ---------------------------------------------------------------- BLE
#define BLE_SERVICE_UUID   "8f1d0001-6c3a-4b0e-9a57-2e7d43c1b0a6"
#define BLE_RX_UUID        "8f1d0002-6c3a-4b0e-9a57-2e7d43c1b0a6"   // app -> controller
#define BLE_TX_UUID        "8f1d0003-6c3a-4b0e-9a57-2e7d43c1b0a6"   // controller -> app

#define ESPNOW_CHANNEL     1

// A ready-made scene: see looks.js for the list and looks.h for the drawing.
#define LOOK_COLORS 6
#define LOOK_REV    1
#define LOOK_MIRROR 2
#define LOOK_HARD   4      // no blending between colors
#define LOOK_BG     8      // the last color is the background
struct Look {
    char name[25] = "";    // "" = no scene
    uint8_t fx = 0, count = 0, size = 0, flags = 0;
    CRGB colors[LOOK_COLORS];
    uint8_t pad = 0;
    uint16_t cycle = 1000;
};

enum StartupAnim : uint8_t { STARTUP_NONE, STARTUP_FADE, STARTUP_SEQUENTIAL, STARTUP_FLASH, STARTUP_RAINBOW, STARTUP_COUNT };
enum DrlStyle : uint8_t { DRL_SOLID, DRL_BREATHING, DRL_OFF, DRL_COUNT };
enum BlinkerStyle : uint8_t { BLINKER_SEQUENTIAL, BLINKER_STANDARD, BLINKER_CHASE, BLINKER_COUNT };

struct DrivingConfig {
    StartupAnim startupAnim = STARTUP_SEQUENTIAL;
    DrlStyle drlStyle = DRL_OFF;       // what shows when nothing is playing
    CRGB drlColor = CRGB(255, 255, 255);
    BlinkerStyle blinkerStyle = BLINKER_SEQUENTIAL;
    bool oneTouchBlinker = true;
    uint8_t blinkerCycles = 3;
    CRGB blinkerColor = CRGB(255, 136, 0);
    bool brakeFlash = true;
    CRGB brakeColor = CRGB(255, 0, 0);
};

// How a scene is shared between vehicles in Friend Sync.
enum GroupMode : uint8_t {
    GROUP_SAME,      // everyone shows the same, in step
    GROUP_TRAVEL,    // the vehicles are one long strip
    GROUP_MIRROR,    // the right half of the line-up runs the other way
    GROUP_TURNS,     // one vehicle at a time
    GROUP_FOLLOW,    // the same, each a little behind the last
    GROUP_COUNT
};
#define GROUP_MAX 8

// Everything that survives a power cycle, apart from the animations themselves.
struct Settings {
    uint8_t brightness = 80;       // 0-100
    uint8_t speed = 5;             // 1-10
    uint8_t unused1 = 0;           // were scene number and color before 1.3
    CRGB unused2;
    char anim[MAX_NAME + 1] = "";  // custom animation playing, "" = none
    uint16_t leds = DEFAULT_LEDS;
    uint16_t maxMa = DEFAULT_MAX_MA;
    bool syncOn = false;
    uint32_t syncCode = 0;
    DrivingConfig driving;
    bool rgbw = false;             // SK6812 RGBW: four values per LED instead of three
    // Add new settings only at the end: storage.cpp fills in the defaults for
    // anything an older firmware had not saved yet.
    bool power = true;             // off = dark, except for the car's signals
    uint8_t volts = 5;             // 5 or 12
    char order[4] = "GRB";         // color order on the wire
    Look look;
    uint32_t rev = 0;              // see controllerBegin()
    uint8_t groupPos = 1;          // place in the line-up with friends, 1 = far left
    uint8_t groupMode = GROUP_SAME;
    bool groupFlip = false;        // our strip starts on the right
    uint8_t pad = 0;
};
#define SETTINGS_1_1_SIZE 68       // what firmware 1.1 and 1.2 saved
