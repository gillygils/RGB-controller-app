#pragma once
#include "rgb_hal.h"
#include "driving.h"

void controllerBegin(uint32_t now, const char* deviceName);
void controllerRx(int link, const uint8_t* data, size_t len, uint32_t now);  // bytes from an app
void controllerLinkReset(int link);                                          // app went away
void controllerTick(uint32_t now, const DriveInputs& inputs);                // housekeeping
void controllerDraw(uint32_t now);                                           // fill the frame

CRGB* controllerLeds();
const Settings& controllerSettings();
const uint8_t* controllerWhite();      // on top of the color, for the white chips
uint8_t controllerBrightness();   // 0-100, what to show this frame at
