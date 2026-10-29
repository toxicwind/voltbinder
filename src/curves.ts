// Thermal fan curves for the iCUE LINK hub.
//
// Curves map coolant/sensor temperature (°C) to fan duty (%), following the
// Corsair-recommended approach for AIO liquid coolers: base fans on coolant
// temp (not CPU — CPU spikes cause constant ramping), keep a flat quiet zone
// near idle baseline, ramp aggressively in the 35-40°C range, and blast at the
// emergency ceiling (~43°C).

export interface FanCurvePoint {
  tempC: number;
  duty: number; // percent 0..100
}

export interface FanCurve {
  name: string;
  label: string;
  points: FanCurvePoint[]; // sorted by tempC ascending, >=2 points
}

// HARDCORE tuning (2026-10-29): noticeably more aggressive cooling — higher
// base duty, ramps engage 3-5C earlier, 100% by 38-40C, min floor raised.
const quiescent: FanCurve = {
  name: "quiet",
  label: "Quiet (idle/DAW)",
  points: [
    { tempC: 20, duty: 45 },
    { tempC: 28, duty: 55 },
    { tempC: 32, duty: 65 },
    { tempC: 37, duty: 80 },
    { tempC: 41, duty: 100 },
  ],
};

const balanced: FanCurve = {
  name: "balanced",
  label: "Balanced (all-round)",
  points: [
    { tempC: 20, duty: 55 },
    { tempC: 28, duty: 65 },
    { tempC: 33, duty: 78 },
    { tempC: 37, duty: 92 },
    { tempC: 40, duty: 100 },
  ],
};

// Aggressive for gaming/VR: healthy base, ramps hard once coolant warms, and
// opens fully by 38°C so sustained GPU/CPU load never cooks the loop.
const gaming: FanCurve = {
  name: "gaming",
  label: "Gaming / VR (aggressive)",
  points: [
    { tempC: 20, duty: 65 },
    { tempC: 28, duty: 72 },
    { tempC: 31, duty: 80 },
    { tempC: 34, duty: 90 },
    { tempC: 36, duty: 95 },
    { tempC: 38, duty: 100 },
  ],
};

const extreme: FanCurve = {
  name: "extreme",
  label: "Extreme (max cooling)",
  points: [
    { tempC: 20, duty: 85 },
    { tempC: 28, duty: 92 },
    { tempC: 34, duty: 100 },
  ],
};

export const CURVES: FanCurve[] = [quiescent, balanced, gaming, extreme];

export function getCurve(name: string): FanCurve | undefined {
  const k = name.trim().toLowerCase();
  if (!k) return undefined;
  return CURVES.find((c) => c.name === k || c.label.toLowerCase() === k) ?? CURVES.find((c) => c.name.startsWith(k));
}

export function curveNames(): string[] {
  return CURVES.map((c) => c.name);
}

/** Linear-interpolate a fan-curve to the duty (%) for a sensor temperature. */
export function evaluateCurve(curve: FanCurve, tempC: number): number {
  const pts = curve.points;
  if (pts.length === 0) return 100;
  if (pts.length === 1) return pts[0].duty;
  // below first point → first duty
  if (tempC <= pts[0].tempC) return pts[0].duty;
  // above last point → last duty
  const last = pts[pts.length - 1];
  if (tempC >= last.tempC) return last.duty;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (tempC >= a.tempC && tempC <= b.tempC) {
      const t = (tempC - a.tempC) / (b.tempC - a.tempC || 1);
      return Math.round(a.duty + (b.duty - a.duty) * t);
    }
  }
  return last.duty;
}

export const DEFAULT_CURVE = "balanced";