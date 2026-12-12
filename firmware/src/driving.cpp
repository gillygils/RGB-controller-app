#include "driving.h"

static DrivingConfig driveCfg;

static bool startupDone = false;
static unsigned long startupStart = 0;
static bool startupRunning = false;

// Blinker state
static bool blinkerLeftActive = false;
static bool blinkerRightActive = false;
static unsigned long blinkerStart = 0;
static uint8_t blinkerCyclesDone = 0;
static bool oneTouchLeft = false;
static bool oneTouchRight = false;

// Brake state
static bool brakeActive = false;
static unsigned long brakeStart = 0;
static bool brakeFlashDone = false;

// GPIO state with debounce
static bool lastLeftState = HIGH;
static bool lastRightState = HIGH;
static bool lastBrakeState = HIGH;
static unsigned long lastLeftDebounce = 0;
static unsigned long lastRightDebounce = 0;
static unsigned long lastBrakeDebounce = 0;

void driving_init() {
    pinMode(BLINKER_LEFT_PIN, INPUT_PULLUP);
    pinMode(BLINKER_RIGHT_PIN, INPUT_PULLUP);
    pinMode(BRAKE_PIN, INPUT_PULLUP);
    startupStart = millis();
    startupRunning = true;
}

void driving_set_config(const DrivingConfig& cfg) {
    driveCfg = cfg;
}

DrivingConfig& driving_get_config() {
    return driveCfg;
}

static bool debounceRead(uint8_t pin, bool& lastState, unsigned long& lastDebounce) {
    bool reading = digitalRead(pin);
    if (reading != lastState) {
        lastDebounce = millis();
    }
    if (millis() - lastDebounce > DEBOUNCE_MS) {
        if (reading != lastState) {
            lastState = reading;
            return true;
        }
    }
    lastState = reading;
    return false;
}

// Startup animations
static bool runStartup(CRGB* leds, uint16_t n) {
    if (driveCfg.startupAnim == STARTUP_NONE || startupDone) return false;
    if (!startupRunning) return false;

    unsigned long elapsed = millis() - startupStart;
    uint16_t dur = 2000;

    if (elapsed >= dur) {
        startupDone = true;
        startupRunning = false;
        return false;
    }

    float progress = (float)elapsed / dur;
    switch (driveCfg.startupAnim) {
        case STARTUP_FADE: {
            uint8_t val = progress * 255;
            fill_solid(leds, n, driveCfg.drlColor);
            for (uint16_t i = 0; i < n; i++) leds[i].nscale8(val);
            break;
        }
        case STARTUP_SEQUENTIAL: {
            uint16_t lit = progress * n;
            fill_solid(leds, n, CRGB::Black);
            for (uint16_t i = 0; i < lit && i < n; i++) leds[i] = driveCfg.drlColor;
            break;
        }
        case STARTUP_FLASH: {
            uint8_t flashes = 6;
            uint8_t phase = (uint8_t)(progress * flashes * 2) % 2;
            fill_solid(leds, n, phase ? driveCfg.drlColor : CRGB::Black);
            break;
        }
        case STARTUP_RAINBOW: {
            uint8_t hue = progress * 255;
            fill_rainbow(leds, n, hue, 7);
            break;
        }
        default: break;
    }
    return true;
}

// DRL
static void runDrl(CRGB* leds, uint16_t n) {
    if (driveCfg.drlStyle == DRL_OFF) {
        fill_solid(leds, n, CRGB::Black);
        return;
    }
    if (driveCfg.drlStyle == DRL_BREATHING) {
        uint8_t val = beatsin8(30, 60, 255);
        fill_solid(leds, n, driveCfg.drlColor);
        for (uint16_t i = 0; i < n; i++) leds[i].nscale8(val);
        return;
    }
    fill_solid(leds, n, driveCfg.drlColor);
}

// Blinker rendering on a half of the strip
static void renderBlinker(CRGB* leds, uint16_t start, uint16_t count,
                          unsigned long elapsed, CRGB color, BlinkerStyle style) {
    uint16_t period = 500;
    float phase = (float)(elapsed % period) / period;

    switch (style) {
        case BLINKER_SEQUENTIAL: {
            uint16_t lit = phase * count;
            for (uint16_t i = 0; i < count; i++) {
                leds[start + i] = i < lit ? color : CRGB::Black;
            }
            break;
        }
        case BLINKER_STANDARD: {
            bool on = phase < 0.5f;
            for (uint16_t i = 0; i < count; i++) {
                leds[start + i] = on ? color : CRGB::Black;
            }
            break;
        }
        case BLINKER_CHASE: {
            uint16_t pos = (uint16_t)(phase * count);
            for (uint16_t i = 0; i < count; i++) {
                uint8_t dist = abs((int)i - (int)pos);
                uint8_t fade = dist < 4 ? 255 - dist * 60 : 0;
                leds[start + i] = color;
                leds[start + i].nscale8(fade);
            }
            break;
        }
    }
}

