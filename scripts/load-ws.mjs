// Load probe: N headless WebSocket clients (distinct synthetic accounts) with a realistic mix of cursor moves, edits and
// short drags against the public URL for a few minutes. Measures op round trip (send -> ack) and fan-out latency
// (send -> received by another client), errors/throttling, and CPU/RSS of the openmoral service process.
// Usage: BASE=... ADMIN_FILE=<test owner creds> CLIENTS=24 DURATION=180 node scripts/load-ws.mjs [out.json]
import WebSocket from 'ws';
import fs from 'node:fs'; import os from 'node:os'; import { execSync } from 'node:child_process';
import { BASE, readCreds, nodeLogin, call, mkUser, sleep } from './lib2.mjs';
const N = +process.env.CLIENTS || 24, DUR = (+process.env.DURATION || 180) * 1000;
const owner = readCreds(process.env.ADMIN_FILE); const ck = await nodeLogin(owner.email, owner.password);
const wsId = (await call(ck, '/workspaces')).j.workspaces.find((w) => w.role === 'owner').id; const lobby = (await call(ck, '/workspaces', 'POST', { name: 'Load lobby' })).j.id;
const mid = (await call(ck, '/murals', 'POST', { wsId, title: 'Load probe' })).j.id;
const users = []; for (let i = 0; i < N; i++) { const u = await mkUser(ck, lobby, 'Load ' + i); await call(ck, `/murals/${mid}/members`, 'PUT', { userId: u.id, role: 'member' }); users.push(u); }
console.log(`${N} synthetic accounts ready`);
const pid = +execSync('systemctl --user show -p MainPID --value ' + (process.env.SERVICE_NAME || 'openmoral.service')).toString().trim(); const HZ = 100; const nproc = os.cpus().length;
const proc = () => { const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); const rss = +fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]; return { cpu: (+st[11] + +st[12]) / HZ, rss: rss / 1024 }; };
const samples = []; let last = { t: Date.now(), ...proc() }; const mon = setInterval(() => { const n = { t: Date.now(), ...proc() }; samples.push({ cpuPct: ((n.cpu - last.cpu) / ((n.t - last.t) / 1000)) * 100, rss: n.rss, load1: os.loadavg()[0] }); last = n; }, 2000);
const rtt = [], fan = [], stats = { sent: 0, acked: 0, throttled: 0, errors: 0, closes: 0, cursorsIn: 0, opsIn: 0 }; const sentAt = new Map();
const url = BASE.replace(/^http/, 'ws') + '/ws?mural=' + mid;
const clients = await Promise.all(users.map((u, i) => new Promise((res, rej) => {
  const s = new WebSocket(url, { headers: { cookie: u.cookie, origin: BASE } }); const c = { s, i, n: 0, acks: new Map(), objs: [] };
  s.on('open', () => res(c)); s.on('error', (e) => { stats.errors++; rej(e); }); s.on('close', (code) => { if (!c.closing) { stats.closes++; console.log('unexpected close', i, code); } });
  s.on('message', (raw) => { const m = JSON.parse(raw); const now = performance.now();
    if (m.t === 'ack') { const t = c.acks.get(m.n); if (t) { rtt.push(now - t); c.acks.delete(m.n); stats.acked++; } }
    else if (m.t === 'ops') { stats.opsIn++; for (const op of m.ops) { const k = op.op === 'add' ? op.obj.id : op.id + ':' + (op.patch?.mark || ''); const t = sentAt.get(k); if (t && m.from !== 'server') { fan.push(now - t); sentAt.delete(k); } } }
    else if (m.t === 'cursor') stats.cursorsIn++; else if (m.t === 'throttled') stats.throttled++; else if (m.t === 'error') stats.errors++; });
})));
console.log(`${clients.length} sockets open; running ${DUR / 1000}s`);
const sendOps = (c, ops, track) => { c.n++; c.acks.set(c.n, performance.now()); if (track) sentAt.set(track, performance.now()); c.s.send(JSON.stringify({ t: 'ops', n: c.n, ops })); stats.sent++; };
const end = Date.now() + DUR; let k = 0;
const loops = clients.map(async (c) => {
  let x = Math.random() * 2000, y = Math.random() * 1500; await sleep(Math.random() * 1000);
  while (Date.now() < end) {
    const r = Math.random();
    if (r < 0.55 || !c.objs.length) { const id = `L${c.i}-${k++}`; c.objs.push(id); sendOps(c, [{ op: 'add', obj: { id, type: 'sticky', x: x | 0, y: y | 0, w: 120, h: 120, color: '#FFF2A8', text: 'load ' + id, fs: 16, z: k } }], id); }
    else if (r < 0.9) { const id = c.objs[(Math.random() * c.objs.length) | 0]; const mark = 'm' + k++; sendOps(c, [{ op: 'set', id, patch: { text: 'edit ' + mark, mark } }], id + ':' + mark); }
    else { const id = c.objs[(Math.random() * c.objs.length) | 0]; for (let d = 0; d < 20; d++) { sendOps(c, [{ op: 'set', id, patch: { x: (x + d * 8) | 0, y: y | 0 } }]); c.s.send(JSON.stringify({ t: 'cursor', x: x + d * 8, y })); await sleep(50); } }
    // ~10 cursor updates per second between edits, roughly one edit per second
    for (let m = 0; m < 10; m++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; c.s.send(JSON.stringify({ t: 'cursor', x: x | 0, y: y | 0 })); await sleep(100); }
  }
});
await Promise.all(loops); await sleep(3000); clearInterval(mon);
for (const c of clients) { c.closing = true; c.s.close(); }
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(1) : null; };
const cpu = samples.map((s) => s.cpuPct), rss = samples.map((s) => s.rss);
const out = { clients: N, durationS: DUR / 1000, editsSent: stats.sent, editsAcked: stats.acked, editsPerSec: +(stats.sent / (DUR / 1000)).toFixed(1), unacked: stats.sent - stats.acked,
  rttMs: { p50: pct(rtt, 50), p95: pct(rtt, 95), p99: pct(rtt, 99), max: pct(rtt, 100) }, fanoutMs: { n: fan.length, p50: pct(fan, 50), p95: pct(fan, 95), p99: pct(fan, 99) },
  opsMessagesReceived: stats.opsIn, cursorMessagesReceived: stats.cursorsIn, throttledWarnings: stats.throttled, errors: stats.errors, unexpectedCloses: stats.closes,
  serviceCpuPct: { avg: +(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(1), max: +Math.max(...cpu).toFixed(1), note: `100% = one of ${nproc} cores` }, serviceRssMb: { start: +rss[0].toFixed(1), max: +Math.max(...rss).toFixed(1), end: +rss[rss.length - 1].toFixed(1) }, hostLoad1Max: +Math.max(...samples.map((s) => s.load1)).toFixed(2) };
console.log(JSON.stringify(out, null, 1)); if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
const objs = await call(ck, `/murals/${mid}`); void objs; await call(ck, `/murals/${mid}?permanent=1`, 'DELETE'); console.log('load mural deleted');
