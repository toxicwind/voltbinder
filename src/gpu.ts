// GPU-aware thermal input for fan curves.
//
// A GPU is not a steady-state heat source: utilization is bursty at
// millisecond scale, die temperature reacts within seconds, and the loop
// coolant lags the die by ~8-10°C. Driving fans on coolant temp alone means
// the loop is always chasing the fire. This module models the cascade:
//
//   GPU utilization (bursty, EMA-smoothed)  →  die temp (leads)
//                                           →  coolant temp (lags, what the
//                                              hub's sensors actually see)
//
// The effective curve input is therefore:
//   effectiveTempC = max( coolantC, gpuTempC - DIE_TO_COOLANT_LAG )
// plus a load tier boost when smoothed utilization crosses thresholds, so
// sustained load opens the fans *before* the coolant has warmed.

export interface GpuSample {
  tempC: number;      // GPU die temperature
  utilPct: number;    // GPU utilization 0..100
  powerW: number;     // board power draw
}

/** Parse one line of `nvidia-smi --query-gpu=... --format=csv,noheader,nounits` */
export function parseNvidiaSmiLine(line: string): GpuSample | undefined {
  const parts = line.split(",").map((s) => s.trim());
  if (parts.length < 2) return undefined;
  const tempC = Number(parts[0]);
  const utilPct = Number(parts[1]);
  const powerW = parts.length > 2 ? Number(parts[2]) : 0;
  if (!Number.isFinite(tempC) || !Number.isFinite(utilPct)) return undefined;
  return {
    tempC: Math.max(0, Math.min(120, tempC)),
    utilPct: Math.max(0, Math.min(100, utilPct)),
    powerW: Number.isFinite(powerW) ? Math.max(0, powerW) : 0,
  };
}

export interface GpuModelOptions {
  /** EMA factor for utilization (fast — bursts are the signal). Default 0.35 */
  utilAlpha?: number;
  /** EMA factor for die temperature (slower). Default 0.2 */
  tempAlpha?: number;
  /** Die-to-coolant thermal gradient the hub cannot see. Default 8°C. */
  dieToCoolantLag?: number;
  /** Utilization thresholds for pre-emptive duty boost (°C added). */
  loadTiers?: Array<{ abovePct: number; boostC: number }>;
}

/** Running model of the GPU cascade. Feed it samples; read effective temps. */
export class GpuModel {
  private utilEma: number | undefined;
  private tempEma: number | undefined;
  readonly utilAlpha: number;
  readonly tempAlpha: number;
  readonly lag: number;
  readonly loadTiers: Array<{ abovePct: number; boostC: number }>;

  constructor(opts: GpuModelOptions = {}) {
    this.utilAlpha = opts.utilAlpha ?? 0.35;
    this.tempAlpha = opts.tempAlpha ?? 0.2;
    this.lag = opts.dieToCoolantLag ?? 8;
    this.loadTiers = opts.loadTiers ?? [
      { abovePct: 50, boostC: 2 },
      { abovePct: 75, boostC: 4 },
      { abovePct: 90, boostC: 6 },
    ];
  }

  /** Feed one sample (call at every keep-alive tick). */
  update(sample: GpuSample): void {
    this.utilEma =
      this.utilEma === undefined
        ? sample.utilPct
        : this.utilEma + this.utilAlpha * (sample.utilPct - this.utilEma);
    this.tempEma =
      this.tempEma === undefined
        ? sample.tempC
        : this.tempEma + this.tempAlpha * (sample.tempC - this.tempEma);
  }

  get utilization(): number {
    return this.utilEma ?? 0;
  }

  get dieTempC(): number {
    return this.tempEma ?? 0;
  }

  get hasData(): boolean {
    return this.tempEma !== undefined;
  }

  /** Pre-emptive boost (°C) from smoothed load. */
  loadBoostC(): number {
    let boost = 0;
    for (const tier of this.loadTiers) {
      if (this.utilization >= tier.abovePct && tier.boostC > boost) boost = tier.boostC;
    }
    return boost;
  }

  /**
   * Effective temperature to feed a coolant curve: the larger of what the
   * hub's sensors report and the die-derived loop temperature, plus the
   * pre-emptive load boost. Without GPU data this degrades to plain coolant.
   */
  effectiveTempC(coolantC: number): number {
    if (!this.hasData) return coolantC;
    return Math.max(coolantC, this.dieTempC - this.lag) + this.loadBoostC();
  }
}

/** Default runner shape — injected so tests can mock the process call. */
export type GpuRunner = (cmd: string, args: string[]) => Promise<string>;

async function defaultRunner(cmd: string, args: string[]): Promise<string> {
  const proc = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const text = await new Response(proc.stdout).text();
  await proc.exited;
  return text;
}

/** Poll nvidia-smi (or a compatible binary) for the first GPU's telemetry. */
export async function pollGpu(runner: GpuRunner = defaultRunner): Promise<GpuSample | undefined> {
  try {
    const out = await runner("nvidia-smi", [
      "--query-gpu=temperature.gpu,utilization.gpu,power.draw",
      "--format=csv,noheader,nounits",
    ]);
    return parseNvidiaSmiLine(out.split("\n")[0] ?? "");
  } catch {
    return undefined; // no NVIDIA stack, no permission, or binary missing
  }
}
