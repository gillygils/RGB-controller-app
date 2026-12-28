#include "driving.h"
#include "outputs.h"
#include "anim.h"
#include "signals.h"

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
    uint32_t start = 0, until = 0, pressed = 0, ended = 0;
    bool back = false;       // the switchback is still to come, or playing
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

static bool customBlinker(const Settings& s) { return s.driving.blinkerStyle == BLINKER_CUSTOM && signalLength(SIGNAL_BLINKER); }

static void end(Blinker& b, uint32_t now) { b.active = false; b.ended = now; b.back = true; }

void drivingInputs(uint32_t now, const DriveInputs& raw, const Settings& s) {
    const DrivingConfig& cfg = s.driving;
    const uint32_t period = customBlinker(s) ? signalLength(SIGNAL_BLINKER) : BLINK_PERIOD_MS;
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
            if (other.active && !other.in.stable && now - other.pressed > 150) end(other, now);
            if (!b.active) {
                b.active = true;
                // Keep hazards in step with each other.
                b.start = other.active ? other.start : now;
                b.until = b.start + (uint32_t)cfg.blinkerCycles * period;
            } else {
                // The car's flasher pulses the wire for as long as the stalk is
                // held: each pulse keeps us going for a second, to the end of a cycle.
                uint32_t next = b.start + ((now - b.start + 1000) / period + 1) * period;
                if ((int32_t)(next - b.until) > 0) b.until = next;
            }
        }
        if (b.active && !b.in.stable) {
            if (!cfg.oneTouchBlinker || (int32_t)(now - b.until) >= 0) end(b, now);
        }
    }

    if (brake.update(now, raw.brake) && brake.stable) brakeStart = now;
    reverse.update(now, raw.reverse);
}

