#pragma once
#include "config.h"

// Turns the settings of the 8 connectors into one picture. All LEDs share one
// list of addresses: output 1 first, then output 2, and so on.

// Work out where everything is. Call after any change to s.out or s.driving.
void outputsBuild(const Settings& s);
uint16_t outputsFirst(uint8_t out);          // address of its first LED

// The LEDs that play the main scene, as one strip. With sides set it runs around
// the vehicle, otherwise from output to output.
struct MainLed { uint16_t address; uint8_t side; uint16_t along; };   // along its side, 0-1023
uint16_t mainCount();
const MainLed& mainLed(uint16_t i);
bool outputsPlaced();                        // is any side set?
bool outputHasDrl(const Settings& s, uint8_t out);   // daytime light instead of the main scene

bool outputHasTail(const Settings& s, uint8_t out);  // taillight instead of the main scene
uint32_t outputsLayout();                    // changes whenever LEDs, jobs or places do

// Order of an output's LEDs in lap direction.
uint16_t outputLed(const Settings& s, uint8_t out, uint16_t i);

// How far to dim each output (0-255) to stay within the 5V and 12V limits.
void outputsLimit(const Settings& s, const CRGB* leds, uint8_t brightness, uint8_t scale[OUTPUTS]);
CRGB outputCorrection(uint8_t type);
