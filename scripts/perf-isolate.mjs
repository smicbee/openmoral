// Isolates pan cost: React path vs direct DOM transform vs hidden objects. Usage: BASE=... ADMIN_FILE=... N=1000 node scripts/perf-isolate.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const N = +process.env.N || 1000;
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const browser = await launch(); const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const a = await c.newPage();
await a.goto(BASE + '/'); await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
const ws = await a.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => w.role === 'owner').id);
const mid = await a.evaluate(async (ws) => (await (await fetch('/api/murals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wsId: ws, title: 'Perf iso' }) })).json()).id, ws);
await a.goto(BASE + '/m/' + mid); await a.waitForSelector('.topbar'); await a.waitForTimeout(800);
await a.evaluate((N) => { const E = window.__nm.getState(); const ops = []; for (let i = 0; i < N; i++) ops.push({ op: 'add', obj: { id: 'pf' + i, type: 'sticky', x: (i % 40) * 160, y: Math.floor(i / 40) * 160, w: 138, h: 138, color: '#FFF09A', shape: 'square', text: 'Idea number ' + i, fs: 18, al: 'center', tc: '#20233a', z: i } }); for (let i = 0; i < ops.length; i += 400) E.commit(ops.slice(i, i + 400), { undo: false }); }, N);
await a.waitForTimeout(1500); await a.evaluate(() => window.__nm.getState().fitAll()); await a.waitForTimeout(800);
const run = (mode) => a.evaluate(async (mode) => { const E = window.__nm; const w = document.querySelector('.world'); const vp = document.getElementById('viewport'); const d = []; const r = []; let t = performance.now(); let v = { ...E.getState().view };
  for (let i = 0; i < 60; i++) { v = { ...v, x: v.x + 3 }; const t0 = performance.now(); if (mode === 'dom') { w.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`; vp.style.backgroundPosition = `${v.x}px ${v.y}px`; } else E.setState({ view: v }); r.push(performance.now() - t0); await new Promise((res) => requestAnimationFrame(res)); const n = performance.now(); d.push(n - t); t = n; }
  d.sort((x, y) => x - y); r.sort((x, y) => x - y); return { mode, frameAvg: +(d.reduce((s, x) => s + x, 0) / d.length).toFixed(1), frameP95: +d[57].toFixed(1), syncAvg: +(r.reduce((s, x) => s + x, 0) / r.length).toFixed(2) }; }, mode);
const out = [];
for (let k = 0; k < 2; k++) { out.push(await run('react')); out.push(await run('dom')); }
await a.addStyleTag({ content: '.world .obj{display:none}' }); out.push(await run('react-hidden')); out.push(await run('dom-hidden'));
console.log(JSON.stringify(out));
await a.evaluate(async (mid) => fetch('/api/murals/' + mid + '?permanent=1', { method: 'DELETE' }), mid); await browser.close();
