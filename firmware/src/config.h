#pragma once
#include <Arduino.h>
#include <FastLED.h>

#define FW_VERSION         "1.11.0"
#define PROTO_VERSION      2

// ---------------------------------------------------------------- pins
// Inputs are ACTIVE LOW with the internal pull-up: pull the pin to GND to
// signal. They are 3.3V pins. Never wire 12V car signals to them directly;
// use an optocoupler per input.
// Avoid on the S3: 0/3/45/46 (boot straps), 19/20 (USB), 26-32 (flash),
// 22-25 (do not exist).
#if defined(GILS_BOARD)
  // Our own controller board (ESP32-S3-MINI-1), net names in brackets. Taken from
  // the schematic; not tried on a real board yet.
  #define OUTPUT_PINS        4, 5, 6, 7, 15, 16, 17, 18       // [LED_D1 .. LED_D8]
  #define BRAKE_PIN          8       // [BRAKE_N]
  #define BLINKER_LEFT_PIN   9       // [TURN_L_N]
  #define BLINKER_RIGHT_PIN  10      // [TURN_R_N]
  #define REVERSE_PIN        12      // [REV_N]
  // On the board but not used yet: 11 [DRL_N], 13 [IGN_N], 14 [AUX1_N], 21 [AUX2_N]
  #define LED_ENABLE_PIN     38      // [LED_OE_N] low = level shifters on
  #define STATUS_LED_PIN     2       // [STATUS_LED]
  #define MIC_PIN            1
#elif defined(CONFIG_IDF_TARGET_ESP32S3)
  // ESP32-S3 dev boards, wired by hand.
  #define OUTPUT_PINS        5, 4, 15, 16, 17, 18, 21, 47
  #define BLINKER_LEFT_PIN   6
  #define BLINKER_RIGHT_PIN  7
  #define BRAKE_PIN          8
  #define REVERSE_PIN        9
  #define MIC_PIN            1
#else
  #define OUTPUT_PINS        5, 4, 16, 17, 18, 19, 21, 22
  #define BLINKER_LEFT_PIN   25
  #define BLINKER_RIGHT_PIN  26
  #define BRAKE_PIN          27
  #define REVERSE_PIN        33
  #define MIC_PIN            36
#endif

// ---------------------------------------------------------------- LEDs
#define LED_TYPE           WS2812B
#define COLOR_ORDER        GRB
#define OUTPUTS            8
#define MAX_LEDS           800    // all outputs together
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
#define MAX_SIGNAL_BYTES   8192    // one custom signal
#define MAX_SIGNALS_BYTES  20480   // all of them: they stay in memory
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

enum StartupAnim : uint8_t { STARTUP_NONE, STARTUP_FADE, STARTUP_SEQUENTIAL, STARTUP_FLASH, STARTUP_RAINBOW, STARTUP_CUSTOM, STARTUP_COUNT };
enum DrlStyle : uint8_t { DRL_SOLID, DRL_BREATHING, DRL_OFF, DRL_COUNT };
enum BlinkerStyle : uint8_t { BLINKER_SEQUENTIAL, BLINKER_STANDARD, BLINKER_CHASE, BLINKER_CUSTOM, BLINKER_COUNT };
enum BrakeStyle : uint8_t { BRAKE_SOLID, BRAKE_FLASH, BRAKE_CUSTOM, BRAKE_COUNT };
enum TailStyle : uint8_t { TAIL_OFF, TAIL_ON, TAIL_CUSTOM, TAIL_COUNT };
// Animations of our own for the car's signals, see signals.h.
enum Signal : uint8_t { SIGNAL_BLINKER, SIGNAL_BRAKE, SIGNAL_TAIL, SIGNAL_STARTUP, SIGNAL_BACK, SIGNAL_COUNT };
#define AMBER CRGB(255, 136, 0)    // the colors signals are allowed to have
#define RED   CRGB(255, 0, 0)
#define SIGNAL_LEVEL (100 | 128)   // per LED: percent, and 128 for a light the car needs

