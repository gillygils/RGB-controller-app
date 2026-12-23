#pragma once
#include "config.h"

// Ready-made scenes. The list itself lives in looks.js; the controller is sent a
// pattern, colors and a few numbers, and keeps them in its settings.
#define LOOK_COUNT  27
#define LOOK_MUSIC  26

bool lookValid(const Look& l);
// One frame at clock c (ms). level: how loud it is, 0-65535, for LOOK_MUSIC.
// The strip can be a part of a longer one: `first` LEDs come before it, `total` in all.
void lookDraw(const Look& l, CRGB* leds, uint16_t n, uint32_t c, uint16_t level, uint16_t first, uint16_t total, bool flip);
