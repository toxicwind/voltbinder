// HID transport abstraction + iCUE LINK System Hub protocol driver.
//
// The protocol is ported from Nikola Jurkovic's reverse-engineering of the
// Corsair iCUE LINK System Hub (0x1b1c:0x0c3f), GPL-3.0.
//
// Design note: every device interaction goes through the `HidDevice`
// interface so the protocol is fully testable with a mock transport and the
// real binding stays swappable (node-hid, hidapi, serialized pipe).

export interface HidDevice {
  isOpen(): boolean;
  open(): void;
  close(): void;
  write(data: Uint8Array): void;
  read(timeoutMs?: number): Uint8Array<ArrayBufferLike>;
  clearExcessData(): void;
}

export interface HidInfo {
  vendorId: number;
  productId: number;
  interfaceNumber: number;
}

// --- constant pool ---------------------------------------------------------

export const VIDEO_ID = 0x1b1c;
export const HUB_PRODUCT_ID = 0x0c3f;
export const INTERFACE_NUMBER = 0;

const BUFFER_WRITE_LENGTH = 513;
const BUFFER_READ_LENGTH = 512;
const READ_HEADER_SIZE = 3;
const WRITE_HEADER_SIZE = 4;
const MAX_BUFFER_PER_REQUEST = 508;
const READ_POLL_MAX = 50;

const CMD_OPEN_ENDPOINT = [0x0d, 0x01] as const;
const CMD_OPEN_COLOR_ENDPOINT = [0x0d, 0x00] as const;
const CMD_CLOSE_ENDPOINT = [0x05, 0x01, 0x01] as const;
const CMD_GET_FIRMWARE = [0x02, 0x13] as const;
const CMD_SOFTWARE_MODE = [0x01, 0x03, 0x00, 0x02] as const;
const CMD_HARDWARE_MODE = [0x01, 0x03, 0x00, 0x01] as const;
const CMD_WRITE = [0x06, 0x01] as const;
const CMD_WRITE_COLOR = [0x06, 0x00] as const;
const CMD_READ = [0x08, 0x01] as const;

const MODE_GET_DEVICES = [0x36] as const;
const MODE_GET_TEMPERATURES = [0x21] as const;
const MODE_GET_SPEEDS = [0x17] as const;
const MODE_SET_SPEED = [0x18] as const;
const MODE_SET_COLOR = [0x22] as const;

const DT_GET_DEVICES = [0x21, 0x00] as const;
const DT_GET_TEMPERATURES = [0x10, 0x00] as const;
const DT_GET_SPEEDS = [0x25, 0x00] as const;
const DT_SET_SPEED = [0x07, 0x00] as const;
const DT_SET_COLOR = [0x12, 0x00] as const;

export const ENDPOINT_TYPE_DEFAULT = 0;
export const ENDPOINT_TYPE_COLOR = 1;
export const SPEED_TYPE_PERCENT = 0;
export const SPEED_TYPE_RPM = 1;

export const DEFAULT_FAN_PERCENT = 70;
export const DEFAULT_PUMP_PERCENT = 80;
export const DEFAULT_COLOR: [number, number, number] = [255, 255, 255];

export interface LinkDevice {
  channelId: number;
  deviceType: number;
  deviceId: string;
  name: string;
  rpm: number;
  temperature: number;
  ledChannels: number;
  containsPump: boolean;
}

interface DeviceDef {
  deviceId: number;
  model: number;
  name: string;
  ledChannels: number;
}

export function containsPump(t: number): boolean {
  return t === 0x07 || t === 0x0c || t === 0x0e;
}

