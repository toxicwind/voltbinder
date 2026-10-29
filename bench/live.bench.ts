// LIVE BENCH — voltbinder hot paths, October-2026 grade.
// Doctrine: reverse-engineer the performance envelope the same way we
// reverse-engineered the protocol — measure, tabulate, compare, speculate.
// Reference machine: JSON.parse (the "known good" mainframe instruction).

import { setSpeed, setColor, intToByteArray } from "../src/hub";
import { evaluateCurve, getCurve } from "../src/curves";
import { GpuModel, pollGpu } from "../src/gpu";

type Bench = { name: string; ops: number; nsPerOp: number; mops: number };

function bench(name: string, fn: () => unknown, targetMs = 400): Bench {
  // warmup
  for (let i = 0; i < 1000; i++) fn();
  let ops = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < targetMs) {
    fn();
    ops++;
  }
  const ns = ((performance.now() - t0) * 1e6) / ops;
  return { name, ops, nsPerOp: ns, mops: 1e9 / ns / 1e6 };
}

const table: Bench[] = [];

// --- protocol builders -------------------------------------------------------
const speedMap = new Map<number, Uint8Array>();
for (let ch = 1; ch <= 5; ch++) speedMap.set(ch, intToByteArray(80));

const colorMap = new Map<number, [number, number, number]>();
for (let led = 0; led < 146; led++) colorMap.set(led, [0x32, 0xff, 0x32]); // 5 fans: 34*3+8+34? use 146

table.push(bench("setSpeed: 5-channel bulk packet", () => { setSpeed(speedMap, 0); }));
table.push(bench("setColor: 146-LED frame", () => { setColor(colorMap); }));
table.push(bench("intToByteArray", () => { intToByteArray(80); }));

// --- curve evaluator ----------------------------------------------------------
const gaming = getCurve("gaming")!;
table.push(bench("evaluateCurve (6 pts)", () => { evaluateCurve(gaming, 33.7); }));

// --- GPU cascade model ---------------------------------------------------------
const model = new GpuModel();
const sample = { tempC: 70, utilPct: 85, powerW: 350 };
table.push(bench("GpuModel.update+effectiveTempC", () => { model.update(sample); model.effectiveTempC(30); }));

// --- reference machine ----------------------------------------------------------
const json = JSON.stringify({ a: 1, b: "x", c: [1, 2, 3] });
table.push(bench("JSON.parse (reference)", () => { JSON.parse(json); }));

console.log("══ LIVE BENCH — voltbinder (Bun " + Bun.version + ", " + new Date().toISOString() + ") ══");
for (const b of table) {
  console.log(
    b.name.padEnd(38) +
      b.nsPerOp.toFixed(0).padStart(8) + " ns/op   " +
      b.mops.toFixed(2).padStart(7) + " Mop/s",
  );
}
const ref = table.find((t) => t.name.startsWith("JSON.parse"))!;
console.log("── vs reference ──");
for (const b of table) {
  if (b === ref) continue;
  console.log(b.name.padEnd(38) + ("×" + (b.nsPerOp / ref.nsPerOp).toFixed(1)).padStart(8) + " JSON.parse units");
}

// --- 10 parallel live pipelines: real nvidia-smi, real model, real curve --------
const PARALLEL = 10;
const t0 = performance.now();
const pipelines = Array.from({ length: PARALLEL }, () =>
  (async () => {
    const m = new GpuModel();
    let polls = 0, misses = 0;
    for (let t = 0; t < 4; t++) {
      const s = await pollGpu();
      if (s) { m.update(s); polls++; } else { misses++; }
    }
    return { polls, misses, duty: evaluateCurve(gaming, m.effectiveTempC(28)) };
  })(),
);
const results = await Promise.all(pipelines);
const wall = performance.now() - t0;
const polls = results.reduce((a, r) => a + r.polls, 0);
console.log("── parallel live feed (" + PARALLEL + " pipelines, " + wall.toFixed(0) + "ms wall) ──");
console.log("polls: " + polls + "/" + PARALLEL * 4 + "  (" + (polls / (wall / 1000)).toFixed(0) + " polls/s aggregate)  duties: " + results.map((r) => r.duty).join(","));
console.log(polls === PARALLEL * 4 ? "VERDICT: live feed healthy, all pipelines decoded" : "VERDICT: feed degraded — " + (PARALLEL * 4 - polls) + " misses");
