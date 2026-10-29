// LIVE GPU SHOW v3 — THE SWITCH-UP. Six benchmarks cycle on monitor 2, each
// labeled with what its KERNEL actually computes (decoded from source, not
// guessed). Telemetry bar streams every second. Headed, maximal, JS-driven.

import { chromium } from "playwright-core";
import { GpuModel, pollGpu } from "../src/gpu";
import { evaluateCurve, getCurve } from "../src/curves";

const ts = () => new Date().toISOString().slice(11, 19);

// The switch-up lineup — each entry: label + what the code really does + how
// to force real activity (synthetic pointer input drives the demos).
const BENCHES: Array<{ name: string; url: string; decoded: string; activity: string; click?: string }> = [
  {
    name: "gpubench.dev — Rastrigin (abgnydn/gpubench)",
    url: "https://gpubench.dev/",
    decoded: "WGSL @workgroup_size(64): fitness = 10*DIM + Σ(x² − 10·cos(2πx)), POP=4096 × DIM=2000, fused single dispatch",
    activity: "refire Run button every 4s — benchmark runs in short bursts",
    click: "run",
  },
  {
    name: "Party — WebGPU particle physics (cazala/party)",
    url: "https://caza.la/party",
    decoded: "WebGPU compute passes: thousands of particles, position/velocity in storage buffers, physics+collide per frame",
    activity: "pointer sweep across canvas — spawns/attracts the swarm",
  },
  {
    name: "Animometer — WebGPU benchmark (webgpu-samples)",
    url: "https://webgpu.github.io/webgpu-samples/samples/animometer",
    decoded: "W3C sample benchmark: instanced animated geometry, the WebGPU port of MotionMark — render pipeline throughput",
    activity: "auto-runs at full rate once occlusion throttling is off; mouse wiggle keeps focus",
  },
  {
    name: "Water WebGPU — 1M balls (piellardj)",
    url: "https://piellardj.github.io/water-webgpu/",
    decoded: "SPH-ish fluid: up to 1M balls in WebGPU compute, domain constraints, neighbor interaction on GPU",
    activity: "pointer drag stirs the fluid; crank particle slider via JS if present",
  },
  {
    name: "Kernel-V8 Mandelbulb Extreme (zzxqasdcc/Kernel-V8)",
    url: "http://localhost:8777/",
    decoded: "GLSL raymarch: power-8 Mandelbulb SDF, it=15+q*3 (Extreme), march 160+q*45 steps, 6 map() evals/px for normals",
    activity: "EXECUTE STRESS TEST + mouse drag rotates the fractal",
    click: "kv8",
  },
];

async function main(): Promise<void> {
  console.log(`[${ts()}] ══ GPU SHOW v3 — THE SWITCH-UP ══`);
  const browser = await chromium.launch({
    headless: false,
    channel: "chrome",
    // CRITICAL: occlusion throttling was killing rAF/WebGPU when the window
    // sat behind others — demos idled at 20%. These flags force full-rate
    // rendering regardless of window occlusion/focus.
    args: [
      "--window-position=-2560,0", "--window-size=2560,1440", "--start-maximized",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
      "--disable-features=CalculateNativeWinOcclusion",
    ],
  });
  const ctx = await browser.newContext({ viewport: null });
  const page = await ctx.newPage();
  await page.bringToFront().catch(() => {});

  const model = new GpuModel();
  const gaming = getCurve("gaming")!;
  const perPhase = 15_000;

  // Serve Kernel-V8 locally
  const kv8 = Bun.serve({
    port: 8777,
    fetch(req) {
      const path = new URL(req.url).pathname.replace("/", "");
      return new Response(Bun.file(`C:/Users/Snacky/AppData/Local/Temp/kernv8/${path || "index.html"}`));
    },
  });

  const results: Array<{ name: string; peakUtil: number; peakDie: number }> = [];
  for (const b of BENCHES) {
    console.log(`\n[${ts()}] ── ${b.name}`);
    console.log(`[${ts()}] decoded: ${b.decoded}`);
    try {
      await page.goto(b.url, { timeout: 25000 });
      await page.bringToFront().catch(() => {});
      if (b.click === "kv8") {
        try { await page.click("#m-pwr", { timeout: 3000 }); } catch {}
        try { await page.click("#bench-trigger", { timeout: 3000 }); } catch {}
      } else if (b.click === "run") {
        try { await page.locator("button", { hasText: /run/i }).first().click({ timeout: 6000 }); } catch {}
      }
    } catch (e) {
      console.log(`[${ts()}] nav failed: ${String(e).slice(0, 90)} — switching up anyway`);
    }
    // telemetry phase WITH forced JS/pointer activity so demos stay hot
    let peakUtil = 0, peakDie = 0;
    const deadline = Date.now() + perPhase;
    let sweep = 0;
    while (Date.now() < deadline) {
      // synthetic pointer activity: sweep the canvas every ~700ms
      if (sweep++ % 2 === 0) {
        const w = 1280, h = 720;
        const x = (sweep * 137) % w, y = (sweep * 211) % h;
        await page.mouse.move(x, y).catch(() => {});
        await page.mouse.down().catch(() => {});
        await page.mouse.move((x + 300) % w, (y + 200) % h, { steps: 8 }).catch(() => {});
        await page.mouse.up().catch(() => {});
      }
      const s = await pollGpu();
      if (s) {
        model.update(s);
        peakUtil = Math.max(peakUtil, s.utilPct);
        peakDie = Math.max(peakDie, s.tempC);
        const duty = evaluateCurve(gaming, model.effectiveTempC(28));
        const bar = "█".repeat(Math.round(s.utilPct / 5)).padEnd(20, "░");
        console.log(`[${ts()}] ${bar} ${String(s.utilPct).padStart(3)}% ${String(s.tempC).padStart(2)}C duty=${duty}%`);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    results.push({ name: b.name, peakUtil, peakDie });
    console.log(`[${ts()}] phase result: peakUtil=${peakUtil}% peakDie=${peakDie}C`);
  }
  kv8.stop(true);

  console.log(`\n[${ts()}] ══ LEADERBOARD ══`);
  for (const r of [...results].sort((a, b) => b.peakUtil - a.peakUtil)) {
    console.log(`  ${String(r.peakUtil).padStart(3)}% util  ${String(r.peakDie).padStart(2)}C  ${r.name}`);
  }
  console.log(`[${ts()}] overall: peakDie=${Math.max(...results.map(r=>r.peakDie))}C  final eff=${model.effectiveTempC(28).toFixed(1)}C`);
  console.log(`[${ts()}] browser open 30s for browsing the winner`);
  await new Promise((r) => setTimeout(r, 30_000));
  await browser.close();
  process.exit(0);
}

main().catch((err) => { console.error("show failed:", err); process.exit(1); });
