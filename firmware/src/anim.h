#pragma once
#include <FastLED.h>
#include <stddef.h>
#include <stdint.h>

// Compact animation format, built by animToBlob() in controller.js.
// All numbers little-endian.
//   "OCA1"  u8 flags(1=loop)  u8 nameLen  u16 blocks  u32 duration  name
//   per block, BOTTOM layer first:
//     u32 start  u32 length  u8 inType  u8 outType  u32 inDur  u32 outDur
//     u16 runs   then per run: u16 address  u16 count  u8 r  u8 g  u8 b
// "OCA2" adds effects. After `runs` each block also has:
//     u8 effect  u32 cycle  u16 size
// With an effect (not 0) every run is a single LED, and its second number is the
// LED's place in the pattern (0-65535) instead of a count. See effects.js.
// "OCA3" adds video. Effect 200 is a clip: `cycle` is ms per frame, `size` the
// number of frames, and each run's second number is the LED's column. After the runs:
//     u16 columns  u16 colors  colors x (r,g,b)  frames x columns bytes (color numbers)
// Ramp types: 0 immediate, 1 linear, 2 ease in, 3 ease out, 4 easy ease.
struct AnimInfo {
    char name[33];
    bool loop;
    uint32_t duration;
    uint16_t blocks;
};

// Checks the whole blob, so animRender() can trust it.
bool animParse(const uint8_t* data, size_t len, AnimInfo& out);

// Header only: enough for listing files.
bool animHeader(const uint8_t* data, size_t len, AnimInfo& out);

// Draws the animation at time t over black.
void animRender(const uint8_t* data, size_t len, uint32_t t, CRGB* leds, uint16_t n);