static void runBlinkers(CRGB* leds, uint16_t n) {
    unsigned long now = millis();
    uint16_t half = n / 2;

    // Read GPIO with debounce
    bool leftChanged = debounceRead(BLINKER_LEFT_PIN, lastLeftState, lastLeftDebounce);
    bool rightChanged = debounceRead(BLINKER_RIGHT_PIN, lastRightState, lastRightDebounce);

    // Left blinker trigger (active LOW)
    if (leftChanged && lastLeftState == LOW) {
        if (driveCfg.oneTouchBlinker) {
            if (oneTouchLeft) {
                oneTouchLeft = false;
                blinkerLeftActive = false;
            } else {
                oneTouchLeft = true;
                blinkerLeftActive = true;
                blinkerStart = now;
                blinkerCyclesDone = 0;
            }
        } else {
            blinkerLeftActive = true;
            blinkerStart = now;
        }
    }
    if (!driveCfg.oneTouchBlinker && leftChanged && lastLeftState == HIGH) {
        blinkerLeftActive = false;
    }

    // Right blinker trigger
    if (rightChanged && lastRightState == LOW) {
        if (driveCfg.oneTouchBlinker) {
            if (oneTouchRight) {
                oneTouchRight = false;
                blinkerRightActive = false;
            } else {
                oneTouchRight = true;
                blinkerRightActive = true;
                blinkerStart = now;
                blinkerCyclesDone = 0;
            }
        } else {
            blinkerRightActive = true;
            blinkerStart = now;
        }
    }
    if (!driveCfg.oneTouchBlinker && rightChanged && lastRightState == HIGH) {
        blinkerRightActive = false;
    }

    // One-touch cycle counting
    if (driveCfg.oneTouchBlinker) {
        unsigned long elapsed = now - blinkerStart;
        uint8_t cyclesNow = elapsed / 500;
        if (cyclesNow > blinkerCyclesDone) {
            blinkerCyclesDone = cyclesNow;
            if (blinkerCyclesDone >= driveCfg.blinkerCycles) {
                blinkerLeftActive = false;
                blinkerRightActive = false;
                oneTouchLeft = false;
                oneTouchRight = false;
            }
        }
    }

    // Render
    if (blinkerLeftActive) {
        renderBlinker(leds, 0, half, now - blinkerStart,
                      driveCfg.blinkerColor, driveCfg.blinkerStyle);
    }
    if (blinkerRightActive) {
        renderBlinker(leds, half, n - half, now - blinkerStart,
                      driveCfg.blinkerColor, driveCfg.blinkerStyle);
    }
}

static void runBrake(CRGB* leds, uint16_t n) {
    unsigned long now = millis();
    bool brakeRead = debounceRead(BRAKE_PIN, lastBrakeState, lastBrakeDebounce);

    if (brakeRead && lastBrakeState == LOW && !brakeActive) {
        brakeActive = true;
        brakeStart = now;
        brakeFlashDone = false;
    }
    if (brakeRead && lastBrakeState == HIGH) {
        brakeActive = false;
        brakeFlashDone = false;
    }

    if (!brakeActive) return;

    unsigned long elapsed = now - brakeStart;

    if (driveCfg.brakeFlash && !brakeFlashDone) {
        // Triple flash: 3 rapid on/off cycles over 300ms, then solid
        if (elapsed < 300) {
            uint8_t phase = (elapsed / 50) % 2;
            fill_solid(leds, n, phase ? driveCfg.brakeColor : CRGB::Black);
            return;
        }
        brakeFlashDone = true;
    }

    fill_solid(leds, n, driveCfg.brakeColor);
}

bool driving_active() {
    return startupRunning || blinkerLeftActive || blinkerRightActive || brakeActive ||
           (startupDone && driveCfg.drlStyle != DRL_OFF);
}

void driving_update(CRGB* leds, uint16_t numLeds, const DrivingConfig& cfg) {
    if (runStartup(leds, numLeds)) return;

    // Base DRL layer
    if (startupDone) {
        runDrl(leds, numLeds);
    }

    // Blinkers overlay on top of DRL
    runBlinkers(leds, numLeds);

    // Brake overrides everything
    runBrake(leds, numLeds);
}
