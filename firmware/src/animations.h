#pragma once
#include <FastLED.h>
#include "config.h"

void animations_init();
void animations_run(SceneId scene, CRGB* leds, uint16_t numLeds,
                    uint8_t brightness, uint8_t speed, CRGB solidColor);
