#include <Arduino.h>
#include <FastLED.h>
#include <Preferences.h>
#include <esp_mac.h>
#include "config.h"
#include "ble_service.h"
#include "animations.h"
#include "driving.h"
#include "animation_player.h"
#include "friend_sync.h"

CRGB leds[NUM_LEDS];
Preferences prefs;

// Current state
static ControllerMode mode = MODE_IDLE;
static SceneId currentScene = SCENE_NONE;
static uint8_t brightness = 80;
static uint8_t speed = 5;
static CRGB solidColor = CRGB(0, 212, 255);

static char deviceName[20];

// Build device name from MAC
static void buildDeviceName() {
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    snprintf(deviceName, sizeof(deviceName), "OCC-RGB-%02X%02X",
             mac[4], mac[5]);
}

// NVS persistence
static void saveSettings() {
    prefs.begin("rgb", false);
    prefs.putUChar("scene", (uint8_t)currentScene);
    prefs.putUChar("bright", brightness);
    prefs.putUChar("speed", speed);
    prefs.putUChar("solidR", solidColor.r);
    prefs.putUChar("solidG", solidColor.g);
    prefs.putUChar("solidB", solidColor.b);
    prefs.putUChar("mode", (uint8_t)mode);

    DrivingConfig& cfg = driving_get_config();
    prefs.putUChar("startup", (uint8_t)cfg.startupAnim);
    prefs.putUChar("drlStyle", (uint8_t)cfg.drlStyle);
    prefs.putUChar("drlR", cfg.drlColor.r);
    prefs.putUChar("drlG", cfg.drlColor.g);
    prefs.putUChar("drlB", cfg.drlColor.b);
    prefs.putUChar("blinkSt", (uint8_t)cfg.blinkerStyle);
    prefs.putBool("oneTouch", cfg.oneTouchBlinker);
    prefs.putUChar("blinkCyc", cfg.blinkerCycles);
    prefs.putUChar("blinkR", cfg.blinkerColor.r);
    prefs.putUChar("blinkG", cfg.blinkerColor.g);
    prefs.putUChar("blinkB", cfg.blinkerColor.b);
    prefs.putBool("brakeFlsh", cfg.brakeFlash);
    prefs.putUChar("brakeR", cfg.brakeColor.r);
    prefs.putUChar("brakeG", cfg.brakeColor.g);
    prefs.putUChar("brakeB", cfg.brakeColor.b);
    prefs.end();
}

static void loadSettings() {
    prefs.begin("rgb", true);
    currentScene = (SceneId)prefs.getUChar("scene", SCENE_NONE);
    brightness = prefs.getUChar("bright", 80);
    speed = prefs.getUChar("speed", 5);
    solidColor.r = prefs.getUChar("solidR", 0);
    solidColor.g = prefs.getUChar("solidG", 212);
    solidColor.b = prefs.getUChar("solidB", 255);
    mode = (ControllerMode)prefs.getUChar("mode", MODE_IDLE);

    DrivingConfig cfg;
    cfg.startupAnim = (StartupAnim)prefs.getUChar("startup", STARTUP_SEQUENTIAL);
    cfg.drlStyle = (DrlStyle)prefs.getUChar("drlStyle", DRL_SOLID);
    cfg.drlColor = CRGB(prefs.getUChar("drlR", 255),
                        prefs.getUChar("drlG", 255),
                        prefs.getUChar("drlB", 255));
    cfg.blinkerStyle = (BlinkerStyle)prefs.getUChar("blinkSt", BLINKER_SEQUENTIAL);
    cfg.oneTouchBlinker = prefs.getBool("oneTouch", true);
    cfg.blinkerCycles = prefs.getUChar("blinkCyc", 3);
    cfg.blinkerColor = CRGB(prefs.getUChar("blinkR", 255),
                            prefs.getUChar("blinkG", 136),
                            prefs.getUChar("blinkB", 0));
    cfg.brakeFlash = prefs.getBool("brakeFlsh", true);
    cfg.brakeColor = CRGB(prefs.getUChar("brakeR", 255),
                          prefs.getUChar("brakeG", 0),
                          prefs.getUChar("brakeB", 0));
    driving_set_config(cfg);
    prefs.end();
}

