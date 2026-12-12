#include "friend_sync.h"
#include <esp_now.h>
#include <WiFi.h>

#pragma pack(push, 1)
struct SyncPacket {
    uint32_t pairCode;
    uint8_t sceneId;
    uint8_t brightness;
    uint8_t speed;
    uint32_t timestamp;
};
#pragma pack(pop)

static bool syncEnabled = false;
static uint32_t pairCode = 0;
static volatile bool incomingReady = false;
static volatile SyncPacket incomingPacket;
static uint8_t broadcastAddr[] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
static esp_now_peer_info_t peerInfo;

static void onRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
    if (!syncEnabled || len != sizeof(SyncPacket)) return;
    SyncPacket pkt;
    memcpy(&pkt, data, sizeof(pkt));
    if (pkt.pairCode != pairCode || pairCode == 0) return;
    memcpy((void*)&incomingPacket, &pkt, sizeof(pkt));
    incomingReady = true;
}

void friend_sync_init() {
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();

    if (esp_now_init() != ESP_OK) {
        Serial.println("ESP-NOW init failed");
        return;
    }

    memcpy(peerInfo.peer_addr, broadcastAddr, 6);
    peerInfo.channel = ESPNOW_CHANNEL;
    peerInfo.encrypt = false;
    esp_now_add_peer(&peerInfo);
    esp_now_register_recv_cb(onRecv);
}

void friend_sync_enable(bool enabled) {
    syncEnabled = enabled;
}

bool friend_sync_enabled() {
    return syncEnabled;
}

void friend_sync_broadcast(SceneId scene, uint8_t brightness, uint8_t speed) {
    if (!syncEnabled || pairCode == 0) return;
    SyncPacket pkt;
    pkt.pairCode = pairCode;
    pkt.sceneId = (uint8_t)scene;
    pkt.brightness = brightness;
    pkt.speed = speed;
    pkt.timestamp = millis();
    esp_now_send(broadcastAddr, (uint8_t*)&pkt, sizeof(pkt));
}

void friend_sync_set_pair_code(uint32_t code) {
    pairCode = code;
}

uint32_t friend_sync_get_pair_code() {
    return pairCode;
}

bool friend_sync_has_incoming(SceneId& scene, uint8_t& brightness, uint8_t& speed) {
    if (!incomingReady) return false;
    incomingReady = false;
    scene = (SceneId)incomingPacket.sceneId;
    brightness = incomingPacket.brightness;
    speed = incomingPacket.speed;
    return true;
}