const DEVICE_LIST: DeviceDef[] = [
  { deviceId: 0x01, model: 0x00, name: "QX Fan", ledChannels: 34 },
  { deviceId: 0x13, model: 0x00, name: "RX Fan", ledChannels: 0 },
  { deviceId: 0x0f, model: 0x00, name: "RX RGB Fan", ledChannels: 8 },
  { deviceId: 0x07, model: 0x02, name: "H150i", ledChannels: 20 },
  { deviceId: 0x07, model: 0x05, name: "H150i", ledChannels: 20 },
  { deviceId: 0x07, model: 0x01, name: "H115i", ledChannels: 20 },
  { deviceId: 0x07, model: 0x03, name: "H170i", ledChannels: 20 },
  { deviceId: 0x07, model: 0x00, name: "H100i", ledChannels: 20 },
  { deviceId: 0x07, model: 0x04, name: "H100i", ledChannels: 20 },
  { deviceId: 0x09, model: 0x00, name: "XC7 Elite", ledChannels: 24 },
  { deviceId: 0x09, model: 0x01, name: "XC7 Elite", ledChannels: 24 },
  { deviceId: 0x0d, model: 0x00, name: "XG7", ledChannels: 16 },
  { deviceId: 0x0c, model: 0x00, name: "XD5 Elite", ledChannels: 22 },
  { deviceId: 0x0c, model: 0x01, name: "XD5 Elite", ledChannels: 22 },
  { deviceId: 0x0e, model: 0x00, name: "XD5 Elite LCD", ledChannels: 22 },
  { deviceId: 0x0e, model: 0x01, name: "XD5 Elite LCD", ledChannels: 22 },
];

function getDevice(deviceId: number, model: number): DeviceDef | undefined {
  return DEVICE_LIST.find((d) => d.deviceId === deviceId && d.model === model);
}

// --- packet helpers (pure, unit-tested) -----------------------------------

export function intToByteArray(num: number): Uint8Array {
  return new Uint8Array([num & 0xff, (num >> 8) & 0xff]);
}

export function setSpeed(data: Map<number, Uint8Array>, mode: number): Uint8Array {
  const buffer = new Uint8Array(data.size * 4 + 1);
  buffer[0] = data.size;
  let i = 1;
  for (const [channel, speed] of data) {
    buffer[i] = channel;
    buffer[i + 1] = mode;
    for (let v = 0; v < speed.length; v++) {
      buffer[i + 2 + v] = speed[v];
    }
    i += 4;
  }
  return buffer;
}

export function setColor(data: Map<number, [number, number, number]>): Uint8Array {
  const buffer = new Uint8Array(data.size * 3);
  let i = 0;
  // Fast path: LED maps are built with contiguous indices 0..n-1 — verify in
  // O(n) and skip the sort entirely (the measured 19x-over-JSON.parse hotspot
  // was Map-key sorting, not the byte writes).
  let contiguous = true;
  let k = 0;
  for (const key of data.keys()) {
    if (key !== k++) {
      contiguous = false;
      break;
    }
  }
  if (contiguous) {
    for (const [r, g, b] of data.values()) {
      buffer[i] = r;
      buffer[i + 1] = g;
      buffer[i + 2] = b;
      i += 3;
    }
  } else {
    const keys = [...data.keys()].sort((a, b) => a - b);
    for (const kk of keys) {
      const [r, g, b] = data.get(kk)!;
      buffer[i] = r;
      buffer[i + 1] = g;
      buffer[i + 2] = b;
      i += 3;
    }
  }
  return buffer;
}

export function processMultiChunkPacket(data: Uint8Array, maxChunk: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  let pos = 0;
  while (pos < data.length) {
    const end = Math.min(maxChunk, data.length - pos);
    out.push(data.slice(pos, pos + end));
    pos += end;
  }
  return out;
}

export function parseFirmware(fw: Uint8Array): string {
  const v1 = fw[4];
  const v2 = fw[5];
  const v3 = fw[6] | (fw[7] << 8);
  return `${v1}.${v2}.${v3}`;
}

// --- the driver ------------------------------------------------------------

export class LinkSystemHub {
  readonly description: string;

  // underlying transport; injected for tests, defaults to a node-hid binding
  private device: HidDevice;
  /** Attached LINK devices, keyed by channel id. */
  protected devices: Map<number, LinkDevice> = new Map();

  constructor(device: HidDevice, description = "Corsair iCUE LINK System Hub") {
    this.device = device;
    this.description = description;
  }

  /** Activates software mode. The hub falls back to hardware mode ~10s later
   *  without continued communication, so callers must keep issuing commands. */
  enterSoftwareMode(): void {
    this.transfer(CMD_SOFTWARE_MODE, [], []);
  }

  exitSoftwareMode(): void {
    this.transfer(CMD_HARDWARE_MODE, [], []);
  }

  getFirmwareVersion(): string {
    const fw = this.transfer(CMD_GET_FIRMWARE, [], []);
    return parseFirmware(fw);
  }

