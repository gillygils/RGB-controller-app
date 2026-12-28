# OCC-RGB controller firmware

Runs on an ESP32 and drives a WS2812B strip. The Animation Studio (`/editor/`)
and the phone app (`/`) talk to it over USB or Bluetooth.

## Boards

| Build | For |
|---|---|
| `esp32s3` (default) | Any ESP32-S3 with at least 8MB flash: ESP32-S3-DevKitM-1 (same ESP32-S3-MINI-1 module as our own board), ESP32-S3-DevKitC-1 |
| `esp32dev` | Original ESP32 boards with 4MB flash (ESP-WROOM-32, "DevKit V1") |
| `gils_board` | Only our own 8-output controller board, once it is made. Not tried on a real board yet |

ESP32-C3, C6 and S2 boards are not supported.

## Wiring

| Signal | ESP32-S3 dev board | Original ESP32 | Our own board |
|---|---|---|---|
| Outputs 1 to 8 data | GPIO 5, 4, 15, 16, 17, 18, 21, 47 | GPIO 5, 4, 16, 17, 18, 19, 21, 22 | GPIO 4, 5, 6, 7, 15, 16, 17, 18 |
| Left blinker (pull to GND) | GPIO 6 | GPIO 25 | GPIO 9 |
| Right blinker (pull to GND) | GPIO 7 | GPIO 26 | GPIO 10 |
| Brake (pull to GND) | GPIO 8 | GPIO 27 | GPIO 8 |
| Reverse (pull to GND) | GPIO 9 | GPIO 33 | GPIO 12 |
| Microphone for Music Sync (optional) | GPIO 1 | GPIO 36 | GPIO 1 |
| Level shifters on (low) | not used | not used | GPIO 38 |
| Status LED (WS2812B type) | not used | not used | GPIO 2 |

- All pins are in `src/config.h`. Our own board has its own build, `gils_board`. In the app, Settings > Outputs says what is on each: LED type and
  count, where it is, and whether it is a blinker, brake or daytime light.
- All outputs together can have 800 LEDs. The chip sends to two or three outputs at a
  time, so many long strips lower the frame rate.
- Data needs a level shifter channel per output; one 74AHCT125 has four.
- **Never connect 12V car wires to a GPIO.** Use one optocoupler per signal that
  pulls the pin to GND. On the bench, touching the pin to GND does the same job.
- 5V RGB (WS2812B), 5V RGBW (SK6812 RGBW) and 12V RGB (SK6813HV, WS2815) LEDs work. Pick the
  type in the Studio: Map mode, LED type. If colors come out swapped, change
  Color order there.
- SK6813HV: rated for 10.8-13.2V and damaged above 13V, but a running car is often
  above 14V, so it needs a regulated 12V supply, not the battery. Its data input wants
  at least 4V, so use the 5V level shifter. Allow 29mA per LED at full white.
- 12V LEDs: 12V goes to the LEDs only. The board gets just ground and data. If each
  LED group has a second data wire (BI), join it to ground at the first LED.
- The strip needs its own 5V supply. Allow up to 60mA per LED at full white
  (120 LEDs = 7.2A). Join the supply's ground to the ESP32's ground.
- Put a 5V level shifter (74AHCT125 or 74HCT245) and a 330 ohm resistor in the
  data line, and a 1000uF capacitor across the strip's power.
- In the car: a fuse at the 12V tap and an automotive 12V to 5V converter.
- The firmware starts with a 500mA limit so a short strip is safe on USB power.
  Raise it in the Studio: Map mode, Power limit.

## Installing it

