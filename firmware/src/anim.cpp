#include "anim.h"
#include <string.h>

static const size_t HEAD = 12, BLOCK = 20, RUN = 7;

static uint16_t rd16(const uint8_t* p) { return p[0] | (p[1] << 8); }
static uint32_t rd32(const uint8_t* p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

bool animHeader(const uint8_t* d, size_t len, AnimInfo& o) {
    if (len < HEAD || memcmp(d, "OCA1", 4) != 0) return false;
    uint8_t nameLen = d[5];
    if (nameLen == 0 || nameLen > 32 || len < HEAD + nameLen) return false;
    o.loop = d[4] & 1;
    o.blocks = rd16(d + 6);
    o.duration = rd32(d + 8);
    memcpy(o.name, d + HEAD, nameLen);
    o.name[nameLen] = 0;
    // The name goes into JSON messages, so no control characters.
    for (uint8_t i = 0; i < nameLen; i++) if ((uint8_t)o.name[i] < 32 || o.name[i] == 127) return false;
    return o.duration > 0;
}

bool animParse(const uint8_t* d, size_t len, AnimInfo& o) {
    if (!animHeader(d, len, o)) return false;
    size_t p = HEAD + d[5];
    for (uint16_t b = 0; b < o.blocks; b++) {
        if (len - p < BLOCK) return false;
        if (d[p + 8] > 4 || d[p + 9] > 4) return false;
        size_t runs = rd16(d + p + 18);
        p += BLOCK;
        if (len - p < runs * RUN) return false;
        p += runs * RUN;
    }
    return p == len;
}

static float ease(uint8_t type, float t) {
    switch (type) {
        case 2: return t * t;
        case 3: return t * (2 - t);
        case 4: return t < 0.5f ? 2 * t * t : -1 + (4 - 2 * t) * t;
        default: return t;
    }
}

static uint8_t mix(uint8_t a, uint8_t b, float t) {
    return (uint8_t)(a + ((float)b - a) * t + 0.5f);
}

void animRender(const uint8_t* d, size_t, uint32_t t, CRGB* leds, uint16_t n) {
    for (uint16_t i = 0; i < n; i++) leds[i] = CRGB(0, 0, 0);
    uint16_t blocks = rd16(d + 6);
    size_t p = HEAD + d[5];
    for (uint16_t b = 0; b < blocks; b++) {
        const uint8_t* h = d + p;
        uint32_t start = rd32(h), length = rd32(h + 4), inDur = rd32(h + 10), outDur = rd32(h + 14);
        uint16_t runs = rd16(h + 18);
        p += BLOCK + (size_t)runs * RUN;
        if (t < start || t - start >= length) continue;

        float a = 1;
        uint32_t since = t - start, left = length - since;
        if (h[8] && inDur && since < inDur) a = min(a, ease(h[8], (float)since / inDur));
        if (h[9] && outDur && left < outDur) a = min(a, ease(h[9], (float)left / outDur));
        if (a <= 0) continue;

        const uint8_t* r = h + BLOCK;
        for (uint16_t k = 0; k < runs; k++, r += RUN) {
            uint32_t from = rd16(r), to = from + rd16(r + 2);
            if (to > n) to = n;
            for (uint32_t i = from; i < to; i++) {
                leds[i] = CRGB(mix(leds[i].r, r[4], a), mix(leds[i].g, r[5], a), mix(leds[i].b, r[6], a));
            }
        }
    }
}
