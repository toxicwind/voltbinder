// Experimental animated lighting effects for the iCUE LINK hub.
//
// iCUE's named effects (Interstellar, Abstract, Liquid, Rainbow, ...) are
// time-animated patterns driven by continuous color streams. voltbinder's hub
// writes solid per-LED colors as fast as the protocol allows, so we emulate
// those animated looks by recomputing a full per-LED frame each tick and
// writing it through `writeLedColors`.
//
// Each effect is a pure function `(layout, tMs, speed) => Map<ledIndex,RGB>`
// making them trivially testable without any hardware.

import { hslToRgb } from "./color";

export interface LedLayout {
  channelId: number;
  ledChannels: number;
  name: string;
}

export interface EffectDef {
  name: string;
  label: string;
  description: string;
  /** frames-per-second the daemon should stream; clamped by protocol latency */
  fps: number;
  fn: (layout: LedLayout[], tMs: number, speed: number) => Map<number, [number, number, number]>;
}

// HSL helper at hue degrees.
function hsl(h: number, s: number, l: number): [number, number, number] {
  const rgb = hslToRgb({ h: ((h % 360) + 360) % 360 / 360, s: clamp01(s / 100), l: clamp01(l / 100) });
  return [rgb.r, rgb.g, rgb.b];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function totalLeds(layout: LedLayout[]): number {
  return layout.reduce((acc, d) => acc + d.ledChannels, 0);
}

// --- effects ---------------------------------------------------------------

const rainbow: EffectDef = {
  name: "rainbow",
  label: "Rainbow flow",
  description: "Classic hue wheel flowing continuously across every LED.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        map.set(m++, hsl((m * 3 + tMs * 0.05 * speed) % 360, 100, 50));
      }
    }
    return map;
  },
};

const abstract: EffectDef = {
  name: "abstract",
  label: "Abstract constellation",
  description: "Sparkling clusters of hot/cool tones drifting like a nebula.",
  fps: 30,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        // pseudo-PRNG per-led for a stable but organic shimmer
        const seed = Math.sin((m + 1) * 12.9898 + tMs * 0.001 * speed) * 43758.5453;
        const spark = seed - Math.floor(seed);
        const hue = 200 + spark * 150; // blues -> magentas
        const light = 0.3 + spark * 0.6;
        map.set(m++, hsl(hue, 100, 100 * light));
      }
    }
    return map;
  },
};

// Glide-smooth HSL ramp from one color to the next — used so animation frames
// differ by tiny steps rather than jumping, which reads as filmic rather than
// strobing.
function ramp(x: number): number {
  // hermite-ish smoothstep keeps motion silky and clamped 0..1
  let t = x - Math.floor(x);
  return t * t * (3 - 2 * t);
}

const interstellar: EffectDef = {
  name: "interstellar",
  label: "Interstellar",
  description: "A slow nebula breathing through deep indigo; barely moves between frames.",
  fps: 8,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const phase = tMs * 0.00012 * speed; // very slow global drift
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        // smooth spatial bands so neighboring LEDs stay close (no flicker)
        const sp = m * 0.06;
        const band = ramp(sp + phase);
        const hue = 226 + 26 * band; // deep indigo -> dark violet
        const s = 60 + 20 * band;
        const light = 30 + 16 * ramp(sp * 0.5 + phase * 0.7);
        map.set(m++, hsl(hue, s, light));
      }
    }
    return map;
  },
};

const liquid: EffectDef = {
  name: "liquid",
  label: "Liquid flowing",
  description: "Soft fluid gradients rolling like mercury across the fans.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / (totalLeds(layout) || 1);
        const hue = (p * 360 + tMs * 0.02 * speed) % 360;
        const light = 38 + 22 * Math.sin(p * Math.PI * 2 + tMs * 0.003 * speed);
        map.set(m++, hsl(hue, 95, light));
      }
    }
    return map;
  },
};

