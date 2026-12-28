#include "rgb_controller.h"
#include "anim.h"
#include "looks.h"
#include "outputs.h"
#include "signals.h"
#include <ArduinoJson.h>
#include <string>

// Protocol: one message per line, the same over USB and Bluetooth.
//   app -> controller   {"id":7,"cmd":"set","brightness":60}
//   controller -> app   {"id":7,"ok":true}   or   {"id":7,"ok":false,"err":"..."}
//   controller -> app   {"ev":"state",...}   whenever something changes
//   app -> controller   F<base64 r,g,b,r,g,b...>   one live frame, answered {"f":1}
// Lines that start with anything else are ignored, so log output is harmless.

static const char* STARTUP_NAMES[] = { "none", "fade", "sequential", "flash", "rainbow", "custom" };
static const char* DRL_NAMES[]     = { "solid", "breathing", "off" };
static const char* BLINKER_NAMES[] = { "sequential", "standard", "chase", "custom" };
static const char* BRAKE_NAMES[]   = { "solid", "flash", "custom" };
static const char* TAIL_NAMES[]    = { "off", "on", "custom" };
static const char* SIGNAL_NAMES[]  = { "blinker", "brake", "tail", "startup", "back" };
static const char* TYPE_NAMES[]    = { "rgb", "rgbw", "rgb12" };
static const char* SIDE_NAMES[]    = { "none", "front", "right", "rear", "left" };

static Settings S;
static const char* devName = "";
static CRGB leds[MAX_LEDS];
static uint8_t level[MAX_LEDS];      // brightness of each, see SIGNAL_LEVEL
static uint8_t white[MAX_LEDS];      // extra for the white chips, see outputBoosts
static uint8_t frameLevel = 0;       // the highest of them: the brightness of the whole frame

struct LineBuf { char data[RX_LINE_MAX]; size_t len; bool skip; };
static LineBuf rx[LINK_COUNT];

static uint8_t* anim = nullptr;      // custom animation being played
static size_t animLen = 0;
static AnimInfo animInfo;
static uint32_t animStart = 0;

static uint8_t* up = nullptr;        // upload in progress
static size_t upSize = 0, upPos = 0;
static uint32_t upCrc = 0;
static int upLink = -1;
static int upSignal = -1;            // which signal it is for, -1 = an ordinary animation

static bool live = false;
static int liveLink = -1;
static uint32_t liveAt = 0;
static CRGB liveLeds[MAX_LEDS];

static bool saveDue = false, stateDue = false;
static uint32_t changedAt = 0, stateAt = 0;
static uint32_t syncRev = 0, syncAt = 0;
static uint32_t ownClock[OUTPUTS], ownRest[OUTPUTS];     // the same for outputs with their own scene
static uint16_t outRev = 1;                      // goes up when an output changes, so apps know to ask
static int8_t findOut = -1;                      // blinking so that someone can find it
static uint32_t findAt = 0;
static uint32_t lookClock = 0, lookRest = 0, lookAt = 0;       // runs faster or slower with the speed setting

struct Mate { uint32_t id, seen; uint16_t leds; uint8_t pos; bool lead; char car[CAR_TEXT]; };
static Mate mates[GROUP_MAX - 1];                // friends heard lately; id 0 = free
static uint32_t myId = 0;
// "Only I can change the lights". Not saved: it ends when this vehicle is off.
static bool lead = false;
static bool cardDue = false;                     // the friends should hear about us now

static_assert(offsetof(Settings, power) == SETTINGS_1_1_SIZE, "older saved settings would be misread");
static_assert(offsetof(Settings, out) == SETTINGS_1_5_SIZE, "older saved settings would be misread");
static_assert(offsetof(Settings, car) == SETTINGS_1_7_SIZE, "older saved settings would be misread");
static_assert(offsetof(Settings, brakeStyle) == SETTINGS_1_8_SIZE, "older saved settings would be misread");
static_assert(offsetof(Settings, tailLevel) == SETTINGS_1_9_SIZE, "older saved settings would be misread");

// ------------------------------------------------------------- helpers
static void toHex(CRGB c, char* out) { snprintf(out, 8, "#%02x%02x%02x", c.r, c.g, c.b); }

static bool parseHex(const char* s, CRGB& out) {
    if (!s || s[0] != '#' || strlen(s) != 7) return false;
    char* end;
    long v = strtol(s + 1, &end, 16);
    if (*end) return false;
    out = CRGB((v >> 16) & 255, (v >> 8) & 255, v & 255);
    return true;
}

template <typename T>
static void parseName(const char* s, const char* const* names, int count, T& out) {
    if (!s) return;
    for (int i = 0; i < count; i++) if (strcmp(s, names[i]) == 0) out = (T)i;
}

static uint32_t crc32(const uint8_t* d, size_t n) {
    uint32_t c = 0xFFFFFFFF;
    while (n--) {
        c ^= *d++;
        for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320 & (0 - (c & 1)));
    }
    return ~c;
}

// Returns bytes written, or -1 if the text is not valid base64 or does not fit.
static int b64decode(const char* s, size_t len, uint8_t* out, size_t cap) {
    uint32_t acc = 0; int bits = 0; size_t n = 0;
    while (len && s[len - 1] == '=') len--;
    for (size_t i = 0; i < len; i++) {
        char c = s[i]; int v;
        if (c >= 'A' && c <= 'Z') v = c - 'A';
        else if (c >= 'a' && c <= 'z') v = c - 'a' + 26;
        else if (c >= '0' && c <= '9') v = c - '0' + 52;
        else if (c == '+') v = 62;
        else if (c == '/') v = 63;
        else return -1;
        acc = (acc << 6) | v; bits += 6;
        if (bits >= 8) {
            bits -= 8;
            if (n >= cap) return -1;
            out[n++] = (acc >> bits) & 255;
        }
    }
    return n;
}

static void sendDoc(int link, JsonDocument& doc) {
    std::string s;
    serializeJson(doc, s);
    s += '\n';
    halSend(link, s.data(), s.size());
}

