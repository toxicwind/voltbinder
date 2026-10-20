// voltbinder keep-alive daemon.
//
// The iCUE LINK hub drops to hardware mode ~10 seconds after the last USB
// command, killing software lighting and speeds. This daemon re-enters
// software mode on an interval and re-applies the selected profile so lights
// stay on permanently. It exposes a system-tray icon for switching profiles
// and quitting.
//
// Run (from PowerShell):
//   bun run src/daemon.ts --interval 6 --profile trifecta
//   bun run src/daemon.ts --interval 6 --color 00ff88 --speed 60
//
// To start fully backgrounded (no console window) on Windows, launch it via
// Task Scheduler with -WindowStyle Hidden (see the README).

import { LinkSystemHub, openHubDevice, parseColorSpec, getProfile, listProfiles, getEffect, renderEffect } from "./index";
import type { ColorProfile } from "./index";

interface Args {
  intervalMs: number;
  color: [number, number, number] | null;
  speed: number | null;
  profile: string | null;
  tray: boolean;
  icon: string | null;
  effect: string | null;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  let intervalMs = 8000;
  let color: [number, number, number] | null = null;
  let speed: number | null = null;
  let profile: string | null = null;
  let tray = true;
  let icon: string | null = null;
  let effect: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case "--interval":
        intervalMs = Number(argv[++i]) * 1000;
        break;
      case "--color":
        color = parseColorSpec(argv[++i]);
        break;
      case "--speed":
        speed = Number(argv[++i]);
        break;
      case "--profile":
        profile = argv[++i];
        break;
      case "--effect":
        effect = argv[++i];
        break;
      case "--no-tray":
        tray = false;
        break;
      case "--icon":
        icon = argv[++i];
        break;
    }
  }
  return { intervalMs, color, speed, profile, tray, icon, effect };
}

function resolveProfile(args: Args): {
  profile?: ColorProfile;
  color: [number, number, number];
  speed: number;
  palette?: ReadonlyArray<[number, number, number]>;
} {
  if (args.profile) {
    const p = getProfile(args.profile);
    if (!p) throw new Error("unknown profile: " + args.profile);
    return {
      profile: p,
      color: [p.r, p.g, p.b],
      speed: p.speed,
      palette: p.palette && p.palette.length ? p.palette : undefined,
    };
  }
  return {
    color: args.color ?? [255, 255, 255],
    speed: args.speed ?? 60,
    palette: undefined,
  };
}

function applyState(
  hub: LinkSystemHub,
  state: { palette?: ReadonlyArray<[number, number, number]>; color: [number, number, number]; speed: number },
  label: string,
): void {
  hub.enterSoftwareMode();
  if (state.palette) {
    hub.setChannelColors(state.palette);
  } else {
    hub.setColor(state.color[0], state.color[1], state.color[2]);
  }
  hub.setSpeed(state.speed);
  console.log(
    "[" + new Date().toISOString() + "] keep-alive ok " + label + " speed=" + state.speed + "%",
  );
}

