// PRODUCTION GPU BENCH HARNESS — headless by default, real GPU enforced.
//
// Rules of the road (hard-won this session):
//  1. Headless Chrome DOES render on the real GPU (ANGLE/D3D11) with the right
//     flags — verified: "ANGLE (NVIDIA ... RTX 5090 ...)" not SwiftShader.
//  2. Occlusion throttling must be disabled or demos idle at 20%.
//  3. WebGPU needs --enable-unsafe-webgpu; adapter probing is async.
//  4. Every benchmark gets synthetic pointer activity — several demos only
//     heat up under pointer interaction.
//  5. SwiftShader (software) = fake GPU = fail loudly, never report numbers.
//
// Usage: bun scripts/gpu-bench.ts [--headed] [--json]
// Output: live telemetry bars + per-bench peaks + JSON summary (bench/results.json)

import { chromium, type Browser, type Page } from "playwright-core";
import { GpuModel, pollGpu } from "../src/gpu";
import { evaluateCurve, getCurve } from "../src/curves";
import { mkdirSync, writeFileSync } from "node:fs";

const headed = process.argv.includes("--headed");
const jsonOut = process.argv.includes("--json");
const ts = () => new Date().toISOString().slice(11, 19);

const GPU_FLAGS = [
  "--use-angle=default",
  "--enable-unsafe-webgpu",
  "--use-gl=angle",
  "--enable-gpu",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--disable-features=CalculateNativeWinOcclusion",
];

interface BenchDef {
  id: string;
  name: string;
  url: string;
  decoded: string;
  /** how to start the fire on this page */
  start: (page: Page) => Promise<void>;
  /** where pointer sweeps should land (canvas selector); null = whole page */
  canvas?: string;
}

const BENCHES: BenchDef[] = [
  {
    id: "rastrigin",
    name: "gpubench Rastrigin (abgnydn/gpubench)",
    url: "https://gpubench.dev/",
    decoded: "WGSL compute: 10*DIM + Σ(x²−10cos(2πx)), POP 4096×DIM 2000, fused single dispatch, wg64",
    start: async (page) => {
      const fire = () => page.locator("button", { hasText: /run/i }).first().click({ timeout: 3000 }).catch(() => {});
      await fire();
      // refire loop handled by activity phase below (benchmark is bursty)
    },
  },
  {
    id: "mandelbulb",
    name: "Kernel-V8 Mandelbulb Extreme (zzxqasdcc/Kernel-V8)",
    url: "http://localhost:8777/",
    decoded: "GLSL raymarch: power-8 Mandelbulb SDF, it 15+q*3, march 160+q*45, 6 normal evals/px",
    start: async (page) => {
      await page.click("#m-pwr", { timeout: 3000 }).catch(() => {});
      await page.click("#bench-trigger", { timeout: 3000 }).catch(() => {});
      // keep re-firing — its sequence is 20s, we re-run to hold the burn
      const refire = setInterval(() => page.click("#bench-trigger", { timeout: 1500 }).catch(() => {}), 21_000);
      (page as unknown as { _refire?: NodeJS.Timeout })._refire = refire;
    },
    canvas: "canvas",
  },
  {
    id: "party",
    name: "Party particle physics (cazala/party)",
    url: "https://caza.la/party",
    decoded: "WebGPU compute: position/velocity in storage buffers, physics+collide dispatch per frame",
    start: async () => {},
    canvas: "canvas",
  },
  {
    id: "animometer",
    name: "Animometer (webgpu-samples / MotionMark port)",
    url: "https://webgpu.github.io/webgpu-samples/samples/animometer",
    decoded: "W3C render-throughput bench: instanced animated geometry, full render pipeline per frame",
    start: async () => {},
    canvas: "canvas",
  },
  {
    id: "water",
    name: "Water WebGPU 1M balls (piellardj)",
    url: "https://piellardj.github.io/water-webgpu/",
    decoded: "WebGPU compute fluid: up to 1M rigid balls, neighbor interaction, domain constraints on GPU",
    start: async () => {},
    canvas: "canvas",
  },
];

interface Result {
  id: string; name: string; ok: boolean;
  peakUtil: number; meanUtil: number; peakDie: number; peakDuty: number;
  samples: number; error?: string;
}

