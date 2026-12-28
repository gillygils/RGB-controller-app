#include "config.h"
#include "ble_link.h"
#include "outputs.h"
#include "rgb_controller.h"
#include <esp_mac.h>

static char deviceName[20];
static CLEDController* strips[OUTPUTS];
static CRGB wire[MAX_LEDS * 4 / 3 + OUTPUTS];     // the frame with each output's color order applied
static uint16_t wireFirst[OUTPUTS];      // where each output starts in it

// Strips are set up as GRB, FastLED's order for WS2812B. For LEDs wired
// differently, swap the colors so each one leaves in the right place.
static CRGB wireOrder(CRGB c, const char* o) {
    auto get = [&](char ch) { return ch == 'R' ? c.r : ch == 'G' ? c.g : c.b; };
    return CRGB(get(o[1]), get(o[0]), get(o[2]));
}

template <int N, int PIN, int... REST>
static void addStrips() {
    pinMode(PIN, OUTPUT);
    digitalWrite(PIN, LOW);
    strips[N] = &FastLED.addLeds<LED_TYPE, PIN, COLOR_ORDER>(wire, 0);
    if constexpr (sizeof...(REST) > 0) addStrips<N + 1, REST...>();
}

// Points every strip at its part of the frame. Whatever an output had before
// goes dark first, so LEDs that are no longer in use don't stay lit.
static void setupStrips(const Settings& s) {
    static uint16_t had[OUTPUTS];
    static bool first = true;
    memset((void*)wire, 0, sizeof(wire));
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        uint16_t blank = first ? 300 : had[o];
        strips[o]->setLeds(wire, blank);
        strips[o]->setEnabled(blank > 0);
    }
    FastLED.show();
    first = false;
    uint16_t used = 0;
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = s.out[o];
        bool packed = outputBoosts(s, o);
        if (p.type == LED_RGBW && !packed) strips[o]->setRgbw(RgbwDefault::value());
        else strips[o]->clearWhiteChannel();
        uint16_t count = packed ? packedCount(p.leds) : p.leds;
        wireFirst[o] = o ? wireFirst[o - 1] + used : 0;
        used = count;
        strips[o]->setLeds(wire + wireFirst[o], count);
        strips[o]->setEnabled(p.leds > 0);
        // A strip that was RGBW needs more RGB LEDs to cover the same length.
        had[o] = min(MAX_LEDS, p.leds * 4 / 3 + 1);
    }
}

#ifdef STATUS_LED_PIN
static CRGB statusLed[1];

// The LED on the board: blue and breathing while it waits, green with a phone.
static void showStatus() {
    if (bleConnected()) statusLed[0] = CRGB(0, 60, 10);
    else { statusLed[0] = CRGB(0, 20, 90); statusLed[0].nscale8(beatsin8(20, 40, 255)); }
}
#endif

static void showFrame(const Settings& s) {
    // Only for a new LED count, type or boost: it blanks the strips for a moment.
    static uint32_t now[OUTPUTS];
    bool changed = false;
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        uint32_t is = 1 + s.out[o].leds * 16 + s.out[o].type * 2 + outputBoosts(s, o);
        changed |= is != now[o];
        now[o] = is;
    }
    if (changed) setupStrips(s);
    const CRGB* leds = controllerLeds();
    uint8_t scale[OUTPUTS], bright = controllerBrightness();
    outputsLimit(s, leds, controllerWhite(), bright, scale);
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = s.out[o];
        uint16_t from = outputsFirst(o);
        CRGB* to = wire + wireFirst[o];
        if (outputBoosts(s, o)) outputsPack(leds + from, controllerWhite() + from, p.leds, p.order, to);
        else for (uint16_t i = 0; i < p.leds; i++) to[i] = wireOrder(leds[from + i], p.order);
        CRGB c = wireOrder(outputCorrection(p.type), p.order);
        strips[o]->setCorrection(c.nscale8(scale[o]));
    }
    FastLED.setBrightness(bright * 255 / 100);
#ifdef STATUS_LED_PIN
    showStatus();
#endif
    FastLED.show();
}

