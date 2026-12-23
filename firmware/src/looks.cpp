#include "looks.h"

// Keep in step with sampler() in looks.js. Whole numbers only, so that the
// previews in the app match the LEDs.

static uint16_t hash(uint32_t a, uint32_t b) {
    uint32_t x = a * 374761393u + b * 668265263u;
    x = (x ^ (x >> 13)) * 1274126177u;
    return x ^ (x >> 16);
}
static uint32_t tri(uint32_t x) { return x < 32768 ? x * 2 : (65535 - x) * 2; }
static uint32_t sqr(uint32_t v) { return (v * v) >> 16; }
static uint32_t wave(uint32_t x) {
    uint32_t t = tri(x & 65535), q = (t * t) >> 16;
    return min((uint32_t)65535, (uint32_t)(((uint64_t)q * (196608 - 2 * t)) >> 16));
}
static int32_t noise(uint64_t x, uint32_t seed) {
    uint32_t i = x >> 8, f = x & 255, s = (f * f * (768 - 2 * f)) >> 16;
    int32_t a = hash(i, seed), b = hash(i + 1, seed);
    return a + (((b - a) * (int32_t)s) >> 8);
}
static CRGB mix(CRGB a, CRGB b, uint32_t v) {
    int32_t w = v + (v >> 15);
    return CRGB(a.r + (((b.r - a.r) * w) >> 16), a.g + (((b.g - a.g) * w) >> 16), a.b + (((b.b - a.b) * w) >> 16));
}
static CRGB brighter(CRGB a, CRGB b) { return CRGB(max(a.r, b.r), max(a.g, b.g), max(a.b, b.b)); }
static uint32_t gap(uint32_t a, uint32_t b) { return a > b ? a - b : b - a; }

bool lookValid(const Look& l) {
    return l.fx >= 1 && l.fx <= LOOK_COUNT && l.count >= 1 && l.count <= LOOK_COLORS &&
           l.size >= 1 && l.size <= 100 && l.cycle >= 20;
}

struct Palette {
    const CRGB* col; uint8_t nc; CRGB bg; bool hard;
    CRGB pick(uint32_t i) const { return col[i % nc]; }
    CRGB around(uint32_t x) const {
        uint32_t y = (x & 65535) * nc, i = y >> 16;
        return hard ? col[i] : mix(col[i], col[(i + 1) % nc], y & 65535);
    }
    CRGB ramp(uint32_t v) const {
        if (nc == 1) return mix(bg, col[0], v);
        uint32_t y = v * (nc - 1), i = y >> 16;
        return mix(col[i], col[i + 1], y & 65535);
    }
};

// Fades c in over the background: full at distance 0, gone at distance s.
static CRGB tail(const Palette& P, CRGB c, uint32_t d, uint32_t s) {
    return d < s ? mix(P.bg, c, sqr(65535 - d * 65535 / s)) : P.bg;
}