const pulse: EffectDef = {
  name: "pulse",
  label: "Pulse (synth)",
  description: "Synthwave throb synced to a steady beat.",
  fps: 30,
  fn: (layout, tMs, speed) => {
    const luma = 0.5 + 0.5 * Math.sin(tMs * 0.004 * speed);
    const hue = 290; // purple base
    const val = 35 + 65 * luma;
    return paintRow(layout, val);
    function paintRow(l: LedLayout[], v: number): Map<number, [number, number, number]> {
      const map = new Map<number, [number, number, number]>();
      let m = 0;
      for (const dev of l) for (let i = 0; i < dev.ledChannels; i++) map.set(m++, hsl(hue, 100, v));
      return map;
    }
  },
};

const flowColor = (
  name: string,
  label: string,
  description: string,
  from: [number, number, number],
  to: [number, number, number],
): EffectDef => ({
  name,
  label,
  description,
  fps: 20,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const t = (Math.sin(m * 0.4 + tMs * 0.002 * speed) + 1) / 2;
        map.set(m++, lerp3(from, to, t));
      }
    }
    return map;
  },
});

function lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// --- even more experimental / fun effects ----------------------------------

const lava: EffectDef = {
  name: "lava",
  label: "Lava lamp",
  description: "Sluggish blobs of molten orange and deep red undulating slowly.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const n = totalLeds(layout) || 1;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / n;
        const blob = (Math.sin(p * 6.283 * 2 + tMs * 0.00015 * speed) + 1) / 2;
        const hot = Math.pow(blob, 1.4);
        map.set(m++, lerp3([255, 120, 0], [120, 0, 30], hot));
      }
    }
    return map;
  },
};

const discoball: EffectDef = {
  name: "disco",
  label: "Disco ball",
  description: "Sparkly multicolor pops bouncing across the fans like a dance floor.",
  fps: 30,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const bounce = Math.sin(m * 1.3 + tMs * 0.01 * speed);
        const sparkle = bounce > 0.6 || bounce < -0.6;
        map.set(m++, sparkle ? hsl(((m * 57 + tMs * 0.04 * speed) % 360), 100, 60) : [10, 10, 20]);
      }
    }
    return map;
  },
};

const starlight: EffectDef = {
  name: "starlight",
  label: "Starlight",
  description: "Gently twinkling warm white stars on near-black.",
  fps: 20,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const tw = 0.5 + 0.5 * Math.sin(m * 2.1 + tMs * 0.006 * speed);
        const v = Math.round(10 + 245 * Math.pow(tw, 3));
        map.set(m++, [v, v, Math.min(255, v + 8)]);
      }
    }
    return map;
  },
};

const vaporwave: EffectDef = {
  name: "vaporwave",
  label: "Vaporwave",
  description: "Neon magenta and cyan synthwave gradient drift.",
  fps: 20,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const n = totalLeds(layout) || 1;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / n;
        const wave = 0.5 + 0.5 * Math.sin(p * Math.PI * 2 + tMs * 0.0015 * speed);
        map.set(m++, lerp3([255, 0, 255], [0, 255, 255], wave));
      }
    }
    return map;
  },
};

const breathing: EffectDef = {
  name: "breathing",
  label: "Deep breathing",
  description: "Slow inhale/exhale fade of one chosen color (purple).",
  fps: 30,
  fn: (layout, tMs, speed) => {
    const phase = 0.5 + 0.5 * Math.sin(tMs * 0.0012 * speed);
    const v = Math.round(15 + 240 * phase);
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) for (let i = 0; i < dev.ledChannels; i++) map.set(m++, [Math.round(v * 0.7), 20, v]);
    return map;
  },
};

const plasma: EffectDef = {
  name: "plasma",
  label: "Plasma",
  description: "Liquid-light plasma wave blending blues and greens.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const n = totalLeds(layout) || 1;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / n;
        const v = Math.sin(p * 12 + tMs * 0.003 * speed) * Math.cos(p * 7 - tMs * 0.002 * speed);
        const t = (v + 1) / 2;
        map.set(m++, lerp3([0, 200, 255], [40, 255, 40], t));
      }
    }
    return map;
  },
};

