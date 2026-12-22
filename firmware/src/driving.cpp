#include "driving.h"

struct Debounced {
    bool stable = false, last = false;
    uint32_t since = 0;
    // Returns true when the settled value has just changed.
    bool update(uint32_t now, bool raw) {
        if (raw != last) { last = raw; since = now; }
        if (last != stable && now - since >= DEBOUNCE_MS) { stable = last; return true; }
        return false;
    }
};

struct Blinker {
    Debounced in;
    bool active = false;
    uint32_t start = 0, until = 0, pressed = 0;
};

static Blinker side[2];     // 0 = left, 1 = right
static Debounced brake;
static uint32_t brakeStart = 0;
static uint32_t bootAt = 0;
static bool startupDone = false;

void drivingBegin(uint32_t now) {
    side[0] = side[1] = Blinker();
    brake = Debounced();
    bootAt = now;
    startupDone = false;
}

void drivingInputs(uint32_t now, const DriveInputs& raw, const DrivingConfig& cfg) {
    const bool level[2] = { raw.left, raw.right };
    bool changed[2];
    for (int i = 0; i < 2; i++) changed[i] = side[i].in.update(now, level[i]);

    for (int i = 0; i < 2; i++) {
        Blinker& b = side[i];
        Blinker& other = side[1 - i];
        if (changed[i] && b.in.stable) {
            b.pressed = now;
            // Signalling the other way ends a one-touch run. Hazards press both
            // sides together, so a near-simultaneous press leaves it alone.
            if (other.active && !other.in.stable && now - other.pressed > 150) other.active = false;
            if (!b.active) {
                b.active = true;
                // Keep hazards in step with each other.
                b.start = other.active ? other.start : now;
                b.until = b.start + (uint32_t)cfg.blinkerCycles * BLINK_PERIOD_MS;
            } else {
                // The car's flasher pulses the wire for as long as the stalk is
                // held: each pulse keeps us going, finishing on a whole cycle.
                uint32_t next = b.start + ((now - b.start) / BLINK_PERIOD_MS + 3) * BLINK_PERIOD_MS;
                if ((int32_t)(next - b.until) > 0) b.until = next;
            }
        }
        if (b.active && !b.in.stable) {
            if (!cfg.oneTouchBlinker || (int32_t)(now - b.until) >= 0) b.active = false;
        }
    }

    if (brake.update(now, raw.brake) && brake.stable) brakeStart = now;
}

bool drivingStartup(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg) {
    uint32_t elapsed = now - bootAt;
    if (startupDone || cfg.startupAnim == STARTUP_NONE || elapsed >= STARTUP_MS) {
        startupDone = true;
        return false;
    }
    float progress = (float)elapsed / STARTUP_MS;
    switch (cfg.startupAnim) {
        case STARTUP_FADE:
            fill_solid(leds, n, cfg.drlColor);
            for (uint16_t i = 0; i < n; i++) leds[i].nscale8((uint8_t)(progress * 255));
            break;
        case STARTUP_SEQUENTIAL: {
            uint16_t lit = progress * n;
            for (uint16_t i = 0; i < n; i++) leds[i] = i < lit ? cfg.drlColor : CRGB(0, 0, 0);
            break;
        }
        case STARTUP_FLASH:
            fill_solid(leds, n, (int)(progress * 12) % 2 ? cfg.drlColor : CRGB(0, 0, 0));
            break;
        default:
            fill_rainbow(leds, n, (uint8_t)(progress * 255), 7);
            break;
    }
    return true;
}

void drivingDrl(CRGB* leds, uint16_t n, const DrivingConfig& cfg) {
    if (cfg.drlStyle == DRL_OFF) { fill_solid(leds, n, CRGB(0, 0, 0)); return; }
    fill_solid(leds, n, cfg.drlColor);
    if (cfg.drlStyle == DRL_BREATHING) {
        uint8_t v = beatsin8(30, 60, 255);
        for (uint16_t i = 0; i < n; i++) leds[i].nscale8(v);
    }
}

static void drawBlinker(CRGB* leds, uint16_t count, uint32_t elapsed, const DrivingConfig& cfg) {
    float phase = (float)(elapsed % BLINK_PERIOD_MS) / BLINK_PERIOD_MS;
    if (cfg.blinkerStyle == BLINKER_CHASE) {
        int pos = phase * count;
        for (int i = 0; i < count; i++) {
            int d = abs(i - pos);
            leds[i] = cfg.blinkerColor;
            leds[i].nscale8(d < 4 ? 255 - d * 60 : 0);
        }
        return;
    }
    // Sequential fills over the first 70% and holds, so the last LED is seen.
    uint16_t lit = cfg.blinkerStyle == BLINKER_STANDARD
        ? (phase < 0.5f ? count : 0)
        : (uint16_t)min((float)count, phase / 0.7f * count + 1);
    for (uint16_t i = 0; i < count; i++) leds[i] = i < lit ? cfg.blinkerColor : CRGB(0, 0, 0);
}

void drivingSignals(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg) {
    if (brake.stable) {
        uint32_t e = now - brakeStart;
        // Three quick flashes in 300ms, starting lit, then solid.
        bool dark = cfg.brakeFlash && e < 300 && (e / 50) % 2 == 1;
        fill_solid(leds, n, dark ? CRGB(0, 0, 0) : cfg.brakeColor);
    }
    uint16_t half = n / 2;
    if (side[0].active) drawBlinker(leds, half, now - side[0].start, cfg);
    if (side[1].active) drawBlinker(leds + half, n - half, now - side[1].start, cfg);
}
