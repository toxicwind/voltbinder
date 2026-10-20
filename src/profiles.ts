// Named lighting profiles for voltbinder. Profiles are just named RGB colors
// (the LINK hub protocol drives solid per-LED colors), so a "profile" here is
// a pre-set aesthetic color you can apply by name and switch at will.

export interface ColorProfile {
  name: string;
  label: string;
  r: number;
  g: number;
  b: number;
  speed: number; // companion fan speed (percent) applied with the profile
  /** Optional multi-color combo: gives each fan a distinct color by cycling
   *  through this palette across channels. When present it takes precedence
   *  over r/g/b. */
  palette?: Array<[number, number, number]>;
}

// Parse a 6-digit hex color into an RGB triple.
function p(h: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

// Core library. Add more by appending entries; `getProfile` and `listProfiles`
// pick them up automatically.
const PROFILES: ColorProfile[] = [
  {
    name: "lime",
    label: "Lime Green",
    ...p("32ff32"),
    speed: 60,
  },
  {
    name: "teal",
    label: "Teal",
    ...p("00ffcc"),
    speed: 60,
  },
  {
    name: "purple",
    label: "Purple",
    ...p("9b30ff"),
    speed: 60,
  },
  {
    name: "ocean",
    label: "Deep Ocean",
    ...p("0066ff"),
    speed: 60,
  },
  {
    name: "surf",
    label: "Surfboard",
    ...p("00ff88"),
    speed: 60,
  },
  {
    name: "amber",
    label: "Amber",
    ...p("ff9b00"),
    speed: 60,
  },
  {
    name: "rose",
    label: "Rose",
    ...p("ff2f5e"),
    speed: 60,
  },
  {
    name: "icy",
    label: "Ice (soft white blue)",
    ...p("eaf6ff"),
    speed: 60,
  },
  {
    name: "trifecta",
    label: "Lime · Teal · Purple",
    ...p("00ff88"),
    speed: 60,
    palette: [
      [0x32, 0xff, 0x32], // lime
      [0x00, 0xff, 0xcc], // teal
      [0x9b, 0x30, 0xff], // purple
    ],
  },
{
    name: "trio",
    label: "Lime · Purple · Teal (reversed)",
    ...p("00ff88"),
    speed: 60,
    palette: [
      [0x32, 0xff, 0x32], // lime
      [0x9b, 0x30, 0xff], // purple
      [0x00, 0xff, 0xcc], // teal
    ],
  },
  // --- emergent mixture suite ---------------------------------------------
  {
    name: "aurora",
    label: "Aurora (green→teal→blue)",
    ...p("00ff88"),
    speed: 60,
    palette: [
      [0x32, 0xff, 0x32],
      [0x00, 0xff, 0xcc],
      [0x00, 0xc8, 0xff],
      [0x00, 0x66, 0xff],
    ],
  },
  {
    name: "synthwave",
    label: "Synthwave (purple→pink→neon)",
    ...p("9b30ff"),
    speed: 60,
    palette: [
      [0x9b, 0x30, 0xff],
      [0xff, 0x2f, 0x5e],
      [0x2f, 0xff, 0xe0],
    ],
  },
  {
    name: "sunset",
    label: "Sunset (amber→rose→purple)",
    ...p("ff9b00"),
    speed: 60,
    palette: [
      [0xff, 0x9b, 0x00],
      [0xff, 0x2f, 0x5e],
      [0x9b, 0x30, 0xff],
    ],
  },
  {
    name: "forest",
    label: "Forest (emerald→lime→gold)",
    ...p("1faa59"),
    speed: 60,
    palette: [
      [0x1f, 0xaa, 0x59],
      [0x9d, 0xe6, 0x4f],
      [0x32, 0xff, 0x32],
    ],
  },
  {
    name: "berry",
    label: "Berry (grape→raspberry→merlot)",
    ...p("6d28d9"),
    speed: 60,
    palette: [
      [0x6d, 0x28, 0xd9],
      [0xd9, 0x28, 0x6d],
      [0x5c, 0x0a, 0x40],
    ],
  },
  {
    name: "candy",
    label: "Candy (mint→rose→lemon)",
    ...p("2bdfb4"),
    speed: 60,
    palette: [
      [0x2b, 0xdf, 0xb4],
      [0xff, 0x8f, 0xb0],
      [0xf7, 0xe7, 0x58],
    ],
  },
  {
    name: "cyber",
    label: "Cyber (cyan→magenta→blue)",
    ...p("00e5ff"),
    speed: 60,
    palette: [
      [0x00, 0xe5, 0xff],
      [0xff, 0x2b, 0xd6],
      [0x2b, 0x59, 0xff],
    ],
  },
  {
    name: "rainforest",
    label: "Rainforest drip (lime→deep green→teal)",
    ...p("32ff32"),
    speed: 60,
    palette: [
      [0x32, 0xff, 0x32],
      [0x0e, 0x7a, 0x3c],
      [0x00, 0xff, 0xcc],
    ],
  },
  {
    name: "confetti",
    label: "Confetti (lime/teal/purple/amber)",
    ...p("00ff88"),
    speed: 60,
    palette: [
      [0x32, 0xff, 0x32],
      [0x00, 0xff, 0xcc],
      [0x9b, 0x30, 0xff],
      [0xff, 0x9b, 0x00],
    ],
  },
  // --- workload-optimized default profile ----------------------------------
  // Physical layout this system: front intake fans (ch 1-3) + top exhaust
  // fans (ch 4-5). Matched colors below follow that layout. The elevated fan
  // duty keeps thermals in check for Ableton/DAW and VR/game sessions.
  {
    name: "studio",
    label: "Studio (Ableton/VR) — front green·blue·purple, top orange·green",
    ...p("00ff88"),
    speed: 75, // VR + DAW thermals
    palette: [
      [0x32, 0xff, 0x32], // ch1 front: green
      [0x2f, 0x6b, 0xff], // ch2 front: blue
      [0x9b, 0x30, 0xff], // ch3 front: purple
      [0xff, 0x9b, 0x00], // ch4 top: orange
      [0x32, 0xff, 0x32], // ch5 top: green
    ],
  },
];

export function listProfiles(): ReadonlyArray<ColorProfile> {
  return PROFILES.map((p) => ({ ...p }));
}

export function getProfile(name: string): ColorProfile | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  return (
    PROFILES.find((p) => p.name === key || p.label.toLowerCase() === key) ??
    PROFILES.find((p) => p.name.startsWith(key))
  );
}

export function profileNames(): string[] {
  return PROFILES.map((p) => p.name);
}

/** Default profile used when none is specified. */
export const DEFAULT_PROFILE = "studio";

