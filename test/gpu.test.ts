import { describe, expect, test } from "bun:test";
import {
  GpuModel,
  parseNvidiaSmiLine,
  pollGpu,
  type GpuRunner,
} from "../src/gpu";

describe("parseNvidiaSmiLine", () => {
  test("parses a full telemetry line", () => {
    const s = parseNvidiaSmiLine("35, 22, 93.47");
    expect(s).toBeDefined();
    expect(s!.tempC).toBe(35);
    expect(s!.utilPct).toBe(22);
    expect(s!.powerW).toBeCloseTo(93.47);
  });

  test("parses a line without power", () => {
    const s = parseNvidiaSmiLine("60, 100");
    expect(s!.tempC).toBe(60);
    expect(s!.utilPct).toBe(100);
    expect(s!.powerW).toBe(0);
  });

  test("rejects garbage", () => {
    expect(parseNvidiaSmiLine("")).toBeUndefined();
    expect(parseNvidiaSmiLine("abc")).toBeUndefined();
    expect(parseNvidiaSmiLine("n/a, n/a, n/a")).toBeUndefined();
  });

  test("clamps insane values", () => {
    const s = parseNvidiaSmiLine("999, -50, 0");
    expect(s!.tempC).toBe(120);
    expect(s!.utilPct).toBe(0);
  });
});

describe("GpuModel", () => {
  test("no data degrades to plain coolant", () => {
    const m = new GpuModel();
    expect(m.hasData).toBeFalse();
    expect(m.effectiveTempC(30)).toBe(30);
  });

  test("die-derived temp clamps to coolant when GPU is cool", () => {
    const m = new GpuModel();
    m.update({ tempC: 35, utilPct: 20, powerW: 90 });
    // 35 - 8 lag = 27 < coolant 30 -> max() keeps coolant, no boost at 20% util
    expect(m.effectiveTempC(30)).toBe(30);
  });

  test("hot die pre-empts coolant ramp", () => {
    const m = new GpuModel();
    m.update({ tempC: 70, utilPct: 40, powerW: 300 });
    // 70 - 8 = 62 > coolant 30 -> fans see 62, before coolant ever moves
    expect(m.effectiveTempC(30)).toBe(62);
  });

  test("load tiers add pre-emptive boost", () => {
    const m = new GpuModel();
    m.update({ tempC: 50, utilPct: 95, powerW: 400 });
    // max(50-8=42, coolant) + 6 boost
    expect(m.effectiveTempC(30)).toBe(48);
  });

  test("EMA smooths bursty utilization", () => {
    const m = new GpuModel({ utilAlpha: 0.5 });
    m.update({ tempC: 40, utilPct: 0, powerW: 10 });
    m.update({ tempC: 40, utilPct: 100, powerW: 400 }); // one 100% burst
    expect(m.utilization).toBe(50); // 0*0.5 + 100*0.5 — burst halved
    m.update({ tempC: 40, utilPct: 100, powerW: 400 });
    expect(m.utilization).toBe(75); // converging up
  });

  test("tier selection takes strongest matching tier only", () => {
    const m = new GpuModel({ utilAlpha: 1 }); // instant EMA: exact tier edges
    m.update({ tempC: 40, utilPct: 60, powerW: 200 });
    expect(m.loadBoostC()).toBe(2);
    m.update({ tempC: 40, utilPct: 85, powerW: 300 });
    expect(m.loadBoostC()).toBe(4);
    m.update({ tempC: 40, utilPct: 30, powerW: 50 });
    expect(m.loadBoostC()).toBe(0);
  });
});

describe("pollGpu", () => {
  test("parses runner output", async () => {
    const runner: GpuRunner = async () => "42, 55, 120.00\n";
    const s = await pollGpu(runner);
    expect(s!.tempC).toBe(42);
    expect(s!.utilPct).toBe(55);
  });

  test("returns undefined when the binary is missing", async () => {
    const runner: GpuRunner = async () => {
      throw new Error("not found");
    };
    expect(await pollGpu(runner)).toBeUndefined();
  });
});
