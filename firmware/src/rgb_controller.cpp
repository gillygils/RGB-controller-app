#include "rgb_controller.h"
#include "anim.h"
#include "looks.h"
#include <ArduinoJson.h>
#include <string>

// Protocol: one message per line, the same over USB and Bluetooth.
//   app -> controller   {"id":7,"cmd":"set","brightness":60}
//   controller -> app   {"id":7,"ok":true}   or   {"id":7,"ok":false,"err":"..."}
//   controller -> app   {"ev":"state",...}   whenever something changes
//   app -> controller   F<base64 r,g,b,r,g,b...>   one live frame, answered {"f":1}
// Lines that start with anything else are ignored, so log output is harmless.

static const char* STARTUP_NAMES[] = { "none", "fade", "sequential", "flash", "rainbow" };
static const char* DRL_NAMES[]     = { "solid", "breathing", "off" };
static const char* BLINKER_NAMES[] = { "sequential", "standard", "chase" };

static Settings S;
static const char* devName = "";
static CRGB leds[MAX_LEDS];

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

static bool live = false;
static int liveLink = -1;
static uint32_t liveAt = 0;
static CRGB liveLeds[MAX_LEDS];

static bool saveDue = false, stateDue = false;
static uint32_t changedAt = 0, stateAt = 0;
static uint32_t syncRev = 0, syncAt = 0;
static uint32_t lookClock = 0, lookRest = 0, lookAt = 0;       // runs faster or slower with the speed setting

struct Mate { uint32_t id, seen; uint16_t leds; uint8_t pos; };
static Mate mates[GROUP_MAX - 1];                // friends heard lately; id 0 = free
static uint32_t myId = 0;

static_assert(offsetof(Settings, power) == SETTINGS_1_1_SIZE, "older saved settings would be misread");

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
    lookRest += (now - lookAt) * RATE[S.speed - 1];
    lookAt = now; lookClock += lookRest / 100; lookRest %= 100;
}

// A friend counts only while we take part ourselves.
static bool inGroup() { return S.syncOn && S.syncCode && S.power && !S.anim[0]; }

// Our place in the line-up, left to right.
struct Place { uint8_t index, count; uint16_t first, total; };
static Place myPlace() {
    Place p = { 0, 1, 0, S.leds };
    if (!inGroup()) return p;
    for (const Mate& m : mates) {
        if (!m.id) continue;
        p.count++; p.total += m.leds;
        if (m.pos < S.groupPos || (m.pos == S.groupPos && m.id < myId)) { p.index++; p.first += m.leds; }
    }
    return p;
}

static void changed(uint32_t now, bool save = true) {
    stateDue = true;
    if (save) { saveDue = true; changedAt = now; }
}

static void dropUpload() { free(up); up = nullptr; upLink = -1; }

static void stopAnim() {
    free(anim); anim = nullptr; animLen = 0;
    S.anim[0] = 0;
}

static void stopLook() { S.look = Look(); }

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

static void sanitize() {
    S.brightness = constrain(S.brightness, 0, 100);
    S.speed = constrain(S.speed, 1, 10);
    S.look.name[sizeof(S.look.name) - 1] = 0;
    if (S.look.name[0] && !lookValid(S.look)) stopLook();
    if (S.volts != 12) S.volts = 5;
    S.order[3] = 0;
    if (!orderValid(S.order)) strcpy(S.order, "GRB");
    S.leds = constrain(S.leds, 1, MAX_LEDS);
    S.maxMa = constrain(S.maxMa, 100, 60000);
    S.anim[MAX_NAME] = 0;
    S.groupPos = constrain(S.groupPos, 1, GROUP_MAX);
    if (S.groupMode >= GROUP_COUNT) S.groupMode = GROUP_SAME;
    DrivingConfig& d = S.driving;
    if (d.startupAnim >= STARTUP_COUNT) d.startupAnim = STARTUP_SEQUENTIAL;
    if (d.drlStyle >= DRL_COUNT) d.drlStyle = DRL_SOLID;
    if (d.blinkerStyle >= BLINKER_COUNT) d.blinkerStyle = BLINKER_SEQUENTIAL;
    d.blinkerCycles = constrain(d.blinkerCycles, 1, 10);
}

