#pragma once
#include <FastLED.h>
#include "config.h"

void driving_init();
void driving_update(CRGB* leds, uint16_t numLeds, const DrivingConfig& cfg);
bool driving_active();
void driving_set_config(const DrivingConfig& cfg);
DrivingConfig& driving_get_config();