static CRGB pixel(const Look& l, const Palette& P, uint32_t i, uint32_t n, uint32_t c, uint32_t level) {
    uint32_t k = i, m = n, cycle = l.cycle, size = l.size;
    if (l.flags & LOOK_MIRROR) { m = (n + 1) >> 1; k = min(i, n - 1 - i); }
    if (l.flags & LOOK_REV) k = m - 1 - k;
    uint32_t p = k * 65536 / m, one = (65536 + m - 1) / m;
    uint32_t count = c / cycle, u = (uint64_t)(c % cycle) * 65536 / cycle;
    uint64_t t8 = (uint64_t)c * 256 / cycle;
    uint32_t s = min((uint32_t)65535, max(size * 655, one)), d, v, h, w, q, slot;

    switch (l.fx) {
        case 1: return P.col[0];
        case 2: return P.around(p * size / 25 + 65536 - u);
        case 3: return mix(P.bg, P.pick(count), 2000 + (uint32_t)(((uint64_t)sqr(tri(u)) * 63535) >> 16));
        case 4: return ((u - p) & 65535) < s ? P.pick(count + (p <= u)) : P.bg;
        case 5: return tail(P, P.pick(count + (p <= u)), (u - p) & 65535, s);
        case 6: return brighter(tail(P, P.pick(0), (u - p) & 65535, s), tail(P, P.pick(1), (u + p) & 65535, s));
        case 7: return tail(P, P.pick(count), gap(p, tri(u)), max(s >> 1, one));
        case 8: return P.pick(p <= u ? count + 1 : count);
        case 9: return ((u - p * (65536 / min((uint32_t)32768, max(s, one * 3)))) & 65535) < 21846 ? P.pick(count) : P.bg;
        case 10:
            d = u + hash(k, 0); slot = count + (d >> 16) + 1;
            return hash(k, slot) < s ? mix(P.bg, P.pick(hash(k, slot + 7777)), tri(d & 65535)) : P.bg;
        case 11: return u < size * 655 ? P.pick(count) : P.bg;
        case 12:
            h = p >= 32768; q = u >> 12;
            return (q >> 3) == h && (q & 7) < 6 && !(q & 1) ? P.pick(h) : P.bg;
        case 13:
            q = p * size / 2560;
            v = noise(q + t8, 1) * 5 + noise(q * 2 + t8 * 3, 2) * 3;
            return P.ramp(min((uint32_t)65535, v >> 3));
        case 14:
            q = p * size / 40;
            return P.ramp((wave(q + u) + wave(q * 5 / 3 + 131072 - 2 * u)) >> 1);
        case 15:
            h = k / max((uint32_t)1, (m * size + 50) / 100);
            d = u + hash(h, 0);
            return P.pick(hash(h, count + (d >> 16) + 1));
        case 16: {
            CRGB out = P.bg;
            for (uint32_t j = 0; j < 3; j++) {
                w = cycle * (3 + j) / 3;
                uint64_t at = (uint64_t)c + (((uint64_t)hash(j, 9) * w) >> 16);
                q = (uint64_t)(at % w) * 65536 / w;
                out = brighter(out, tail(P, P.pick(j), (q - p) & 65535, s));
            }
            return out;
        }
        case 17: return (u < 32768 ? p <= u * 2 : p > (u - 32768) * 2) ? P.pick(count) : P.bg;
        case 18:
            h = ((uint64_t)tri(u) * (65536 - s)) >> 16;
            return p >= h && p < h + s ? P.pick(count * 2 + (u >> 15)) : P.bg;
        case 19:
            d = gap(u, 4000); v = d < 4000 ? 65535 - d * 65535 / 4000 : 0;
            d = gap(u, 15000); if (d < 6000) v = max(v, 45000 - d * 45000 / 6000);
            return mix(P.bg, P.pick(0), v);
        case 20:
            v = 22000 + (noise(t8 * 4, 3) >> 2) + (noise(t8 * 5 + k * 90, 4) >> 2);
            return mix(P.bg, P.pick(hash(k, 1)), min((uint32_t)65535, v));
        case 21:
            if (hash(count, 5) >= size * 655) return P.bg;
            return gap(p, hash(count, 6)) < 14000 && (u < 5000 || (u > 9000 && u < 12000) || (u > 16000 && u < 26000)) ? P.pick(count) : P.bg;
        case 22: slot = c / 60; return hash(k, slot) < size * 80 ? P.pick(hash(k, slot + 99)) : P.bg;
        case 23:
            d = gap(gap(p, hash(count, 8)), u); w = max(s >> 1, one * 2);
            return d < w ? mix(P.bg, P.pick(count), ((uint64_t)(65535 - (uint64_t)d * 65535 / w) * (65535 - u)) >> 16) : P.bg;
        case 24: {
            w = max((uint32_t)3, size >> 2); h = (p * w) >> 16;
            uint32_t j = (u * w) >> 16; q = (u * w) & 65535;
            return h >= w - j || h == (q * (w - j)) >> 16 ? P.pick(count) : P.bg;
        }
        case 25: return P.around(p < 32768 ? u : u + 32768);
        case 26: return p <= level ? P.ramp(p) : P.bg;
        case 27:
            d = gap(p, 32768) * 2; h = u < 56000 ? 65535 : 65535 - tri((u - 56000) * 65535 / 9536);
            return d <= h ? P.pick(count) : P.bg;
    }
    return CRGB(0, 0, 0);
}

void lookDraw(const Look& l, CRGB* leds, uint16_t n, uint32_t c, uint16_t level, uint16_t first, uint16_t total, bool flip) {
    bool hasBg = (l.flags & LOOK_BG) && l.count > 1;
    Palette P = { l.colors, (uint8_t)(hasBg ? l.count - 1 : l.count), hasBg ? l.colors[l.count - 1] : CRGB(0, 0, 0), (l.flags & LOOK_HARD) != 0 };
    for (uint16_t i = 0; i < n; i++) leds[flip ? n - 1 - i : i] = pixel(l, P, first + i, total, c, level);
}