// BLE callbacks
void onSceneChange(SceneId scene) {
    currentScene = scene;
    if (scene == SCENE_NONE) {
        mode = MODE_IDLE;
    } else {
        mode = MODE_SCENE;
        animation_player_reset();
    }
    saveSettings();
    Serial.printf("Scene: %d\n", scene);
}

void onBrightnessChange(uint8_t b) {
    brightness = b;
    saveSettings();
    Serial.printf("Brightness: %d\n", b);
}

void onSpeedChange(uint8_t s) {
    speed = s;
    saveSettings();
    Serial.printf("Speed: %d\n", s);
}

void onSolidColor(CRGB color) {
    solidColor = color;
    currentScene = SCENE_SOLID;
    mode = MODE_SCENE;
    saveSettings();
    Serial.printf("Solid color: %d,%d,%d\n", color.r, color.g, color.b);
}

void onDrivingConfig(const DrivingConfig& cfg) {
    driving_set_config(cfg);
    saveSettings();
    Serial.println("Driving config updated");
}

void onAnimationData(const char* json, size_t len) {
    if (animation_player_load(json, len)) {
        mode = MODE_CUSTOM_ANIM;
        currentScene = SCENE_CUSTOM_ANIM;
        saveSettings();
    }
}

void onFriendSyncPair(uint32_t code) {
    friend_sync_set_pair_code(code);
    Serial.printf("Friend sync pair code: %06lu\n", (unsigned long)code);
}

void onFriendSyncEnable(bool enabled) {
    friend_sync_enable(enabled);
    Serial.printf("Friend sync: %s\n", enabled ? "ON" : "OFF");
}

void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("OCC-RGB Controller starting...");

    buildDeviceName();
    Serial.printf("Device: %s\n", deviceName);

    // LED init
    FastLED.addLeds<LED_TYPE, LED_PIN, COLOR_ORDER>(leds, NUM_LEDS)
        .setCorrection(TypicalLEDStrip);
    FastLED.setBrightness(map(brightness, 0, 100, 0, MAX_BRIGHTNESS));
    fill_solid(leds, NUM_LEDS, CRGB::Black);
    FastLED.show();

    loadSettings();
    animations_init();
    driving_init();
    friend_sync_init();
    ble_init(deviceName);

    Serial.println("Ready.");
}

void loop() {
    ble_update();

    // Check friend sync incoming
    SceneId syncScene;
    uint8_t syncBright, syncSpeed;
    if (friend_sync_has_incoming(syncScene, syncBright, syncSpeed)) {
        currentScene = syncScene;
        brightness = syncBright;
        speed = syncSpeed;
        mode = (currentScene == SCENE_NONE) ? MODE_IDLE : MODE_SCENE;
    }

    // Set global brightness
    FastLED.setBrightness(map(brightness, 0, 100, 0, MAX_BRIGHTNESS));

    // Driving mode takes priority if GPIO signals are active
    DrivingConfig& dCfg = driving_get_config();
    driving_update(leds, NUM_LEDS, dCfg);

    if (driving_active()) {
        // Driving module already wrote to leds[]
    } else {
        // Run current mode
        switch (mode) {
            case MODE_SCENE:
                animations_run(currentScene, leds, NUM_LEDS, brightness, speed, solidColor);
                break;
            case MODE_CUSTOM_ANIM:
                if (animation_player_valid()) {
                    fill_solid(leds, NUM_LEDS, CRGB::Black);
                    animation_player_run(leds, NUM_LEDS);
                } else {
                    mode = MODE_IDLE;
                }
                break;
            case MODE_IDLE:
            default:
                fill_solid(leds, NUM_LEDS, CRGB::Black);
                break;
        }
    }

    FastLED.show();

    // Broadcast to friends if sync enabled
    if (friend_sync_enabled() && mode == MODE_SCENE) {
        static unsigned long lastBroadcast = 0;
        if (millis() - lastBroadcast > 500) {
            friend_sync_broadcast(currentScene, brightness, speed);
            lastBroadcast = millis();
        }
    }
}
