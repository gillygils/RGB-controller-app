// Just enough Arduino to run the controller logic on a PC.
#pragma once
#include <algorithm>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
using std::max;
using std::min;
#define constrain(v, lo, hi) ((v) < (lo) ? (lo) : ((v) > (hi) ? (hi) : (v)))
inline long map(long x, long a, long b, long c, long d) { return (x - a) * (d - c) / (b - a) + c; }
extern uint32_t hostNow;
inline uint32_t millis() { return hostNow; }
inline int analogRead(int) { return rand() % 4096; }
