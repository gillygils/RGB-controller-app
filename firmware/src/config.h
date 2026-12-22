#pragma once
#include <Arduino.h>
#include <FastLED.h>

// LED strip
#define LED_PIN            5
#define NUM_LEDS           120
#define LED_TYPE           WS2812B
#define COLOR_ORDER        GRB
#define MAX_BRIGHTNESS     255

// GPIO inputs (active LOW with internal pull-up)
#define BLINKER_LEFT_PIN   25
#define BLINKER_RIGHT_PIN  26
#define BRAKE_PIN          27

// Debounce
#define DEBOUNCE_MS        50

// BLE
#define BLE_SERVICE_UUID           "12345678-1234-1234-1234-123456789abc"
#define BLE_CHAR_SCENE_UUID        "12345678-1234-1234-1234-123456789ab1"
#define BLE_CHAR_BRIGHTNESS_UUID   "12345678-1234-1234-1234-123456789ab2"
#define BLE_CHAR_SPEED_UUID        "12345678-1234-1234-1234-123456789ab3"
#define BLE_CHAR_COLOR_UUID        "12345678-1234-1234-1234-123456789ab4"
#define BLE_CHAR_DRIVING_UUID      "12345678-1234-1234-1234-123456789ab5"
#define BLE_CHAR_ANIMATION_UUID    "12345678-1234-1234-1234-123456789ab6"
#define BLE_CHAR_STATUS_UUID       "12345678-1234-1234-1234-123456789ab7"
#define BLE_CHAR_DEVICE_NAME_UUID  "12345678-1234-1234-1234-123456789ab8"
#define BLE_CHAR_FRIEND_UUID       "12345678-1234-1234-1234-123456789ab9"

// ESP-NOW
#define ESPNOW_CHANNEL     1

// Animation upload
#define ANIM_JSON_MAX_SIZE 16384

// Scene IDs (match app order)
enum SceneId : uint8_t {
    SCENE_NONE     = 0,
    SCENE_RAINBOW  = 1,
    SCENE_BREATHING = 2,
    SCENE_CHASE    = 3,
    SCENE_STROBE   = 4,
    SCENE_CYCLE    = 5,
    SCENE_MUSIC    = 6,
    SCENE_PULSE    = 7,
    SCENE_FIRE     = 8,
    SCENE_OCEAN    = 9,
    SCENE_POLICE   = 10,
    SCENE_COMET    = 11,
    SCENE_TWINKLE  = 12,
    SCENE_SOLID    = 13,
    SCENE_CUSTOM_ANIM = 14
};

// Controller mode
enum ControllerMode : uint8_t {
    MODE_IDLE,
    MODE_SCENE,
    MODE_DRIVING,
    MODE_CUSTOM_ANIM
};

// DRL styles
enum DrlStyle : uint8_t {
    DRL_SOLID,
    DRL_BREATHING,
    DRL_OFF
};

// Startup animations
enum StartupAnim : uint8_t {
    STARTUP_NONE,
    STARTUP_FADE,
    STARTUP_SEQUENTIAL,
    STARTUP_FLASH,
    STARTUP_RAINBOW
};

// Blinker styles
enum BlinkerStyle : uint8_t {
    BLINKER_SEQUENTIAL,
    BLINKER_STANDARD,
    BLINKER_CHASE
};

// Driving configuration
struct DrivingConfig {
    StartupAnim startupAnim = STARTUP_SEQUENTIAL;
    DrlStyle drlStyle = DRL_SOLID;
    CRGB drlColor = CRGB::White;
    BlinkerStyle blinkerStyle = BLINKER_SEQUENTIAL;
    bool oneTouchBlinker = true;
    uint8_t blinkerCycles = 3;
    CRGB blinkerColor = CRGB(255, 136, 0);
    bool brakeFlash = true;
    CRGB brakeColor = CRGB::Red;
};
