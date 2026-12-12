#pragma once
#include <FastLED.h>
#include <ArduinoJson.h>
#include "config.h"

#define MAX_TRACKS     16
#define MAX_KEYFRAMES  32
#define MAX_TRACK_LEDS 64

struct Keyframe {
    uint16_t time;
    CRGB color;
    uint8_t easing; // 0=linear 1=easeIn 2=easeOut 3=easeInOut 4=cubicIn 5=cubicOut
};

struct Track {
    uint8_t ledIds[MAX_TRACK_LEDS];
    uint8_t numLeds;
    Keyframe keyframes[MAX_KEYFRAMES];
    uint8_t numKeyframes;
};

struct CustomAnimation {
    bool valid;
    bool loop;
    uint16_t duration;
    uint16_t layoutWidth;
    uint16_t layoutHeight;
    Track tracks[MAX_TRACKS];
    uint8_t numTracks;
};

bool animation_player_load(const char* json, size_t len);
void animation_player_run(CRGB* leds, uint16_t numLeds);
void animation_player_reset();
bool animation_player_valid();
