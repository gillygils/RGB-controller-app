#include "animation_player.h"

static CustomAnimation anim;
static unsigned long playStart = 0;

static float easingFunc(uint8_t type, float t) {
    switch (type) {
        case 0: return t; // linear
        case 1: return t * t; // easeIn
        case 2: return t * (2.0f - t); // easeOut
        case 3: return t < 0.5f ? 2.0f * t * t : -1.0f + (4.0f - 2.0f * t) * t; // easeInOut
        case 4: return t * t * t; // cubicIn
        case 5: { float u = t - 1.0f; return u * u * u + 1.0f; } // cubicOut
        default: return t;
    }
}

static uint8_t easingFromString(const char* s) {
    if (!s) return 0;
    if (strcmp(s, "easeIn") == 0) return 1;
    if (strcmp(s, "easeOut") == 0) return 2;
    if (strcmp(s, "easeInOut") == 0) return 3;
    if (strcmp(s, "cubicIn") == 0) return 4;
    if (strcmp(s, "cubicOut") == 0) return 5;
    return 0;
}

static CRGB hexToCRGB(const char* hex) {
    if (!hex || hex[0] != '#' || strlen(hex) < 7) return CRGB::Black;
    long val = strtol(hex + 1, nullptr, 16);
    return CRGB((val >> 16) & 0xFF, (val >> 8) & 0xFF, val & 0xFF);
}

static CRGB lerpCRGB(CRGB a, CRGB b, float t) {
    return CRGB(
        a.r + (int16_t)((b.r - a.r) * t),
        a.g + (int16_t)((b.g - a.g) * t),
        a.b + (int16_t)((b.b - a.b) * t)
    );
}

bool animation_player_load(const char* json, size_t len) {
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, json, len);
    if (err) {
        Serial.printf("Animation parse error: %s\n", err.c_str());
        return false;
    }

    anim.valid = false;
    anim.duration = doc["duration"] | 2000;
    anim.loop = doc["loop"] | true;
    anim.layoutWidth = doc["layout"]["width"] | 30;
    anim.layoutHeight = doc["layout"]["height"] | 4;

    JsonArray tracks = doc["tracks"];
    anim.numTracks = min((size_t)MAX_TRACKS, tracks.size());

    for (uint8_t t = 0; t < anim.numTracks; t++) {
        JsonObject tr = tracks[t];
        Track& track = anim.tracks[t];

        JsonArray lids = tr["ledIds"];
        track.numLeds = min((size_t)MAX_TRACK_LEDS, lids.size());
        for (uint8_t i = 0; i < track.numLeds; i++) {
            track.ledIds[i] = lids[i];
        }

        JsonArray kfs = tr["keyframes"];
        track.numKeyframes = min((size_t)MAX_KEYFRAMES, kfs.size());
        for (uint8_t i = 0; i < track.numKeyframes; i++) {
            JsonObject kf = kfs[i];
            track.keyframes[i].time = kf["time"] | 0;
            track.keyframes[i].color = hexToCRGB(kf["color"] | "#000000");
            track.keyframes[i].easing = easingFromString(kf["easing"] | "linear");
        }
    }

    anim.valid = true;
    playStart = millis();
    Serial.printf("Loaded animation: %dms, %d tracks, loop=%d\n",
                  anim.duration, anim.numTracks, anim.loop);
    return true;
}

void animation_player_run(CRGB* leds, uint16_t numLeds) {
    if (!anim.valid) return;

    unsigned long elapsed = millis() - playStart;
    uint16_t t;
    if (anim.loop) {
        t = elapsed % anim.duration;
    } else {
        t = min((unsigned long)anim.duration, elapsed);
        if (elapsed > anim.duration) {
            anim.valid = false;
            return;
        }
    }

    for (uint8_t tr = 0; tr < anim.numTracks; tr++) {
        Track& track = anim.tracks[tr];
        if (track.numKeyframes == 0) continue;

        CRGB color = CRGB::Black;

        if (t <= track.keyframes[0].time) {
            color = track.keyframes[0].color;
        } else if (t >= track.keyframes[track.numKeyframes - 1].time) {
            color = track.keyframes[track.numKeyframes - 1].color;
        } else {
            for (uint8_t k = 0; k < track.numKeyframes - 1; k++) {
                Keyframe& kf0 = track.keyframes[k];
                Keyframe& kf1 = track.keyframes[k + 1];
                if (t >= kf0.time && t <= kf1.time) {
                    uint16_t span = kf1.time - kf0.time;
                    float local = span > 0 ? (float)(t - kf0.time) / span : 0;
                    float eased = easingFunc(kf0.easing, local);
                    color = lerpCRGB(kf0.color, kf1.color, eased);
                    break;
                }
            }
        }

        for (uint8_t i = 0; i < track.numLeds; i++) {
            uint8_t ledId = track.ledIds[i];
            if (ledId < numLeds) {
                leds[ledId] = color;
            }
        }
    }
}

void animation_player_reset() {
    anim.valid = false;
    playStart = 0;
}

bool animation_player_valid() {
    return anim.valid;
}