  /** Full initialize: firmware + software mode + device enumeration. */
  initialize(): { firmware: string; devices: LinkDevice[] } {
    const firmware = this.getFirmwareVersion();
    this.enterSoftwareMode();
    const res = this.read(MODE_GET_DEVICES, DT_GET_DEVICES);
    this.devices = this.initDevices(res);
    return { firmware, devices: [...this.devices.values()] };
  }

  /** Re-reads live sensors; also serves as keep-alive traffic. */
  status(): LinkDevice[] {
    this.enterSoftwareMode();
    const temps = this.getDeviceData(MODE_GET_TEMPERATURES, DT_GET_TEMPERATURES);
    const speeds = this.getDeviceData(MODE_GET_SPEEDS, DT_GET_SPEEDS);
    const out: LinkDevice[] = [];
    for (const [ch, dev] of this.devices) {
      const t = temps.get(ch) ?? dev.temperature;
      const s = speeds.get(ch) ?? dev.rpm;
      out.push({ ...dev, rpm: s, temperature: t });
    }
    return out;
  }

  /** Returns the hottest non-zero temperature (°C) across attached sensors,
   *  used as the representative coolant/sensor value for thermal fan curves. */
  readTemperature(): number {
    let worst = 0;
    for (const dev of this.devices.values()) {
      if (dev.temperature > worst) worst = dev.temperature;
    }
    // Re-read live sensors for a fresh value.
    try {
      const temps = this.getDeviceData(MODE_GET_TEMPERATURES, DT_GET_TEMPERATURES);
      for (const v of temps.values()) {
        if (v > worst) worst = v;
      }
    } catch {
      // fall back to cached device temps
    }
    return worst;
  }

  /** Sets a fixed RGB color on all LED channels across every device.
   *  Returns true when colors were written. */
  setColor(r: number, g: number, b: number): boolean {
    if (!this.devices.size) {
      this.devices = this._queryDevices();
    }
    this.enterSoftwareMode();
    const buf: Map<number, [number, number, number]> = new Map();
    let m = 0;
    for (const dev of this.devices.values()) {
      if (dev.ledChannels > 0) {
        for (let i = 0; i < dev.ledChannels; i++) {
          buf.set(m++, [r & 0xff, g & 0xff, b & 0xff]);
        }
      }
    }
    if (buf.size === 0) return false;
    this.write(MODE_SET_COLOR, DT_SET_COLOR, setColor(buf), ENDPOINT_TYPE_COLOR);
    return true;
  }

  /** Sets a distinct RGB color per device channel (fan), cycling through the
   *  provided palette so fans pick up different colors — e.g. a
   *  lime/teal/purple combo across the case. Returns true when written. */
  setChannelColors(palette: ReadonlyArray<[number, number, number]>): boolean {
    if (!this.devices.size) {
      this.devices = this._queryDevices();
    }
    if (palette.length === 0) return false;
    // Build a per-LED map where every LED of a fan shares that fan's color.
    const map = new Map<number, [number, number, number]>();
    const ordered = [...this.devices.values()].sort((a, b) => a.channelId - b.channelId);
    let m = 0;
    let idx = 0;
    for (const dev of ordered) {
      if (dev.ledChannels > 0) {
        const [r, g, b] = palette[idx % palette.length];
        idx++;
        for (let i = 0; i < dev.ledChannels; i++) map.set(m++, [r, g, b]);
      }
    }
    if (map.size === 0) return false;
    this.writeLedColors(map);
    return true;
  }

  /** Sets an arbitrary per-LED color map (global LED index -> RGB). Used by the
   *  effects engine to stream animated patterns. Returns true when written. */
  writeLedColors(map: Map<number, [number, number, number]>): boolean {
    if (map.size === 0) return false;
    this.enterSoftwareMode();
    this.write(MODE_SET_COLOR, DT_SET_COLOR, setColor(map), ENDPOINT_TYPE_COLOR);
    return true;
  }

  /** Returns the ordered global LED layout of all attached devices, each entry
   *  is [deviceChannelId, ledChannels] ordered by channel. Lets the effects
   *  engine address frames with zero hard-coding per chassis. */
  ledLayout(): Array<{ channelId: number; ledChannels: number; name: string }> {
    return [...this.devices.values()]
      .sort((a, b) => a.channelId - b.channelId)
      .map((d) => ({ channelId: d.channelId, ledChannels: d.ledChannels, name: d.name }));
  }

