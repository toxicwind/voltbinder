// Minimal driver for the Corsair Commander Core (0x1b1c:0x0c32) PUMP.
//
// The Commander Core (and ST) controls an AIO pump over HID. The pump is what
// circulates the coolant ("the water"), so it's driven alongside the LINK-hub
// fans for truly maximal cooling. Uses the same `openHubDevice` transport
// factory as the fans, pointed at the Commander Core PID.
//
// Note: fw2.x Commander Core units have a known write quirk (liquidctl marks
// them "broken" for reconfiguration), so pump control is best-effort.

import { openHubDevice } from "./hub";
import type { HidDevice } from "./hub";

export const COMMANDER_CORE_PID = 0x0c32;

export interface PumpState {
  connected: boolean;
  rpms: number[]; // pump + optional fan channels read back
}

function openCommander(): HidDevice | null {
  try {
    return openHubDevice(COMMANDER_CORE_PID);
  } catch {
    return null;
  }
}

/** Reads the pump + fan channel speeds from the Commander Core (tach). */
export function readPumpRpm(): PumpState {
  const dev = openCommander();
  if (!dev) return { connected: false, rpms: [] };
  try {
    // Init / lock then request the tach: channel 0 = pump, 1..6 fans.
    dev.write(new Uint8Array([0x03, 0x01, 0x09, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    const raw = dev.read(1000);
    const rpms: number[] = [];
    for (let ch = 0; ch < 7; ch++) {
      const lo = raw[4 + ch * 2];
      const hi = raw[5 + ch * 2];
      if (lo === 0 && hi === 0) continue;
      rpms.push(hi * 256 + lo);
    }
    dev.close();
    return { connected: true, rpms };
  } catch {
    try {
      dev.close();
    } catch {
      /* ignore */
    }
    return { connected: true, rpms: [] };
  }
}

/** Sets the Commander Core pump to a percentage (best-effort on fw2.x). */
export function setPumpPercent(percent: number): boolean {
  const dev = openCommander();
  if (!dev) return false;
  try {
    const duty = Math.max(0, Math.min(100, Math.round(percent)));
    // Pump channel speed command (CoolIT style): channel 0 = pump.
    dev.write(new Uint8Array([0x02, 0x01, 0x01, 0x00, duty, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    dev.close();
    return true;
  } catch {
    try {
      dev.close();
    } catch {
      /* ignore */
    }
    return false;
  }
}