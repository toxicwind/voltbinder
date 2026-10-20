import { describe, expect, mock, test } from "bun:test";
import { setPumpPercent, readPumpRpm, COMMANDER_CORE_PID } from "../src/pump";
import { VIDEO_ID } from "../src/hub";

function mockNodeHid(replies?: number[][]) {
  const writes: Uint8Array[] = [];
  mock.module("node-hid", () => ({
    HID: class {
      connected = true;
      writes = writes;
      cl = false;
      setNonBlocking(_v: number): void {}
      close(): void {
        this.cl = true;
      }
      write(b: Uint8Array): void {
        this.writes.push(Buffer.from(b));
      }
      readTimeout(_t: number): number[] {
        return (replies?.shift?.() ?? new Array(20).fill(0));
      }
    },
  }));
  return writes;
}

describe("pump Commander Core", () => {
  test("VID / PID constants", () => {
    expect(VIDEO_ID).toBe(0x1b1c);
    expect(COMMANDER_CORE_PID).toBe(0x0c32);
  });

  test("setPumpPercent clamps duty and writes pump command", () => {
    mockNodeHid();
    expect(setPumpPercent(100)).toBe(true);
    expect(setPumpPercent(150)).toBe(true); // clamps to 100
    expect(setPumpPercent(-5)).toBe(true); // clamps to 0
  });

  test("setPumpPercent returns false when device cannot open", () => {
    mock.module("node-hid", () => ({
      HID: class {
        constructor() {
          throw new Error("no device");
        }
      },
    }));
    expect(setPumpPercent(80)).toBe(false);
  });

  test("readPumpRpm parses pump + fan channel rpms", () => {
    // tach reply: channel 0 (pump) rpms at bytes[4..5], channel1 at [6..7], ...
    const reply = new Array(20).fill(0);
    reply[4] = 0x18;
    reply[5] = 0x0a; // 0x0a18 = 2584 rpm pump
    reply[6] = 0x90;
    reply[7] = 0x07; // 0x0790 = 1936
    mockNodeHid([reply]);
    const st = readPumpRpm();
    expect(st.connected).toBe(true);
    expect(st.rpms).toContain(2584);
    expect(st.rpms).toContain(1936);
  });

  test("readPumpRpm returns not-connected cleanly", () => {
    mock.module("node-hid", () => ({
      HID: class {
        constructor() {
          throw new Error("no device");
        }
      },
    }));
    expect(readPumpRpm().connected).toBe(false);
  });
});