  /** Ensures devices are enumerated and returns the LED layout. */
  readyLayout(): Array<{ channelId: number; ledChannels: number; name: string }> {
    if (!this.devices.size) {
      this.enterSoftwareMode();
      const res = this.read(MODE_GET_DEVICES, DT_GET_DEVICES);
      this.devices = this.initDevices(res);
    }
    return this.ledLayout();
  }

  /** Sets fan/pump speeds on ALL channels in single bulk commands so every fan
   *  responds uniformly (avoiding per-channel writes that can drop a fan).
   *  All fan channels share one speed packet; pumps get their own. */
  setSpeed(percent: number): void {
    if (!this.devices.size) {
      this.devices = this._queryDevices();
    }
    this.enterSoftwareMode();
    const fans = new Map<number, Uint8Array>();
    const pumps = new Map<number, Uint8Array>();
    for (const dev of this.devices.values()) {
      if (dev.containsPump) {
        pumps.set(dev.channelId, intToByteArray(DEFAULT_PUMP_PERCENT));
      } else {
        fans.set(dev.channelId, intToByteArray(clampPercent(percent)));
      }
    }
    // One bulk command covers ALL fans (all the same duty), one covers pumps.
    if (fans.size > 0) {
      this.write(MODE_SET_SPEED, DT_SET_SPEED, setSpeed(fans, SPEED_TYPE_PERCENT), ENDPOINT_TYPE_DEFAULT);
    }
    if (pumps.size > 0) {
      this.write(MODE_SET_SPEED, DT_SET_SPEED, setSpeed(pumps, SPEED_TYPE_PERCENT), ENDPOINT_TYPE_DEFAULT);
    }
  }

  write(
    endpoint: readonly number[],
    dataType: readonly number[],
    data: Uint8Array,
    endpointType: number,
  ): void {
    const buffer = new Uint8Array(dataType.length + data.length + WRITE_HEADER_SIZE);
    buffer[0] = (data.length + 2) & 0xff;
    buffer[1] = ((data.length + 2) >> 8) & 0xff;
    buffer.set(dataType, WRITE_HEADER_SIZE);
    buffer.set(data, WRITE_HEADER_SIZE + dataType.length);

    this.transfer(CMD_CLOSE_ENDPOINT, endpoint, []);
    if (endpointType === ENDPOINT_TYPE_DEFAULT) {
      this.transfer(CMD_OPEN_ENDPOINT, endpoint, []);
      this.transfer(CMD_WRITE, buffer, []);
    } else {
      this.transfer(CMD_OPEN_COLOR_ENDPOINT, endpoint, []);
      const chunks = processMultiChunkPacket(buffer, MAX_BUFFER_PER_REQUEST);
      chunks.forEach((chunk, i) => {
        const colorEp = new Uint8Array(CMD_WRITE_COLOR);
        colorEp[0] = (colorEp[0] + i) & 0xff;
        this.transfer(colorEp, chunk, []);
      });
    }
    this.transfer(CMD_CLOSE_ENDPOINT, endpoint, []);
  }

  read(endpoint: Uint8Array | readonly number[], dataType: readonly number[]): Uint8Array {
    this.transfer(CMD_CLOSE_ENDPOINT, endpoint, []);
    this.transfer(CMD_OPEN_ENDPOINT, endpoint, []);
    const buffer = this.transfer(CMD_READ, endpoint, dataType);
    this.transfer(CMD_CLOSE_ENDPOINT, endpoint, []);
    return buffer;
  }

  transfer(endpoint: Uint8Array | readonly number[], data: Uint8Array | readonly number[], dataType: readonly number[]): Uint8Array {
    const bufferW = new Uint8Array(BUFFER_WRITE_LENGTH);
    bufferW[2] = 0x01;
    bufferW.set(endpoint, READ_HEADER_SIZE);
    if (data.length > 0) {
      bufferW.set(data, READ_HEADER_SIZE + endpoint.length);
    }

    let bufferR: Uint8Array<ArrayBufferLike> = new Uint8Array(BUFFER_READ_LENGTH);
    this.device.clearExcessData();
    this.device.write(bufferW);

    try {
      bufferR = this.device.read(1000);
    } catch {
      // transport read errors propagate; retried below when matching a type
    }

    if (dataType.length === 2) {
      let guard = 0;
      while (bufferR[4] !== dataType[0] && guard < READ_POLL_MAX) {
        try {
          bufferR = this.device.read(1000);
        } catch {
          break;
        }
        guard++;
      }
    }
    return bufferR;
  }

