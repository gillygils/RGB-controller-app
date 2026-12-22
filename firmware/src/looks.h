#pragma once
#include "config.h"

// Ready-made scenes. The list itself lives in looks.js; the controller is sent a
// pattern, colors and a few numbers, and keeps them in its settings.
#define LOOK_COUNT  27
#define LOOK_MUSIC  26

bool lookValid(const Look& l);
// One frame at clock c (ms). level: how loud it is, 0-65535, for LOOK_MUSIC.
void lookDraw(const Look& l, CRGB* leds, uint16_t n, uint32_t c, uint16_t level);
