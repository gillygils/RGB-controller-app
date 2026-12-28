#include "signals.h"
#include "anim.h"
#include "driving.h"
#include "outputs.h"
#include "rgb_hal.h"

// In memory and in the file: u32 layout, then the animation.
struct Stored { uint8_t* data = nullptr; size_t len = 0; AnimInfo info; };
static Stored stored[SIGNAL_COUNT];
static CRGB frame[MAX_LEDS];

static uint32_t layoutOf(const Stored& a) { uint32_t v; memcpy(&v, a.data, 4); return v; }
static bool fits(Signal w) { return stored[w].data && layoutOf(stored[w]) == outputsLayout(); }

void signalsBegin() {
    for (uint8_t w = 0; w < SIGNAL_COUNT; w++) {
        Stored a;
        a.data = storeSignalLoad(w, a.len);
        if (!a.data) continue;
        if (a.len > 4 && animParse(a.data + 4, a.len - 4, a.info)) stored[w] = a;
        else free(a.data);
    }
}

const char* signalsPut(Signal which, uint8_t* data, size_t len, const Settings& s) {
    size_t others = 0;
    for (uint8_t w = 0; w < SIGNAL_COUNT; w++) if (w != which) others += stored[w].len;
    Stored a;
    const char* wrong = nullptr;
    if (!animParse(data, len, a.info)) wrong = "Upload was damaged";
    else if (len > MAX_SIGNAL_BYTES) wrong = "This design is too big for a signal";
    else if (others + len > MAX_SIGNALS_BYTES) wrong = "Your signals are too big together. Make one of them simpler";
    else wrong = drivingCheck(which, data, len, a.info.duration, s);
    if (!wrong) {
        a.len = len + 4;
        a.data = (uint8_t*)malloc(a.len);
        if (!a.data) wrong = "Controller is out of memory";
    }
    if (!wrong) {
        uint32_t layout = outputsLayout();
        memcpy(a.data, &layout, 4);
        memcpy(a.data + 4, data, len);
        if (!storeSignalSave(which, a.data, a.len)) { free(a.data); wrong = "Could not save on the controller"; }
    }
    free(data);
    if (wrong) return wrong;
    free(stored[which].data);
    stored[which] = a;
    return nullptr;
}

const char* signalName(Signal w) { return fits(w) ? stored[w].info.name : ""; }
uint32_t signalLength(Signal w) { return fits(w) ? stored[w].info.duration : 0; }

const CRGB* signalFrame(Signal w, uint32_t t, uint16_t n) {
    animRender(stored[w].data + 4, stored[w].len - 4, t, frame, n);
    return frame;
}