async function samplePhase(page: Page, def: BenchDef, ms: number, model: GpuModel): Promise<Result> {
  const gaming = getCurve("gaming")!;
  let peakUtil = 0, peakDie = 0, peakDuty = 0, sumUtil = 0, samples = 0;
  let sweep = 0;
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    // synthetic pointer activity across the canvas — several demos heat only
    // under pointer input
    if (sweep++ % 2 === 0) {
      const x = 200 + ((sweep * 331) % 800);
      const y = 150 + ((sweep * 197) % 400);
      await page.mouse.move(x, y).catch(() => {});
      if (def.canvas) {
        await page.mouse.down().catch(() => {});
        await page.mouse.move(x + 250, y + 150, { steps: 6 }).catch(() => {});
        await page.mouse.up().catch(() => {});
      }
    }
    const s = await pollGpu();
    if (s) {
      model.update(s);
      samples++;
      peakUtil = Math.max(peakUtil, s.utilPct);
      peakDie = Math.max(peakDie, s.tempC);
      const duty = evaluateCurve(gaming, model.effectiveTempC(28));
      peakDuty = Math.max(peakDuty, duty);
      sumUtil += s.utilPct;
      const bar = "█".repeat(Math.round(s.utilPct / 5)).padEnd(20, "░");
      console.log(`[${ts()}] ${bar} ${String(s.utilPct).padStart(3)}% ${String(s.tempC).padStart(2)}C duty=${duty}%`);
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  return {
    id: def.id, name: def.name, ok: samples > 0,
    peakUtil, meanUtil: samples ? sumUtil / samples : 0, peakDie, peakDuty, samples,
  };
}

async function main(): Promise<void> {
  console.log(`[${ts()}] GPU BENCH HARNESS — ${headed ? "headed" : "headless"} real-GPU enforced`);
  mkdirSync("bench", { recursive: true });

  // Kernel-V8 static server (local clone)
  const kv8 = Bun.serve({
    port: 8777,
    fetch(req) {
      const path = new URL(req.url).pathname.replace("/", "");
      return new Response(Bun.file(`C:/Users/Snacky/AppData/Local/Temp/kernv8/${path || "index.html"}`));
    },
  });

  const browser: Browser = await chromium.launch({
    headless: !headed,
    channel: "chrome",
    args: headed ? [...GPU_FLAGS, "--window-position=-2560,0", "--window-size=2560,1440"] : GPU_FLAGS,
  });
  const ctx = await browser.newContext(headed ? { viewport: null } : { viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();

  // RENDERER GATE: refuse to report numbers off a software GPU.
  await page.goto("about:blank");
  const renderer = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "no-webgl";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  });
  const software = /swift|software|llvmpipe/i.test(renderer);
  console.log(`[${ts()}] renderer: ${renderer.slice(0, 90)}`);
  if (software) {
    console.error(`[${ts()}] FATAL: software renderer detected (${renderer}) — refusing to benchmark a fake GPU`);
    await browser.close();
    kv8.stop(true);
    process.exit(2);
  }
  console.log(`[${ts()}] REAL GPU confirmed — proceeding`);

  const model = new GpuModel();
  const results: Result[] = [];
  for (const def of BENCHES) {
    console.log(`\n[${ts()}] ── ${def.name}`);
    console.log(`[${ts()}] decoded: ${def.decoded}`);
    try {
      await page.goto(def.url, { timeout: 25000 });
      await def.start(page);
      const r = await samplePhase(page, def, 14_000, model);
      results.push(r);
      const refire = (page as unknown as { _refire?: NodeJS.Timeout })._refire;
      if (refire) clearInterval(refire);
      console.log(`[${ts()}] result: peakUtil=${r.peakUtil}% meanUtil=${r.meanUtil.toFixed(0)}% peakDie=${r.peakDie}C peakDuty=${r.peakDuty}%`);
    } catch (err) {
      const msg = String(err).slice(0, 120);
      console.log(`[${ts()}] bench failed: ${msg}`);
      results.push({ id: def.id, name: def.name, ok: false, peakUtil: 0, meanUtil: 0, peakDie: 0, peakDuty: 0, samples: 0, error: msg });
    }
  }

  const ranked = [...results].sort((a, b) => b.peakUtil - a.peakUtil);
  console.log(`\n[${ts()}] ══ LEADERBOARD (headless ${headed ? "headed" : ""}, real GPU) ══`);
  for (const r of ranked) {
    console.log(`  ${r.ok ? String(r.peakUtil).padStart(3) + "% util" : " FAIL "}  ${r.name}${r.error ? " — " + r.error : ""}`);
  }
  const summary = {
    when: new Date().toISOString(),
    renderer,
    headless: !headed,
    overallPeakUtil: Math.max(...results.map((r) => r.peakUtil)),
    overallPeakDie: Math.max(...results.map((r) => r.peakDie)),
    results: ranked,
  };
  writeFileSync("bench/results.json", JSON.stringify(summary, null, 1));
  console.log(`[${ts()}] JSON summary → bench/results.json (overall peakUtil ${summary.overallPeakUtil}%, peakDie ${summary.overallPeakDie}C)`);

  await browser.close();
  kv8.stop(true);
  process.exit(0);
}

main().catch((err) => { console.error("harness failed:", err); process.exit(1); });