// On the S3, Serial is the chip's own USB port and Serial0 is the UART chip on
// two-port dev boards. Original ESP32 boards only have the UART.
#if ARDUINO_USB_CDC_ON_BOOT
  #define HAS_TWO_PORTS 1
  #define UART Serial0
#else
  #define HAS_TWO_PORTS 0
  #define UART Serial
#endif

static void pollPort(int link, Stream& port, uint32_t now) {
    static uint8_t buf[512];
    int n;
    while ((n = port.available()) > 0) {
        n = port.readBytes(buf, min(n, (int)sizeof(buf)));
        if (n <= 0) break;
        controllerRx(link, buf, n, now);
    }
}

void halSend(int link, const char* data, size_t len) {
    if (link >= BLE_LINK_FIRST) { bleSend(link, data, len); return; }
    if (link == 1) { UART.write((const uint8_t*)data, len); return; }
#if HAS_TWO_PORTS
    if (Serial) Serial.write((const uint8_t*)data, len);
#endif
}

// Swing between the quietest and loudest sample of each frame, smoothed.
uint16_t halLoudness() {
    static uint16_t smooth = 0;
    uint16_t lo = 4095, hi = 0;
    for (int i = 0; i < 40; i++) { uint16_t v = analogRead(MIC_PIN); lo = min(lo, v); hi = max(hi, v); }
    uint32_t now = min((uint32_t)65535, (uint32_t)(hi - lo) * 32);
    smooth = now > smooth ? now : smooth - (smooth - now) / 6;
    return smooth;
}

// The last four bytes of the address; the device name shows two of them.
uint32_t halId() {
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_BT);
    return ((uint32_t)mac[2] << 24) | (mac[3] << 16) | (mac[4] << 8) | mac[5];
}

uint16_t halPacketSize(int link) { return link >= BLE_LINK_FIRST ? blePacketSize(link) : 512; }

void setup() {
#if HAS_TWO_PORTS
    Serial.setRxBufferSize(4096);
    Serial.setTxTimeoutMs(50);    // never stall the lights on an unread USB port
    Serial.begin(460800);
#endif
    UART.setRxBufferSize(4096);
    UART.setTxBufferSize(2048);
    UART.begin(460800);

    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_BT);
    snprintf(deviceName, sizeof(deviceName), "OCC-RGB-%02X%02X", mac[4], mac[5]);

    pinMode(BLINKER_LEFT_PIN, INPUT_PULLUP);
    pinMode(BLINKER_RIGHT_PIN, INPUT_PULLUP);
    pinMode(BRAKE_PIN, INPUT_PULLUP);
    pinMode(REVERSE_PIN, INPUT_PULLUP);

    controllerBegin(millis(), deviceName);     // loads the saved LED type
#ifdef LED_ENABLE_PIN
    // Off until the data lines are steady, or the LEDs could catch noise.
    digitalWrite(LED_ENABLE_PIN, HIGH);
    pinMode(LED_ENABLE_PIN, OUTPUT);
#endif
    addStrips<0, OUTPUT_PINS>();
#ifdef STATUS_LED_PIN
    FastLED.addLeds<LED_TYPE, STATUS_LED_PIN, COLOR_ORDER>(statusLed, 1);
#endif
#ifdef LED_ENABLE_PIN
    digitalWrite(LED_ENABLE_PIN, LOW);
#endif
    bleBegin(deviceName);
    Serial.printf("%s firmware %s ready\n", deviceName, FW_VERSION);
}

void loop() {
    uint32_t now = millis();
#if HAS_TWO_PORTS
    pollPort(0, Serial, now);
#endif
    pollPort(1, UART, now);
    blePoll(now);

    DriveInputs in = {
        digitalRead(BLINKER_LEFT_PIN) == LOW,
        digitalRead(BLINKER_RIGHT_PIN) == LOW,
        digitalRead(BRAKE_PIN) == LOW,
        digitalRead(REVERSE_PIN) == LOW,
    };
    controllerTick(now, in);

    static uint32_t shown = 0;
    if (now - shown < FRAME_MS) { delay(1); return; }
    shown = now;

    controllerDraw(now);
    showFrame(controllerSettings());
}