static void advanceClock(uint32_t now) {
    static const uint16_t RATE[10] = { 25, 40, 60, 80, 100, 130, 170, 210, 250, 300 };   // percent
    uint32_t dt = now - lookAt;
    lookAt = now;
    lookRest += dt * RATE[S.speed - 1];
    lookClock += lookRest / 100; lookRest %= 100;
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        ownRest[o] += dt * RATE[S.out[o].speed - 1];
        ownClock[o] += ownRest[o] / 100; ownRest[o] %= 100;
    }
}

// A friend counts only while we take part ourselves.
static bool inGroup() { return S.syncOn && S.syncCode && S.power && !S.anim[0]; }

// The friend who has the lights to themselves, or nullptr. Only while we hear
// them, so the lock ends by itself when they leave.
static const Mate* leader() {
    const Mate* first = nullptr;
    if (!lead && S.syncOn && S.syncCode) {
        for (const Mate& m : mates) if (m.id && m.lead && (!first || m.id < first->id)) first = &m;
    }
    return first;
}
static void mateName(uint32_t id, char* out, size_t size) { snprintf(out, size, "OCC-RGB-%04X", (unsigned)(id & 0xFFFF)); }

// Our place in the line-up, from the left or the front.
struct Place { uint8_t index, count; };
static Place myPlace() {
    Place p = { 0, 1 };
    if (!inGroup()) return p;
    for (const Mate& m : mates) {
        if (!m.id) continue;
        p.count++;
        if (m.pos < S.groupPos || (m.pos == S.groupPos && m.id < myId)) p.index++;
    }
    return p;
}

static void changed(uint32_t now, bool save = true) {
    stateDue = true;
    if (save) { saveDue = true; changedAt = now; }
}

// For everything the group shares. Says who to ask when it isn't ours to change.
static const char* locked() {
    const Mate* m = leader();
    if (!m) return nullptr;
    static char text[80];
    char name[16];
    mateName(m->id, name, sizeof(name));
    snprintf(text, sizeof(text), "%s is running the lights for everyone", name);
    stateDue = true;         // the app may already show the change: put it right
    return text;
}

static void dropUpload() { free(up); up = nullptr; upLink = -1; }

static void stopAnim() {
    free(anim); anim = nullptr; animLen = 0;
    S.anim[0] = 0;
}

static void stopLook() { S.look = Look(); }

static void outputsChanged(uint32_t now) { outRev++; outputsBuild(S); changed(now); }

// Something new for all outputs: none of them keeps a scene of its own.
static void stopOwn(uint32_t now) {
    bool any = false;
    for (Output& o : S.out) if (o.look.name[0]) { o.look = Look(); any = true; }
    if (any) outputsChanged(now);
}

static bool startAnim(uint8_t* data, size_t len, uint32_t now) {   // takes ownership
    AnimInfo info;
    if (!data || !animParse(data, len, info)) { free(data); return false; }
    free(anim);
    anim = data; animLen = len; animInfo = info; animStart = now;
    strcpy(S.anim, info.name);
    stopLook();
    S.power = true;
    return true;
}

static bool orderValid(const char* o) {
    return strlen(o) == 3 && strchr(o, 'R') && strchr(o, 'G') && strchr(o, 'B');
}

static bool carValid(const char* t) {
    for (size_t i = 0; i < CAR_TEXT; i++) {
        if (!t[i]) return true;
        if ((uint8_t)t[i] < 32 || (uint8_t)t[i] > 126) return false;
    }
    return false;            // no end
}

static void sanitize() {
    S.brightness = constrain(S.brightness, 0, 100);
    S.speed = constrain(S.speed, 1, 10);
    S.look.name[sizeof(S.look.name) - 1] = 0;
    if (S.look.name[0] && !lookValid(S.look)) stopLook();
    // Output 1 takes whatever is left when the total is too high.
    uint32_t total = 0;
    for (int o = OUTPUTS - 1; o >= 0; o--) {
        Output& p = S.out[o];
        if (total + p.leds > MAX_LEDS) p.leds = MAX_LEDS - total;
        total += p.leds;
        if (p.type >= LED_TYPE_COUNT) p.type = LED_RGB;
        p.order[3] = 0;
        if (!orderValid(p.order)) strcpy(p.order, "GRB");
        if (p.side >= SIDE_COUNT) p.side = SIDE_NONE;
        p.jobs &= JOB_ALL;
        p.speed = constrain(p.speed, 1, 10);
        p.name[sizeof(p.name) - 1] = 0;
        p.look.name[sizeof(p.look.name) - 1] = 0;
        if (p.look.name[0] && !lookValid(p.look)) p.look = Look();
    }
    if (!total) S.out[0].leds = 1;
    S.leds = total ? total : 1;
    S.maxMa12 = constrain(S.maxMa12, 100, 60000);
    S.maxMa = constrain(S.maxMa, 100, 60000);
    S.anim[MAX_NAME] = 0;
    if (!carValid(S.car)) S.car[0] = 0;
    S.groupPos = constrain(S.groupPos, 1, GROUP_MAX);
    if (S.groupMode >= GROUP_COUNT) S.groupMode = GROUP_SAME;
    DrivingConfig& d = S.driving;
    if (d.startupAnim >= STARTUP_COUNT) d.startupAnim = STARTUP_SEQUENTIAL;
    if (d.drlStyle >= DRL_COUNT) d.drlStyle = DRL_SOLID;
    if (d.blinkerStyle >= BLINKER_COUNT) d.blinkerStyle = BLINKER_SEQUENTIAL;
    d.blinkerCycles = constrain(d.blinkerCycles, 1, 10);
    if (S.brakeStyle >= BRAKE_COUNT) S.brakeStyle = BRAKE_FLASH;
    S.tailLevel = constrain(S.tailLevel, 10, 80);
    S.home = constrain(S.home, 0, 100);
    if (S.tailStyle >= TAIL_COUNT) S.tailStyle = TAIL_OFF;
}

