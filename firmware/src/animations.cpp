#include "animations.h"

static uint8_t gHue = 0;
static unsigned long lastHueUpdate = 0;

void animations_init() {
    gHue = 0;
    lastHueUpdate = millis();
}

static uint8_t speedToDelay(uint8_t speed) {
    return map(speed, 1, 10, 50, 5);
}

static void advanceHue(uint8_t speed) {
    unsigned long now = millis();
    if (now - lastHueUpdate > speedToDelay(speed)) {
        gHue++;
        lastHueUpdate = now;
    }
}

static void rainbowWave(CRGB* leds, uint16_t n, uint8_t speed) {
    advanceHue(speed);
    fill_rainbow(leds, n, gHue, 7);
}

static void breathing(CRGB* leds, uint16_t n, uint8_t speed, CRGB color) {
    uint16_t period = map(speed, 1, 10, 4000, 500);
    uint8_t val = beatsin8(60000 / period, 30, 255);
    for (uint16_t i = 0; i < n; i++) {
        leds[i] = color;
        leds[i].nscale8(val);
    }
}

static void chase(CRGB* leds, uint16_t n, uint8_t speed) {
    static int16_t pos = 0;
    static bool forward = true;
    static unsigned long lastMove = 0;
    uint8_t del = speedToDelay(speed);
    unsigned long now = millis();

    fadeToBlackBy(leds, n, 80);
    if (now - lastMove > del) {
        pos += forward ? 1 : -1;
        if (pos >= (int16_t)n - 1) forward = false;
        if (pos <= 0) forward = true;
        lastMove = now;
    }
    pos = constrain(pos, 0, (int16_t)n - 1);   // the strip length can change under us
    leds[pos] = CRGB(255, 0, 0);
    if (pos > 0) leds[pos - 1].nscale8(128);
    if (pos < (int16_t)n - 1) leds[pos + 1].nscale8(128);
}

static void strobe(CRGB* leds, uint16_t n, uint8_t speed) {
    uint16_t period = map(speed, 1, 10, 200, 30);
    bool on = (millis() / period) % 2 == 0;
    fill_solid(leds, n, on ? CRGB(255, 255, 255) : CRGB(0, 0, 0));
}

static void colorCycle(CRGB* leds, uint16_t n, uint8_t speed) {
    advanceHue(speed);
    fill_solid(leds, n, CHSV(gHue, 255, 255));
}

static void musicSync(CRGB* leds, uint16_t n, uint8_t speed) {
    // Placeholder: reads ADC and maps to LED level
    int raw = analogRead(MIC_PIN);
    uint16_t level = map(constrain(raw, 0, 4095), 0, 4095, 0, n);
    fill_solid(leds, n, CRGB(0, 0, 0));
    for (uint16_t i = 0; i < level; i++) {
        leds[i] = CHSV(gHue + i * 4, 255, 255);
    }
    advanceHue(speed);
}

static void underglowPulse(CRGB* leds, uint16_t n, uint8_t speed) {
    uint16_t period = map(speed, 1, 10, 3000, 400);
    uint8_t val = beatsin8(60000 / period, 60, 255);
    for (uint16_t i = 0; i < n; i++) {
        leds[i] = CHSV(200 + (i * 2) % 40, 255, val);
    }
}

static void fire(CRGB* leds, uint16_t n, uint8_t speed) {
    static uint8_t heat[MAX_LEDS];
    uint8_t cooling = map(speed, 1, 10, 80, 30);
    uint8_t sparking = map(speed, 1, 10, 80, 200);

    for (uint16_t i = 0; i < n; i++) {
        heat[i] = qsub8(heat[i], random8(0, ((cooling * 10) / n) + 2));
    }
    for (uint16_t k = n - 1; k >= 2; k--) {
        heat[k] = (heat[k - 1] + heat[k - 2] + heat[k - 2]) / 3;
    }
    if (random8() < sparking) {
        uint8_t y = random8(7);
        if (y < n) heat[y] = qadd8(heat[y], random8(160, 255));
    }
    for (uint16_t j = 0; j < n; j++) {
        leds[j] = HeatColor(heat[j]);
    }
}

static void ocean(CRGB* leds, uint16_t n, uint8_t speed) {
    advanceHue(speed);
    for (uint16_t i = 0; i < n; i++) {
        uint8_t wave = sin8(i * 12 + gHue * 3);
        leds[i] = CHSV(140 + (wave >> 4), 200 + (wave >> 3), wave);
    }
}

static void police(CRGB* leds, uint16_t n, uint8_t speed) {
    uint16_t period = map(speed, 1, 10, 600, 80);
    uint8_t phase = (millis() / period) % 4;
    uint16_t half = n / 2;
    switch (phase) {
        case 0:
            fill_solid(leds, half, CRGB(255, 0, 0));
            fill_solid(leds + half, n - half, CRGB(0, 0, 0));
            break;
        case 1:
            fill_solid(leds, n, CRGB(0, 0, 0));
            break;
        case 2:
            fill_solid(leds, half, CRGB(0, 0, 0));
            fill_solid(leds + half, n - half, CRGB(0, 0, 255));
            break;
        case 3:
            fill_solid(leds, n, CRGB(0, 0, 0));
            break;
    }
}

static void comet(CRGB* leds, uint16_t n, uint8_t speed) {
    static uint16_t pos = 0;
    static unsigned long lastMove = 0;
    uint8_t del = speedToDelay(speed);
    unsigned long now = millis();

    fadeToBlackBy(leds, n, 40);
    if (now - lastMove > del) {
        pos = (pos + 1) % n;
        lastMove = now;
    }
    if (pos >= n) pos = 0;
    leds[pos] = CRGB(255, 255, 255);
}

static void twinkle(CRGB* leds, uint16_t n, uint8_t speed) {
    fadeToBlackBy(leds, n, 20);
    uint8_t chance = map(speed, 1, 10, 20, 120);
    if (random8() < chance) {
        leds[random16(n)] = CRGB(255, 255, 255);
    }
}

void animations_run(SceneId scene, CRGB* leds, uint16_t numLeds,
                    uint8_t speed, CRGB solidColor) {
    switch (scene) {
        case SCENE_RAINBOW:  rainbowWave(leds, numLeds, speed); break;
        case SCENE_BREATHING: breathing(leds, numLeds, speed, solidColor); break;
        case SCENE_CHASE:    chase(leds, numLeds, speed); break;
        case SCENE_STROBE:   strobe(leds, numLeds, speed); break;
        case SCENE_CYCLE:    colorCycle(leds, numLeds, speed); break;
        case SCENE_MUSIC:    musicSync(leds, numLeds, speed); break;
        case SCENE_PULSE:    underglowPulse(leds, numLeds, speed); break;
        case SCENE_FIRE:     fire(leds, numLeds, speed); break;
        case SCENE_OCEAN:    ocean(leds, numLeds, speed); break;
        case SCENE_POLICE:   police(leds, numLeds, speed); break;
        case SCENE_COMET:    comet(leds, numLeds, speed); break;
        case SCENE_TWINKLE:  twinkle(leds, numLeds, speed); break;
        case SCENE_SOLID:    fill_solid(leds, numLeds, solidColor); break;
        default: break;
    }
}
