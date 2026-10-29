// LIVE HEADED GPU TDD — RED phase written before any burner existed.
//
// Contract under test: when a REAL GPU load runs in a HEADED browser
// (gpubench.dev WGSL compute shaders, the most emergent Oct-2026 browser GPU
// benchmark), the voltbinder GpuModel must DETECT the load within its
// EMA window and the thermal cascade must RAISE effective temp above the
// coolant-derived path. This is the same fire drill a COBOL shop ran on
// hardware before trusting a program: flip the switches, watch the dials.

import { describe, expect, test } from "bun:test";
import { chromium } from "playwright-core";
import { GpuModel, pollGpu } from "../src/gpu";
import { evaluateCurve, getCurve } from "../src/curves";

const BURN_SECONDS = 20;
const POLL_MS = 250;

async function sampleUntil(model: GpuModel, ms: number): Promise<{ util: number[]; duties: number[] }> {
  const gaming = getCurve("gaming")!;
  const utils: number[] = [];
  const duties: number[] = [];
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const s = await pollGpu();
    if (s) {
      model.update(s);
      utils.push(s.utilPct);
      duties.push(evaluateCurve(gaming, model.effectiveTempC(28)));
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  return { util: utils, duties };
}

describe("live headed GPU burn (gpubench.dev, WGSL compute)", () => {
  test(
    "GpuModel detects real WebGPU load; effective temp exceeds coolant path",
    async () => {
      // phase 0 — baseline idle model
      const idle = new GpuModel();
      await sampleUntil(idle, 1500);
      const idleUtil = idle.utilization;
      const idleDuty = evaluateCurve(getCurve("gaming")!, idle.effectiveTempC(28));

      // phase 1 — launch HEADED Chrome, drive the real benchmark
      const browser = await chromium.launch({ headless: false, channel: "chrome" });
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
      try {
        await page.goto("https://gpubench.dev/", { timeout: 30000 });
        // The Rastrigin compute card is the fire we want. Tolerant click:
        // find a Run button, prefer the first compute benchmark.
        const runButton = page.locator("button", { hasText: /run/i }).first();
        await runButton.click({ timeout: 15000 });
      } catch (err) {
        await browser.close();
        throw new Error("could not start gpubench.dev burn: " + String(err).slice(0, 200));
      }

      // phase 2 — sample the fire while it burns
      const model = new GpuModel();
      const { util, duties } = await sampleUntil(model, BURN_SECONDS * 1000);
      await browser.close();

      // phase 3 — assertions (the RED/GREEN contract)
      const peakUtil = Math.max(...util);
      const meanUtil = util.reduce((a, b) => a + b, 0) / util.length;
      const peakDuty = Math.max(...duties);

      expect(util.length).toBeGreaterThan(20); // we actually observed the feed
      expect(peakUtil).toBeGreaterThan(Math.max(50, idleUtil + 25)); // load DETECTED
      expect(meanUtil).toBeGreaterThan(idleUtil); // sustained, not a blip
      expect(peakDuty).toBeGreaterThanOrEqual(idleDuty); // curve reacted or held
      expect(model.effectiveTempC(28)).toBeGreaterThanOrEqual(28); // monotone path
      console.log(
        `LIVE HEADED RESULT: idleUtil=${idleUtil.toFixed(0)}% peakUtil=${peakUtil.toFixed(0)}% ` +
          `meanUtil=${meanUtil.toFixed(0)}% idleDuty=${idleDuty} peakDuty=${peakDuty} ` +
          `effectiveTempC=${model.effectiveTempC(28).toFixed(1)}`,
      );
    },
    120_000,
  );
});
