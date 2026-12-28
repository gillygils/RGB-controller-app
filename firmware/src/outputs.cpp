#include "outputs.h"

static uint16_t first[OUTPUTS];
static MainLed strip[MAX_LEDS];
static uint16_t stripLen = 0;
static bool placed = false;
static uint32_t layout = 0;

uint16_t outputsFirst(uint8_t out) { return first[out]; }
uint16_t mainCount() { return stripLen; }
const MainLed& mainLed(uint16_t i) { return strip[i]; }
bool outputsPlaced() { return placed; }
uint32_t outputsLayout() { return layout; }

static bool withFriends(const Settings& s) { return s.syncOn && s.syncCode; }
static bool forLooks(const Output& p) { return (p.jobs & (JOB_GLOW | JOB_DRL)) && !(p.jobs & JOB_SIGNALS); }

bool outputJoins(const Settings& s, uint8_t o) { return s.show || !withFriends(s) || forLooks(s.out[o]); }

bool outputHasDrl(const Settings& s, uint8_t o) {
    if (!(s.out[o].jobs & JOB_DRL) || s.driving.drlStyle == DRL_OFF || s.out[o].look.name[0]) return false;
    if (s.show) return !s.look.name[0] && !s.anim[0];
    return !(withFriends(s) && forLooks(s.out[o]) && s.look.name[0]);      // gives way to the group's scene
}

bool outputHasTail(const Settings& s, uint8_t o) {
    return (s.out[o].jobs & JOB_BRAKE) && s.tailStyle != TAIL_OFF && !s.out[o].look.name[0] && !(s.show && (s.look.name[0] || s.anim[0]));
}

uint16_t outputLed(const Settings& s, uint8_t o, uint16_t i) {
    return first[o] + (s.out[o].flip ? s.out[o].leds - 1 - i : i);
}

void outputsBuild(const Settings& s) {
    uint16_t at = 0;
    placed = false;
    layout = 2166136261u;
    uint8_t order[OUTPUTS];                  // along their side; by number where that is the same
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = s.out[o];
        for (uint16_t v : { p.leds, (uint16_t)p.jobs, (uint16_t)p.side, (uint16_t)p.flip, (uint16_t)s.spot[o] }) layout = (layout ^ v) * 16777619u;
        uint8_t k = o;
        for (; k && s.spot[order[k - 1]] > s.spot[o]; k--) order[k] = order[k - 1];
        order[k] = o;
        first[o] = at;
        at += s.out[o].leds;
        if (s.out[o].leds && s.out[o].side) placed = true;
    }
    stripLen = 0;
    // Front, right, rear, left, and last the ones without a side.
    for (uint8_t k = 1; k <= SIDE_COUNT; k++) {
        uint8_t side = k % SIDE_COUNT;
        uint32_t total = 0, seen = 0;
        for (uint8_t o = 0; o < OUTPUTS; o++) if (s.out[o].side == side) total += s.out[o].leds;
        for (uint8_t k = 0; k < OUTPUTS; k++) {
            uint8_t o = side ? order[k] : k;
            const Output& p = s.out[o];
            if (p.side != side || !p.leds) continue;
            // The strip is only used while a scene plays, whatever plays right now.
            bool holds = !s.show && ((s.tailStyle != TAIL_OFF && (p.jobs & JOB_BRAKE))
                || (s.driving.drlStyle != DRL_OFF && (p.jobs & JOB_DRL) && !(withFriends(s) && forLooks(p))));
            bool own = p.look.name[0] || holds || !outputJoins(s, o);
            for (uint16_t i = 0; i < p.leds; i++, seen++) {
                if (own) continue;
                strip[stripLen++] = { outputLed(s, o, i), side, (uint16_t)((seen * 2 + 1) * 512 / total) };
            }
        }
    }
}

bool outputBoosts(const Settings& s, uint8_t o) { return (s.boost >> o & 1) && s.out[o].type == LED_RGBW; }