static void writeState(JsonObject o) {
    char hex[8];
    o["brightness"] = S.brightness;
    o["speed"] = S.speed;
    o["power"] = S.power;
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
    o["rgbw"] = S.rgbw;
    o["volts"] = S.volts;
    o["order"] = (const char*)S.order;
    JsonObject y = o["sync"].to<JsonObject>();
    y["on"] = S.syncOn;
    y["code"] = S.syncCode;
    y["pos"] = S.groupPos;
    y["mode"] = S.groupMode;
    y["flip"] = S.groupFlip;
    JsonArray ms = y["mates"].to<JsonArray>();
    for (const Mate& m : mates) {
        if (!m.id) continue;
        JsonObject f = ms.add<JsonObject>();
        char name[16];
        snprintf(name, sizeof(name), "OCC-RGB-%04X", (unsigned)(m.id & 0xFFFF));
        f["name"] = name; f["pos"] = m.pos; f["leds"] = m.leds;
    }
    const DrivingConfig& c = S.driving;
    JsonObject d = o["driving"].to<JsonObject>();
    d["startup"] = STARTUP_NAMES[c.startupAnim];
    toHex(c.drlColor, hex);
    d["drl"]["style"] = DRL_NAMES[c.drlStyle];
    d["drl"]["color"] = hex;
    toHex(c.blinkerColor, hex);
    d["blinker"]["style"] = BLINKER_NAMES[c.blinkerStyle];
    d["blinker"]["oneTouch"] = c.oneTouchBlinker;
    d["blinker"]["cycles"] = c.blinkerCycles;
    d["blinker"]["color"] = hex;
    toHex(c.brakeColor, hex);
    d["brake"]["flash"] = c.brakeFlash;
    d["brake"]["color"] = hex;
}

// ------------------------------------------------------------- commands
// Each returns nullptr on success or a message a person can act on.
static const char* cmdSet(JsonDocument& in, uint32_t now) {
    if (in["brightness"].is<int>()) S.brightness = constrain(in["brightness"].as<int>(), 0, 100);
    if (in["speed"].is<int>()) S.speed = constrain(in["speed"].as<int>(), 1, 10);
    if (in["power"].is<bool>()) {
        S.power = in["power"];
        if (!S.power) live = false;
    }
    syncRev++;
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
    // A new color on the scene that is already playing should not restart it.
    if (strcmp(l.name, S.look.name) != 0) { lookClock = lookRest = 0; lookAt = now; }
    stopAnim();
    live = false;
    S.look = l;
    S.power = true;
    syncRev++;
    changed(now);
    return nullptr;
}

static const char* cmdStop(uint32_t now) {
    stopAnim(); stopLook();
    live = false;
    syncRev++;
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
    parseHex(in["blinker"]["color"], c.blinkerColor);
    c.brakeFlash = in["brake"]["flash"] | c.brakeFlash;
    parseHex(in["brake"]["color"], c.brakeColor);
    sanitize();
    changed(now);
    return nullptr;
}

static const char* cmdConfig(JsonDocument& in, uint32_t now) {
    if (in["leds"].is<int>()) S.leds = constrain(in["leds"].as<int>(), 1, MAX_LEDS);
    if (in["maxMa"].is<int>()) S.maxMa = constrain(in["maxMa"].as<int>(), 100, 60000);
    S.rgbw = in["rgbw"] | S.rgbw;
    if (in["volts"].is<int>()) S.volts = in["volts"].as<int>() == 12 ? 12 : 5;
    if (in["order"].is<const char*>()) {
        if (!orderValid(in["order"])) return "Bad color order";
        strcpy(S.order, in["order"]);
    }
    changed(now);
    return nullptr;
}

static const char* cmdUpBegin(JsonDocument& in, int link) {
    size_t size = in["size"] | 0;
    if (size == 0) return "Empty animation";
    if (size > MAX_ANIM_BYTES) return "Animation is too big for the controller";
    dropUpload();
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
    Others others = { info.name, 0 };
    storeAnimList(countOthers, &others);
    if (others.count >= MAX_ANIMS) { dropUpload(); return "Controller is full. Delete an animation first"; }
    if (!storeAnimSave(info.name, up, upSize)) { dropUpload(); return "Could not save on the controller"; }
    uint8_t* data = up; size_t len = upSize;
    up = nullptr; dropUpload();
    if (in["play"] | true) { live = false; startAnim(data, len, now); syncRev++; }
    else free(data);
    changed(now);
    return nullptr;
}

