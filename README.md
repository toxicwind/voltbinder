# ⚡ voltbinder — take back your iCUE fans

> One tiny, blazing-fast daemon that **keeps your Corsair fans spinning and lit** — even when iCUE forgets about them.

**voltbinder** is a **bun-native** control plane for the **Corsair iCUE LINK System Hub**
(`0x1b1c:0x0c3f`). It speaks Corsair's undocumented HID protocol directly, giving you
**RGB**, **fan speed**, and a **living keep-alive daemon** — so your lights stop dying
ten seconds after you set them.

![ts](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![bun](https://img.shields.io/badge/Bun_1.4-F9F1E5?style=for-the-badge&logo=bun&logoColor=black)
![coverage](https://img.shields.io/badge/coverage-≥90%25-0ea5e9?style=for-the-badge)
![license](https://img.shields.io/badge/license-GPLv3-8b5cf6?style=for-the-badge)
![stars](https://img.shields.io/badge/stars-thank_you-22c55e?style=for-the-badge)
![prs](https://img.shields.io/badge/PRs-welcome-22c55e?style=for-the-badge)

```

┌─────────────────────────────────────────────┐
│        ⚡ voltbinder — hub 0x1b1c:0x0c3f    │
│                                              │
│  firmware  2.4.438          ◉ alive          │
│  Fan 1  QX    34 leds  1280 rpm  26°C        │
│  Fan 2  QX    34 leds  1235 rpm  26°C        │
│  Fan 3  QX    34 leds  1211 rpm  27°C        │
│                                              │
│  keep-alive … every 8s                       │
└─────────────────────────────────────────────┘
```

---

## Why your lights keep dying (and why we exist)

Corsair hubs are **two-faced**:

- **Hardware mode** — powers on dark. Nothing reads or writes.
- **Software mode** — lighting + speed control live, **but only while a client
  keeps talking to the hub**.

Corsair's official app is the only thing that normally holds software mode. The
instant it glitches, sleeps, or shows your fan as "**disconnected**", the hub
**falls back to hardware mode after ~10 seconds** and your RGB switches off.

**voltbinder is the fix**: it owns the hub, keeps software mode alive on a timer,
and re-applies your color + fan speed every few seconds. No more midnight
blackout. No more iCUE tantrums.

---

## Features

| | |
|---|---|
| 🎨 **RGB control** | Hex / `rgb()` / `hsv()` / `hsl()` specs, brightness scaling |
| 🌀 **Keep-alive daemon** | Re-asserts software mode so lights stay on, period |
| 🌡️ **Live telemetry** | Fan/pump RPM + water temps, on demand |
| 💨 **Fan speed** | Percent drive, pump-safe (pumps forced to % mode) |
| ⚡ **Built for Bun** | `bun test` with ≥90% coverage, native HID binding |
| 🧩 **Modular** | `hub` / `color` / `daemon` — compose them however you fancy |

## Supported hardware

- **Corsair iCUE LINK System Hub** — `VID 0x1b1c : PID 0x0c3f`
- Sub-devices: QX/RX RGB fans, H100i/H115i/H150i/H170i LINK AIOs, XC7/XG7
  blocks, XD5/XD6 pump-reservoir units, VRM modules.

> Missing a device? Open an issue with a **USB packet capture** and we'll add it.

## Install

```bash
# install bun (if you haven't yet) — https://bun.sh
curl -fsSL https://bun.sh/install | bash

# then with node-hid available:
bun install

# quick sanity check
bun run src/cli.ts status
```

> **Windows note**: `node-hid` needs a prebuilt binary for your arch. If the
> install fails, set `npm_config_build_from_source=true` and install a C++ toolchain.

## Quickstart

```bash
# show every device on the hub
bun run src/cli.ts status

# light everything up bright red
bun run src/cli.ts color ff0000

# force fans to 60%
bun run src/cli.ts speed 60

# list all lighting profiles
bun run src/cli.ts profiles

# apply a named profile (solid or multi-color combo)
bun run src/cli.ts set-profile trifecta

# make it STICK — run the keep-alive daemon with a profile
bun run src/daemon.ts --interval 6 --profile confetti
```

## Lighting profiles

voltbinder ships with a catalog of profiles you can apply by name. Each fan
gets a distinct color, so multi-color profiles sweep across your fans.

| Name | Palette |
|---|---|
| `lime` | Lime green |
| `teal` | Teal |
| `purple` | Purple |
| `ocean` | Deep ocean blue |
| `surf` | Surfboard (green-teal) |
| `amber` | Amber |
| `rose` | Rose |
| `icy` | Ice (soft white-blue) |
| `trifecta` | Lime · Teal · Purple |
| `trio` | Lime · Purple · Teal (reversed) |
| `aurora` | Green → Teal → Blue |
| `synthwave` | Purple → Pink → Neon |
| `sunset` | Amber → Rose → Purple |
| `forest` | Emerald → Lime → Gold |
| `berry` | Grape → Raspberry → Merlot |
| `candy` | Mint → Rose → Lemon |
| `cyber` | Cyan → Magenta → Blue |
| `rainforest` | Lime → Deep Green → Teal |
| `confetti` | Lime · Teal · Purple · Amber |
| `studio` | **Default** — Ableton/VR: front green·blue·purple, top orange·green, 75% duty |

The `studio` profile is the out-of-the-box default and maps to this system's
physical layout (three front intake fans + two top exhaust fans). Its elevated
fan duty keeps thermals in check during Ableton/DAW and VR/game sessions.

## Persistent, restart-friendly lighting (Windows)

The keep-alive daemon re-enters software mode every few seconds so the LINK
hub never falls back to hardware mode and turns your lights off. To run it on
boot, register it as a Windows scheduled task:

```powershell
$action = New-ScheduledTaskAction -Execute "C:\path\to\bun.exe" `
  -Argument "run src/daemon.ts --interval 6 --profile confetti" `
  -WorkingDirectory "C:\path\to\voltbinder"
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "VoltbinderFanLights" -Action $action -Trigger $trigger -Force
Start-ScheduledTask -TaskName "VoltbinderFanLights"
```

The daemon also runs a system-tray icon (on Windows) with one-click profile
switching and a Quit action, so you can change lighting without touching a
terminal.

## Verify after reboot

The repo ships two desktop shortcuts (Windows):

- **`voltbinder.lnk`** — launches the hidden keep-alive daemon (system-tray
  icon; no console window).
- **`voltbinder-check.lnk`** — runs `scripts/verify.ts --fix` in a console: it
  reports whether the daemon process and hub are up, shows the active effect,
  and re-launches the daemon hidden if it isn't running.

```bash
# manual check (no relaunch)
bun run scripts/verify.ts
# check and relaunch if needed
bun run scripts/verify.ts --fix
```

On boot, the scheduled task `VoltbinderFanLights` already starts the daemon at
logon, so verification usually just confirms lights are on. Double-clicking
`voltbinder-check.lnk` after a reboot is a quick way to be sure.

## Color specs

| Format | Example |
|---|---|
| Hex | `ff7f3f` / `0xff7f3f` |
| Short hex | `f73` |
| rgb | `rgb(255,127,63)` |
| hsv | `hsv(20,75,100)` |
| hsl | `hsl(20,100,62)` |

## API

```ts
import { LinkSystemHub, openHubDevice, parseColorSpec } from "voltbinder";

const hub = new LinkSystemHub(openHubDevice());
const { firmware, devices } = hub.initialize();
hub.setColor(255, 128, 64);   // light the world
hub.setSpeed(60);             // and spin it
```

### `LinkSystemHub`

| Method | Description |
|---|---|
| `initialize()` | Firmware string + device list, enters software mode |
| `status()` | Live RPM / temps (keep-alive side-effect) |
| `setColor(r, g, b)` | Fixed RGB across every LED channel |
| `setSpeed(percent)` | Fan speed %, pumps forced to safe % mode |
| `enterSoftwareMode()` | Re-asserts software mode (daemon core) |
| `exitSoftwareMode()` | Returns to hardware / low-power state |

### `openHubDevice()`
Opens the real HID device. Swap in a mock for tests or a pipe transport.

## Testing

```bash
bun test            # runs with coverage
bun test --coverage # explicit gate; threshold set in bunfig.toml
```

Coverage threshold lives in `bunfig.toml`:

```toml
[test]
coverage = true
coverageThreshold = 90
```

## Architecture

```
src/
├── hub.ts      # HID abstraction + LINK protocol driver
├── color.ts    # RGB/HSL color math + color-spec parser
├── cli.ts      # status / color / speed subcommands
├── daemon.ts   # keep-alive daemon (lights stay on)
└── index.ts    # public API
```

## Roadmap

- [x] RGB control + daemon
- [ ] Per-device RGB modes (rainbow, wave, pulse)
- [ ] RGB clusters across hub + Commander Core
- [ ] Scheduler (lights off at night, on in the morning)
- [ ] OpenRGB / SignalRGB interop via standard Corsair mutex

## License

**GPL-3.0-or-later.** Protocol work is credited to
[Nikola Jurkovic](https://github.com/jurkovic-nikola), whose reverse-engineering
of the LINK hub made this possible.

---

> ⚠️ **Not an official Corsair product.** This project is not affiliated with or
> endorsed by Corsair. Use at your own risk. The protocol is unofficial and
> reverse-engineered; it may differ across firmware revisions.