static void writeOutputs(JsonArray items) {
    char hex[8];
    for (uint8_t n = 0; n < OUTPUTS; n++) {
        const Output& p = S.out[n];
        JsonObject o = items.add<JsonObject>();
        o["leds"] = p.leds;
        o["type"] = TYPE_NAMES[p.type];
        o["order"] = (const char*)p.order;
        o["side"] = SIDE_NAMES[p.side];
        o["flip"] = p.flip;
        o["jobs"] = p.jobs;
        o["name"] = (const char*)p.name;
        o["spot"] = S.spot[n];
        o["boost"] = (S.boost >> n & 1) != 0;
        if (!p.look.name[0]) continue;
        o["speed"] = p.speed;
        JsonObject l = o["look"].to<JsonObject>();
        l["name"] = (const char*)p.look.name;
        JsonArray c = l["colors"].to<JsonArray>();
        for (uint8_t i = 0; i < p.look.count; i++) { toHex(p.look.colors[i], hex); c.add(hex); }
    }
}

static void writeState(JsonObject o) {
    char hex[8];
    o["brightness"] = S.brightness;
    o["speed"] = S.speed;
    o["power"] = S.power;
    o["show"] = S.show;
    o["anim"] = (const char*)S.anim;
    o["look"] = nullptr;
    if (S.look.name[0]) {
        JsonObject l = o["look"].to<JsonObject>();
        l["name"] = (const char*)S.look.name;
        JsonArray c = l["colors"].to<JsonArray>();
        for (uint8_t i = 0; i < S.look.count; i++) { toHex(S.look.colors[i], hex); c.add(hex); }
    }
    o["live"] = live;
    o["leds"] = S.leds;
    o["maxMa"] = S.maxMa;
    o["maxMa12"] = S.maxMa12;
    o["outRev"] = outRev;
    // Output 1 the way older apps expect it.
    o["rgbw"] = S.out[0].type == LED_RGBW;
    o["volts"] = S.out[0].type == LED_RGB12 ? 12 : 5;
    o["order"] = (const char*)S.out[0].order;
    JsonObject y = o["sync"].to<JsonObject>();
    y["on"] = S.syncOn;
    y["code"] = S.syncCode;
    y["pos"] = S.groupPos;
    y["mode"] = S.groupMode;
    y["flip"] = S.groupFlip;
    y["convoy"] = S.convoy;
    y["placed"] = outputsPlaced();
    y["joins"] = S.syncOn && S.syncCode ? mainCount() : 0;      // LEDs that play what the group plays
    y["car"] = (const char*)S.car;
    y["lead"] = lead;
    char name[16];
    const Mate* boss = leader();
    if (boss) mateName(boss->id, name, sizeof(name));
    y["leader"] = boss ? name : "";        // copied, a friend's name
    JsonArray ms = y["mates"].to<JsonArray>();
    for (const Mate& m : mates) {
        if (!m.id) continue;
        JsonObject f = ms.add<JsonObject>();
        mateName(m.id, name, sizeof(name));
        f["name"] = name; f["pos"] = m.pos; f["leds"] = m.leds; f["car"] = (char*)m.car;
    }
    const DrivingConfig& c = S.driving;
    JsonObject d = o["driving"].to<JsonObject>();
    // "mine" is the name of our own animation, "" when there is none that fits.
    d["startup"] = STARTUP_NAMES[c.startupAnim];
    d["startupMine"] = signalName(SIGNAL_STARTUP);
    toHex(c.drlColor, hex);
    d["drl"]["style"] = DRL_NAMES[c.drlStyle];
    d["drl"]["color"] = hex;
    d["back"]["style"] = S.back ? "custom" : "off";
    d["back"]["mine"] = signalName(SIGNAL_BACK);
    d["blinker"]["style"] = BLINKER_NAMES[c.blinkerStyle];
    d["blinker"]["oneTouch"] = c.oneTouchBlinker;
    d["blinker"]["cycles"] = c.blinkerCycles;
    d["blinker"]["color"] = "#ff8800";       // fixed, for apps that still show them
    d["blinker"]["rear"] = S.rearRed ? "red" : "amber";
    d["blinker"]["mine"] = signalName(SIGNAL_BLINKER);
    d["brake"]["style"] = BRAKE_NAMES[S.brakeStyle];
    d["brake"]["flash"] = S.brakeStyle == BRAKE_FLASH;
    d["brake"]["color"] = "#ff0000";
    d["brake"]["mine"] = signalName(SIGNAL_BRAKE);
    d["tail"]["style"] = TAIL_NAMES[S.tailStyle];
    d["tail"]["level"] = S.tailLevel;
    d["tail"]["mine"] = signalName(SIGNAL_TAIL);
}

// ------------------------------------------------------------- commands
// Each returns nullptr on success or a message a person can act on.
static const char* cmdSet(JsonDocument& in, uint32_t now) {
    bool theirs = leader() != nullptr;
    if (theirs && (in["brightness"].is<int>() || in["speed"].is<int>())) return locked();
    if (in["show"].is<bool>() && in["show"].as<bool>() != S.show) {
        S.show = in["show"];
        outputsBuild(S);
    }
    if (in["brightness"].is<int>()) S.home = S.brightness = constrain(in["brightness"].as<int>(), 0, 100);
    if (in["speed"].is<int>()) S.speed = constrain(in["speed"].as<int>(), 1, 10);
    if (in["power"].is<bool>()) {
        S.power = in["power"];
        if (!S.power) live = false;
    }
    // Our own lights can always go off. Back on, we join what the leader plays.
    if (theirs) syncRev = 0;
    else if (!in["brightness"].isNull() || !in["speed"].isNull() || !in["power"].isNull()) syncRev++;
    changed(now);
    return nullptr;
}

static const char* cmdLook(JsonDocument& in, uint32_t now) {
    Look l;
    const char* name = in["name"] | "";
    size_t len = strlen(name);
    if (!len || len >= sizeof(l.name)) return "Bad scene name";
    for (size_t i = 0; i < len; i++) if ((uint8_t)name[i] < 32 || name[i] == 127) return "Bad scene name";
    memcpy(l.name, name, len);
    l.fx = in["fx"] | 0;
    l.size = in["size"] | 50;
    l.flags = in["flags"] | 0;
    l.cycle = in["cycle"] | 1000;
    for (JsonVariant c : in["colors"].as<JsonArray>()) {
        if (l.count == LOOK_COLORS || !parseHex(c.as<const char*>(), l.colors[l.count])) return "Bad scene colors";
        l.count++;
    }
    if (!lookValid(l)) return "This controller's firmware is too old for that scene";
    if (in["out"].is<int>()) {
        int n = in["out"];
        if (n < 0 || n >= OUTPUTS || !S.out[n].leds) return "That output has no LEDs";
        Output& o = S.out[n];
        advanceClock(now);
        if (strcmp(l.name, o.look.name) != 0) ownClock[n] = ownRest[n] = 0;
        o.look = l;
        o.speed = constrain(in["speed"] | 5, 1, 10);
        S.power = true;
        live = false;
        outputsChanged(now);
        return nullptr;
    }
    if (const char* no = locked()) return no;
    // A new color on the scene that is already playing should not restart it.
    if (strcmp(l.name, S.look.name) != 0) { lookClock = lookRest = 0; lookAt = now; stopOwn(now); }
    stopAnim();
    live = false;
    S.look = l;
    S.power = true;
    syncRev++;
    changed(now);
    return nullptr;
}