static const char* cmdAnimPlay(JsonDocument& in, uint32_t now) {
    const char* name = in["name"] | "";
    size_t len = 0;
    uint8_t* data = storeAnimLoad(name, len);
    if (!data) return "Not on the controller";
    if (!startAnim(data, len, now)) return "Saved animation is damaged. Send it again";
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
        syncEnable(S.syncOn);
    }
    if (in["mode"].is<int>()) {
        int m = in["mode"];
        if (m < 0 || m >= GROUP_COUNT) return "Unknown behavior";
        if (m != S.groupMode) { S.groupMode = m; syncRev++; }
    }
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
        out["maxAnim"] = MAX_ANIM_BYTES;
        out["packet"] = halPacketSize(link);
        writeState(out["state"].to<JsonObject>());
    }
    else if (!strcmp(cmd, "set"))         err = cmdSet(in, now);
    else if (!strcmp(cmd, "look"))        err = cmdLook(in, now);
    else if (!strcmp(cmd, "stop"))        err = cmdStop(now);
    else if (!strcmp(cmd, "driving"))     err = cmdDriving(in, now);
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
    sanitize();
    if (S.anim[0]) {
        size_t len = 0;
        uint8_t* data = storeAnimLoad(S.anim, len);
        if (!startAnim(data, len, now)) S.anim[0] = 0;
    }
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
    if (slot->id != p.id || slot->pos != p.pos || slot->leds != p.leds) stateDue = true;
    slot->id = p.id; slot->seen = now; slot->pos = p.pos; slot->leds = p.leds;
}

static void syncTick(uint32_t now) {
    if (!S.syncOn || !S.syncCode) return;
    advanceClock(now);
    SyncPacket mine, p;
    memset((void*)&mine, 0, sizeof(mine));
    mine.magic = 0x3343434F; mine.code = S.syncCode; mine.rev = syncRev;
    mine.look = S.look; mine.mode = S.groupMode; mine.brightness = S.brightness; mine.speed = S.speed;
    while (syncReceive(p)) {
        if (p.magic != mine.magic || p.code != mine.code || !p.id || p.id == myId) continue;
        p.look.name[sizeof(p.look.name) - 1] = 0;
        if (p.look.name[0] && !lookValid(p.look)) continue;
        if (p.mode >= GROUP_COUNT || p.pos < 1 || p.pos > GROUP_MAX || p.leds < 1 || p.leds > MAX_LEDS) continue;
        heard(p, now);
        // The latest change wins everywhere; ties settle the same way on every vehicle.
        int newer = p.rev != mine.rev ? (p.rev > mine.rev ? 1 : -1)
            : memcmp(&p.look, &mine.look, offsetof(SyncPacket, speed) + 1 - offsetof(SyncPacket, look));
        if (newer > 0) {
            stopAnim();
            S.look = p.look; S.groupMode = p.mode; S.brightness = p.brightness; S.speed = p.speed;
            lookClock = p.clock; lookRest = 0;
            sanitize();
            syncRev = p.rev;
            mine.rev = p.rev; mine.look = p.look; mine.mode = p.mode; mine.brightness = p.brightness; mine.speed = p.speed;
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
}

// The scene as this vehicle should show it.
static void drawLook(uint16_t n) {
    uint16_t level = S.look.fx == LOOK_MUSIC ? halLoudness() : 0;
    Place p = myPlace();
    bool flip = S.syncOn && S.groupFlip;
    uint16_t first = 0, total = n;
    uint32_t c = lookClock;
    if (p.count > 1) switch (S.groupMode) {
        case GROUP_TRAVEL: first = p.first; total = p.total; break;
        case GROUP_MIRROR: if (p.index * 2 >= p.count) flip = !flip; break;
        case GROUP_TURNS:
            if (c / S.look.cycle % p.count != p.index) {
                bool bg = (S.look.flags & LOOK_BG) && S.look.count > 1;
                fill_solid(leds, n, bg ? S.look.colors[S.look.count - 1] : CRGB(0, 0, 0));
                return;
            }
            break;
        case GROUP_FOLLOW: c += (uint32_t)S.look.cycle * (p.count - p.index) / p.count; break;
    }
    lookDraw(S.look, leds, n, c, level, first, total, flip);
}

void controllerTick(uint32_t now, const DriveInputs& inputs) {
    drivingInputs(now, inputs, S.driving);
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

    if (!S.power) {
        fill_solid(leds, n, CRGB(0, 0, 0));
    } else if (live) {
        for (uint16_t i = 0; i < n; i++) leds[i] = liveLeds[i];
    } else if (!drivingStartup(now, leds, n, S.driving)) {
        if (anim) animRender(anim, animLen, (now - animStart) % animInfo.duration, leds, n);
        else if (S.look.name[0]) drawLook(n);
        else drivingDrl(leds, n, S.driving);
    }
    drivingSignals(now, leds, n, S.driving);   // the car's signals always win
}

CRGB* controllerLeds() { return leds; }
const Settings& controllerSettings() { return S; }
uint8_t controllerBrightness() { return live && S.brightness < 10 ? 10 : S.brightness; }
