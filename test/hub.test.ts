import { describe, expect, mock, test } from "bun:test";
import {
  LinkSystemHub,
  openHubDevice,
  setColor,
  setSpeed,
  intToByteArray,
  processMultiChunkPacket,
  parseFirmware,
  containsPump,
  DEFAULT_COLOR,
  DEFAULT_FAN_PERCENT,
  DEFAULT_PUMP_PERCENT,
  VIDEO_ID,
  HUB_PRODUCT_ID,
} from "../src/hub";
import {
  MockHidDevice,
  devicesResponse,
  noDevicesResponse,
  speedResponse,
  tempResponse,
  firmwareResponse,
} from "./mock";

// A full logical read(mode, dtype) consumes: close, open, "data", close.
// The 3rd response must carry byte[4] == dtype[0] to satisfy the poll loop.
function enqueueRead(mock: MockHidDevice, payload: Uint8Array, dtype: number[]): void {
  mock.queueResponse(new Uint8Array(64)); // close ack
  mock.queueResponse(new Uint8Array(64)); // open ack
  const data = new Uint8Array(64);
  data.set(payload);
  if (dtype.length === 2) data[4] = dtype[0];
  mock.queueResponse(data); // data (matches dtype)
  mock.queueResponse(new Uint8Array(64)); // close ack
}

// A generic command transfer consumes one read.
function enqueueAck(mock: MockHidDevice, count = 1): void {
  for (let i = 0; i < count; i++) mock.queueResponse(new Uint8Array(64));
}

// A single-response transfer (no data-type poll), e.g. firmware read.
function enqueueOne(mock: MockHidDevice, payload: Uint8Array): void {
  const data = new Uint8Array(64);
  data.set(payload);
  mock.queueResponse(data);
}

function initHub(): { hub: LinkSystemHub; mock: MockHidDevice } {
  const mock = new MockHidDevice();
  const hub = new LinkSystemHub(mock);
  return { hub, mock };
}

// Prime the hub with one QX fan so setColor/setSpeed have devices.
function primeQx(mock: MockHidDevice): void {
  enqueueRead(mock, devicesResponse(), [0x21, 0x00]); // get devices
  enqueueRead(mock, tempResponse(260), [0x10, 0x00]); // temps
  enqueueRead(mock, speedResponse(1280), [0x25, 0x00]); // speeds
}

describe("pure helpers", () => {
  test("intToByteArray little-endian", () => {
    expect([...intToByteArray(0x0102)]).toEqual([0x02, 0x01]);
    expect([...intToByteArray(0)]).toEqual([0, 0]);
  });

  test("setSpeed builds channel/mode buffer", () => {
    const data = new Map<number, Uint8Array>([[13, intToByteArray(60)]]);
    const b = setSpeed(data, 0);
    expect(b[0]).toBe(1);
    expect(b[1]).toBe(13);
    expect(b[2]).toBe(0); // percent mode
    expect(b[3]).toBe(60);
  });

  test("setColor sorts keys and packs rgb", () => {
    const data = new Map<number, [number, number, number]>([
      [5, [1, 2, 3]],
      [2, [4, 5, 6]],
    ]);
    expect([...setColor(data)]).toEqual([4, 5, 6, 1, 2, 3]);
  });

  test("setColor handles empty map", () => {
    expect(setColor(new Map()).length).toBe(0);
  });

  test("processMultiChunkPacket splits into bounded chunks", () => {
    const chunks = processMultiChunkPacket(new Uint8Array(20), 8);
    expect(chunks.map((c) => c.length)).toEqual([8, 8, 4]);
  });

  test("processMultiChunkPacket single chunk when small", () => {
    expect(processMultiChunkPacket(new Uint8Array(8), 100).length).toBe(1);
  });

  test("parseFirmware reads little-endian revision", () => {
    const fw = new Uint8Array(8);
    fw[4] = 2;
    fw[5] = 4;
    fw[6] = 0xb6;
    fw[7] = 0x01;
    expect(parseFirmware(fw)).toBe("2.4.438");
  });

  test("containsPump flags known pump types", () => {
    expect(containsPump(0x07)).toBe(true);
    expect(containsPump(0x0c)).toBe(true);
    expect(containsPump(0x0e)).toBe(true);
    expect(containsPump(0x01)).toBe(false);
  });

  test("exposes constants", () => {
    expect(VIDEO_ID).toBe(0x1b1c);
    expect(HUB_PRODUCT_ID).toBe(0x0c3f);
    expect(DEFAULT_COLOR).toEqual([255, 255, 255]);
    expect(DEFAULT_FAN_PERCENT).toBe(60);
    expect(DEFAULT_PUMP_PERCENT).toBe(70);
  });
});