struct DrivingConfig {
    StartupAnim startupAnim = STARTUP_SEQUENTIAL;
    DrlStyle drlStyle = DRL_OFF;       // what shows when nothing is playing
    CRGB drlColor = CRGB(255, 255, 255);
    BlinkerStyle blinkerStyle = BLINKER_SEQUENTIAL;
    bool oneTouchBlinker = true;
    uint8_t blinkerCycles = 3;
    CRGB unused1;                      // were the blinker and brake color before 1.9
    bool oldBrakeFlash = true;         // brakeStyle now
    CRGB unused2;
};

// How a scene is shared between vehicles in Friend Sync.
enum GroupMode : uint8_t {
    GROUP_SAME,      // everyone shows the same, in step
    GROUP_TRAVEL,    // the vehicles are one long strip
    GROUP_MIRROR,    // the right half of the line-up runs the other way
    GROUP_TURNS,     // one vehicle at a time
    GROUP_FOLLOW,    // the same, each a little behind the last
    GROUP_LOOP,      // one lap around the outside of the whole group
    GROUP_COUNT
};
#define GROUP_MAX 8
#define CAR_TEXT 64         // which car a friend drives, as text from the app

// One LED connector.
enum LedType : uint8_t { LED_RGB, LED_RGBW, LED_RGB12, LED_TYPE_COUNT };      // 5V, 5V with white, 12V
// Where it is on the vehicle, in the order of a lap: the front from left to
// right, the right side front to back, the rear right to left, the left side
// back to front (left and right as seen from the driver's seat).
enum Side : uint8_t { SIDE_NONE, SIDE_FRONT, SIDE_RIGHT, SIDE_REAR, SIDE_LEFT, SIDE_COUNT };
#define JOB_LEFT   1      // blinks left
#define JOB_RIGHT  2      // blinks right; both = one bar across, each half its own way
#define JOB_BRAKE  4
#define JOB_DRL    8      // keeps the daytime light while a scene plays on the rest
#define JOB_REVERSE 16    // white in reverse
#define JOB_GLOW   32     // underglow or another light just for looks
#define JOB_ALL    63
#define JOB_SIGNALS (JOB_LEFT | JOB_RIGHT | JOB_BRAKE | JOB_REVERSE)      // never a friend's to change
struct Output {
    uint16_t leds = 0;             // 0 = not used
    uint8_t type = LED_RGB;
    char order[4] = "GRB";
    uint8_t side = SIDE_NONE;
    bool flip = false;             // the first LED is at the far end of the lap direction
    uint8_t jobs = 0;
    uint8_t speed = 5;             // for its own scene
    char name[17] = "";
    Look look;                     // its own scene; none = plays along with the rest
};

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
    // From 1.6 on `out` holds what leds, rgbw, volts and order above used to.
    Output out[OUTPUTS];
    uint16_t maxMa12 = DEFAULT_MAX_MA;   // the 12V supply; maxMa is the 5V one
    bool convoy = false;           // the line-up is front to back, not side by side
    uint8_t pad2 = 0;
    char car[CAR_TEXT] = "";       // shown to friends; only the app knows what it means
    uint8_t brakeStyle = BRAKE_FLASH;
    uint8_t tailStyle = TAIL_OFF;  // on the outputs with the brake job
    bool rearRed = false;          // blinkers at the rear: red instead of amber
    bool back = false;             // our own way for the daytime light to return after a blinker
    uint8_t spot[OUTPUTS] = { 128, 128, 128, 128, 128, 128, 128, 128 };   // where on its side, 0-255 in lap order
    uint8_t tailLevel = 50;        // percent, whatever the brightness is; the brake is 100
    uint8_t home = 80;             // our own brightness, for lights that friends can't change
    bool show = false;             // every light plays along, also with friends. Off after a restart
    uint8_t boost = 0;             // per output, a bit: behind a red lens, so red signals add the white chip
};
#define SETTINGS_1_1_SIZE 68       // what firmware 1.1 and 1.2 saved
#define SETTINGS_1_5_SIZE 132
#define SETTINGS_1_7_SIZE 760
#define SETTINGS_1_8_SIZE 824
#define SETTINGS_1_9_SIZE 836
