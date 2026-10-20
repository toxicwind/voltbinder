import { describe, expect, test } from "bun:test";
import {
  CURVES,
  getCurve,
  curveNames,
  evaluateCurve,
  DEFAULT_CURVE,
} from "../src/curves";

describe("fan curves", () => {
  test("exposes a catalog of thermal curves", () => {
    expect(CURVES.length).toBeGreaterThanOrEqual(4);
    expect(curveNames()).toContain("gaming");
    expect(curveNames()).toContain("balanced");
    expect(curveNames()).toContain("quiet");
    expect(curveNames()).toContain("extreme");
  });

  test("getCurve by name and partial", () => {
    expect(getCurve("gaming")?.name).toBe("gaming");
    expect(getCurve("BALANCED")?.name).toBe("balanced");
    expect(getCurve("qui")?.name).toBe("quiet");
    expect(getCurve("none")).toBeUndefined();
    expect(getCurve("")).toBeUndefined();
  });

  test("default curve is gaming (aggressive ramp for VR/DAW)", () => {
    expect(DEFAULT_CURVE).toBe("gaming");
  });

  test("evaluateCurve clamps below first and above last point", () => {
    const g = getCurve("gaming")!;
    expect(evaluateCurve(g, 0)).toBe(g.points[0].duty); // below first
    expect(evaluateCurve(g, 100)).toBe(g.points[g.points.length - 1].duty); // above last
  });

  test("evaluateCurve interpolates linearly between points", () => {
    const g = getCurve("gaming")!;
    // midpoint between 36C (60%) and 38C (75%) = 67.5 -> rounds to 68
    expect(evaluateCurve(g, 37)).toBeGreaterThan(60);
    expect(evaluateCurve(g, 37)).toBeLessThan(75);
  });

  test("gaming curve ramps harder as temp rises", () => {
    const g = getCurve("gaming")!;
    const cool = evaluateCurve(g, 32);
    const hot = evaluateCurve(g, 43);
    expect(hot).toBeGreaterThan(cool);
    expect(hot).toBe(100); // full blast at 43C (emergency ceiling)
  });

  test("single-point curve returns that duty", () => {
    expect(evaluateCurve({ name: "x", label: "x", points: [{ tempC: 10, duty: 42 }] }, 99)).toBe(42);
  });

  test("empty curve returns 100", () => {
    expect(evaluateCurve({ name: "e", label: "e", points: [] }, 30)).toBe(100);
  });
});