static const char* cmdStop(JsonDocument& in, uint32_t now) {
    if (in["out"].is<int>()) {              // plays along with the rest again
        int n = in["out"];
        if (n < 0 || n >= OUTPUTS) return "No such output";
        S.out[n].look = Look();
        outputsChanged(now);
        return nullptr;
    }
    bool theirs = leader() != nullptr;
    if (theirs && !S.anim[0]) return locked();
    stopAnim(); stopLook(); stopOwn(now);
    live = false;
    if (theirs) syncRev = 0;     // from our own animation back to the group's scene
    else syncRev++;
    changed(now);
    return nullptr;
}

static const char* cmdDriving(JsonDocument& in, uint32_t now) {
    DrivingConfig& c = S.driving;
    parseName(in["startup"], STARTUP_NAMES, STARTUP_COUNT, c.startupAnim);
    parseName(in["drl"]["style"], DRL_NAMES, DRL_COUNT, c.drlStyle);
    parseHex(in["drl"]["color"], c.drlColor);
    parseName(in["blinker"]["style"], BLINKER_NAMES, BLINKER_COUNT, c.blinkerStyle);
    c.oneTouchBlinker = in["blinker"]["oneTouch"] | c.oneTouchBlinker;
    c.blinkerCycles = in["blinker"]["cycles"] | c.blinkerCycles;
    const char* rear = in["blinker"]["rear"] | "";
    if (*rear) S.rearRed = !strcmp(rear, "red");
    if (in["brake"]["style"].is<const char*>()) parseName(in["brake"]["style"], BRAKE_NAMES, BRAKE_COUNT, *(BrakeStyle*)&S.brakeStyle);
    else if (in["brake"]["flash"].is<bool>()) {          // apps from before 1.9
        if (in["brake"]["flash"].as<bool>()) S.brakeStyle = BRAKE_FLASH;
        else if (S.brakeStyle == BRAKE_FLASH) S.brakeStyle = BRAKE_SOLID;
    }
    parseName(in["tail"]["style"], TAIL_NAMES, TAIL_COUNT, *(TailStyle*)&S.tailStyle);
    S.tailLevel = in["tail"]["level"] | S.tailLevel;
    const char* back = in["back"]["style"] | "";
    if (*back) S.back = !strcmp(back, "custom");
    sanitize();
    outputsBuild(S);         // daytime light outputs join the scene when it is off
    changed(now);
    return nullptr;
}

// Settings of one output; only what is sent changes.
static const char* cmdOutSet(JsonDocument& in, uint32_t now) {
    int n = in["n"] | -1;
    if (n < 0 || n >= OUTPUTS) return "No such output";
    Output p = S.out[n];
    if (in["leds"].is<int>()) {
        int leds = in["leds"], others = S.leds - S.out[n].leds;
        if (leds < 0) return "Bad LED count";
        if (leds + others > MAX_LEDS) return "Too many LEDs. All outputs together can have 800";
        if (leds + others == 0) return "At least one output needs LEDs";
        p.leds = leds;
        if (!leds) p.look = Look();
    }
    if (in["order"].is<const char*>()) {
        if (!orderValid(in["order"])) return "Bad color order";
        strcpy(p.order, in["order"]);
    }
    parseName(in["type"], TYPE_NAMES, LED_TYPE_COUNT, *(LedType*)&p.type);
    parseName(in["side"], SIDE_NAMES, SIDE_COUNT, *(Side*)&p.side);
    p.flip = in["flip"] | p.flip;
    if (in["jobs"].is<int>()) p.jobs = in["jobs"].as<int>() & JOB_ALL;
    if (in["name"].is<const char*>()) {
        const char* name = in["name"];
        if (strlen(name) >= sizeof(p.name)) return "That name is too long";
        for (const char* c = name; *c; c++) if ((uint8_t)*c < 32 || *c == 127) return "Bad name";
        memset(p.name, 0, sizeof(p.name));
        strcpy(p.name, name);
    }
    S.out[n] = p;
    if (in["boost"].is<bool>()) S.boost = in["boost"].as<bool>() ? S.boost | 1 << n : S.boost & ~(1 << n);
    if (in["spot"].is<int>()) S.spot[n] = constrain(in["spot"].as<int>(), 0, 255);
    sanitize();
    outputsChanged(now);
    return nullptr;
}

static const char* cmdConfig(JsonDocument& in, uint32_t now) {
    if (in["maxMa"].is<int>()) S.maxMa = constrain(in["maxMa"].as<int>(), 100, 60000);
    if (in["maxMa12"].is<int>()) S.maxMa12 = constrain(in["maxMa12"].as<int>(), 100, 60000);
    // Apps from before 1.6 only know output 1.
    Output& p = S.out[0];
    if (in["leds"].is<int>()) p.leds = constrain(in["leds"].as<int>(), 1, MAX_LEDS - (S.leds - p.leds));
    if (in["rgbw"].is<bool>() || in["volts"].is<int>()) {
        bool rgbw = in["rgbw"] | (p.type == LED_RGBW);
        int volts = in["volts"] | (p.type == LED_RGB12 ? 12 : 5);
        p.type = rgbw ? LED_RGBW : volts == 12 ? LED_RGB12 : LED_RGB;
    }
    if (in["order"].is<const char*>()) {
        if (!orderValid(in["order"])) return "Bad color order";
        strcpy(p.order, in["order"]);
    }
    sanitize();
    outputsChanged(now);
    return nullptr;
}

