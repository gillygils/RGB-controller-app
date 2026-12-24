#pragma once
#include "config.h"

// Ready-made scenes. The list itself lives in looks.js; the controller is sent a
// pattern, colors and a few numbers, and keeps them in its settings.
#define LOOK_COUNT  27
#define LOOK_MUSIC  26

bool lookValid(const Look& l);
// Draws one scene, LED by LED. level: how loud it is, 0-65535, for LOOK_MUSIC.
class LookBrush {
public:
    LookBrush(const Look& look, uint16_t level = 0);
    // LED i of a strip of n at clock c (ms).
    CRGB at(uint32_t i, uint32_t n, uint32_t c) const;
    CRGB background() const { return bg; }
private:
    const Look& l;
    CRGB bg;
    uint8_t nc;
    uint16_t level;
};
