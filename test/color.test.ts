import { describe, expect, test } from "bun:test";
import {
  rgbToHsl,
  hslToRgb,
  modifyBrightness,
  parseColorSpec,
  clamp01,
} from "../src/color";

describe("clamp01", () => {
  test("clamps below 0 to 0", () => {
    expect(clamp01(-1)).toBe(0);
  });
  test("clamps above 1 to 1", () => {
    expect(clamp01(2)).toBe(1);
  });
  test("passes through in-range values", () => {
    expect(clamp01(0.5)).toBe(0.5);
  });
});

describe("rgbToHsl / hslToRgb round-trip", () => {
  test("pure red round-trips", () => {
    const hsl = rgbToHsl({ r: 255, g: 0, b: 0 });
    expect(hsl.h).toBeCloseTo(0, 5);
    expect(hsl.s).toBeCloseTo(1, 5);
    const back = hslToRgb(hsl);
    expect(back.r).toBeGreaterThan(250);
    expect(back.g).toBeLessThan(5);
    expect(back.b).toBeLessThan(5);
  });
  test("pure green round-trips", () => {
    const hsl = rgbToHsl({ r: 0, g: 255, b: 0 });
    expect(hsl.h).toBeCloseTo(1 / 3, 4);
    expect(hsl.s).toBeCloseTo(1, 5);
  });
  test("pure blue round-trips", () => {
    const hsl = rgbToHsl({ r: 0, g: 0, b: 255 });
    expect(hsl.s).toBeCloseTo(1, 5);
  });
  test("gray (achromatic) produces zero saturation", () => {
    const hsl = rgbToHsl({ r: 128, g: 128, b: 128 });
    expect(hsl.s).toBe(0);
    expect(hsl.l).toBeCloseTo(128 / 255, 5);
  });
  test("black maps to l=0", () => {
    const hsl = rgbToHsl({ r: 0, g: 0, b: 0 });
    expect(hsl.l).toBe(0);
  });
  test("white maps to l=1", () => {
    const hsl = rgbToHsl({ r: 255, g: 255, b: 255 });
    expect(hsl.l).toBe(1);
  });
  test("s=0 hsl maps to gray via hslToRgb", () => {
    const rgb = hslToRgb({ h: 0.3, s: 0, l: 0.5 });
    expect(rgb.r).toBe(rgb.g);
    expect(rgb.g).toBe(rgb.b);
  });
});

describe("modifyBrightness", () => {
  test("brightness 1 is identity (approx)", () => {
    const out = modifyBrightness({ r: 200, g: 100, b: 50 }, 1);
    expect(out.r).toBeGreaterThan(150);
  });
  test("brightness 0 blackens", () => {
    const out = modifyBrightness({ r: 200, g: 100, b: 50 }, 0);
    expect(out.r).toBeLessThan(5);
  });
  test("brightness above 1 clamps to 1", () => {
    const out = modifyBrightness({ r: 100, g: 100, b: 100 }, 5);
    expect(out.r).toBeGreaterThan(90);
  });
  test("brightness below 0 clamps to 0", () => {
    const out = modifyBrightness({ r: 100, g: 100, b: 100 }, -2);
    expect(out.r).toBe(0);
  });
  test("preserves hue across brightness change", () => {
    const base = { r: 255, g: 0, b: 0 };
    const dim = modifyBrightness(base, 0.5);
    const h1 = rgbToHsl(base).h;
    const h2 = rgbToHsl(dim).h;
    expect(Math.abs(h1 - h2)).toBeLessThan(1e-6);
  });
});

describe("parseColorSpec", () => {
  test("6-digit hex lowercase", () => {
    expect(parseColorSpec("ff7f3f")).toEqual([255, 127, 63]);
  });
  test("6-digit hex 0x prefix", () => {
    expect(parseColorSpec("0xff7f3f")).toEqual([255, 127, 63]);
  });
  test("6-digit hex uppercase", () => {
    expect(parseColorSpec("FF7F3F")).toEqual([255, 127, 63]);
  });
  test("3-digit hex expands", () => {
    expect(parseColorSpec("f73")).toEqual([255, 119, 51]);
  });
  test("rgb() form", () => {
    expect(parseColorSpec("rgb(255, 127, 63)")).toEqual([255, 127, 63]);
  });
  test("rgb() clamps to 255", () => {
    expect(parseColorSpec("rgb(300,0,0)")).toEqual([255, 0, 0]);
  });
  test("hsv() form", () => {
    const [r, g, _] = parseColorSpec("hsv(0,100,100)");
    expect(r).toBeGreaterThan(250);
    expect(g).toBeLessThan(5);
  });
  test("hsl() form", () => {
    const [r, g, _] = parseColorSpec("hsl(0,100,50)");
    expect(r).toBeGreaterThan(250);
    expect(g).toBeLessThan(5);
  });
  test("rejects unknown spec", () => {
    expect(() => parseColorSpec("nope")).toThrow();
  });
  test("rejects malformed hex", () => {
    expect(() => parseColorSpec("xyz")).toThrow();
  });
  test("trims whitespace", () => {
    expect(parseColorSpec("  ff0000 ")).toEqual([255, 0, 0]);
  });
  test("hsl negative hue wraps", () => {
    const [r, _, b] = parseColorSpec("hsl(-120,100,50)");
    // -120 -> 240 degrees = blue-ish
    expect(b).toBeGreaterThan(250);
    expect(r).toBeLessThan(5);
  });
});