static const char* cmdUpBegin(JsonDocument& in, int link) {
    size_t size = in["size"] | 0;
    if (size == 0) return "Empty animation";
    if (size > MAX_ANIM_BYTES) return "Animation is too big for the controller";
    int8_t signal = -1;
    if (!in["signal"].isNull()) {
        parseName(in["signal"], SIGNAL_NAMES, SIGNAL_COUNT, signal);
        if (signal < 0) return "This controller's firmware is too old for that";
        if (size > MAX_SIGNAL_BYTES) return "This design is too big for a signal";
    }
    dropUpload();
    upSignal = signal;
    up = (uint8_t*)malloc(size);
    if (!up) return "Controller is out of memory";
    upSize = size; upPos = 0; upLink = link;
    upCrc = in["crc"].as<uint32_t>();
    return nullptr;
}

static const char* cmdUpData(JsonDocument& in, int link) {
    if (!up || link != upLink) return "No upload in progress";
    const char* d = in["d"];
    if ((in["off"] | (size_t)0) != upPos || !d) return "Upload out of step";
    int n = b64decode(d, strlen(d), up + upPos, upSize - upPos);
    if (n < 0) { dropUpload(); return "Upload was damaged"; }
    upPos += n;
    return nullptr;
}

struct Others { const char* name; int count; };
static void countOthers(const uint8_t* head, size_t headLen, size_t, void* ctx) {
    Others* o = (Others*)ctx;
    AnimInfo i;
    if (!animHeader(head, headLen, i) || strcmp(i.name, o->name) != 0) o->count++;
}

static const char* cmdUpEnd(JsonDocument& in, int link, uint32_t now) {
    if (!up || link != upLink) return "No upload in progress";
    AnimInfo info;
    if (upPos != upSize || crc32(up, upSize) != upCrc || !animParse(up, upSize, info)) {
        dropUpload();
        return "Upload was damaged";
    }
    if (upSignal >= 0) {
        uint8_t* data = up; size_t len = upSize;
        up = nullptr; dropUpload();
        const char* wrong = signalsPut((Signal)upSignal, data, len, S);
        if (!wrong) stateDue = true;
        return wrong;
    }
    Others others = { info.name, 0 };
    storeAnimList(countOthers, &others);
    if (others.count >= MAX_ANIMS) { dropUpload(); return "Controller is full. Delete an animation first"; }
    if (!storeAnimSave(info.name, up, upSize)) { dropUpload(); return "Could not save on the controller"; }
    uint8_t* data = up; size_t len = upSize;
    up = nullptr; dropUpload();
    bool play = in["play"] | true;
    if (play && leader()) { free(data); changed(now); locked(); return "Saved, but a friend is running the lights for everyone. Turn off sync to play it"; }
    if (play) { live = false; stopOwn(now); startAnim(data, len, now); syncRev++; }
    else free(data);
    changed(now);
    return nullptr;
}

static const char* cmdAnimPlay(JsonDocument& in, uint32_t now) {
    if (const char* no = locked()) return no;
    const char* name = in["name"] | "";
    size_t len = 0;
    uint8_t* data = storeAnimLoad(name, len);
    if (!data) return "Not on the controller";
    if (!startAnim(data, len, now)) return "Saved animation is damaged. Send it again";
    stopOwn(now);
    live = false;
    syncRev++;
    changed(now);
    return nullptr;
}

static const char* cmdAnimDelete(JsonDocument& in, uint32_t now) {
    const char* name = in["name"] | "";
    if (!storeAnimDelete(name)) return "Not on the controller";
    if (strcmp(name, S.anim) == 0) stopAnim();
    changed(now);
    return nullptr;
}

static void listAnim(const uint8_t* head, size_t headLen, size_t size, void* ctx) {
    AnimInfo i;
    if (!animHeader(head, headLen, i)) return;
    JsonObject o = ((JsonArray*)ctx)->add<JsonObject>();
    o["name"] = i.name;
    o["duration"] = i.duration;
    o["loop"] = i.loop;
    o["size"] = size;
}

static const char* cmdSync(JsonDocument& in, uint32_t now) {
    bool on = in["on"] | S.syncOn;
    uint32_t code = in["code"] | S.syncCode;
    if (on != S.syncOn || code != S.syncCode) {
        S.syncOn = on; S.syncCode = code;
        syncRev = 0;     // join whatever the group is already doing
        memset((void*)mates, 0, sizeof(mates));
        lead = false;
        if (!on) S.brightness = S.home;      // our own again
        syncEnable(S.syncOn);
        outputsBuild(S);     // with friends, not every light plays along
    }
    if (in["car"].is<const char*>()) {
        const char* car = in["car"];
        if (strlen(car) >= CAR_TEXT || !carValid(car)) return "Bad car";
        if (strcmp(car, S.car) != 0) { memset(S.car, 0, sizeof(S.car)); strcpy(S.car, car); cardDue = true; }
    }
    if (in["lead"].is<bool>() && in["lead"].as<bool>() != lead) {
        if (in["lead"].as<bool>()) {
            if (!S.syncOn || !S.syncCode) return "Turn on sync with friends first";
            if (const char* no = locked()) return no;
        }
        lead = in["lead"];
        cardDue = true;
    }
    if ((in["mode"].is<int>() || in["convoy"].is<bool>()) && leader()) return locked();
    if (in["mode"].is<int>()) {
        int m = in["mode"];
        if (m < 0 || m >= GROUP_COUNT) return "Unknown behavior";
        if (m != S.groupMode) { S.groupMode = m; syncRev++; }
    }
    if (in["convoy"].is<bool>() && in["convoy"].as<bool>() != S.convoy) { S.convoy = in["convoy"]; syncRev++; }
    if (in["pos"].is<int>()) S.groupPos = constrain(in["pos"].as<int>(), 1, GROUP_MAX);
    S.groupFlip = in["flip"] | S.groupFlip;
    syncAt = now - 1000;     // tell the others right away
    changed(now);
    return nullptr;
}

