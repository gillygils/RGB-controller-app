#include "config.h"
#include "ble_link.h"
#include "rgb_controller.h"
#include <esp_mac.h>

static char deviceName[20];
static CLEDController* strip = nullptr;

// The strip is set up as GRB, FastLED's order for WS2812B. For LEDs wired
// differently, swap the colors so each one leaves in the right place.
static CRGB wireOrder(CRGB c, const char* o) {
    auto get = [&](char ch) { return ch == 'R' ? c.r : ch == 'G' ? c.g : c.b; };
    return CRGB(get(o[1]), get(o[0]), get(o[2]));
}

// RGBW LEDs make white with their own white chip. The color correction for RGB
// strips would tint it, so it is only used for RGB. The power model matters too:
// without one, FastLED assumes 2.5x what the white chip really draws and dims
// far more than the power limit asks for.
static void applyLedType(const Settings& s) {
    if (s.rgbw) {
        strip->setRgbw(RgbwDefault::value()).setCorrection(UncorrectedColor);
        set_power_model(PowerModelRGBW());
    } else {
        strip->clearWhiteChannel().setCorrection(wireOrder(CRGB(TypicalLEDStrip), s.order));
        // 12V: SK6813HV is rated 9mA per color plus 2mA idle, at 12V. WS2815
        // draws less, so it stays under the limit too.
        set_power_model(s.volts == 12 ? PowerModelRGB(108, 108, 108, 24) : PowerModelRGB());
    }
}

// Shows the frame on exactly the LEDs that exist. The power estimate charges for
// every LED it is given, so handing it the whole buffer would waste the budget.
static void showFrame(const Settings& s) {
    CRGB* leds = controllerLeds();
    if (strcmp(s.order, "GRB") != 0) for (uint16_t i = 0; i < s.leds; i++) leds[i] = wireOrder(leds[i], s.order);
    FastLED.setMaxPowerInVoltsAndMilliamps(s.volts, s.maxMa);
    FastLED.setBrightness(controllerBrightness() * 255 / 100);
    static uint16_t count = 0;
    static bool rgbw = false;
    static uint8_t volts = 0;
    static char order[4] = "";
    if (s.leds != count || s.rgbw != rgbw || s.volts != volts || strcmp(s.order, order) != 0) {
        count = s.leds; rgbw = s.rgbw; volts = s.volts; strcpy(order, s.order);
        applyLedType(s);
        // Once, all the way down the wire, so LEDs no longer in use go dark.
        for (uint16_t i = count; i < MAX_LEDS; i++) leds[i] = CRGB(0, 0, 0);
        strip->setLeds(leds, MAX_LEDS);
        FastLED.show();
        strip->setLeds(leds, count);
    }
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

    controllerBegin(millis(), deviceName);     // loads the saved LED type
    strip = &FastLED.addLeds<LED_TYPE, LED_PIN, COLOR_ORDER>(controllerLeds(), MAX_LEDS);
    FastLED.clear(true);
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
    };
    controllerTick(now, in);

    static uint32_t shown = 0;
    if (now - shown < FRAME_MS) { delay(1); return; }
    shown = now;

    controllerDraw(now);
    showFrame(controllerSettings());
}
