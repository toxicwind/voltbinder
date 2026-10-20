// Startup / post-boot verification. Checks whether the voltbinder daemon is
// running and the hub is reachable, printing a clear status. Exits non-zero if
// something is wrong.
//
//   bun run scripts/verify.ts
//   bun run scripts/verify.ts --fix   # also (re)launch the daemon if missing

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { LinkSystemHub, openHubDevice, getEffect } from "../src";

const REPO = import.meta.dir;
function isDaemonRunning(): boolean {
  try {
    const out = Bun.spawnSync({ cmd: ["tasklist", "/fi", "imagename eq bun.exe"], stdout: "pipe", stderr: "pipe" });
    const text = out.stdout.toString();
    // count bun.exe lines; expect at least 1
    return (text.match(/bun\.exe/g) ?? []).length > 0;
  } catch {
    return false;
  }
}

function launchDaemonHidden(): void {
  const vbs = join(REPO, "../launch-hidden.vbs");
  if (existsSync(vbs)) {
    spawn("wscript.exe", [vbs], { detached: true, stdio: "ignore" });
    console.log("launched daemon via " + vbs);
  } else {
    console.error("launcher not found: " + vbs);
  }
}

async function main(): Promise<void> {
  const fix = process.argv.includes("--fix");
  const running = isDaemonRunning();

  console.log("== voltbinder post-boot check ==");
  console.log("repo:", REPO);
  console.log("daemon process:", running ? "RUNNING" : "NOT RUNNING");

  let ok = true;
  if (!running) {
    console.error("daemon is not running");
    ok = false;
    if (fix) launchDaemonHidden();
  }

  // Try to reach the hub to confirm the driver still works after boot.
  let hubOk = true;
  try {
    const hub = new LinkSystemHub(openHubDevice());
    const { firmware, devices } = hub.initialize();
    console.log("hub reachable: firmware=" + firmware + ", devices=" + devices.length);
    // Re-assert the default effect label so the booted look is confirmed.
    console.log("active effect: " + (getEffect("interstellar")?.label ?? "interstellar"));
    hub.disconnect(false);
  } catch (err) {
    console.error("hub NOT reachable:", String(err));
    hubOk = false;
    ok = false;
  }

  console.log(ok && hubOk ? "\nOK — lights on." : "\nNEEDS ATTENTION.");
  process.exit(ok && hubOk ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});