const beacon: EffectDef = {
  name: "beacon",
  label: "Beacon sweep",
  description: "A bright light sweeping around the case rim once per cycle.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    const n = totalLeds(layout) || 1;
    let m = 0;
    // Continuous normalized sweep position (0..1), immune to wraparound at
    // integer multiples of n.
    const frac = (tMs * 0.0013 * speed) % 1;
    const head = frac * n;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const dist = Math.abs(m - head);
        const fall = Math.max(0, 1 - dist / (n * 0.15));
        const heart = Math.round(255 * fall);
        map.set(m++, [heart, Math.round(heart * 0.4), Math.round(heart * 0.2)]);
      }
    }
    return map;
  },
};

const auroraLive: EffectDef = {
  name: "auroraborealis",
  label: "Aurora borealis",
  description: "Northern-lights ribbons rippling in green and violet.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const n = totalLeds(layout) || 1;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / n;
        const ribbon = Math.sin(p * Math.PI * 4 + tMs * 0.002 * speed) * Math.sin(p * Math.PI * 9 - tMs * 0.001 * speed);
        const wave = Math.max(0, ribbon);
        const green = Math.round(20 + 200 * wave);
        const violet = Math.round(20 + 160 * wave * Math.max(0, Math.sin(p * Math.PI * 2 + tMs * 0.003 * speed)));
        map.set(m++, [Math.round(violet * 0.6), green, Math.round(violet * 0.9 + 30)]);
      }
    }
    return map;
  },
};

// --- effects that go beyond typical iCUE presets --------------------------

// Each fan is a self-contained loop; whole case looks like parallel strands.
const strands: EffectDef = {
  name: "strands",
  label: "Parallel strands",
  description: "Every fan runs its own independent color loop — no case-wide sync.",
  fps: 20,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      const phaseSeed = dev.channelId * 79;
      for (let i = 0; i < dev.ledChannels; i++) {
        const hue = ((i / (dev.ledChannels || 1)) * 360 + phaseSeed + tMs * 0.05 * speed) % 360;
        map.set(m++, hsl(hue, 90, 50));
      }
    }
    return map;
  },
};

// Binary / quantum coin-toss flicker with a slow "thinking" shimmer.
const quantum: EffectDef = {
  name: "quantum",
  label: "Quantum froth",
  description: "Oscillating pseudo-random on/off like a busy quantum field.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const s = Math.sin(m * 12.9898 + Math.floor(tMs * 0.02 * speed) * 78.233) * 43758.5453;
        const bit = Math.abs(s - Math.floor(s)) > 0.5;
        map.set(m++, bit ? [200, 120, 255] : [15, 10, 40]);
      }
    }
    return map;
  },
};

// Radio signal bars crawling across each fan.
const radio: EffectDef = {
  name: "radio",
  label: "Radio signal",
  description: "Equalizer bars evenly sweeping the fans like a spectrum analyzer.",
  fps: 20,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const bar = Math.floor((tMs * 0.003 * speed) % 4);
        const on = i % 4 === bar;
        map.set(m++, on ? [40, 255, 220] : [8, 20, 30]);
      }
    }
    return map;
  },
};

// Prism: white sweep diffracting into hue wedges, FPS-friendly.
const prism: EffectDef = {
  name: "prism",
  label: "Prism refraction",
  description: "A white beam splitting into the full spectrum as it crosses.",
  fps: 18,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    const n = totalLeds(layout) || 1;
    let m = 0;
    const pos = ((tMs * 0.001 * speed) % 1) * n;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const d = Math.abs(m - pos);
        if (d < n * 0.05) {
          map.set(m++, [255, 250, 235]); // white hot center
        } else {
          map.set(m++, hsl((m * 8 + tMs * 0.002 * speed) % 360, 95, 40));
        }
      }
    }
    return map;
  },
};