static void handleJson(int link, const char* line, size_t len, uint32_t now) {
    JsonDocument in, out;
    if (deserializeJson(in, line, len)) return;    // garbled: the app times out and retries
    const char* cmd = in["cmd"] | "";
    out["id"] = in["id"];
    const char* err = nullptr;

    if (!strcmp(cmd, "hello")) {
        out["name"] = devName;
        out["fw"] = FW_VERSION;
        out["proto"] = PROTO_VERSION;
        out["anim"] = 3;     // newest animation format we play
        out["looks"] = LOOK_COUNT;
        out["maxLeds"] = MAX_LEDS;
        out["outputs"] = OUTPUTS;
        out["jobs"] = JOB_ALL;
        out["signals"] = true;       // our own blinker, brake, taillight, startup and switchback
        out["maxSignal"] = MAX_SIGNAL_BYTES;
        out["boost"] = 2;            // red and white together behind a red lens; 2 = also as a color in animations
        out["spots"] = true;         // the place of an output along its side
        out["cars"] = true;  // passes on which car everyone drives
        out["maxAnim"] = MAX_ANIM_BYTES;
        out["packet"] = halPacketSize(link);
        writeState(out["state"].to<JsonObject>());
    }
    else if (!strcmp(cmd, "set"))         err = cmdSet(in, now);
    else if (!strcmp(cmd, "look"))        err = cmdLook(in, now);
    else if (!strcmp(cmd, "stop"))        err = cmdStop(in, now);
    else if (!strcmp(cmd, "driving"))     err = cmdDriving(in, now);
    else if (!strcmp(cmd, "out.set"))     err = cmdOutSet(in, now);
    else if (!strcmp(cmd, "out.list"))    { out["rev"] = outRev; writeOutputs(out["items"].to<JsonArray>()); }
    else if (!strcmp(cmd, "out.find")) {
        int n = in["n"] | -1;
        if (n < 0 || n >= OUTPUTS || !S.out[n].leds) err = "That output has no LEDs";
        else { findOut = n; findAt = now; }
    }
    else if (!strcmp(cmd, "config"))      err = cmdConfig(in, now);
    else if (!strcmp(cmd, "sync"))        err = cmdSync(in, now);
    else if (!strcmp(cmd, "up.begin"))    err = cmdUpBegin(in, link);
    else if (!strcmp(cmd, "up.data"))     err = cmdUpData(in, link);
    else if (!strcmp(cmd, "up.end"))      err = cmdUpEnd(in, link, now);
    else if (!strcmp(cmd, "anim.play"))   err = cmdAnimPlay(in, now);
    else if (!strcmp(cmd, "anim.delete")) err = cmdAnimDelete(in, now);
    else if (!strcmp(cmd, "anim.list")) {
        JsonArray items = out["items"].to<JsonArray>();
        storeAnimList(listAnim, &items);
    }
    else if (!strcmp(cmd, "live.stop")) {
        if (live) { live = false; changed(now, false); }
    }
    else err = "This controller's firmware is too old for that";

    out["ok"] = err == nullptr;
    if (err) out["err"] = err;
    sendDoc(link, out);
}

static void handleFrame(int link, const char* b64, size_t len, uint32_t now) {
    static uint8_t raw[MAX_LEDS * 3];
    int n = b64decode(b64, len, raw, sizeof(raw));
    if (n >= 0 && S.power) {
        for (int i = 0; i < MAX_LEDS; i++) {
            liveLeds[i] = i * 3 + 2 < n ? CRGB(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]) : CRGB(0, 0, 0);
        }
        if (!live) { live = true; changed(now, false); }
        liveAt = now; liveLink = link;
    }
    halSend(link, "{\"f\":1}\n", 8);
}

// ------------------------------------------------------------- public
void controllerBegin(uint32_t now, const char* deviceName) {
    devName = deviceName;
    myId = halId();
    Settings loaded;
    if (storeSettingsLoad(loaded)) S = loaded;
    if (S.rev < 1) {
        // Until 1.4 the daytime lights were on unless switched off, so the LEDs
        // stayed white after stopping a scene. Now they are off unless chosen.
        S.driving.drlStyle = DRL_OFF;
        S.rev = 1;
        saveDue = true; changedAt = now;
    }
    if (S.rev < 2) {         // one strip becomes output 1
        S.out[0].leds = S.leds;
        S.out[0].type = S.rgbw ? LED_RGBW : S.volts == 12 ? LED_RGB12 : LED_RGB;
        S.order[3] = 0;
        strcpy(S.out[0].order, S.order);
        if (S.volts == 12) { S.maxMa12 = S.maxMa; S.maxMa = DEFAULT_MAX_MA; }
        S.rev = 2;
        saveDue = true; changedAt = now;
    }
    if (S.rev < 3) {         // the brake got more styles
        S.brakeStyle = S.driving.oldBrakeFlash ? BRAKE_FLASH : BRAKE_SOLID;
        S.rev = 3;
        saveDue = true; changedAt = now;
    }
    if (S.rev < 4) {         // our own brightness, apart from the one shared with friends
        S.home = S.brightness;
        S.rev = 4;
        saveDue = true; changedAt = now;
    }
    S.show = false;          // nobody should drive off with it still on
    sanitize();
    signalsBegin();
    if (S.anim[0]) {
        size_t len = 0;
        uint8_t* data = storeAnimLoad(S.anim, len);
        if (!startAnim(data, len, now)) S.anim[0] = 0;
    }
    outputsBuild(S);
    lookAt = now;
    drivingBegin(now);
    if (S.syncOn) syncEnable(true);
}

void controllerRx(int link, const uint8_t* data, size_t len, uint32_t now) {
    LineBuf& b = rx[link];
    for (size_t i = 0; i < len; i++) {
        char c = data[i];
        if (c == '\n') {
            if (!b.skip && b.len) {
                if (b.data[0] == '{') handleJson(link, b.data, b.len, now);
                else if (b.data[0] == 'F') handleFrame(link, b.data + 1, b.len - 1, now);
            }
            b.len = 0; b.skip = false;
        } else if (c != '\r' && !b.skip) {
            if (b.len >= RX_LINE_MAX) b.skip = true;
            else b.data[b.len++] = c;
        }
    }
}

void controllerLinkReset(int link) {
    rx[link].len = 0; rx[link].skip = false;
    if (upLink == link) dropUpload();
    if (live && liveLink == link) { live = false; stateDue = true; }
}

