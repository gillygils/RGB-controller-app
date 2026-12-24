#include "ble_link.h"
#include "config.h"
#include "rgb_controller.h"
#include <NimBLEDevice.h>
#include <freertos/stream_buffer.h>

// Bluetooth runs on its own task. Its callbacks only move bytes into a buffer;
// everything else happens in loop(), so nothing is touched from two tasks at once.
struct Slot {
    volatile uint16_t conn = BLE_HS_CONN_HANDLE_NONE;
    volatile bool reset = false;
    StreamBufferHandle_t in = nullptr;
};
static Slot slots[BLE_LINKS];
static NimBLECharacteristic* tx = nullptr;

static Slot* find(uint16_t conn) {
    for (Slot& s : slots) if (s.conn == conn) return &s;
    return nullptr;
}

class ServerEvents : public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* server, NimBLEConnInfo& info) override {
        Slot* s = find(BLE_HS_CONN_HANDLE_NONE);
        if (!s) { server->disconnect(info.getConnHandle()); return; }
        s->reset = true;
        s->conn = info.getConnHandle();
        server->updateConnParams(info.getConnHandle(), 12, 24, 0, 400);   // 15-30ms, for live frames
        // Stay visible so the phone and the Studio can both be connected.
        if (server->getConnectedCount() < BLE_LINKS) NimBLEDevice::startAdvertising();
    }
    void onDisconnect(NimBLEServer*, NimBLEConnInfo& info, int) override {
        Slot* s = find(info.getConnHandle());
        if (s) { s->conn = BLE_HS_CONN_HANDLE_NONE; s->reset = true; }
        NimBLEDevice::startAdvertising();
    }
};

class RxEvents : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& info) override {
        Slot* s = find(info.getConnHandle());
        if (!s) return;
        NimBLEAttValue v = c->getValue();     // keep the copy alive while reading it
        xStreamBufferSend(s->in, v.data(), v.length(), 0);
    }
};

void bleBegin(const char* deviceName) {
    for (Slot& s : slots) s.in = xStreamBufferCreate(6144, 1);
    NimBLEDevice::init(deviceName);
    NimBLEDevice::setMTU(517);
    NimBLEDevice::setPower(9);
    NimBLEServer* server = NimBLEDevice::createServer();
    server->setCallbacks(new ServerEvents());
    NimBLEService* svc = server->createService(BLE_SERVICE_UUID);
    svc->createCharacteristic(BLE_RX_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR, 512)
       ->setCallbacks(new RxEvents());
    tx = svc->createCharacteristic(BLE_TX_UUID, NIMBLE_PROPERTY::NOTIFY, 512);
    server->start();

    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    adv->enableScanResponse(true);     // the name does not fit next to the service id
    adv->addServiceUUID(BLE_SERVICE_UUID);
    adv->setName(deviceName);
    adv->start();
}

void blePoll(uint32_t now) {
    static uint8_t buf[512];
    for (int i = 0; i < BLE_LINKS; i++) {
        Slot& s = slots[i];
        if (s.reset) {
            s.reset = false;
            if (s.conn == BLE_HS_CONN_HANDLE_NONE) xStreamBufferReset(s.in);
            controllerLinkReset(BLE_LINK_FIRST + i);
        }
        size_t n;
        while ((n = xStreamBufferReceive(s.in, buf, sizeof(buf), 0)) > 0) controllerRx(BLE_LINK_FIRST + i, buf, n, now);
    }
}

uint16_t blePacketSize(int link) {
    uint16_t conn = slots[link - BLE_LINK_FIRST].conn;
    uint16_t mtu = conn == BLE_HS_CONN_HANDLE_NONE ? 23 : NimBLEDevice::getServer()->getPeerMTU(conn);
    return constrain(mtu, 23, 515) - 3;
}

void bleSend(int link, const char* data, size_t len) {
    Slot& s = slots[link - BLE_LINK_FIRST];
    size_t step = blePacketSize(link);
    while (len && s.conn != BLE_HS_CONN_HANDLE_NONE) {
        size_t n = min(len, step);
        int tries = 0;
        while (!tx->notify((const uint8_t*)data, n, s.conn)) {   // radio queue full
            if (++tries > 20) return;     // give up after 100ms rather than hold up the lights
            delay(5);
        }
        data += n; len -= n;
    }
}

bool bleConnected() {
    for (Slot& s : slots) if (s.conn != BLE_HS_CONN_HANDLE_NONE) return true;
    return false;
}