// Yin/Yang: one fan is the "dark" counterpart of another, complementary hue.
const yinyang: EffectDef = {
  name: "yinyang",
  label: "Yin · Yang",
  description: "Opposite fans run inverse hues on opposing brightness.",
  fps: 16,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const n = totalLeds(layout) || 1;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        const p = m / n;
        const phase = 0.5 + 0.5 * Math.sin(p * Math.PI * 2 + tMs * 0.001 * speed);
        const hue = (phase * 360) % 360;
        map.set(m++, hsl((hue + 180) % 360, 90, 25 + 50 * phase));
      }
    }
    return map;
  },
};

// System-drip: colors that look like a slow "leak" draining downward.
const leak: EffectDef = {
  name: "leak",
  label: "Drain / leak",
  description: "A slow drip of color pooling and running down each fan.",
  fps: 18,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      const per = tMs * 0.004 * speed;
      for (let i = 0; i < dev.ledChannels; i++) {
        const drip = (i / (dev.ledChannels || 1) + per) % 1;
        const band = drip < 0.4 ? drip * 2.5 : 1 - (drip - 0.4) / 0.6;
        const v = Math.max(0, Math.min(1, band));
        map.set(m++, hsl(30 + 60 * (1 - v), 100, 20 + 60 * v));
      }
    }
    return map;
  },
};

// The digital ghost: residual "trails" that lag behind a moving light.
const trail: EffectDef = {
  name: "trail",
  label: "Comet / trail",
  description: "A head with a long fading tail orbiting each fan.",
  fps: 24,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    for (const dev of layout) {
      const len = dev.ledChannels;
      const head = (Math.floor(tMs * 0.01 * speed) % len);
      for (let i = 0; i < len; i++) {
        let delta = i - head;
        if (delta < 0) delta += len;
        const tail = Math.max(0, 1 - delta / len * 6);
        const v = Math.round(255 * tail);
        map.set(m++, [v, Math.round(v * 0.6), 255]);
      }
    }
    return map;
  },
};

// Two-tone split where each fan flips which color is bright each cycle.
const flip: EffectDef = {
  name: "flip",
  label: "Binary flip",
  description: "Fans toggle hard between complementary hues every beat.",
  fps: 12,
  fn: (layout, tMs, speed) => {
    const map = new Map<number, [number, number, number]>();
    let m = 0;
    const beat = Math.floor(tMs * 0.001 * speed) % 2 === 0;
    for (const dev of layout) {
      for (let i = 0; i < dev.ledChannels; i++) {
        map.set(m++, beat ? [255, 60, 60] : [60, 60, 255]);
      }
    }
    return map;
  },
};

export const EFFECTS: EffectDef[] = [
  rainbow,
  abstract,
  interstellar,
  liquid,
  pulse,
  flowColor("ember", "Ember drift", "Molten orange fading toward violet.", [255, 90, 0], [175, 40, 255]),
  flowColor("glacier", "Glacier", "Cyan to deep ocean blue wave.", [120, 255, 255], [0, 40, 200]),
  flowColor("matrix", "Matrix", "Neon green data-stream sweep.", [20, 255, 40], [0, 60, 0]),
  lava,
  discoball,
  starlight,
  vaporwave,
  breathing,
  plasma,
  beacon,
  auroraLive,
  strands,
  quantum,
  radio,
  prism,
  yinyang,
  leak,
  trail,
  flip,
];

export function getEffect(name: string): EffectDef | undefined {
  const k = name.trim().toLowerCase();
  if (!k) return undefined;
  return EFFECTS.find((e) => e.name === k || e.label.toLowerCase() === k) ?? EFFECTS.find((e) => e.name.startsWith(k));
}

export function effectNames(): string[] {
  return EFFECTS.map((e) => e.name);
}

/** Renders one frame of an effect into a per-LED color map. */
export function renderEffect(effect: EffectDef, layout: LedLayout[], tMs: number, speed = 1): Map<number, [number, number, number]> {
  return effect.fn(layout, tMs, speed);
}