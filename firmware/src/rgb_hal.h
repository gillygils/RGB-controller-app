#pragma once
#include "config.h"
#include <stddef.h>

// What the controller logic needs from the outside world. main.cpp, storage.cpp,
// ble_link.cpp and friend_sync.cpp implement it on the chip; test/host/host.cpp
// implements it on a PC so the real controller code can be tested without a board.

// Links: 0 = USB, 1 = UART, 2.. = Bluetooth connections.
#define LINK_COUNT 5

void halSend(int link, const char* data, size_t len);
uint16_t halLoudness();              // 0-65535, from the microphone
uint16_t halPacketSize(int link);   // biggest write the link accepts in one go

bool storeSettingsLoad(Settings& s);
void storeSettingsSave(const Settings& s);
bool storeAnimSave(const char* name, const uint8_t* data, size_t len);
uint8_t* storeAnimLoad(const char* name, size_t& len);          // malloc'd, or nullptr
bool storeAnimDelete(const char* name);
void storeAnimList(void (*each)(const uint8_t* head, size_t headLen, size_t size, void* ctx), void* ctx);
bool storeSignalSave(uint8_t which, const uint8_t* data, size_t len);
uint8_t* storeSignalLoad(uint8_t which, size_t& len);           // malloc'd, or nullptr

struct SyncPacket {
    uint32_t magic;
    uint32_t code;
    uint32_t rev;        // higher = more recent change
    Look look;
    uint8_t mode, convoy, brightness, speed;      // look to speed is what everyone agrees on
    uint8_t pos;                          // the rest is about the sender
    uint16_t leds;
    uint32_t id, clock;
};
// Who is who, since 1.8. A packet of its own, with a different length: older
// firmware drops it and stays in sync, which a longer SyncPacket would end.
struct CardPacket {
    uint32_t magic, code, id;
    uint8_t lead;                         // "only I can change the lights"
    char car[CAR_TEXT];
    uint8_t pad[7];
};
static_assert(sizeof(CardPacket) != sizeof(SyncPacket), "they are told apart by length");
uint32_t halId();                     // different on every board
void syncEnable(bool on);
void syncSend(const SyncPacket& p);
bool syncReceive(SyncPacket& p);
void syncSendCard(const CardPacket& p);
bool syncReceiveCard(CardPacket& p);