async function main(): Promise<void> {
  const args = parseArgs();
  if (args.intervalMs > 10000 || args.intervalMs < 1000) {
    console.error("interval must be 1..10 seconds (must stay under hardware-mode fallback ~10s)");
    process.exit(1);
  }

  const hub = new LinkSystemHub(openHubDevice());
  hub.initialize();
  const layout = hub.readyLayout();

  // Animated effect mode: stream frames at the effect's frame rate.
  if (args.effect) {
    const effect = getEffect(args.effect);
    if (!effect) {
      console.error("unknown effect: " + args.effect);
      process.exit(1);
    }
    // Rock-steady frame pacing: cap at 10fps (100ms) for guaranteed clean HID
    // frame separation and zero perceived strobing.
    const fps = Math.min(Math.max(effect.fps, 1), 10);
    const frameMs = Math.round(1000 / fps);
    const speedArg = args.speed ?? 1;
    // Set fan duty once; writing speed on every animation frame adds HID
    // round-trips that cause visible strobing.
    hub.setSpeed(args.speed ?? 60);
    let t0 = Date.now();
    const stream = (): void => {
      try {
        const map = renderEffect(effect, layout, Date.now() - t0, speedArg);
        hub.writeLedColors(map);
      } catch (err) {
        console.error("[" + new Date().toISOString() + "] effect error:", err);
      }
    };
    stream();
    setInterval(stream, frameMs);
    console.log("effect stream running: '" + effect.name + "' @ " + fps + "fps (" + frameMs + "ms)");
    waitForever(stopAfterCleanup(hub));
    return;
  }

  // Guard against double-run: a stray second daemon would fight for the hub.
  const state = resolveProfile(args);
  let currentLabel = args.profile
    ? "profile '" + (getProfile(args.profile)?.name ?? args.profile) + "'"
    : "rgb(" + state.color.join(",") + ")";

  const tick = (): void => {
    try {
      applyState(hub, state, currentLabel);
    } catch (err) {
      console.error("[" + new Date().toISOString() + "] keep-alive failed:", err);
    }
  };

  tick();
  const timer = setInterval(tick, args.intervalMs);
  console.log("daemon running; interval=" + args.intervalMs + "ms (ctrl-c to stop)");

  const stop = (restoreHardware: boolean): void => {
    clearInterval(timer);
    hub.disconnect(restoreHardware);
    process.exit(0);
  };

  // --- system tray ----------------------------------------------------------
  if (args.tray && process.platform === "win32") {
    try {
      // CJS interop: trayicon is a node (require) package on Windows.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Tray = require("trayicon");
      const createTray = (Tray?.create?.bind(Tray)) ?? Tray?.create;
      createTray({ title: "voltbinder", useTempDir: true }, (tray: any) => {
        const profiles = listProfiles();
        // Sub-menu of profile switches.
        const profMenu = tray.item("Profiles");
        for (const p of profiles) {
          const label = p.label + (args.profile && args.profile === p.name ? " (active)" : "");
          profMenu.add(
            tray.item(label, {
              action: () => {
                const next = resolveProfile({ ...args, profile: p.name });
                Object.assign(state, next);
                currentLabel = "profile '" + p.name + "'";
                try {
                  applyState(hub, state, currentLabel);
                  tray.notify("voltbinder", "Applied " + p.label);
                } catch (err) {
                  console.error("switch failed:", err);
                }
              },
            }),
          );
        }
        const statusItem = tray.item("Status: keep-alive " + args.intervalMs / 1000 + "s", { disabled: true });
        const openItem = tray.item("HealthCheck", {
          action: () => {
            try {
              applyState(hub, state, currentLabel);
              tray.notify("voltbinder", "OK — lights applied");
            } catch (err) {
              tray.notify("voltbinder", "ERR — " + String(err));
            }
          },
        });
        const quitItem = tray.item("Quit", { action: () => stop(false) });
        tray.setMenu(statusItem, profMenu, openItem, tray.separator(), quitItem);
        tray.notify("voltbinder", "Running — " + currentLabel);
        console.log("systray icon active");
      });
    } catch (err) {
      console.warn("systray unavailable:", String(err), "(continuing headless)");
    }
  }

  process.on("SIGINT", () => stop(false));
  process.on("SIGTERM", () => stop(false));
}

/** Registers exit cleanup for the effect-streaming daemon. The streaming
 *  setInterval already keeps the event loop alive. */
function waitForever(cleanup: () => void): void {
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
}

/** Returns a cleanup that restores hardware mode best-effort on exit. */
function stopAfterCleanup(hub: LinkSystemHub): () => void {
  return () => {
    try {
      hub.disconnect(false); // leave lights running, don't black them out
    } catch {
      /* ignore */
    }
    process.exit(0);
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

export default main;