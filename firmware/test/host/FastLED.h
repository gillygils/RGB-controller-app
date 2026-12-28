// Stand-in for the parts of FastLED the controller logic uses.
#pragma once
#include "Arduino.h"
struct CRGB {
    uint8_t r = 0, g = 0, b = 0;
    CRGB() {}
    CRGB(uint8_t r, uint8_t g, uint8_t b) : r(r), g(g), b(b) {}
    uint8_t& operator[](uint8_t i) { return i == 0 ? r : i == 1 ? g : b; }
    CRGB& nscale8(uint8_t s) { r = r * (s + 1) >> 8; g = g * (s + 1) >> 8; b = b * (s + 1) >> 8; return *this; }
};
inline CRGB hueColor(uint8_t h, uint8_t v) {
    uint8_t k = h % 85 * 3;
    CRGB c = h < 85 ? CRGB(255 - k, k, 0) : h < 170 ? CRGB(0, 255 - k, k) : CRGB(k, 0, 255 - k);
    return c.nscale8(v);
}
struct CHSV { uint8_t h, s, v; CHSV(uint8_t h, uint8_t s, uint8_t v) : h(h), s(s), v(v) {} operator CRGB() const { return hueColor(h, v); } };
inline void fill_solid(CRGB* l, int n, CRGB c) { for (int i = 0; i < n; i++) l[i] = c; }
inline void fill_rainbow(CRGB* l, int n, uint8_t h, uint8_t d) { for (int i = 0; i < n; i++, h += d) l[i] = hueColor(h, 255); }
inline void fadeToBlackBy(CRGB* l, uint16_t n, uint8_t f) { for (int i = 0; i < n; i++) l[i].nscale8(255 - f); }
inline CRGB HeatColor(uint8_t t) { return CRGB(t, t > 128 ? t : 0, 0); }
inline uint8_t qsub8(uint8_t a, uint8_t b) { return a > b ? a - b : 0; }
inline uint8_t qadd8(uint8_t a, uint8_t b) { return a + b > 255 ? 255 : a + b; }
inline uint8_t random8() { return rand(); }
inline uint8_t random8(uint8_t n) { return rand() % n; }
inline uint8_t random8(uint8_t a, uint8_t b) { return a + rand() % (b - a); }
inline uint16_t random16(uint16_t n) { return rand() % n; }
inline uint8_t sin8(uint8_t x) { return 128 + 127 * sin(x * M_PI / 128); }
inline uint8_t beatsin8(uint16_t bpm, uint8_t lo, uint8_t hi) { return lo + (hi - lo) * (0.5 + 0.5 * sin(hostNow * bpm * M_PI / 30000)); }