describe("LinkSystemHub transport", () => {
  test("enterSoftwareMode writes the software-mode command", () => {
    const { hub, mock } = initHub();
    enqueueAck(mock);
    hub.enterSoftwareMode();
    expect(mock.writes.length).toBe(1);
  });

  test("exitSoftwareMode writes hardware-mode command", () => {
    const { hub, mock } = initHub();
    enqueueAck(mock);
    hub.exitSoftwareMode();
    expect(mock.writes.length).toBe(1);
  });

  test("getFirmwareVersion returns parsed version", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    expect(hub.getFirmwareVersion()).toBe("2.4.438");
  });

  test("initialize enters software mode, enumerates devices", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse()); // firmware (dtype empty)
    enqueueAck(mock, 1); // software mode
    primeQx(mock); // get devices + temps + speeds
    const res = hub.initialize();
    expect(res.firmware).toBe("2.4.438");
    expect(res.devices).toHaveLength(1);
    expect(res.devices[0].name).toBe("QX Fan");
    expect(res.devices[0].rpm).toBe(1280);
    expect(res.devices[0].temperature).toBe(26);
    expect(res.devices[0].ledChannels).toBe(34);
  });

  test("initialize skips unknown device types", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    const unknown = devicesResponse();
    unknown[9] = 0xee;
    enqueueRead(mock, unknown, [0x21, 0x00]);
    enqueueRead(mock, tempResponse(200), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1000), [0x25, 0x00]);
    expect(hub.initialize().devices).toHaveLength(0);
  });

  test("initialize handles empty device list", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    enqueueRead(mock, noDevicesResponse(), [0x21, 0x00]);
    enqueueRead(mock, tempResponse(200), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1000), [0x25, 0x00]);
    expect(hub.initialize().devices).toHaveLength(0);
  });

  test("status refreshes sensors and keep-alives", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    primeQx(mock);
    hub.initialize();
    enqueueAck(mock, 1); // software mode
    enqueueRead(mock, tempResponse(270), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(999), [0x25, 0x00]);
    const st = hub.status();
    expect(st).toHaveLength(1);
    expect(st[0].rpm).toBe(999);
    expect(st[0].temperature).toBe(27);
  });
});

describe("setColor", () => {
  test("writes color to all led channels", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    primeQx(mock);
    hub.initialize();
    enqueueAck(mock, 5); // software mode + write close/open/write/close
    expect(hub.setColor(255, 0, 0)).toBe(true);
    expect(mock.writes.length).toBeGreaterThan(5);
  });

  test("returns false when no led channels present", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    const rx = devicesResponse();
    rx[9] = 0x13; // RX Fan, 0 leds
    enqueueRead(mock, rx, [0x21, 0x00]);
    enqueueRead(mock, tempResponse(260), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1280), [0x25, 0x00]);
    hub.initialize();
    expect(hub.setColor(255, 0, 0)).toBe(false);
  });
});

describe("setSpeed", () => {
  test("applies percent to pumps as percent-mode", () => {
    const { hub, mock } = initHub();
    enqueueOne(mock, firmwareResponse());
    enqueueAck(mock, 1);
    const aio = devicesResponse();
    aio[9] = 0x07; // H100i containsPump
    enqueueRead(mock, aio, [0x21, 0x00]);
    enqueueRead(mock, tempResponse(260), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1280), [0x25, 0x00]);
    hub.initialize();
    enqueueAck(mock, 5); // software mode + write close/open/write/close
    hub.setSpeed(80);
    expect(mock.writes.length).toBeGreaterThan(5);
  });
});

describe("setChannelColors", () => {
  test("assigns a distinct color per fan across the palette", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    primeQx(mock); // 1 device, QX 34 leds
    hub.initialize();
    enqueueAck(mock, 5); // software + write close/open/write/close
    const ok = hub.setChannelColors([
      [50, 255, 50], // lime
      [0, 255, 204], // teal
      [155, 48, 255], // purple
    ]);
    expect(ok).toBe(true);
    expect(mock.writes.length).toBeGreaterThan(5);
  });

  test("returns false on empty palette", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    primeQx(mock);
    hub.initialize();
    expect(hub.setChannelColors([])).toBe(false);
  });

  test("returns false when no led channels present", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    const rx = devicesResponse();
    rx[9] = 0x13;
    enqueueRead(mock, rx, [0x21, 0x00]);
    enqueueRead(mock, tempResponse(260), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1280), [0x25, 0x00]);
    hub.initialize();
    expect(hub.setChannelColors([[1, 2, 3]])).toBe(false);
  });
});