Install [VS Code](https://code.visualstudio.com/) with the PlatformIO extension,
open this `firmware` folder, plug the board in and press Upload. Or:

```bash
pio run -t upload                 # ESP32-S3
pio run -e esp32dev -t upload     # original ESP32
pio run -e gils_board -t upload   # our own 8-output board, nothing else
```

If upload can't connect, hold BOOT, tap RESET, release BOOT, and try again.

## How the apps talk to it

One text message per line, the same over USB (460800 baud) and Bluetooth.
`controller.js` is the app side, `src/rgb_controller.cpp` the controller side.

```
app        {"id":1,"cmd":"hello"}
controller {"id":1,"ok":true,"name":"OCC-RGB-1A2B","fw":"1.0.0","state":{...}}
app        {"id":2,"cmd":"set","power":true,"brightness":60}
controller {"id":2,"ok":true}
controller {"ev":"state",...}          sent to every app when something changes
app        F<base64 of r,g,b per LED>  one live frame
controller {"f":1}
```

| Command | Fields |
|---|---|
| `hello` | |
| `set` | `power`, `brightness` 0-100, `speed` 1-10, `show` (every light plays along, see below) |
| `look` | with `out` 0-7 only on that output, with its own `speed`. A ready-made scene: `name`, `fx`, `colors`, `size`, `cycle`, `flags` (see `looks.js`) |
| `stop` | with `out`, that output plays along with the rest again |
| `driving` | `startup`, `drl`, `blinker`, `brake` |
| `out.list` | the 8 outputs. Ask again when `outRev` in the state changes |
| `out.set` | `n` 0-7 and any of `leds`, `type` "rgb" "rgbw" "rgb12", `order`, `side` "none" "front" "right" "rear" "left", `flip`, `jobs` (1 left blinker, 2 right blinker, 4 brake, 8 daytime light, 16 reverse, 32 underglow or another light for looks), `name`, `spot` 0-255 (where along its side, in lap order; 128 = middle), `boost` (behind a red lens) |
| `out.find` | `n`: blinks that output for 3 seconds |
| `config` | `leds` 1-300, `maxMa`, `rgbw`, `volts` 5 or 12, `order` "GRB" |
| `up.begin` / `up.data` / `up.end` | `size`, `crc`, `signal` / `off`, `d` (base64) / `play` |
| `anim.list`, `anim.play`, `anim.delete` | `name` |
| `live.stop` | |
| `sync` | `on`, `code`, `pos` 1-8 from the left, `flip`, `convoy`, `mode` 0-5 (`GroupMode` in `src/config.h`), `car` (up to 63 plain characters friends get as they are; only the app knows what they mean), `lead` true = only this one can change the shared lights |

Bluetooth uses one service with two characteristics (ids in `src/config.h`):
write to one, get notifications from the other. There is no pairing PIN yet, so
anyone in range with the app can connect.

Brake, blinkers and reverse are always at 100% and the taillight at its own level,
whatever `brightness` is. Over the power limit, the other lights are dimmed first.

`boost` on an RGBW output: brake and red blinkers light red and white together, about
twice the current of red alone. Only behind a red lens, which turns the white red; without
one it looks pink, and a brake light has to be red. The taillight stays red only.
In scenes, animations and live frames on such an output, white means both chips, red the red
one alone, and colors in between add as much white as they have (`#ff8080` = red and half
white). A signal of your own works the same: its white parts are boosted, its red ones not.

With `sync` on, only outputs for looks play what the group plays: those with job 32, or
with job 8 alone, and no signal job. `set` with `show` true lets every light take part,
until it is switched off or the controller restarts. `sync.joins` in the state is the
number of LEDs that take part.

What shows, highest first: turn signals, brake, live preview, startup animation,
an output's own scene or daytime light, custom animation or scene. Switched off in the
app, only the turn signals and brake show. Signals use the outputs with that job; until
any output has a job, every LED brakes and each half blinks its way.

## Signals of your own

`up.begin` with `signal` "blinker", "brake", "tail", "startup" or "back" stores an
animation as that signal instead of in the list. `driving` then chooses it: `blinker`,
`brake`, `tail` and `back` have a `style` "custom", `startup` is "custom" itself.

- Colors are fixed: amber in front, red for brake and taillight, `blinker.rear` "amber"
  or "red" at the rear. Only the brightness of the design counts. A startup keeps its colors.
- `back` is how the daytime light, or whatever plays in front, returns after a blinker.
- The taillight is on the outputs with the brake job, at `tail.level` 10-80 percent (50).
- Refused: a blinker outside 0.5-1 s, or that never lights half its LEDs or never goes
  dark; a brake that isn't lit at once or takes over 0.4 s; a taillight that goes dark.
- When LEDs, jobs or places of the outputs change, a design may light the wrong LEDs. Then
  the built-in signal plays and `mine` in the state is "", until it is sent again.
- Up to 8 KB each and 20 KB together, always in memory.

LEDs share one list of addresses: output 1 first, then output 2 and so on. The main
scene runs front, right side, rear, left side when outputs have a place.

## Tests without a board

The controller logic also compiles as a PC program, with only the drivers
swapped out.

```bash
pio run                  # once, fetches ArduinoJson
node test/logic.js       # controller logic
node test/e2e.js         # the real web pages talking to it (needs Playwright)
```

## Adding scenes

Scenes are rows in `looks.js`: a name, one of 27 patterns, up to 6 colors, a size and
a speed. New rows need no firmware change. Flashing scenes can trigger seizures in
some people, and flashing or red and blue lights are illegal on the road in most places.
