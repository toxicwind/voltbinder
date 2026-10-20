// Play every experimental effect for N seconds each so you can see them all.
//
//   bun run scripts/effect-sweep.ts [--each 10]
//
// Cycles through the whole effect catalog, streaming each on the real hub.

import { LinkSystemHub, openHubDevice, EFFECTS, renderEffect } from "../src";

function parseMs(arg: string | undefined): number {
  const n = Number(arg);
  return Number.isNaN(n) || n <= 0 ? 10_000 : n * 1000;
}

async function main(): Promise<void> {
  const idx = process.argv.indexOf("--each");
  const eachMs = parseMs(idx >= 0 ? process.argv[idx + 1] : undefined);
  const speed = 1;

  const hub = new LinkSystemHub(openHubDevice());
  hub.initialize();
  const layout = hub.readyLayout();
  const totalLeds = layout.reduce((a, d) => a + d.ledChannels, 0);
  console.log(`sweeping ${EFFECTS.length} effects, ${eachMs / 1000}s each, over ${totalLeds} LEDs`);

  for (const e of EFFECTS) {
    const frameMs = Math.max(20, Math.round(1000 / Math.min(Math.max(e.fps, 1), 24)));
    const t0 = Date.now();
    console.log(`\n▶ ${e.label}  (${e.name}, ${e.fps}fps) — ${e.description}`);
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        try {
          hub.writeLedColors(renderEffect(e, layout, Date.now() - t0, speed));
        } catch (err) {
          console.error("  frame error:", err);
        }
      }, frameMs);
      setTimeout(() => {
        clearInterval(timer);
        hub.setColor(0, 0, 0); // brief blackout between effects
        resolve();
      }, eachMs);
    });
  }

  console.log("\nSweep complete.");
  hub.disconnect(false);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});