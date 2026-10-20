import { describe, expect, test } from "bun:test";
import {
  EFFECTS,
  getEffect,
  effectNames,
  renderEffect,
} from "../src/effects";

const LAYOUT = [
  { channelId: 1, ledChannels: 8, name: "RX RGB Fan" },
  { channelId: 2, ledChannels: 8, name: "RX RGB Fan" },
  { channelId: 3, ledChannels: 8, name: "RX RGB Fan" },
  { channelId: 4, ledChannels: 34, name: "QX Fan" },
  { channelId: 5, ledChannels: 34, name: "QX Fan" },
];

describe("effects library", () => {
  test("exposes a catalog with the named experimental looks", () => {
    const names = effectNames();
    expect(names).toContain("rainbow");
    expect(names).toContain("interstellar");
    expect(names).toContain("abstract");
    expect(names).toContain("liquid");
    expect(names).toContain("pulse");
    expect(names.length).toBeGreaterThan(5);
  });

  test("getEffect by name and partial", () => {
    expect(getEffect("rainbow")?.label).toBe("Rainbow flow");
    expect(getEffect("INTERSTELLAR")?.label).toBe("Interstellar");
    expect(getEffect("abs")?.name).toBe("abstract");
    expect(getEffect("nonexistent")).toBeUndefined();
    expect(getEffect("")).toBeUndefined();
  });

  test("every effect renders one LED per total channel count", () => {
    const total = LAYOUT.reduce((a, d) => a + d.ledChannels, 0);
    for (const e of EFFECTS) {
      const frame = renderEffect(e, LAYOUT, 0, 1);
      expect(frame.size).toBe(total);
      expect(e.fps).toBeGreaterThan(0);
    }
  });

  test("effects animate over time (frames differ)", () => {
    for (const e of EFFECTS) {
      const a = renderEffect(e, LAYOUT, 0, 1);
      const b = renderEffect(e, LAYOUT, 5000, 1);
      let diff = 0;
      for (const [k, va] of a) {
        const vb = b.get(k)!;
        if (va[0] !== vb[0] || va[1] !== vb[1] || va[2] !== vb[2]) diff++;
      }
      expect(diff).toBeGreaterThan(0);
    }
  });

  test("speed parameter changes the pattern (rainbow)", () => {
    const slow = renderEffect(getEffect("rainbow")!, LAYOUT, 10000, 1);
    const fast = renderEffect(getEffect("rainbow")!, LAYOUT, 10000, 8);
    const a = slow.get(0)!;
    const b = fast.get(0)!;
    expect(a.join(",")).not.toBe(b.join(","));
  });

  test("all colors are valid 0..255 triples", () => {
    for (const e of EFFECTS) {
      const frame = renderEffect(e, LAYOUT, 1234, 1);
      for (const [, v] of frame) {
        for (const channel of v) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(255);
        }
      }
    }
  });
});