// Runs the real controller code (everything except the radio, USB, flash and
// LED drivers) as a PC program, driven line by line by test/e2e.js:
//   R <link> <hex>   bytes arrive from an app      X <link>   app went away
//   T <ms>           time passes                   I <l><r><b><rev> car signals, 0/1
//   D                print the frame: D <brightness> <rrggbb...>
// Prints "S <link> <hex>" for everything the controller sends.
#include "../../src/rgb_controller.h"
#include "../../src/outputs.h"
#include <dirent.h>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

uint32_t hostNow = 1000;
static std::string dir;
static DriveInputs inputs = { false, false, false, false };

void halSend(int link, const char* d, size_t n) {
    printf("S %d ", link);
    for (size_t i = 0; i < n; i++) printf("%02x", (uint8_t)d[i]);
    printf("\n");
}
static uint16_t loudness = 0;
uint16_t halLoudness() { return loudness; }
static uint32_t boardId = 0x1000;
uint32_t halId() { return boardId; }
uint16_t halPacketSize(int link) { return link >= 2 ? 182 : 512; }

static std::string path(const char* name) {
    std::string p = dir + "/a_";
    char b[3];
    for (; *name; name++) { snprintf(b, 3, "%02x", (uint8_t)*name); p += b; }
    return p;
}
static bool put(const std::string& p, const void* d, size_t n) {
    FILE* f = fopen(p.c_str(), "wb");
    if (!f) return false;
    bool ok = fwrite(d, 1, n, f) == n;
    fclose(f);
    return ok;
}
static uint8_t* get(const std::string& p, size_t& n) {
    FILE* f = fopen(p.c_str(), "rb");
    if (!f) return nullptr;
    fseek(f, 0, SEEK_END); n = ftell(f); rewind(f);
    uint8_t* d = (uint8_t*)malloc(n ? n : 1);
    n = fread(d, 1, n, f);
    fclose(f);
    return d;
}
bool storeSettingsLoad(Settings& s) {
    size_t n; uint8_t* d = get(dir + "/settings", n);
    bool ok = d && n >= SETTINGS_1_1_SIZE;
    if (ok) memcpy((void*)&s, d, min(n, sizeof(Settings)));
    free(d);
    return ok;
}
void storeSettingsSave(const Settings& s) { put(dir + "/settings", &s, sizeof(s)); }
bool storeSignalSave(uint8_t w, const uint8_t* d, size_t n) { return put(dir + "/s" + std::to_string(w), d, n); }
uint8_t* storeSignalLoad(uint8_t w, size_t& n) { return get(dir + "/s" + std::to_string(w), n); }
bool storeAnimSave(const char* name, const uint8_t* d, size_t n) { return put(path(name), d, n); }
uint8_t* storeAnimLoad(const char* name, size_t& n) { return get(path(name), n); }
bool storeAnimDelete(const char* name) { return unlink(path(name).c_str()) == 0; }
void storeAnimList(void (*each)(const uint8_t*, size_t, size_t, void*), void* ctx) {
    DIR* o = opendir(dir.c_str());
    while (dirent* e = readdir(o)) {
        if (strncmp(e->d_name, "a_", 2)) continue;
        size_t n; uint8_t* d = get(dir + "/" + e->d_name, n);
        each(d, min(n, (size_t)64), n, ctx);
        free(d);
    }
    closedir(o);
}

// Sync packets: printed as "Y <hex>", received the same way.
static bool syncOn = false;
void syncEnable(bool on) { syncOn = on; }
void syncSend(const SyncPacket& p) {
    printf("Y ");
    for (size_t i = 0; i < sizeof(p); i++) printf("%02x", ((const uint8_t*)&p)[i]);
    printf("\n");
}
static std::string airIn, cardIn;
void syncSendCard(const CardPacket& p) {
    printf("Y ");
    for (size_t i = 0; i < sizeof(p); i++) printf("%02x", ((const uint8_t*)&p)[i]);
    printf("\n");
}
bool syncReceiveCard(CardPacket& p) {
    if (!syncOn || cardIn.size() < sizeof(p)) return false;
    memcpy((void*)&p, cardIn.data(), sizeof(p));
    cardIn.erase(0, sizeof(p));
    return true;
}
bool syncReceive(SyncPacket& p) {
    if (!syncOn || airIn.size() < sizeof(p)) return false;
    memcpy(&p, airIn.data(), sizeof(p));
    airIn.erase(0, sizeof(p));
    return true;
}

static std::string unhex(const char* s) {
    std::string o;
    unsigned v;
    while (sscanf(s, "%2x", &v) == 1) { o += (char)v; s += 2; }
    return o;
}

int main(int argc, char** argv) {
    dir = argv[1];
    if (argc > 2) boardId = strtoul(argv[2], nullptr, 0);
    mkdir(dir.c_str(), 0755);
    setvbuf(stdout, nullptr, _IOLBF, 0);
    controllerBegin(hostNow, "OCC-RGB-TEST");
    char* line = nullptr;
    size_t cap = 0;
    while (getline(&line, &cap, stdin) > 0) {
        switch (line[0]) {
            case 'R': { std::string b = unhex(line + 4); controllerRx(line[2] - '0', (const uint8_t*)b.data(), b.size(), hostNow); break; }
            case 'M': loudness = atoi(line + 2); break;
            case 'X': controllerLinkReset(line[2] - '0'); break;
            case 'I': inputs = { line[2] == '1', line[3] == '1', line[4] == '1', line[5] == '1' }; break;
            case 'Y': {                     // told apart by length, like on the chip
                std::string b = unhex(line + 2);
                if (b.size() == sizeof(SyncPacket)) airIn += b;
                if (b.size() == sizeof(CardPacket)) cardIn += b;
                break;
            }
            case 'T':
                for (int left = atoi(line + 2); left > 0; left -= 4) {
                    hostNow += min(left, 4);
                    controllerTick(hostNow, inputs);
                    if (hostNow % 16 < 4) controllerDraw(hostNow);
                }
                break;
            case 'P': {                     // how far each output is dimmed, 0-255
                uint8_t k[OUTPUTS];
                controllerDraw(hostNow);
                outputsLimit(controllerSettings(), controllerLeds(), controllerWhite(), controllerBrightness(), k);
                printf("P");
                for (uint8_t v : k) printf(" %d", v);
                printf("\n");
                break;
            }
            case 'W': {                     // the bytes that leave output <n>, four per LED
                const Settings& s = controllerSettings();
                uint8_t o = line[2] - '0';
                static CRGB out[MAX_LEDS * 4 / 3 + 1];
                controllerDraw(hostNow);
                outputsPack(controllerLeds() + outputsFirst(o), controllerWhite() + outputsFirst(o), s.out[o].leds, s.out[o].order, out);
                printf("P");
                for (int i = 0; i < s.out[o].leds * 4; i++) printf(" %d", i % 3 == 0 ? out[i / 3].g : i % 3 == 1 ? out[i / 3].r : out[i / 3].b);
                printf("\n");
                break;
            }
            case 'D':
                controllerDraw(hostNow);
                printf("D %d ", controllerBrightness());
                for (int i = 0; i < controllerSettings().leds; i++) {
                    CRGB c = controllerLeds()[i];
                    printf("%02x%02x%02x", c.r, c.g, c.b);
                }
                printf("\n");
                break;
        }
    }
    free(line);
}
