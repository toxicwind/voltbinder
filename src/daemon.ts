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

import { LinkSystemHub, openHubDevice, parseColorSpec, getProfile, listProfiles, getEffect, renderEffect, getCurve, evaluateCurve, setPumpPercent, GpuModel, pollGpu } from "./index";
import type { ColorProfile, FanCurve } from "./index";

interface Args {
  intervalMs: number;
  color: [number, number, number] | null;
  speed: number | null; // fan duty percent (fixed), or base if --curve
  animSpeed: number | null; // animation speed multiplier (effect only)
  profile: string | null;
  curve: string | null; // thermal fan curve name (profile mode)
  tray: boolean;
  icon: string | null;
  effect: string | null;
  gpu: boolean;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  let intervalMs = 8000;
  let color: [number, number, number] | null = null;
  let speed: number | null = null;
  let animSpeed: number | null = null;
  let profile: string | null = null;
  let curve: string | null = null;
  let tray = true;
  let icon: string | null = null;
  let effect: string | null = null;
  let gpu = false;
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
      case "--anim-speed":
        animSpeed = Number(argv[++i]);
        break;
      case "--profile":
        profile = argv[++i];
        break;
      case "--curve":
        curve = argv[++i];
        break;
      case "--gpu":
        gpu = true;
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
  return { intervalMs, color, speed, profile, curve, tray, icon, effect, animSpeed, gpu };
}

function resolveProfile(args: Args): {
  profile?: ColorProfile;
  color: [number, number, number];
  speed: number;
  palette?: ReadonlyArray<[number, number, number]>;
  curve?: FanCurve;
} {
  // Resolve optional thermal fan curve; fails loudly only if explicitly requested.
  let curve: FanCurve | undefined;
  if (args.curve) {
    curve = getCurve(args.curve);
    if (!curve) throw new Error("unknown curve: " + args.curve);
  }
  if (args.profile) {
    const p = getProfile(args.profile);
    if (!p) throw new Error("unknown profile: " + args.profile);
    return {
      profile: p,
      color: [p.r, p.g, p.b],
      // explicit --speed (fan duty) overrides the profile's default speed
      speed: args.speed ?? p.speed,
      palette: p.palette && p.palette.length ? p.palette : undefined,
      curve,
    };
  }
  return {
    color: args.color ?? [255, 255, 255],
    speed: args.speed ?? 60,
    palette: undefined,
    curve,
  };
}

function applyState(
  hub: LinkSystemHub,
  state: { palette?: ReadonlyArray<[number, number, number]>; color: [number, number, number]; speed: number; curve?: FanCurve },
  label: string,
  precomputedTemp?: number,
): void {
  hub.enterSoftwareMode();
  if (state.palette) {
    hub.setChannelColors(state.palette);
  } else {
    hub.setColor(state.color[0], state.color[1], state.color[2]);
  }
  let duty = state.speed;
  let curveInfo = "";
  if (state.curve) {
    const temp = precomputedTemp ?? hub.readTemperature();
    duty = evaluateCurve(state.curve, temp);
    curveInfo = " (curve '" + state.curve.name + "' -> " + duty + "% @ " + temp.toFixed(1) + "C)";
  }
  hub.setSpeed(duty);
  console.log(
    "[" + new Date().toISOString() + "] keep-alive ok " + label + " speed=" + duty + "%" + curveInfo,
  );
}

// --- live command channel -------------------------------------------------
// The daemon polls a small JSON command file (written by `vbctl.ts`) every
// tick, so fan speed / curve / color can be changed WITHOUT restarting or
// fighting a separate one-shot CLI. Whitelisted, validated fields only.
const VB_CMD_FILE = process.env.VOLTBINDER_CMD_FILE ?? "C:\\workspace\\voltbinder\\voltbinder-state.json";

interface RuntimeOverride {
  speed?: number; // fan duty percent override
  color?: [number, number, number]; // rgb override
  curve?: string; // thermal curve name override
}

function readRuntimeOverride(): RuntimeOverride {
  try {
    const { existsSync, readFileSync } = require("node:fs");
    if (!existsSync(VB_CMD_FILE)) return {};
    const raw = readFileSync(VB_CMD_FILE, "utf8").trim();
    if (!raw) return {};
    const obj = JSON.parse(raw);
    const out: RuntimeOverride = {};
    if (typeof obj.speed === "number" && obj.speed >= 30 && obj.speed <= 100) out.speed = obj.speed;
    if (typeof obj.curve === "string" && obj.curve.trim()) out.curve = obj.curve.trim();
    if (Array.isArray(obj.color) && obj.color.length === 3 && obj.color.every((v: unknown) => typeof v === "number")) {
      out.color = [clampi(obj.color[0]), clampi(obj.color[1]), clampi(obj.color[2])];
    }
    return out;
  } catch {
    return {};
  }
}

