// vbctl — live control tool for the running voltbinder daemon.
//
// WRITES a small JSON command file that the daemon polls every tick, so you
// can change fan speed / color WITHOUT restarting the daemon. The daemon
// re-asserts the change and does NOT fight it (unlike the one-shot CLI).
//
// Usage:
//   bun run vbctl.ts speed 85
//   bun run vbctl.ts color ff0000
//   bun run vbctl.ts clear       # stop overriding; back to daemon default/curve
//   bun run vbctl.ts status
//
// On Windows this needs the same VOLTBINDER_CMD_FILE path the daemon uses.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseColorSpec } from "./src/index";

const CMD_FILE = process.env.VOLTBINDER_CMD_FILE ?? "C:\\Users\\Snacky\\voltbinder\\voltbinder-state.json";

function current(): Record<string, unknown> {
  try {
    if (existsSync(CMD_FILE)) {
      const raw = readFileSync(CMD_FILE, "utf8").trim();
      if (raw) return JSON.parse(raw);
    }
  } catch {
    /* ignore corrupt */
  }
  return {};
}

function save(obj: Record<string, unknown>): void {
  writeFileSync(CMD_FILE, JSON.stringify(obj, null, 2), "utf8");
  console.log("written: " + CMD_FILE);
  console.log(JSON.stringify(obj, null, 2));
}

function usage(): void {
  console.error(`Usage:
  bun vbctl.ts speed <30..100>
  bun vbctl.ts color <RRGGBB|rgb(r,g,b)|hsv(h,s,v)>
  bun vbctl.ts curve <quiet|balanced|gaming|extreme>   (reset to a thermal curve)
  bun vbctl.ts clear
  bun vbctl.ts status
`);
  process.exit(1);
}

const cmd = process.argv[2];
const val = process.argv[3];

switch (cmd) {
  case "speed": {
    const n = Number(val);
    if (Number.isNaN(n) || n < 30 || n > 100) {
      usage();
      process.exit(1);
    }
    const o = current();
    o.speed = Math.round(n);
    delete o.curve;
    save(o);
    console.log("daemon will run fans at " + o.speed + "% (curve disabled)");
    break;
  }
  case "color": {
    if (!val) {
      usage();
      process.exit(1);
    }
    const [r, g, b] = parseColorSpec(val);
    const o = current();
    o.color = [r, g, b];
    save(o);
    console.log("daemon will apply rgb(" + r + "," + g + "," + b + ")");
    break;
  }
  case "curve": {
    const o = current();
    delete o.speed;
    o.curve = val;
    save(o);
    console.log("daemon will use thermal curve '" + val + "'");
    break;
  }
  case "clear": {
    save({});
    console.log("live overrides cleared; daemon back to its configured default/curve");
    break;
  }
  case "status": {
    console.log(JSON.stringify(current(), null, 2));
    break;
  }
  default:
    usage();
}