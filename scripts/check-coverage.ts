// Deterministic coverage gate. Runs after `bun test --coverage` (LCOV mode)
// and aborts with a non-zero exit if overall line coverage is below 90%.
//
//   bun run scripts/check-coverage.ts

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const THRESHOLD = 90;
const lcovPath = resolve(import.meta.dir, "../coverage/lcov.info");

if (!existsSync(lcovPath)) {
  console.error(`covergate: coverage file not found at ${lcovPath} (run "bun test --coverage" first)`);
  process.exit(1);
}

const text = readFileSync(lcovPath, "utf8");
let lfTot = 0; // lines found
let lhTot = 0; // lines hit

for (const file of splitFiles(text)) {
  lfTot += file.lf;
  lhTot += file.lh;
}

const pct = lfTot === 0 ? 0 : (lhTot / lfTot) * 100;
console.log(`covergate: total line coverage ${pct.toFixed(2)}% (threshold ${THRESHOLD}%)`);

if (pct < THRESHOLD) {
  console.error(`covergate: FAILED - ${pct.toFixed(2)}% < ${THRESHOLD}%`);
  process.exit(1);
}
console.log("covergate: passed");

function splitFiles(info: string): Array<{ lf: number; lh: number }> {
  const blocks = info.split(/^end_of_record$/m);
  const out = [];
  for (const block of blocks) {
    let lf = 0;
    let lh = 0;
    for (const line of block.split("\n")) {
      if (line.startsWith("LF:")) lf += parseInt(line.slice(3).trim(), 10) || 0;
      else if (line.startsWith("LH:")) lh += parseInt(line.slice(3).trim(), 10) || 0;
    }
    if (lf > 0) out.push({ lf, lh });
  }
  return out;
}