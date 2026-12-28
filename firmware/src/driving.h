#pragma once
#include "config.h"

// true = the car is signalling (already converted from active-low).
struct DriveInputs { bool left, right, brake, reverse; };

void drivingBegin(uint32_t now);
void drivingInputs(uint32_t now, const DriveInputs& raw, const Settings& s);
bool drivingStartup(uint32_t now, CRGB* leds, uint16_t n, const DrivingConfig& cfg);  // true while it runs
CRGB drivingDrl(const DrivingConfig& cfg);       // the daytime light right now, black when off
// The taillight of the outputs that have one, and the switchback: how the daytime
// light or scene in front comes back after a blinker. Both go under the signals.
// `level` is the brightness of each LED, see SIGNAL_LEVEL.
void drivingTail(uint32_t now, CRGB* leds, uint8_t* level, uint16_t n, const Settings& s);
void drivingBack(uint32_t now, CRGB* leds, uint16_t n, const Settings& s);
// Is this animation fit to be that signal? nullptr, or what is wrong with it.
const char* drivingCheck(Signal which, const uint8_t* data, size_t len, uint32_t ms, const Settings& s);
// Brake, then blinkers on top, on the outputs that have those jobs.
// `white` is for the white chips, see outputBoosts.
void drivingSignals(uint32_t now, CRGB* leds, uint8_t* white, uint8_t* level, uint16_t n, const Settings& s);
