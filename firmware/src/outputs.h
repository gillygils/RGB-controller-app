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
// Does it play the main scene now? With friends only lights that are just for looks
// do (underglow, or a daytime light that is nothing else), in show mode all of them.
bool outputJoins(const Settings& s, uint8_t out);
bool outputHasDrl(const Settings& s, uint8_t out);   // daytime light instead of the main scene

bool outputHasTail(const Settings& s, uint8_t out);  // taillight instead of the main scene
uint32_t outputsLayout();                    // changes whenever LEDs, jobs or places do

// Order of an output's LEDs in lap direction.
uint16_t outputLed(const Settings& s, uint8_t out, uint16_t i);

// Behind a red lens, on RGBW LEDs: the white in a color keeps the red chip on as well.
// So red is red alone, white is both at full, and a fade between them adds the white.
bool outputBoosts(const Settings& s, uint8_t out);
// The library can't light red and white separately. This writes the four bytes of each
// LED one after the other, as if they were a strip of (4n+2)/3 RGB LEDs wired GRB.
inline uint16_t packedCount(uint16_t n) { return (n * 4 + 2) / 3; }
void outputsPack(const CRGB* leds, const uint8_t* white, uint16_t n, const char* order, CRGB* out);

// `white` below: what the white chips do on top of the color, see outputBoosts.
// Too much for the power limit while the car needs some of the lights: dims the
// others first. `level` has 128 for the ones it needs.
void outputsShare(const Settings& s, CRGB* leds, const uint8_t* white, const uint8_t* level, uint8_t brightness);
// How far to dim each output (0-255) to stay within the 5V and 12V limits.
void outputsLimit(const Settings& s, const CRGB* leds, const uint8_t* white, uint8_t brightness, uint8_t scale[OUTPUTS]);
CRGB outputCorrection(uint8_t type);