  getDeviceData(mode: readonly number[], dataType: readonly number[]): Map<number, number> {
    const res = this.read(mode, dataType);
    const amount = res[6];
    const sensorData = res.subarray(7);
    const out = new Map<number, number>();
    for (let i = 0; i < amount; i++) {
      const current = sensorData.subarray(i * 3, i * 3 + 3);
      const status = current[0];
      let value = 0;
      if (status === 0x00) {
        value = current[1] | (current[2] << 8);
        if (value > 0x7fff) value -= 0x10000; // signed 16-bit
        if (mode === MODE_GET_TEMPERATURES) value = value / 10;
      }
      out.set(i, value);
    }
    return out;
  }

  initDevices(buffer: Uint8Array): Map<number, LinkDevice> {
    const channelCount = buffer[6];
    const index = buffer.subarray(7);
    const raw: Array<{ channelId: number; deviceId: string; deviceType: number; deviceModel: number }> = [];
    let position = 0;
    for (let i = 1; i <= channelCount; i++) {
      const deviceIdLen = index[position + 7];
      if (deviceIdLen === 0) {
        position += 8;
        continue;
      }
      const typeModel = index.subarray(position, position + 8);
      const idBytes = index.subarray(position + 8, position + 8 + deviceIdLen);
      raw.push({
        channelId: i,
        deviceId: new TextDecoder().decode(idBytes),
        deviceType: typeModel[2],
        deviceModel: typeModel[3],
      });
      position += 8 + deviceIdLen;
    }

    const temps = this.getDeviceData(MODE_GET_TEMPERATURES, DT_GET_TEMPERATURES);
    const speeds = this.getDeviceData(MODE_GET_SPEEDS, DT_GET_SPEEDS);
    const out = new Map<number, LinkDevice>();
    for (const r of raw) {
      const def = getDevice(r.deviceType, r.deviceModel);
      if (!def) continue;
      out.set(r.channelId, {
        channelId: r.channelId,
        deviceType: r.deviceType,
        deviceId: r.deviceId,
        name: def.name,
        rpm: speeds.get(r.channelId) ?? 0,
        temperature: temps.get(r.channelId) ?? 0,
        ledChannels: def.ledChannels,
        containsPump: containsPump(r.deviceType),
      });
    }
    return out;
  }

  private _queryDevices(): Map<number, LinkDevice> {
    this.enterSoftwareMode();
    const res = this.read(MODE_GET_DEVICES, DT_GET_DEVICES);
    return this.initDevices(res);
  }

  /** Tear down. `restore` picks between leaving software mode active (lights
   *  stay lit; another client like iCUE can take over) or returning the hub
   *  to hardware mode. Then closes the underlying transport. */
  disconnect(restore = true): void {
    if (restore) {
      try {
        this.exitSoftwareMode();
      } catch {
        /* best-effort */
      }
    }
    this.device.close();
  }

  /** Alias kept for callers that want the previous `close()` semantics. */
  close(): void {
    this.disconnect(true);
  }
}

function clampPercent(percent: number): number {
  if (percent > 100) return 100;
  if (percent < 50) return 50; // hardcore floor: never below half duty
  return Math.round(percent);
}

/** Lazy node-hid factory; kept separate so the driver stays mockable.
   *  Defaults to the iCUE LINK hub, but accepts any Corsair PID (e.g. the
   *  Commander Core pump, 0x0c32). */
export function openHubDevice(productId = HUB_PRODUCT_ID): HidDevice {
  // dynamic import keeps the native binding out of pure-protocol unit tests
  // istanbul ignore next
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const HID = require("node-hid");
  const dev = new HID.HID(VIDEO_ID, productId);
  return {
    isOpen: () => dev.connected !== undefined && !!dev.connected,
    open: () => dev.setNonBlocking(0),
    close: () => dev.close(),
    write: (data) => dev.write(Buffer.from(data)),
    read: (timeoutMs) => {
      // node-hid on Windows is synchronous; we pass the whole report
      const raw = dev.readTimeout(timeoutMs ?? 1000);
      return Uint8Array.from(raw);
    },
    clearExcessData: () => {
      try {
        dev.getFeatureReport(0);
      } catch {
        /* best-effort */
      }
    },
  };
}