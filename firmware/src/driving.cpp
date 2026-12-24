#include "driving.h"
#include "outputs.h"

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
static Debounced brake, reverse;
static uint32_t brakeStart = 0;
static uint32_t bootAt = 0;
static bool startupDone = false;

void drivingBegin(uint32_t now) {
    side[0] = side[1] = Blinker();
    brake = Debounced();
    reverse = Debounced();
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
    reverse.update(now, raw.reverse);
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

CRGB drivingDrl(const DrivingConfig& cfg) {
    if (cfg.drlStyle == DRL_OFF) return CRGB(0, 0, 0);
    CRGB c = cfg.drlColor;
    if (cfg.drlStyle == DRL_BREATHING) c.nscale8(beatsin8(30, 60, 255));
    return c;
}

// LED i of a blinker of n, sweeping from 0 upwards.
static CRGB blinkerAt(uint16_t i, uint16_t n, uint32_t elapsed, const DrivingConfig& cfg) {
    float phase = (float)(elapsed % BLINK_PERIOD_MS) / BLINK_PERIOD_MS;
    CRGB c = cfg.blinkerColor;
    if (cfg.blinkerStyle == BLINKER_CHASE) {
        int d = abs((int)i - (int)(phase * n));
        c.nscale8(d < 4 ? 255 - d * 60 : 0);
        return c;
    }
    // Sequential fills over the first 70% and holds, so the last LED is seen.
    bool on = cfg.blinkerStyle == BLINKER_STANDARD ? phase < 0.5f : i < phase / 0.7f * n + 1;
    return on ? c : CRGB(0, 0, 0);
}

// Does the lap run towards the outside (or the back) on this side of the car?
static bool sweepsForward(uint8_t side, bool left) {
    switch (side) {
        case SIDE_FRONT: return !left;     // the lap goes left to right here
        case SIDE_REAR:  return left;      // and right to left here
        case SIDE_LEFT:  return false;     // and forwards here, so sweep the other way
        default:         return true;
    }
}

void drivingSignals(uint32_t now, CRGB* leds, uint16_t n, const Settings& s) {
    const DrivingConfig& cfg = s.driving;
    bool braking = brake.stable;
    // Three quick flashes in 300ms, starting lit, then solid.
    uint32_t e = now - brakeStart;
    CRGB stop = cfg.brakeFlash && e < 300 && (e / 50) % 2 == 1 ? CRGB(0, 0, 0) : cfg.brakeColor;

    // Reverse is the lowest of the signals; brake and blinkers go over it.
    if (reverse.stable) for (uint8_t o = 0; o < OUTPUTS; o++) {
        if (s.out[o].jobs & JOB_REVERSE) fill_solid(leds + outputsFirst(o), s.out[o].leds, CRGB(255, 255, 255));
    }

    uint8_t given = 0;
    for (uint8_t o = 0; o < OUTPUTS; o++) if (s.out[o].leds) given |= s.out[o].jobs & (JOB_LEFT | JOB_RIGHT | JOB_BRAKE);
    if (!given) {
        // No jobs handed out: every LED brakes, and each half of them blinks its way.
        if (braking) fill_solid(leds, n, stop);
        uint16_t half = n / 2;
        if (side[0].active) for (uint16_t i = 0; i < half; i++) leds[i] = blinkerAt(i, half, now - side[0].start, cfg);
        if (side[1].active) for (uint16_t i = half; i < n; i++) leds[i] = blinkerAt(i - half, n - half, now - side[1].start, cfg);
        return;
    }
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = s.out[o];
        if (braking && (p.jobs & JOB_BRAKE)) for (uint16_t i = 0; i < p.leds; i++) leds[outputLed(s, o, i)] = stop;
        bool both = (p.jobs & JOB_LEFT) && (p.jobs & JOB_RIGHT);
        for (int w = 0; w < 2; w++) {                    // 0 = left, 1 = right
            if (!side[w].active || !(p.jobs & (w ? JOB_RIGHT : JOB_LEFT))) continue;
            uint16_t from = 0, count = p.leds;
            bool up = sweepsForward(p.side, w == 0);
            if (both) {
                // One bar across the car: from the middle outwards.
                uint16_t half = p.leds / 2;
                bool low = (p.side == SIDE_REAR) == (w == 1);      // is this way the first half?
                from = low ? 0 : half; count = low ? half : p.leds - half; up = !low;
            }
            for (uint16_t i = 0; i < count; i++) leds[outputLed(s, o, from + (up ? i : count - 1 - i))] = blinkerAt(i, count, now - side[w].start, cfg);
        }
    }
}