bool drivingStartup(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg) {
    uint32_t elapsed = now - bootAt;
    bool own = cfg.startupAnim == STARTUP_CUSTOM && signalLength(SIGNAL_STARTUP);
    if (startupDone || cfg.startupAnim == STARTUP_NONE || elapsed >= (own ? signalLength(SIGNAL_STARTUP) : STARTUP_MS)) {
        startupDone = true;
        return false;
    }
    if (own) {
        memcpy((void*)leds, signalFrame(SIGNAL_STARTUP, elapsed, n), n * sizeof(CRGB));
        return true;
    }
    float progress = (float)elapsed / STARTUP_MS;
    switch (cfg.startupAnim) {
        case STARTUP_FADE:
            fill_solid(leds, n, cfg.drlColor);
            for (uint16_t i = 0; i < n; i++) leds[i].nscale8((uint8_t)(progress * 255));
            break;
        case STARTUP_CUSTOM:             // ours is missing or no longer fits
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
static CRGB blinkerAt(uint16_t i, uint16_t n, uint32_t elapsed, CRGB c, const DrivingConfig& cfg) {
    float phase = (float)(elapsed % BLINK_PERIOD_MS) / BLINK_PERIOD_MS;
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

// Has any output been given a job? Until then every LED brakes, and each half
// of them blinks its way.
static bool jobsGiven(const Settings& s) {
    for (const Output& p : s.out) if (p.leds && p.jobs) return true;
    return false;
}
static bool atRear(const Output& p) { return p.side == SIDE_REAR || (p.jobs & JOB_BRAKE); }

// The LEDs of one output that blink one way (0 = left, 1 = right).
struct Part {
    uint16_t from, count;
    bool up;                                 // does the lap run the way they sweep?
    uint8_t out;
    bool all;                                // no jobs given: plain addresses
    uint16_t led(const Settings& s, uint16_t i) const {
        return all ? from + i : outputLed(s, out, from + (up ? i : count - 1 - i));
    }
};
static bool blinkerPart(const Settings& s, bool given, uint8_t o, int w, Part& p) {
    if (!given) {                            // one part for each way, handed out with output 1
        uint16_t half = s.leds / 2;
        p = { (uint16_t)(w ? half : 0), (uint16_t)(w ? s.leds - half : half), true, 0, true };
        return o == 0;
    }
    const Output& out = s.out[o];
    if (!out.leds || !(out.jobs & (w ? JOB_RIGHT : JOB_LEFT))) return false;
    p = { 0, out.leds, sweepsForward(out.side, w == 0), o, false };
    if ((out.jobs & JOB_LEFT) && (out.jobs & JOB_RIGHT)) {
        // One bar across the car: from the middle outwards.
        uint16_t half = out.leds / 2;
        bool low = (out.side == SIDE_REAR) == (w == 1);      // is this way the first half?
        p.from = low ? 0 : half; p.count = low ? half : out.leds - half; p.up = !low;
    }
    return true;
}

static CRGB dimmed(CRGB c, uint8_t level) { return c.nscale8(level); }

void drivingTail(uint32_t now, CRGB* leds, uint8_t* level, uint16_t n, const Settings& s) {
    if (s.tailStyle == TAIL_OFF) return;
    uint32_t ms = s.tailStyle == TAIL_CUSTOM ? signalLength(SIGNAL_TAIL) : 0;
    const CRGB* own = ms ? signalFrame(SIGNAL_TAIL, now % ms, n) : nullptr;
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        if (!outputHasTail(s, o)) continue;
        for (uint16_t i = outputsFirst(o), to = i + s.out[o].leds; i < to; i++) {
            leds[i] = own ? dimmed(RED, signalLevel(own[i])) : RED;
            level[i] = s.tailLevel | 128;
        }
    }
}

void drivingBack(uint32_t now, CRGB* leds, uint16_t n, const Settings& s) {
    uint32_t ms = s.back ? signalLength(SIGNAL_BACK) : 0;
    if (!ms) return;
    // Without one-touch we follow the car's flasher, and each pause between two
    // flashes looks like the end. Stay dark until it has really stopped.
    uint32_t wait = s.driving.oneTouchBlinker ? 0 : 700;
    bool given = jobsGiven(s);
    for (int w = 0; w < 2; w++) {
        if (side[w].active || !side[w].back) continue;
        uint32_t t = now - side[w].ended;
        if (t >= wait + ms) { side[w].back = false; continue; }
        const CRGB* mask = t < wait ? nullptr : signalFrame(SIGNAL_BACK, t - wait, n);
        Part p;
        for (uint8_t o = 0; o < OUTPUTS; o++) {
            if (!blinkerPart(s, given, o, w, p) || (given && atRear(s.out[o]))) continue;
            for (uint16_t i = 0; i < p.count; i++) {
                uint16_t a = p.led(s, i);
                leds[a] = dimmed(leds[a], mask ? signalLevel(mask[a]) : 0);
            }
        }
    }
}

void drivingSignals(uint32_t now, CRGB* leds, uint8_t* white, uint8_t* level, uint16_t n, const Settings& s) {
    const DrivingConfig& cfg = s.driving;
    bool given = jobsGiven(s);

    // Reverse is the lowest of the signals; brake and blinkers go over it.
    if (reverse.stable) for (uint8_t o = 0; o < OUTPUTS; o++) {
        if (!(s.out[o].jobs & JOB_REVERSE)) continue;
        fill_solid(leds + outputsFirst(o), s.out[o].leds, CRGB(255, 255, 255));
        memset(level + outputsFirst(o), SIGNAL_LEVEL, s.out[o].leds);
    }

    if (brake.stable) {
        // Three quick flashes in 300ms, starting lit, or our own; then solid.
        uint32_t e = now - brakeStart;
        const CRGB* own = s.brakeStyle == BRAKE_CUSTOM && e < signalLength(SIGNAL_BRAKE) ? signalFrame(SIGNAL_BRAKE, e, n) : nullptr;
        CRGB stop = s.brakeStyle == BRAKE_FLASH && e < 300 && (e / 50) % 2 == 1 ? CRGB(0, 0, 0) : RED;
        for (uint8_t o = 0; o < OUTPUTS; o++) {
            if (given && !(s.out[o].jobs & JOB_BRAKE)) continue;
            for (uint16_t i = outputsFirst(o), to = i + s.out[o].leds; i < to; i++) {
                leds[i] = own ? dimmed(RED, signalLevel(own[i])) : stop;
                white[i] = !outputBoosts(s, o) ? 0 : own ? signalWhite(own[i]) : leds[i].r;
            }
            memset(level + outputsFirst(o), SIGNAL_LEVEL, s.out[o].leds);
        }
    }

    for (int w = 0; w < 2; w++) {
        if (!side[w].active) continue;
        uint32_t e = now - side[w].start;
        const CRGB* own = customBlinker(s) ? signalFrame(SIGNAL_BLINKER, e % signalLength(SIGNAL_BLINKER), n) : nullptr;
        Part p;
        for (uint8_t o = 0; o < OUTPUTS; o++) {
            if (!blinkerPart(s, given, o, w, p)) continue;
            CRGB color = given && s.rearRed && atRear(s.out[o]) ? RED : AMBER;
            for (uint16_t i = 0; i < p.count; i++) {
                uint16_t a = p.led(s, i);
                leds[a] = own ? dimmed(color, signalLevel(own[a])) : blinkerAt(i, p.count, e, color, cfg);
                white[a] = color.g || !outputBoosts(s, o) ? 0 : own ? signalWhite(own[a]) : leds[a].r;      // red ones, never amber
                level[a] = SIGNAL_LEVEL;
            }
        }
    }
}

// ---- checking an animation before it becomes a signal
const char* drivingCheck(Signal which, const uint8_t* data, size_t len, uint32_t ms, const Settings& s) {
    static const uint16_t SHORTEST[SIGNAL_COUNT] = { 500, 50, 100, 100, 50 }, LONGEST[SIGNAL_COUNT] = { 1000, 400, 10000, 10000, 3000 };
    static const char* const WRONG[SIGNAL_COUNT] = {
        "A blinker has to take between 0.5 and 1 second",
        "A brake light has to be fully on within 0.4 seconds",
        "A taillight animation has to take between 0.1 and 10 seconds",
        "A startup animation has to take between 0.1 and 10 seconds",
        "A switchback has to take between 0.05 and 3 seconds",
    };
    if (ms < SHORTEST[which] || ms > LONGEST[which]) return WRONG[which];
    if (which == SIGNAL_STARTUP || which == SIGNAL_BACK) return nullptr;

    bool given = jobsGiven(s);
    CRGB* f = (CRGB*)malloc(s.leds * sizeof(CRGB));
    if (!f) return "Controller is out of memory";
    const char* wrong = nullptr;
    bool lit[OUTPUTS][2] = {}, dark[OUTPUTS][2] = {}, any = false;
    uint32_t step = which == SIGNAL_BRAKE ? ms : max((uint32_t)10, ms / 200);
    for (uint32_t t = 0; t < ms && !wrong; t += step) {
        animRender(data, len, t, f, s.leds);
        for (uint8_t o = 0; o < OUTPUTS && !wrong; o++) {
            if (which == SIGNAL_BLINKER) for (int w = 0; w < 2; w++) {
                Part p;
                if (!blinkerPart(s, given, o, w, p) || !p.count) continue;
                any = true;
                uint16_t bright = 0, glow = 0;
                for (uint16_t i = 0; i < p.count; i++) {
                    uint8_t v = signalLevel(f[p.led(s, i)]);
                    bright += v >= 128; glow += v > 25;
                }
                lit[o][w] |= bright * 2 >= p.count;
                dark[o][w] |= !glow;
            } else {
                if (!s.out[o].leds || (given && !(s.out[o].jobs & JOB_BRAKE))) continue;
                any = true;
                uint8_t most = 0;
                for (uint16_t i = outputsFirst(o), to = i + s.out[o].leds; i < to; i++) most = max(most, signalLevel(f[i]));
                if (most < 64) wrong = which == SIGNAL_BRAKE ? "Every brake light has to be lit from the very start" : "A taillight can never be completely dark";
            }
        }
    }
    free(f);
    if (wrong) return wrong;
    if (!any) return which == SIGNAL_BLINKER ? "No output is a blinker yet. Set that first" : "No output is a brake light yet. Set that first";
    if (which == SIGNAL_BLINKER) for (uint8_t o = 0; o < OUTPUTS; o++) for (int w = 0; w < 2; w++) {
        Part p;
        if (!blinkerPart(s, given, o, w, p) || !p.count) continue;
        if (!lit[o][w]) return "A blinker has to light up at least half of its LEDs at once";
        if (!dark[o][w]) return "A blinker has to go completely dark once each time";
    }
    return nullptr;
}
