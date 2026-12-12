#pragma once
#include <Arduino.h>
#include <FastLED.h>
#include "config.h"

void ble_init(const char* deviceName);
void ble_update();
bool ble_connected();

// Callbacks to main for state changes
extern void onSceneChange(SceneId scene);
extern void onBrightnessChange(uint8_t brightness);
extern void onSpeedChange(uint8_t speed);
extern void onSolidColor(CRGB color);
extern void onDrivingConfig(const DrivingConfig& cfg);
extern void onAnimationData(const char* json, size_t len);
extern void onFriendSyncPair(uint32_t code);
extern void onFriendSyncEnable(bool enabled);
