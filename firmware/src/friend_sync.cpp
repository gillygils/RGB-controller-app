#include "rgb_hal.h"
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

// Car-to-car sync over ESP-NOW. Wi-Fi stays off until sync is switched on.
static QueueHandle_t inbox = nullptr, cards = nullptr;
static bool up = false;
static const uint8_t EVERYONE[6] = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };

static void onRecv(const esp_now_recv_info_t*, const uint8_t* data, int len) {
    if (len == sizeof(SyncPacket)) xQueueSend(inbox, data, 0);
    if (len == sizeof(CardPacket)) xQueueSend(cards, data, 0);
}

void syncEnable(bool on) {
    if (on == up) return;
    if (!on) {
        esp_now_deinit();
        WiFi.mode(WIFI_OFF);
        up = false;
        return;
    }
    if (!inbox) inbox = xQueueCreate(8, sizeof(SyncPacket));
    if (!cards) cards = xQueueCreate(8, sizeof(CardPacket));
    WiFi.mode(WIFI_STA);
    esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) { Serial.println("ESP-NOW failed to start"); return; }
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, EVERYONE, 6);
    peer.channel = ESPNOW_CHANNEL;
    esp_now_add_peer(&peer);
    esp_now_register_recv_cb(onRecv);
    up = true;
}

void syncSend(const SyncPacket& p) {
    if (up) esp_now_send(EVERYONE, (const uint8_t*)&p, sizeof(p));
}

bool syncReceive(SyncPacket& p) {
    return up && xQueueReceive(inbox, &p, 0) == pdTRUE;
}

void syncSendCard(const CardPacket& p) {
    if (up) esp_now_send(EVERYONE, (const uint8_t*)&p, sizeof(p));
}

bool syncReceiveCard(CardPacket& p) {
    return up && xQueueReceive(cards, &p, 0) == pdTRUE;
}
