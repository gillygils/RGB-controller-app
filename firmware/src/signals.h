#pragma once
#include "config.h"

// Blinker, brake, taillight, startup and switchback made in the Studio. They are
// ordinary animations (anim.h) on the shared address list, kept apart from the
// others and always in memory: a brake can't wait for a file. Each remembers how
// the outputs were set up when it was made, and is left out when that changed.

void signalsBegin();
// Checks, saves and uses it. Takes ownership of data (malloc'd). Returns nullptr,
// or what is wrong with it; the one before is kept then.
const char* signalsPut(Signal which, uint8_t* data, size_t len, const Settings& s);
const char* signalName(Signal which);        // "" = none that fits
uint32_t signalLength(Signal which);         // in ms, 0 = none that fits
const CRGB* signalFrame(Signal which, uint32_t t, uint16_t n);   // good until the next call
inline uint8_t signalLevel(CRGB c) { return max(c.r, max(c.g, c.b)); }
inline uint8_t signalWhite(CRGB c) { return min(c.r, min(c.g, c.b)); }      // for lights with the boost
