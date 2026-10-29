// VOLTINDER GUI — single-file control plane. bun scripts/gui.ts → localhost:8799
// Serves: live GPU cascade telemetry (nvidia-smi → GpuModel → curve duty),
// profile switching, curve selection, fixed-speed override — all wired to the
// daemon's live-command file (voltbinder-state.json), the same channel the
// tray icon uses. Zero dependencies beyond bun.

import { pollGpu, GpuModel } from "../src/gpu";
import { getCurve, curveNames, evaluateCurve } from "../src/curves";
import { listProfiles, getProfile } from "../src/profiles";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const STATE_FILE = process.env.VOLTBINDER_CMD_FILE ?? "C:/workspace/voltbinder/voltbinder-state.json";
const PORT = 8799;
const model = new GpuModel();

function readState(): Record<string, unknown> {
  try {
    return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
  } catch { return {}; }
}

function writeState(patch: Record<string, unknown>): void {
  const next = { ...readState(), ...patch, _ts: Date.now() };
  writeFileSync(STATE_FILE, JSON.stringify(next, null, 1));
  console.log(`[${new Date().toISOString().slice(11, 19)}] state ← ${JSON.stringify(patch)}`);
}

const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>voltbinder control</title>
<style>
  :root { color-scheme: dark; }
  body { font-family: "Segoe UI", system-ui, sans-serif; background: #0a0e14; color: #c9d1d9; margin: 0; padding: 2rem; }
  h1 { color: #32ff88; font-size: 1.4rem; margin: 0 0 .2rem; }
  .sub { color: #6a737d; font-size: .8rem; margin-bottom: 1.5rem; }
  .card { background: #11161f; border: 1px solid #1f2733; border-radius: 10px; padding: 1.2rem; margin-bottom: 1rem; }
  .big { font-size: 2.6rem; font-weight: 700; color: #00ffcc; font-variant-numeric: tabular-nums; }
  .row { display: flex; gap: 2rem; flex-wrap: wrap; }
  .stat .label { color: #6a737d; font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; }
  .bar { height: 10px; background: #1f2733; border-radius: 5px; overflow: hidden; margin-top: .4rem; width: 260px; }
  .bar > div { height: 100%; background: linear-gradient(90deg, #00c8ff, #32ff88); transition: width .4s; }
  button { background: #1f2733; color: #c9d1d9; border: 1px solid #2f3b4c; border-radius: 6px; padding: .45rem .9rem; cursor: pointer; font-size: .85rem; }
  button:hover { background: #2f3b4c; border-color: #32ff88; }
  button.active { background: #12331f; border-color: #32ff88; color: #32ff88; }
  .grid { display: flex; gap: .5rem; flex-wrap: wrap; }
  input[type=range] { width: 220px; accent-color: #32ff88; }
  .warn { color: #ff9b00; font-size: .75rem; }
</style></head><body>
<h1>⚡ voltbinder control</h1>
<div class="sub">iCUE LINK hub keep-alive · GPU cascade thermal model · localhost only</div>

<div class="card"><div class="row">
  <div class="stat"><div class="label">GPU die (EMA)</div><div class="big" id="die">—</div><div class="bar"><div id="dieBar"></div></div></div>
  <div class="stat"><div class="label">GPU util</div><div class="big" id="util">—</div><div class="bar"><div id="utilBar"></div></div></div>
  <div class="stat"><div class="label">effective loop temp</div><div class="big" id="eff">—</div><div class="bar"><div id="effBar"></div></div></div>
  <div class="stat"><div class="label">curve duty</div><div class="big" id="duty">—</div><div class="bar"><div id="dutyBar"></div></div></div>
</div></div>

<div class="card"><b>Profile</b><br><br><div class="grid" id="profiles"></div>
  <div class="warn" id="profWarn"></div></div>

<div class="card"><b>Curve</b><br><br><div class="grid" id="curves"></div></div>

<div class="card"><b>Fixed fan speed override</b><br><br>
  <input type="range" id="speed" min="40" max="100" value="60">
  <span id="speedVal" style="font-variant-numeric:tabular-nums">60%</span>
  <button onclick="setSpeed()">Apply</button>
  <button onclick="clearOverride()">Clear override (back to curve)</button>
</div>

<script>
let curCurve = null, curProfile = null;
async function tick() {
  const t = await (await fetch('/api/telemetry')).json();
  for (const [id, v, max] of [['die', t.dieC, 90], ['util', t.utilPct, 100], ['eff', t.effC, 90], ['duty', t.duty, 100]]) {
    document.getElementById(id).textContent = (v == null ? '—' : v.toFixed ? v.toFixed(1) : v) + (id === 'die' ? '°C' : id === 'eff' ? '°C' : id === 'util' ? '%' : '%');
    document.getElementById(id + 'Bar').style.width = Math.min(100, (v ?? 0) / max * 100) + '%';
  }
  document.getElementById('eff').style.color = t.boostC > 0 ? '#ff9b00' : '#00ffcc';
  document.getElementById('profWarn').textContent = t.daemonRunning ? '' : '⚠ daemon not detected — apply buttons write state file; start daemon with --gpu';
  setTimeout(tick, 1000);
}
async function load() {
  const p = await (await fetch('/api/profiles')).json();
  document.getElementById('profiles').innerHTML = p.names.map(n =>
    \`<button id="pr-\${n}" onclick="setProfile('\${n}')">\${n}</button>\`).join('');
  const c = await (await fetch('/api/curves')).json();
  document.getElementById('curves').innerHTML = c.names.map(n =>
    \`<button id="cu-\${n}" onclick="setCurve('\${n}')">\${n}</button>\`).join('');
  tick();
}
async function setProfile(n) {
  await fetch('/api/profile', { method: 'POST', body: JSON.stringify({ profile: n }) });
  document.querySelectorAll('#profiles button').forEach(b => b.classList.remove('active'));
  document.getElementById('pr-' + n).classList.add('active');
}
async function setCurve(n) {
  await fetch('/api/curve', { method: 'POST', body: JSON.stringify({ curve: n }) });
  document.querySelectorAll('#curves button').forEach(b => b.classList.remove('active'));
  document.getElementById('cu-' + n).classList.add('active');
}
async function setSpeed() {
  const v = +document.getElementById('speed').value;
  document.getElementById('speedVal').textContent = v + '%';
  await fetch('/api/speed', { method: 'POST', body: JSON.stringify({ speed: v }) });
}
async function clearOverride() {
  await fetch('/api/clear', { method: 'POST' });
  document.getElementById('speedVal').textContent = 'cleared';
}
document.getElementById('speed').oninput = e => document.getElementById('speedVal').textContent = e.target.value + '%';
load();
</script></body></html>`;

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === "/gui") return new Response(html, { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/api/telemetry") {
      const s = await pollGpu();
      if (s) model.update(s);
      const st = readState();
      const curve = getCurve(String(st.curve ?? "balanced"));
      const eff = model.hasData ? model.effectiveTempC(30) : 30;
      return Response.json({
        dieC: model.hasData ? model.dieTempC : null,
        utilPct: model.hasData ? model.utilization : null,
        effC: model.hasData ? eff : null,
        boostC: model.loadBoostC(),
        duty: curve ? evaluateCurve(curve, eff) : null,
        daemonRunning: existsSync(STATE_FILE),
      });
    }
    if (url.pathname === "/api/profiles") return Response.json({ names: listProfiles().map((p) => p.name) });
    if (url.pathname === "/api/curves") return Response.json({ names: curveNames() });
    if (url.pathname === "/api/profile" && req.method === "POST") {
      const { profile } = await req.json() as { profile: string };
      if (!getProfile(profile)) return new Response("unknown profile", { status: 400 });
      writeState({ profile, curve: null, speed: null }); // profile wins
      return Response.json({ ok: true });
    }
    if (url.pathname === "/api/curve" && req.method === "POST") {
      const { curve } = await req.json() as { curve: string };
      if (!getCurve(curve)) return new Response("unknown curve", { status: 400 });
      writeState({ curve }); // curve override, daemon evaluates live
      return Response.json({ ok: true });
    }
    if (url.pathname === "/api/speed" && req.method === "POST") {
      const { speed } = await req.json() as { speed: number };
      const v = Math.max(40, Math.min(100, Math.round(speed)));
      writeState({ speed: v, curve: null });
      return Response.json({ ok: true, speed: v });
    }
    if (url.pathname === "/api/clear" && req.method === "POST") {
      writeState({ speed: null, curve: null, profile: null });
      return Response.json({ ok: true });
    }
    return new Response("404", { status: 404 });
  },
});

console.log(`voltbinder GUI → http://localhost:${PORT}  (state file: ${STATE_FILE})`);
