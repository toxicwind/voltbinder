// Minimal CLI for the iCUE LINK hub. Listens for `status`, `color`, and
// `speed` subcommands. Designed to be run with `bun run src/cli.ts ...`.

import { LinkSystemHub, openHubDevice, parseColorSpec, DEFAULT_COLOR, listProfiles, getProfile, EFFECTS } from "./index";

function usage(): void {
  console.error(`Usage:
  bun src/cli.ts status
  bun src/cli.ts color [RRGGBB | rgb(r,g,b) | hsv(h,s,v)]
  bun src/cli.ts speed <percent>
  bun src/cli.ts profiles
  bun src/cli.ts set-profile <name>
  bun src/cli.ts effects
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd) {
    usage();
    process.exit(1);
  }

  // read-only or no-device commands first
  if (cmd === "profiles") {
    for (const p of listProfiles()) {
      console.log(`${p.name.padEnd(8)} rgb(${p.r},${p.g},${p.b})  ${p.label}`);
    }
    process.exit(0);
  }
  if (cmd === "effects") {
    for (const e of EFFECTS) {
      console.log(`${e.name.padEnd(14)} @${e.fps}fps  ${e.label} — ${e.description}`);
    }
    process.exit(0);
  }
  if (cmd === "set-profile") {
    const prof = getProfile(args[1] ?? "");
    if (!prof) {
      console.error(`unknown profile '${args[1]}'. available: ` + listProfiles().map((p) => p.name).join(", "));
      process.exit(1);
    }
    const dev = openHubDevice();
    const hub = new LinkSystemHub(dev);
    if (prof.palette && prof.palette.length > 0) {
      hub.setChannelColors(prof.palette);
      console.log(`applied combo profile '${prof.name}' (${prof.label}) speed=${prof.speed}%`);
    } else {
      hub.setColor(prof.r, prof.g, prof.b);
      console.log(`applied profile '${prof.name}' rgb(${prof.r},${prof.g},${prof.b}) speed=${prof.speed}%`);
    }
    hub.setSpeed(prof.speed);
    hub.disconnect(false);
    process.exit(0);
  }

  const dev = openHubDevice();
  const hub = new LinkSystemHub(dev);
  let restore = false;

  try {
    switch (cmd) {
      case "status": {
        const init = hub.initialize();
        restore = false;
        console.log(`Firmware: ${init.firmware}`);
        for (const d of init.devices) {
          console.log(`${d.name}\t${d.rpm} rpm\t${d.temperature} C\tleds=${d.ledChannels}`);
        }
        break;
      }
      case "color": {
        hub.initialize();
        const [r, g, b] = args[1] ? parseColorSpec(args[1]) : DEFAULT_COLOR;
        const ok = hub.setColor(r, g, b);
        console.log(ok ? `color set rgb(${r},${g},${b})` : "no leds present");
        break;
      }
      case "speed": {
        const pct = Number(args[1]);
        if (Number.isNaN(pct)) {
          usage();
          process.exit(1);
        }
        hub.initialize();
        hub.setSpeed(pct);
        console.log(`speed set to ${pct}%`);
        break;
      }
      default:
        usage();
        process.exit(1);
    }
  } finally {
    hub.disconnect(restore);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});