static void heard(const SyncPacket& p, uint32_t now) {
    Mate* slot = nullptr;
    for (Mate& m : mates) {
        if (m.id == p.id) { slot = &m; break; }
        if (!m.id && !slot) slot = &m;
    }
    if (!slot) return;                      // the line-up is full
    if (slot->id != p.id) { slot->lead = false; slot->car[0] = 0; cardDue = true; }     // new here: introduce ourselves
    if (slot->id != p.id || slot->pos != p.pos || slot->leds != p.leds) stateDue = true;
    slot->id = p.id; slot->seen = now; slot->pos = p.pos; slot->leds = p.leds;
}

static void heardCard(CardPacket& p) {
    if (p.magic != 0x44524143 || p.code != S.syncCode || !p.id || p.id == myId) return;
    if (!carValid(p.car)) p.car[0] = 0;
    for (Mate& m : mates) {
        if (m.id != p.id) continue;
        if (m.lead == (p.lead != 0) && strcmp(m.car, p.car) == 0) return;
        m.lead = p.lead != 0;
        strcpy(m.car, p.car);
        // Two at once, say after being out of reach: the lowest id keeps it.
        if (m.lead && lead && m.id < myId) { lead = false; cardDue = true; }
        stateDue = true;
        return;
    }
}

static void syncTick(uint32_t now) {
    if (!S.syncOn || !S.syncCode) return;
    CardPacket card;
    while (syncReceiveCard(card)) heardCard(card);
    advanceClock(now);
    SyncPacket mine, p;
    memset((void*)&mine, 0, sizeof(mine));
    mine.magic = 0x3443434F; mine.code = S.syncCode; mine.rev = syncRev;
    mine.look = S.look; mine.mode = S.groupMode; mine.convoy = S.convoy; mine.brightness = S.brightness; mine.speed = S.speed;
    while (syncReceive(p)) {
        if (p.magic != mine.magic || p.code != mine.code || !p.id || p.id == myId) continue;
        p.look.name[sizeof(p.look.name) - 1] = 0;
        if (p.look.name[0] && !lookValid(p.look)) continue;
        if (p.mode >= GROUP_COUNT || p.pos < 1 || p.pos > GROUP_MAX || p.leds < 1 || p.leds > MAX_LEDS) continue;
        heard(p, now);
        // The latest change wins everywhere; ties settle the same way on every vehicle.
        int newer = p.rev != mine.rev ? (p.rev > mine.rev ? 1 : -1)
            : memcmp(&p.look, &mine.look, offsetof(SyncPacket, speed) + 1 - offsetof(SyncPacket, look));
        const Mate* boss = leader();
        if (newer > 0 && lead) {
            // Ours to decide: outbid it, which also brings back a friend whose
            // older firmware doesn't know about the lock.
            bool same = memcmp(&p.look, &mine.look, offsetof(SyncPacket, speed) + 1 - offsetof(SyncPacket, look)) == 0;
            syncRev = mine.rev = p.rev + (same ? 0 : 1);
        } else if (newer > 0 && boss && boss->id != p.id) {
            // Not theirs to change. The leader will say what it should be.
        } else if (newer > 0) {
            stopAnim();
            S.look = p.look; S.groupMode = p.mode; S.convoy = p.convoy != 0; S.brightness = p.brightness; S.speed = p.speed;
            lookClock = p.clock; lookRest = 0;
            sanitize();
            syncRev = p.rev;
            mine.rev = p.rev; mine.look = p.look; mine.mode = p.mode; mine.convoy = p.convoy; mine.brightness = p.brightness; mine.speed = p.speed;
            changed(now);
        } else if (newer == 0 && p.id < myId) {
            // Everyone keeps time with the lowest id. Small differences are eased
            // out so that nothing visibly jumps.
            int32_t off = (int32_t)(p.clock - lookClock);
            lookClock += abs(off) > 150 ? off : off / 4;
        }
    }
    for (Mate& m : mates) if (m.id && now - m.seen > 3000) { m.id = 0; stateDue = true; }
    // Off, or playing something of our own: leave the line-up, the others close the gap.
    static uint32_t sentRev = 0;
    if (inGroup() && (now - syncAt >= 250 || sentRev != syncRev)) {
        syncAt = now; sentRev = syncRev;
        mine.id = myId; mine.pos = S.groupPos; mine.leds = S.leds; mine.clock = lookClock;
        syncSend(mine);
    }
    static uint32_t cardAt = 0;
    if (inGroup() && (now - cardAt >= 1000 || cardDue)) {
        cardAt = now; cardDue = false;
        memset((void*)&card, 0, sizeof(card));
        card.magic = 0x44524143; card.code = S.syncCode; card.id = myId;
        card.lead = lead; strcpy(card.car, S.car);
        syncSendCard(card);
    }
}

// Each vehicle is 1024 long in the shared patterns, whatever its LED count, and
// 471 wide for the big loop.
static const uint32_t LONG = 1024, WIDE = 471;

// How far across the line-up an LED is within its vehicle, 0-1023.
static uint32_t acrossVehicle(const MainLed& m, uint16_t i) {
    if (!outputsPlaced()) return (uint32_t)i * LONG / mainCount();
    // Front to back: 0 at the nose. Side by side: 0 is the left for the people
    // watching, which is the right of a vehicle that faces them.
    switch (m.side) {
        case SIDE_FRONT: return S.convoy ? 0 : LONG - 1 - m.along;
        case SIDE_RIGHT: return S.convoy ? m.along : 0;
        case SIDE_REAR:  return S.convoy ? LONG - 1 : m.along;
        case SIDE_LEFT:  return S.convoy ? LONG - 1 - m.along : LONG - 1;
        default:         return LONG / 2;
    }
}

// How far along one lap around the group, or -1 for a side that faces another
// vehicle. The lead has its front and sides in it, the last its sides and rear.
static int32_t aroundGroup(const MainLed& m, const Place& p) {
    uint32_t n = p.count, k = p.index, end = n - 1 - k, f = m.along, w = f * WIDE / LONG;
    if (S.convoy) switch (m.side) {
        case SIDE_FRONT: return k == 0 ? w : -1;
        case SIDE_RIGHT: return WIDE + k * LONG + f;
        case SIDE_REAR:  return end == 0 ? WIDE + n * LONG + w : -1;
        case SIDE_LEFT:  return 2 * WIDE + n * LONG + end * LONG + f;
        default: return -1;
    }
    switch (m.side) {
        case SIDE_FRONT: return end * WIDE + w;
        case SIDE_RIGHT: return k == 0 ? n * WIDE + f : -1;
        case SIDE_REAR:  return n * WIDE + LONG + k * WIDE + w;
        case SIDE_LEFT:  return end == 0 ? 2 * n * WIDE + LONG + f : -1;
        default: return -1;
    }
}