void outputsPack(const CRGB* leds, const uint8_t* extra, uint16_t n, const char* order, CRGB* out) {
    memset((void*)out, 0, packedCount(n) * sizeof(CRGB));
    for (uint16_t i = 0; i < n; i++) {
        CRGB c = leds[i];
        uint8_t white = min(c.r, min(c.g, c.b));
        for (uint8_t k = 0; k < 4; k++) {
            uint8_t v = k == 3 ? min(255, white + extra[i]) : order[k] == 'R' ? c.r : (order[k] == 'G' ? c.g : c.b) - white;
            uint16_t at = i * 4 + k;
            CRGB& to = out[at / 3];
            (at % 3 == 0 ? to.g : at % 3 == 1 ? to.r : to.b) = v;      // the order they leave in
        }
    }
}

// ---- power
struct Draw { uint8_t r, g, b, w, dark; };       // milliwatts per LED at full
static const Draw DRAW[LED_TYPE_COUNT] = {
    { 80, 55, 75, 0, 5 },        // WS2812B
    { 90, 70, 90, 100, 5 },      // SK6812 RGBW
    { 108, 108, 108, 0, 24 },    // SK6813HV: 9mA per color and 2mA idle, at 12V
};

CRGB outputCorrection(uint8_t type) {
    // RGBW makes white with its own white chip, which this would tint.
    return type == LED_RGBW ? CRGB(255, 255, 255) : CRGB(255, 176, 240);
}

// What the LEDs take at full brightness, in mW for the 5V and the 12V supply.
// With `level`: only those the car needs, or only the others.
static void power(const Settings& s, const CRGB* leds, const uint8_t* extra, float lit[2], float dark[2], const uint8_t* level = nullptr, bool needed = false) {
    lit[0] = lit[1] = dark[0] = dark[1] = 0;
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = s.out[o];
        const Draw& d = DRAW[p.type];
        CRGB c = outputCorrection(p.type);
        uint32_t r = 0, g = 0, b = 0, w = 0;
        for (uint16_t i = 0; i < p.leds; i++) {
            if (level && (level[first[o] + i] >= 128) != needed) continue;
            CRGB x = leds[first[o] + i];
            uint8_t white = p.type == LED_RGBW ? min(x.r, min(x.g, x.b)) : 0;
            r += outputBoosts(s, o) ? x.r : x.r - white; g += x.g - white; b += x.b - white; w += min(255, white + extra[first[o] + i]);
        }
        uint8_t supply = p.type == LED_RGB12;
        lit[supply] += ((float)r * d.r * c.r + (float)g * d.g * c.g + (float)b * d.b * c.b) / (255.0f * 255.0f) + (float)w * d.w / 255.0f;
        dark[supply] += (uint32_t)p.leds * d.dark;
    }
}

void outputsShare(const Settings& s, CRGB* leds, const uint8_t* white, const uint8_t* level, uint8_t brightness) {
    float need[2], rest[2], dark[2], allow[2] = { s.maxMa * 5.0f, s.maxMa12 * 12.0f };
    power(s, leds, white, need, dark, level, true);
    power(s, leds, white, rest, dark, level, false);
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        bool v = s.out[o].type == LED_RGB12;
        float room = (allow[v] - dark[v]) * 100 / max(brightness, (uint8_t)1) - need[v];
        if (need[v] <= 0 || rest[v] <= room) continue;
        uint8_t k = room > 0 ? (uint8_t)(255 * room / rest[v]) : 0;
        for (uint16_t i = first[o], to = i + s.out[o].leds; i < to; i++) if (level[i] < 128) leds[i].nscale8(k);
    }
}

void outputsLimit(const Settings& s, const CRGB* leds, const uint8_t* white, uint8_t brightness, uint8_t scale[OUTPUTS]) {
    float lit[2], dark[2];
    power(s, leds, white, lit, dark);
    float allow[2] = { s.maxMa * 5.0f, s.maxMa12 * 12.0f }, k[2];
    for (int v = 0; v < 2; v++) {
        float want = lit[v] * brightness / 100, room = allow[v] - dark[v];
        k[v] = want <= room || want <= 0 ? 1 : max(room / want, 0.02f);
    }
    for (uint8_t o = 0; o < OUTPUTS; o++) scale[o] = (uint8_t)(255 * k[s.out[o].type == LED_RGB12]);
}