function clampi(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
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
    // Rock-steady, seizure-free pacing: hard cap at 8fps (125ms). A guard
    // flag drops any frame that would overlap the previous one (HID writes
    // can stall under load, e.g. alongside Ableton audio), so frames never
    // bunch into a strobe.
    const fps = Math.min(Math.max(effect.fps, 1), 8);
    const frameMs = Math.round(1000 / fps);
    // IMPORTANT: --speed is FAN DUTY (percent); the animation itself uses a
    // small base speed. Using fan duty as the animation multiplier makes the
    // effect run ~60x too fast (a strobe). Keep animSpeed tiny (default 1).
    const fanDuty = args.speed ?? 60;
    const animSpeed = args.animSpeed ?? 1;
    // Set fan duty once; writing speed on every animation frame adds HID
    // round-trips that cause visible strobing.
    hub.setSpeed(fanDuty);
    // Also keep the water pump flowing at maximal rate for the animation.
    try {
      setPumpPercent(100);
    } catch {
      /* pump best-effort */
    }
    let t0 = performance.now();
    let busy = false;
    const stream = (): void => {
      if (busy) return; // drop if a frame is still in flight; no overlap
      busy = true;
      try {
        const map = renderEffect(effect, layout, performance.now() - t0, animSpeed);
        hub.writeLedColors(map);
      } catch (err) {
        console.error("[" + new Date().toISOString() + "] effect error:", err);
      } finally {
        busy = false;
      }
    };
    stream();
    const streamTimer = setInterval(stream, frameMs);
    console.log("effect stream running: '" + effect.name + "' @ " + fps + "fps (" + frameMs + "ms)");
    waitForever(() => {
      clearInterval(streamTimer);
      stopAfterCleanup(hub)();
    });
    return;
  }

  // Guard against double-run: a stray second daemon would fight for the hub.
  const state = resolveProfile(args);
  let currentLabel = args.profile
    ? "profile '" + (getProfile(args.profile)?.name ?? args.profile) + "'"
    : "rgb(" + state.color.join(",") + ")";

  // GPU cascade model: only meaningful when a thermal curve drives duty.
  const gpuModel = new GpuModel();

  const tick = async (): Promise<void> => {
    try {
      // Sample the GPU before applying state so the curve sees the cascade.
      if (args.gpu) {
        const s = await pollGpu();
        if (s) gpuModel.update(s);
      }
      // Apply any live command-file override, then re-assert.
      const ov = readRuntimeOverride();
      const applied = { ...state };
      if (ov.speed !== undefined) {
        applied.speed = ov.speed;
        applied.curve = undefined; // explicit speed beats the curve
      }
      if (ov.curve) {
        const c = getCurve(ov.curve);
        if (c) {
          applied.curve = c;
          applied.speed = applied.speed; // curve sets duty from temp
        }
      }
      if (ov.color) applied.color = ov.color;
      const label = ov.speed !== undefined || ov.color || ov.curve ? currentLabel + " (live cmd)" : currentLabel;
      const gpuTemp = args.gpu && gpuModel.hasData && applied.curve ? gpuModel.effectiveTempC(hub.readTemperature()) : undefined;
      applyState(hub, applied, label, gpuTemp);
      if (gpuTemp !== undefined) {
        console.log("[" + new Date().toISOString() + "] gpu cascade: die=" + gpuModel.dieTempC.toFixed(1) + "C util=" + gpuModel.utilization.toFixed(0) + "% boost=" + gpuModel.loadBoostC() + "C");
      }
      // Keep the water pump flowing as hard as the fans (affects ALL cooling).
      try {
        setPumpPercent(applied.speed >= 100 ? 100 : (applied.curve ? 90 : applied.speed));
      } catch (err) {
        /* pump is best-effort on fw2.x */
      }
    } catch (err) {
      console.error("[" + new Date().toISOString() + "] keep-alive failed:", err);
    }
  };

  tick().catch((err) => console.error("tick failed:", err));
  const timer = setInterval(() => tick().catch((err) => console.error("tick failed:", err)), args.intervalMs);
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
      createTray({ title: "voltbinder", useTempDir: false }, (tray: any) => {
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