describe("getDeviceData / read / write", () => {
  test("getDeviceData decodes signed speed values", () => {
    const { hub, mock } = initHub();
    const b = new Uint8Array(64);
    b[6] = 1;
    b[7] = 0x00;
    b[8] = 0x10;
    b[9] = 0x27; // 0x2710 = 10000
    enqueueRead(mock, b, [0x25, 0x00]);
    const out = hub.getDeviceData([0x17], [0x25, 0x00]);
    expect(out.get(0)).toBe(10000);
  });

test("setColor writes multi-chunk for large led sets", () => {
    const { mock } = initHub();
    // 400 leds > 508/3 => chunked writes
    const big = new BigLedHub(mock);
    big.devices.set(1, {
      channelId: 1,
      deviceType: 1,
      deviceId: "x",
      name: "QX Fan",
      rpm: 0,
      temperature: 0,
      ledChannels: 400,
      containsPump: false,
    });
    enqueueAck(mock, 6); // software mode + close/open/write×2/close (+open color)
    expect(big.setColor(10, 20, 30)).toBe(true);
    expect(mock.writes.length).toBeGreaterThan(6);
  });
});

describe("layout helpers", () => {
  test("readTemperature returns the hottest sensor value", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    // cache device temp of 260 (26C) from init, then a live re-read hotter
    primeQx(mock);
    hub.initialize();
    enqueueRead(mock, tempResponse(310), [0x10, 0x00]); // live 31C re-read
    const t = hub.readTemperature();
    expect(t).toBe(31);
  });

  test("ledLayout returns ordered per-device layout", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    primeQx(mock);
    hub.initialize();
    const layout = hub.ledLayout();
    expect(layout).toHaveLength(1);
    expect(layout[0]).toMatchObject({ channelId: 1, ledChannels: 34, name: "QX Fan" });
  });

  test("readyLayout enumerates on demand when empty", () => {
    const { hub, mock } = initHub();
    enqueueAck(mock, 1); // software mode
    enqueueRead(mock, devicesResponse(), [0x21, 0x00]);
    enqueueRead(mock, tempResponse(260), [0x10, 0x00]);
    enqueueRead(mock, speedResponse(1280), [0x25, 0x00]);
    const layout = hub.readyLayout();
    expect(layout).toHaveLength(1);
    expect(layout[0]!.ledChannels).toBe(34);
  });

  test("writeLedColors writes an arbitrary per-LED map", () => {
    const { hub, mock } = initHub();
    enqueueRead(mock, firmwareResponse(), []);
    enqueueAck(mock, 1);
    primeQx(mock);
    hub.initialize();
    mock.queueResponse(new Uint8Array(64)); // software mode
    mock.queueResponse(new Uint8Array(64)); // close
    mock.queueResponse(new Uint8Array(64)); // open color
    mock.queueResponse(new Uint8Array(64)); // write
    mock.queueResponse(new Uint8Array(64)); // close
    const map = new Map<number, [number, number, number]>([[0, [1, 2, 3]]]);
    expect(hub.writeLedColors(map)).toBe(true);
    expect(mock.writes.length).toBeGreaterThan(0);
  });

  test("writeLedColors returns false for empty map", () => {
    const { hub } = initHub();
    expect(hub.writeLedColors(new Map())).toBe(false);
  });
});

describe("openHubDevice / close", () => {
  test("close restores hardware mode and closes transport", () => {
    const { hub, mock } = initHub();
    enqueueAck(mock, 1);
    hub.close();
    expect(mock.closed).toBe(true);
  });

  test("close tolerates a failing exit command", () => {
    const { hub, mock } = initHub();
    mock.readError = new Error("boom");
    expect(() => hub.close()).not.toThrow();
    expect(mock.closed).toBe(true);
  });

  test("openHubDevice binds node-hid (mocked)", () => {
    mock.module("node-hid", () => ({
      HID: class {
        connected = true;
        setNonBlocking(_v: number): void {}
        close(): void {}
        write(_b: Uint8Array): void {}
        readTimeout(_t: number): Uint8Array {
          return new Uint8Array(64);
        }
        getFeatureReport(_r: number): never {
          throw new Error("none");
        }
      },
    }));
    const dev = openHubDevice();
    expect(dev.isOpen()).toBe(true);
    dev.open();
    dev.write(new Uint8Array(64));
    dev.clearExcessData();
    expect(dev.read(100).length).toBe(64);
    dev.close();
  });
});

class BigLedHub extends LinkSystemHub {
  override devices = new Map<number, any>();
}

