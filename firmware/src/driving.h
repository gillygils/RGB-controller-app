#pragma once
#include "config.h"

// true = the car is signalling (already converted from active-low).
struct DriveInputs { bool left, right, brake, reverse; };

void drivingBegin(uint32_t now);
void drivingInputs(uint32_t now, const DriveInputs& raw, const DrivingConfig& cfg);
bool drivingStartup(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg);  // true while it runs
CRGB drivingDrl(const DrivingConfig& cfg);       // the daytime light right now, black when off
// Brake, then blinkers on top, on the outputs that have those jobs.
void drivingSignals(uint32_t now, CRGB* leds, uint16_t n, const Settings& s);
