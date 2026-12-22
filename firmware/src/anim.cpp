#include "anim.h"
#include <math.h>
#include <string.h>

static const size_t HEAD = 12, RUN = 7;
static const uint8_t LAST_EFFECT = 10, VIDEO = 200;

static bool hasEffects(const uint8_t* d) { return d[3] >= '2'; }
static size_t blockSize(const uint8_t* d) { return hasEffects(d) ? 27 : 20; }

static uint16_t rd16(const uint8_t* p) { return p[0] | (p[1] << 8); }
static uint32_t rd32(const uint8_t* p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

bool animHeader(const uint8_t* d, size_t len, AnimInfo& o) {
    if (len < HEAD || memcmp(d, "OCA", 3) != 0 || d[3] < '1' || d[3] > '3') return false;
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
    const size_t BLOCK = blockSize(d);
    size_t p = HEAD + d[5];
    for (uint16_t b = 0; b < o.blocks; b++) {
        if (len - p < BLOCK) return false;
        uint8_t effect = hasEffects(d) ? d[p + 20] : 0;
        bool video = effect == VIDEO && d[3] >= '3';
        if (effect && ((effect > LAST_EFFECT && !video) || !rd32(d + p + 21) || !rd16(d + p + 25))) return false;
        size_t frames = video ? rd16(d + p + 25) : 0, first = p + BLOCK;
        if (d[p + 8] > 4 || d[p + 9] > 4) return false;
        size_t runs = rd16(d + p + 18);
        p += BLOCK;
        if (len - p < runs * RUN) return false;
        p += runs * RUN;
        if (video) {
            if (len - p < 4) return false;
            size_t cols = rd16(d + p), colors = rd16(d + p + 2);
            p += 4;
            if (!cols || !colors || colors > 256 || len - p < colors * 3 + frames * cols) return false;
            for (size_t k = 0; k < runs; k++) if (rd16(d + first + k * RUN + 2) >= cols) return false;
            p += colors * 3;
            for (size_t k = 0; k < frames * cols; k++) if (d[p + k] >= colors) return false;
            p += frames * cols;
        }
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

// ---- effects: keep in step with sample() in effects.js
struct Effect { uint8_t type; uint32_t u, count; uint32_t size; };

static uint16_t hash(uint32_t a, uint32_t b) {
    uint32_t x = a * 374761393u + b * 668265263u;
    x = (x ^ (x >> 13)) * 1274126177u;
    return x ^ (x >> 16);
}

// How lit one LED is (0-1). Rainbow also replaces its color.
static float sample(const Effect& f, uint32_t p, uint16_t address, CRGB& c) {
    uint32_t u = f.u, s = f.size, d;
    switch (f.type) {
        case 1: return ((u - p) & 65535) < s;
        case 2: { d = (u - p) & 65535; if (d >= s) return 0; float a = 1 - (float)d / s; return a * a; }
        case 3: d = abs((int32_t)p - (int32_t)(u < 32768 ? u * 2 : (65535 - u) * 2)); s >>= 1; return d < s ? 1 - (float)d / s : 0;
        case 4: return p <= u;
        case 5: return u < 32768 ? p <= u * 2 : p > (u - 32768) * 2;
        case 6: return ((u - p * (65536 / s)) & 65535) < 21846;
        case 7: {
            d = (((p * s) >> 16) - u) & 65535; d *= 6;
            uint8_t up = (d & 65535) >> 8, dn = 255 - up;
            switch (d >> 16) {
                case 0: c = CRGB(255, up, 0); break;
                case 1: c = CRGB(dn, 255, 0); break;
                case 2: c = CRGB(0, 255, up); break;
                case 3: c = CRGB(0, dn, 255); break;
                case 4: c = CRGB(up, 0, 255); break;
                default: c = CRGB(255, 0, dn); break;
            }
            return 1;
        }
        case 8:
            d = u + hash(address, 0);
            if (hash(address, f.count + (d >> 16) + 1) >= s) return 0;
            d &= 65535;
            return (d < 32768 ? d : 65535 - d) / 32768.0f;
        case 9: return 0.5f - 0.5f * cosf(u * 3.14159265f / 32768);
        case 10: return u < s;
        default: return 1;
    }
}

void animRender(const uint8_t* d, size_t, uint32_t t, CRGB* leds, uint16_t n) {
    for (uint16_t i = 0; i < n; i++) leds[i] = CRGB(0, 0, 0);
    const size_t BLOCK = blockSize(d);
    uint16_t blocks = rd16(d + 6);
    size_t p = HEAD + d[5];
    for (uint16_t b = 0; b < blocks; b++) {
        const uint8_t* h = d + p;
        uint32_t start = rd32(h), length = rd32(h + 4), inDur = rd32(h + 10), outDur = rd32(h + 14);
        uint16_t runs = rd16(h + 18);
        p += BLOCK + (size_t)runs * RUN;
        const uint8_t* clip = nullptr;
        if (hasEffects(d) && h[20] == VIDEO) {
            clip = d + p;
            p += 4 + rd16(clip + 2) * 3 + (size_t)rd16(h + 25) * rd16(clip);
        }
        if (t < start || t - start >= length) continue;

        float a = 1;
        uint32_t since = t - start, left = length - since;
        if (h[8] && inDur && since < inDur) a = min(a, ease(h[8], (float)since / inDur));
        if (h[9] && outDur && left < outDur) a = min(a, ease(h[9], (float)left / outDur));
        if (a <= 0) continue;

        const uint8_t* r = h + BLOCK;
        if (clip) {
            size_t cols = rd16(clip), frame = (since / rd32(h + 21)) % rd16(h + 25);
            const uint8_t* colors = clip + 4;
            const uint8_t* row = colors + rd16(clip + 2) * 3 + frame * cols;
            for (uint16_t k = 0; k < runs; k++, r += RUN) {
                uint16_t i = rd16(r);
                if (i >= n) continue;
                const uint8_t* c = colors + row[rd16(r + 2)] * 3;
                leds[i] = CRGB(mix(leds[i].r, c[0], a), mix(leds[i].g, c[1], a), mix(leds[i].b, c[2], a));
            }
            continue;
        }
        if (hasEffects(d) && h[20]) {
            uint32_t cycle = rd32(h + 21);
            Effect f = { h[20], (uint32_t)((uint64_t)(since % cycle) * 65536 / cycle), since / cycle, rd16(h + 25) };
            for (uint16_t k = 0; k < runs; k++, r += RUN) {
                uint16_t i = rd16(r);
                if (i >= n) continue;
                CRGB c(r[4], r[5], r[6]);
                float e = a * sample(f, rd16(r + 2), i, c);
                if (e > 0) leds[i] = CRGB(mix(leds[i].r, c.r, e), mix(leds[i].g, c.g, e), mix(leds[i].b, c.b, e));
            }
            continue;
        }
        for (uint16_t k = 0; k < runs; k++, r += RUN) {
            uint32_t from = rd16(r), to = from + rd16(r + 2);
            if (to > n) to = n;
            for (uint32_t i = from; i < to; i++) {
                leds[i] = CRGB(mix(leds[i].r, r[4], a), mix(leds[i].g, r[5], a), mix(leds[i].b, r[6], a));
            }
        }
    }
}
