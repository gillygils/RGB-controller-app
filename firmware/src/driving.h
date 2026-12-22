#pragma once
#include "config.h"

// true = the car is signalling (already converted from active-low).
struct DriveInputs { bool left, right, brake; };

void drivingBegin(uint32_t now);
void drivingInputs(uint32_t now, const DriveInputs& raw, const DrivingConfig& cfg);
bool drivingStartup(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg);  // true while it runs
void drivingDrl(CRGB* leds, uint16_t n, const DrivingConfig& cfg);
void drivingSignals(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg);  // brake, then blinkers on top
