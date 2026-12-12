#pragma once
#include <Arduino.h>
#include "config.h"

void friend_sync_init();
void friend_sync_enable(bool enabled);
bool friend_sync_enabled();
void friend_sync_broadcast(SceneId scene, uint8_t brightness, uint8_t speed);
void friend_sync_set_pair_code(uint32_t code);
uint32_t friend_sync_get_pair_code();
bool friend_sync_has_incoming(SceneId& scene, uint8_t& brightness, uint8_t& speed);
