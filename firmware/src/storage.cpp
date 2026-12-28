#include "rgb_hal.h"
#include <LittleFS.h>
#include <Preferences.h>

static const char* DIR = "/a";
static bool ready = false;

static bool mount() {
    if (!ready) {
        ready = LittleFS.begin(true);   // formats on first boot
        if (ready) LittleFS.mkdir(DIR);
        else Serial.println("Storage failed to start");
    }
    return ready;
}

// Names can hold any characters, so files are called by a hash of the name.
static String pathFor(const char* name) {
    uint32_t h = 2166136261u;
    for (const char* p = name; *p; p++) h = (h ^ (uint8_t)*p) * 16777619u;
    char buf[24];
    snprintf(buf, sizeof(buf), "%s/%08lx.bin", DIR, (unsigned long)h);
    return String(buf);
}

// Settings only ever grow, so an older, shorter copy is still good.
bool storeSettingsLoad(Settings& s) {
    Preferences p;
    if (!p.begin("rgb", true)) return false;
    size_t n = p.getBytesLength("s2");
    uint8_t buf[sizeof(Settings) + 64];
    bool ok = n >= SETTINGS_1_1_SIZE && n <= sizeof(buf) && p.getBytes("s2", buf, n) == n;
    p.end();
    if (ok) memcpy((void*)&s, buf, min(n, sizeof(Settings)));
    return ok;
}

void storeSettingsSave(const Settings& s) {
    Preferences p;
    if (!p.begin("rgb", false)) return;
    p.putBytes("s2", &s, sizeof(Settings));
    p.end();
}

bool storeAnimSave(const char* name, const uint8_t* data, size_t len) {
    if (!mount() || LittleFS.totalBytes() - LittleFS.usedBytes() < len + 8192) return false;
    File f = LittleFS.open(pathFor(name), "w");
    if (!f) return false;
    size_t n = f.write(data, len);
    f.close();
    return n == len;
}

uint8_t* storeAnimLoad(const char* name, size_t& len) {
    if (!mount() || !LittleFS.exists(pathFor(name))) return nullptr;
    File f = LittleFS.open(pathFor(name), "r");
    if (!f) return nullptr;
    len = f.size();
    uint8_t* d = len && len <= MAX_ANIM_BYTES ? (uint8_t*)malloc(len) : nullptr;
    if (d && f.read(d, len) != len) { free(d); d = nullptr; }
    f.close();
    return d;
}

bool storeAnimDelete(const char* name) {
    return mount() && LittleFS.exists(pathFor(name)) && LittleFS.remove(pathFor(name));
}

void storeAnimList(void (*each)(const uint8_t*, size_t, size_t, void*), void* ctx) {
    if (!mount()) return;
    File dir = LittleFS.open(DIR);
    if (!dir) return;
    for (File f = dir.openNextFile(); f; f = dir.openNextFile()) {
        uint8_t head[64];
        size_t n = f.read(head, sizeof(head));
        each(head, n, f.size(), ctx);
    }
}

// Signals: written next to the old one first, so that losing power halfway
// never leaves the car with half a brake light.
bool storeSignalSave(uint8_t which, const uint8_t* data, size_t len) {
    if (!mount() || LittleFS.totalBytes() - LittleFS.usedBytes() < len + 8192) return false;
    LittleFS.mkdir("/s");
    String path = "/s/" + String(which), fresh = path + ".new";
    File f = LittleFS.open(fresh, "w");
    if (!f) return false;
    size_t n = f.write(data, len);
    f.close();
    return n == len && LittleFS.rename(fresh, path);
}

uint8_t* storeSignalLoad(uint8_t which, size_t& len) {
    String path = "/s/" + String(which);
    if (!mount() || !LittleFS.exists(path)) return nullptr;
    File f = LittleFS.open(path, "r");
    if (!f) return nullptr;
    len = f.size();
    uint8_t* d = len && len <= MAX_SIGNAL_BYTES + 4 ? (uint8_t*)malloc(len) : nullptr;
    if (d && f.read(d, len) != len) { free(d); d = nullptr; }
    f.close();
    return d;
}
