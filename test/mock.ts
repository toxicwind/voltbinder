// A scriptable mock HidDevice for protocol tests. It replays queued responses
// and records every write so tests can assert on protocol traffic.

import type { HidDevice } from "../src/hub";

export class MockHidDevice implements HidDevice {
  private responses: Uint8Array[] = [];
  readonly writes: Uint8Array[] = [];
  closed = false;
  opened = true;
  readError: Error | null = null;
  writeError: Error | null = null;

  queueResponse(data: Uint8Array): void {
    this.responses.push(data);
  }

  isOpen(): boolean {
    return this.opened && !this.closed;
  }

  open(): void {
    this.opened = true;
  }

  close(): void {
    this.closed = true;
  }

  write(data: Uint8Array): void {
    if (this.writeError) throw this.writeError;
    this.writes.push(Buffer.from(data));
  }

  read(_timeoutMs?: number): Uint8Array<ArrayBufferLike> {
    if (this.readError) throw this.readError;
    const next = this.responses.shift();
    if (!next) throw new Error("MockHidDevice: no queued response");
    return next;
  }

  clearExcessData(): void {
    // no-op
  }

  /** Total number of bytes written to the device. */
  writtenBytes(): number {
    return this.writes.reduce((acc, w) => acc + w.length, 0);
  }

  /** Nth write (0-based). */
  writeAt(index: number): Uint8Array {
    return this.writes[index];
  }

  /** Base-16 string of the Nth write, for exact byte assertions. */
  writeHexAt(index: number): string {
    return Buffer.from(this.writes[index]).toString("hex");
  }
}

// Synthetic protocol responses --------------------------------------------------

export function devicesResponse(): Uint8Array {
  const b = new Uint8Array(64);
  b[6] = 0x01; // one device on the hub
  b[9] = 0x01; // deviceType = QX Fan
  b[10] = 0x00; // model
  b[14] = 0x0c; // device id length
  b.set(Buffer.from("TESTDEVICE00001"), 15);
  return b;
}

export function noDevicesResponse(): Uint8Array {
  const b = new Uint8Array(64);
  b[6] = 0x00; // zero devices
  return b;
}

export function speedResponse(rpm: number): Uint8Array {
  const b = new Uint8Array(64);
  b[6] = 0x02; // two sensor slots: index 0 reserved, index 1 = channel 1
  b[10] = 0x00; // sensor 1 available
  b[11] = rpm & 0xff;
  b[12] = (rpm >> 8) & 0xff;
  return b;
}

export function tempResponse(tempC10: number): Uint8Array {
  const b = new Uint8Array(64);
  b[6] = 0x02;
  b[10] = 0x00;
  const v = tempC10 & 0xffff;
  b[11] = v & 0xff;
  b[12] = (v >> 8) & 0xff;
  return b;
}

export function firmwareResponse(version = [2, 4, 438]): Uint8Array {
  const b = new Uint8Array(64);
  b[4] = version[0];
  b[5] = version[1];
  b[6] = version[2] & 0xff;
  b[7] = (version[2] >> 8) & 0xff;
  return b;
}

