// Performance probe: N stickies, programmatic pan frames and remote-cursor load. Usage: BASE=... ADMIN_FILE=... N=1000 node scripts/perf.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const N = +process.env.N || 1000;
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const browser = await launch(); const mk = async () => { const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.goto(BASE + '/'); await p.fill('input[name=email]', creds.email); await p.fill('input[name=password]', creds.password); await p.click('button.primary'); await p.waitForSelector('.dash'); return p; };
const a = await mk();
const ws = await a.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => w.role === 'owner').id);
const mid = await a.evaluate(async (ws) => (await (await fetch('/api/murals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wsId: ws, title: 'Perf mural' }) })).json()).id, ws);
await a.goto(BASE + '/m/' + mid); await a.waitForSelector('.topbar'); await a.waitForTimeout(800);
await a.evaluate((N) => { const E = window.__nm.getState(); const ops = []; for (let i = 0; i < N; i++) ops.push({ op: 'add', obj: { id: 'pf' + i, type: 'sticky', x: (i % 40) * 160, y: Math.floor(i / 40) * 160, w: 138, h: 138, color: '#FFF09A', shape: 'square', text: 'Idea number ' + i, fs: 18, al: 'center', tc: '#20233a', z: i } }); for (let i = 0; i < ops.length; i += 400) E.commit(ops.slice(i, i + 400), { undo: false }); }, N);
await a.waitForTimeout(1500); await a.evaluate(() => window.__nm.getState().fitAll()); await a.waitForTimeout(800);
const frames = (label) => a.evaluate(async (label) => { const E = window.__nm; const d = []; let t = performance.now(); for (let i = 0; i < 90; i++) { const v = E.getState().view; E.setState({ view: { ...v, x: v.x + 3 } }); await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); d.push(n - t); t = n; } d.sort((x, y) => x - y); return { label, avg: +(d.reduce((s, x) => s + x, 0) / d.length).toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), max: +d[d.length - 1].toFixed(1) }; }, label);
const r1 = await frames('pan, alone');
// second user moving the mouse continuously
const b = await mk(); await b.goto(BASE + '/m/' + mid); await b.waitForSelector('.topbar'); await b.waitForTimeout(1000);
let stop = false; const mover = (async () => { let i = 0; while (!stop) { await b.mouse.move(300 + (i % 600), 300 + (i % 200)); i += 7; await b.waitForTimeout(16); } })();
await a.waitForTimeout(500); const r2 = await frames('pan, remote cursor moving');
const r3 = await a.evaluate(async () => { const E = window.__nm; let n = 0; const t0 = performance.now(); const end = t0 + 2000; let last = t0; const d = []; while (performance.now() < end) { await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); d.push(now - last); last = now; n++; } d.sort((x, y) => x - y); return { label: 'idle with remote cursor (2s)', fps: +(n / 2).toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1) }; });
// drag one sticky via the real pointer path
const box = await a.locator('[data-id=pf0]').boundingBox(); const t0 = Date.now(); await a.mouse.move(box.x + 20, box.y + 20); await a.mouse.down(); for (let i = 0; i < 30; i++) await a.mouse.move(box.x + 20 + i * 4, box.y + 20 + i * 2); await a.mouse.up(); const r4 = { label: 'drag 30 moves (ms total)', ms: Date.now() - t0 };
stop = true; await mover;
console.log(JSON.stringify({ N, results: [r1, r2, r3, r4] }, null, 1));
await a.evaluate(async (mid) => fetch('/api/murals/' + mid + '?permanent=1', { method: 'DELETE' }), mid);
await browser.close();