// The main scene as this vehicle should show it.
static void drawLook() {
    LookBrush brush(S.look, S.look.fx == LOOK_MUSIC ? halLoudness() : 0);
    uint16_t n = mainCount();
    Place p = myPlace();
    uint8_t mode = p.count > 1 ? S.groupMode : GROUP_SAME;
    if (mode == GROUP_LOOP && !outputsPlaced()) mode = GROUP_TRAVEL;
    bool flip = S.syncOn && S.groupFlip;
    uint32_t c = lookClock;
    bool rest = false;                       // only the background
    if (mode == GROUP_MIRROR && p.index * 2 >= p.count) flip = !flip;
    if (mode == GROUP_TURNS) rest = c / S.look.cycle % p.count != p.index;
    if (mode == GROUP_FOLLOW) c += (uint32_t)S.look.cycle * (p.count - p.index) / p.count;
    uint32_t lap = S.convoy ? 2 * (WIDE + p.count * LONG) : 2 * (p.count * WIDE + LONG);
    if (mode == GROUP_LOOP) c = (uint64_t)c * 2 * (WIDE + LONG) / lap;      // the same pace however long the line

    for (uint16_t i = 0; i < n; i++) {
        const MainLed& m = mainLed(flip ? n - 1 - i : i);
        CRGB& led = leds[m.address];
        if (rest) led = brush.background();
        else if (mode == GROUP_TRAVEL) led = brush.at(p.index * LONG + acrossVehicle(m, i), p.count * LONG, c);
        else if (mode == GROUP_LOOP) {
            int32_t at = aroundGroup(m, p);
            led = at < 0 ? brush.background() : brush.at(at, lap, c);
        }
        else led = brush.at(i, n, c);
    }
}

// Outputs that don't follow the main scene.
static void drawOwn(CRGB drl) {
    for (uint8_t o = 0; o < OUTPUTS; o++) {
        const Output& p = S.out[o];
        if (!p.leds) continue;
        if (p.look.name[0]) {
            LookBrush brush(p.look, p.look.fx == LOOK_MUSIC ? halLoudness() : 0);
            for (uint16_t i = 0; i < p.leds; i++) leds[outputLed(S, o, i)] = brush.at(i, p.leds, ownClock[o]);
        } else if (outputHasDrl(S, o)) {
            fill_solid(leds + outputsFirst(o), p.leds, drl);
        }
    }
}

void controllerTick(uint32_t now, const DriveInputs& inputs) {
    drivingInputs(now, inputs, S);
    if (live && now - liveAt > LIVE_TIMEOUT_MS) { live = false; stateDue = true; }
    if (anim && !live && !animInfo.loop && now - animStart >= animInfo.duration) { stopAnim(); changed(now); }
    syncTick(now);
    if (stateDue && now - stateAt >= 100) {
        stateDue = false; stateAt = now;
        JsonDocument doc;
        doc["ev"] = "state";
        writeState(doc.as<JsonObject>());
        for (int i = 0; i < LINK_COUNT; i++) sendDoc(i, doc);
    }
    if (saveDue && now - changedAt >= SAVE_DELAY_MS) { saveDue = false; storeSettingsSave(S); }
}

void controllerDraw(uint32_t now) {
    uint16_t n = S.leds;
    advanceClock(now);
    for (uint8_t o = 0; o < OUTPUTS; o++)
        memset(level + outputsFirst(o), live ? max(S.brightness, (uint8_t)10) : outputJoins(S, o) && !outputHasDrl(S, o) ? S.brightness : S.home, S.out[o].leds);

    if (!S.power) {
        fill_solid(leds, n, CRGB(0, 0, 0));
    } else if (live) {
        for (uint16_t i = 0; i < n; i++) leds[i] = liveLeds[i];
    } else if (!drivingStartup(now, leds, n, S.driving)) {
        CRGB drl = drivingDrl(S.driving);
        if (anim) animRender(anim, animLen, (now - animStart) % animInfo.duration, leds, n);
        else if (S.look.name[0]) {
            fill_solid(leds, n, CRGB(0, 0, 0));
            drawLook();
        }
        else {
            // Nothing playing: the daytime light, on its own outputs if it has any.
            bool some = false;
            for (const Output& p : S.out) some |= p.leds && (p.jobs & JOB_DRL);
            fill_solid(leds, n, some ? CRGB(0, 0, 0) : drl);
        }
        drawOwn(drl);
        drivingTail(now, leds, level, n, S);
        drivingBack(now, leds, n, S);
    }
    if (findOut >= 0) {
        if (now - findAt > 3000) findOut = -1;
        else fill_solid(leds + outputsFirst(findOut), S.out[findOut].leds, (now - findAt) / 200 % 2 ? CRGB(0, 0, 0) : CRGB(255, 255, 255));
    }
    memset(white, 0, n);
    drivingSignals(now, leds, white, level, n, S);   // the car's signals always win

    // The strips have one brightness, so the LEDs that need less are dimmed here.
    bool needed = false;
    frameLevel = 0;
    for (uint16_t i = 0; i < n; i++) { frameLevel = max(frameLevel, (uint8_t)(level[i] & 127)); needed |= level[i] >= 128; }
    for (uint16_t i = 0; i < n; i++) {
        uint8_t k = level[i] & 127;
        if (k == frameLevel) continue;
        for (uint8_t c = 0; c < 3; c++) leds[i][c] = ((uint16_t)leds[i][c] * k + frameLevel / 2) / frameLevel;
    }
    if (needed) outputsShare(S, leds, white, level, frameLevel);
}

CRGB* controllerLeds() { return leds; }
const uint8_t* controllerWhite() { return white; }
const Settings& controllerSettings() { return S; }
uint8_t controllerBrightness() { return frameLevel; }
