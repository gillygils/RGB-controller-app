#include "ble_service.h"
#include <NimBLEDevice.h>
#include <ArduinoJson.h>

static NimBLEServer* pServer = nullptr;
static NimBLECharacteristic* pStatusChar = nullptr;
static NimBLECharacteristic* pDeviceNameChar = nullptr;
static bool deviceConnected = false;
static bool prevConnected = false;
static char devName[20];

// Animation upload buffer
static char animBuffer[ANIM_JSON_MAX_SIZE];
static size_t animBufferPos = 0;
static bool animReceiving = false;

class ServerCallbacks : public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* s, ble_gap_conn_desc* desc) override {
        deviceConnected = true;
        Serial.println("BLE client connected");
    }
    void onDisconnect(NimBLEServer* s, ble_gap_conn_desc* desc) override {
        deviceConnected = false;
        Serial.println("BLE client disconnected");
        NimBLEDevice::startAdvertising();
    }
};

class SceneCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len >= 1) {
            onSceneChange((SceneId)data[0]);
        }
    }
};

class BrightnessCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len >= 1) {
            uint8_t val = constrain(data[0], 0, 100);
            onBrightnessChange(val);
        }
    }
};

class SpeedCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len >= 1) {
            uint8_t val = constrain(data[0], 1, 10);
            onSpeedChange(val);
        }
    }
};

class ColorCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len >= 3) {
            onSolidColor(CRGB(data[0], data[1], data[2]));
        }
    }
};

static CRGB parseHexColor(const char* hex) {
    if (!hex || hex[0] != '#' || strlen(hex) < 7) return CRGB::White;
    long val = strtol(hex + 1, nullptr, 16);
    return CRGB((val >> 16) & 0xFF, (val >> 8) & 0xFF, val & 0xFF);
}

class DrivingCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        std::string val = pChar->getValue();
        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, val.c_str(), val.length());
        if (err) {
            Serial.printf("Driving config parse error: %s\n", err.c_str());
            return;
        }

        DrivingConfig cfg;
        const char* startup = doc["startup"] | "sequential";
        if (strcmp(startup, "none") == 0) cfg.startupAnim = STARTUP_NONE;
        else if (strcmp(startup, "fade") == 0) cfg.startupAnim = STARTUP_FADE;
        else if (strcmp(startup, "sequential") == 0) cfg.startupAnim = STARTUP_SEQUENTIAL;
        else if (strcmp(startup, "flash") == 0) cfg.startupAnim = STARTUP_FLASH;
        else if (strcmp(startup, "rainbow") == 0) cfg.startupAnim = STARTUP_RAINBOW;

        const char* drlS = doc["drl"]["style"] | "solid";
        if (strcmp(drlS, "solid") == 0) cfg.drlStyle = DRL_SOLID;
        else if (strcmp(drlS, "breathing") == 0) cfg.drlStyle = DRL_BREATHING;
        else if (strcmp(drlS, "off") == 0) cfg.drlStyle = DRL_OFF;

        cfg.drlColor = parseHexColor(doc["drl"]["color"] | "#ffffff");

        const char* blinkS = doc["blinker"]["style"] | "sequential";
        if (strcmp(blinkS, "sequential") == 0) cfg.blinkerStyle = BLINKER_SEQUENTIAL;
        else if (strcmp(blinkS, "standard") == 0) cfg.blinkerStyle = BLINKER_STANDARD;
        else if (strcmp(blinkS, "chase") == 0) cfg.blinkerStyle = BLINKER_CHASE;

        cfg.oneTouchBlinker = doc["blinker"]["oneTouch"] | true;
        cfg.blinkerCycles = doc["blinker"]["cycles"] | 3;
        cfg.blinkerColor = parseHexColor(doc["blinker"]["color"] | "#ff8800");

        cfg.brakeFlash = doc["brake"]["flash"] | true;
        cfg.brakeColor = parseHexColor(doc["brake"]["color"] | "#ff0000");

        onDrivingConfig(cfg);
    }
};

class AnimationCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len == 0) return;

        // Protocol: first byte is chunk type
        // 0x01 = start (reset buffer)
        // 0x02 = data chunk
        // 0x03 = end (process buffer)
        uint8_t chunkType = data[0];
        const uint8_t* payload = data + 1;
        size_t payloadLen = len - 1;

        switch (chunkType) {
            case 0x01:
                animBufferPos = 0;
                animReceiving = true;
                Serial.println("Animation upload started");
                break;
            case 0x02:
                if (animReceiving && animBufferPos + payloadLen < ANIM_JSON_MAX_SIZE) {
                    memcpy(animBuffer + animBufferPos, payload, payloadLen);
                    animBufferPos += payloadLen;
                }
                break;
            case 0x03:
                if (animReceiving && animBufferPos > 0) {
                    animBuffer[animBufferPos] = '\0';
                    onAnimationData(animBuffer, animBufferPos);
                    animReceiving = false;
                    Serial.printf("Animation upload complete: %d bytes\n", animBufferPos);
                }
                break;
        }
    }
};

class FriendCallback : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar, ble_gap_conn_desc* desc) override {
        const uint8_t* data = pChar->getValue().data();
        size_t len = pChar->getValue().length();
        if (len == 0) return;

        // First byte: 0x01 = set pair code (next 4 bytes), 0x02 = enable, 0x03 = disable
        switch (data[0]) {
            case 0x01:
                if (len >= 5) {
                    uint32_t code = (data[1] << 24) | (data[2] << 16) | (data[3] << 8) | data[4];
                    onFriendSyncPair(code);
                }
                break;
            case 0x02:
                onFriendSyncEnable(true);
                break;
            case 0x03:
                onFriendSyncEnable(false);
                break;
        }
    }
};

void ble_init(const char* deviceName) {
    strncpy(devName, deviceName, sizeof(devName) - 1);

    NimBLEDevice::init(deviceName);
    NimBLEDevice::setPower(ESP_PWR_LVL_P9);

    pServer = NimBLEDevice::createServer();
    pServer->setCallbacks(new ServerCallbacks());

    NimBLEService* pService = pServer->createService(BLE_SERVICE_UUID);

    // Scene selection
    NimBLECharacteristic* pScene = pService->createCharacteristic(
        BLE_CHAR_SCENE_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pScene->setCallbacks(new SceneCallback());

    // Brightness
    NimBLECharacteristic* pBrightness = pService->createCharacteristic(
        BLE_CHAR_BRIGHTNESS_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pBrightness->setCallbacks(new BrightnessCallback());

    // Speed
    NimBLECharacteristic* pSpeed = pService->createCharacteristic(
        BLE_CHAR_SPEED_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pSpeed->setCallbacks(new SpeedCallback());

    // Custom color (3 bytes RGB)
    NimBLECharacteristic* pColor = pService->createCharacteristic(
        BLE_CHAR_COLOR_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pColor->setCallbacks(new ColorCallback());

    // Driving config (JSON)
    NimBLECharacteristic* pDriving = pService->createCharacteristic(
        BLE_CHAR_DRIVING_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pDriving->setCallbacks(new DrivingCallback());

    // Animation data (chunked)
    NimBLECharacteristic* pAnim = pService->createCharacteristic(
        BLE_CHAR_ANIMATION_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pAnim->setCallbacks(new AnimationCallback());

    // Connection status (notify)
    pStatusChar = pService->createCharacteristic(
        BLE_CHAR_STATUS_UUID,
        NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY
    );

    // Device name (read)
    pDeviceNameChar = pService->createCharacteristic(
        BLE_CHAR_DEVICE_NAME_UUID,
        NIMBLE_PROPERTY::READ
    );
    pDeviceNameChar->setValue((uint8_t*)devName, strlen(devName));

    // Friend sync
    NimBLECharacteristic* pFriend = pService->createCharacteristic(
        BLE_CHAR_FRIEND_UUID,
        NIMBLE_PROPERTY::WRITE
    );
    pFriend->setCallbacks(new FriendCallback());

    pService->start();

    NimBLEAdvertising* pAdvertising = NimBLEDevice::getAdvertising();
    pAdvertising->addServiceUUID(BLE_SERVICE_UUID);
    pAdvertising->setScanResponse(true);
    pAdvertising->start();

    Serial.printf("BLE advertising as: %s\n", deviceName);
}

void ble_update() {
    if (deviceConnected && !prevConnected) {
        uint8_t status = 1;
        pStatusChar->setValue(&status, 1);
        pStatusChar->notify();
        prevConnected = true;
    }
    if (!deviceConnected && prevConnected) {
        uint8_t status = 0;
        pStatusChar->setValue(&status, 1);
        prevConnected = false;
    }
}

bool ble_connected() {
    return deviceConnected;
}
