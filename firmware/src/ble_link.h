#pragma once
#include <stddef.h>
#include <stdint.h>
#define BLE_LINK_FIRST 2
#define BLE_LINKS 3

void bleBegin(const char* deviceName);
void blePoll(uint32_t now);      // hands received bytes to the controller; call from loop()
void bleSend(int link, const char* data, size_t len);
uint16_t blePacketSize(int link);
bool bleConnected();
