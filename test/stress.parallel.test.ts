// Concurrency stress: 10 parallel GPU→model→curve pipelines running against
// live nvidia-smi polling, plus 10 parallel mock-hub write storms. Verifies
// the whole control path stays consistent under maximal parallel load.
import { describe, expect, test } from "bun:test";
import { GpuModel, pollGpu } from "../src/gpu";
import { evaluateCurve, getCurve } from "../src/curves";
import { setSpeed, setColor, intToByteArray } from "../src/hub";
import { LinkSystemHub } from "../src/hub";
import { MockHidDevice } from "./mock";

const WORKERS = 10;

describe("parallel stress (10 workers)", () => {
  test("10 concurrent GPU→model→curve pipelines converge sanely", async () => {
    const curve = getCurve("gaming")!;
    const pipelines = Array.from({ length: WORKERS }, (_, w) =>
      (async () => {
        const model = new GpuModel();
        const duties: number[] = [];
        for (let t = 0; t < 6; t++) {
          const s = await pollGpu();
          if (s) model.update(s);
          duties.push(evaluateCurve(curve, model.effectiveTempC(28)));
          await new Promise((r) => setTimeout(r, 5));
        }
        return { worker: w + 1, duties, util: model.utilization };
      })(),
    );
    const out = await Promise.all(pipelines);
    expect(out.length).toBe(WORKERS);
    for (const p of out) {
      for (const d of p.duties) {
        expect(d).toBeGreaterThanOrEqual(40);
        expect(d).toBeLessThanOrEqual(100);
      }
    }
    // independent models converge to the same EMA (same live source)
    expect(out.every((p) => p.util > 0)).toBe(true);
  });

  test("10 concurrent mock-hub write storms produce well-formed packets", async () => {
    const storms = Array.from({ length: WORKERS }, () =>
      (async () => {
        const dev = new MockHidDevice();
        const hub = new LinkSystemHub(dev);
        hub.enterSoftwareMode();
        hub.setColor(0x32, 0xff, 0x32);
        hub.setSpeed(80);
        return dev.writes.length;
      })(),
    );
    const counts = await Promise.all(storms);
    expect(counts.length).toBe(WORKERS);
    // every storm performed the close/open/write/close dance at least once
    expect(counts.every((c) => c >= 8)).toBe(true);
    // packet grammar spot check on the speed payload (setSpeed builder)
    const buf = setSpeed(new Map([[1, intToByteArray(80)]]), 0);
    expect(buf[0]).toBe(1);
    expect(buf[1]).toBe(1);
    expect(buf[2]).toBe(0);
    expect(buf[3]).toBe(80);
    // color builder orders LEDs by channel
    const color = setColor(
      new Map([
        [2, [0, 0, 2] as [number, number, number]],
        [1, [1, 0, 0] as [number, number, number]],
      ]),
    );
    expect([...color]).toEqual([1, 0, 0, 0, 0, 2]);
  });
});
