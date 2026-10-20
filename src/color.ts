// RGB / HSL color math used for iCUE LINK lighting, ported from Nikola
// Jurkovic's reverse-engineered protocol, GPL-3.0.

export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface HSLColor {
  h: number; // 0..1
  s: number; // 0..1
  l: number; // 0..1
}

export function rgbToHsl(c: RGBColor): HSLColor {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) return { h: 0, s: 0, l };

  const s = l < 0.5 ? delta / (max + min) : delta / (2 - max - min);

  let hh: number;
  if (r === max) hh = (g - b) / delta + (g < b ? 6 : 0);
  else if (g === max) hh = (b - r) / delta + 2;
  else hh = (r - g) / delta + 4;

  return { h: hh / 6, s: clamp01(s), l: clamp01(l) };
}

function hueToRgb(v1: number, v2: number, h: number): number {
  let hh = h;
  if (hh < 0) hh += 1;
  if (hh > 1) hh -= 1;
  if (6 * hh < 1) return v1 + (v2 - v1) * 6 * hh;
  if (2 * hh < 1) return v2;
  if (3 * hh < 2) return v1 + (v2 - v1) * (2 / 3 - hh) * 6;
  return v1;
}

export function hslToRgb(c: HSLColor): RGBColor {
  const { h, s, l } = c;
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const v2 = l < 0.5 ? l * (1 + s) : l + s - s * l;
  const v1 = 2 * l - v2;
  return {
    r: Math.round(hueToRgb(v1, v2, h + 1 / 3) * 255),
    g: Math.round(hueToRgb(v1, v2, h) * 255),
    b: Math.round(hueToRgb(v1, v2, h - 1 / 3) * 255),
  };
}

/** Scales a color by an overall brightness factor, preserving hue/saturation. */
export function modifyBrightness(color: RGBColor, brightness: number): RGBColor {
  let b = brightness;
  if (b > 1) b = 1;
  if (b < 0) b = 0;
  const hsl = rgbToHsl(color);
  hsl.l *= b;
  const rgb = hslToRgb(clampHsl01(hsl));
  return { r: rgb.r, g: rgb.g, b: rgb.b };
}

// --- clamping helpers ------------------------------------------------------

export function clamp01(v: number): number {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function clampHsl01(c: HSLColor): HSLColor {
  return { h: clamp01(c.h), s: clamp01(c.s), l: clamp01(c.l) };
}

/** Parses a color spec into [r,g,b]. Supports hex and rgb()/hsv()/hsl() forms. */
export function parseColorSpec(spec: string): [number, number, number] {
  const t = spec.trim().toLowerCase();
  if (t.startsWith("rgb(") && t.endsWith(")")) {
    const [r, g, b] = t.slice(4, -1).split(",").map((v) => parseFloat(v.trim()));
    return [clamp255(r), clamp255(g), clamp255(b)];
  }
  if (t.startsWith("hsv(") && t.endsWith(")")) {
    const [h, s, v] = t.slice(4, -1).split(",").map((v) => parseFloat(v.trim()));
    return hsvToRgb(h, s / 100, v / 100);
  }
  if (t.startsWith("hsl(") && t.endsWith(")")) {
    const [h, s, l] = t.slice(4, -1).split(",").map((v) => parseFloat(v.trim()));
    const rgb = hslToRgb({ h: (h % 360) / 360, s: clamp01(s / 100), l: clamp01(l / 100) });
    return [rgb.r, rgb.g, rgb.b];
  }
  // hexadecimal triples, with or without 0x prefix
  const hex = t.replace(/^0x/, "");
  if (/^[0-9a-f]{6}$/.test(hex)) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  if (/^[0-9a-f]{3}$/.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  throw new Error(`invalid color spec: ${spec}`);
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let rgb: [number, number, number];
  if (hh < 60) rgb = [c, x, 0];
  else if (hh < 120) rgb = [x, c, 0];
  else if (hh < 180) rgb = [0, c, x];
  else if (hh < 240) rgb = [0, x, c];
  else if (hh < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [clamp255(Math.round((rgb[0] + m) * 255)), clamp255(Math.round((rgb[1] + m) * 255)), clamp255(Math.round((rgb[2] + m) * 255))];
}

function clamp255(v: number): number {
  if (v < 0) return 0;
  if (v > 255) return 255;
  return Math.round(v);
}