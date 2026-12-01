// Shared helpers for the effect-based audit suites (scripts/e2e-audit-*.mjs).
// Every check drives the UI like a person (clicks, keys, drags, menus) and then asserts the *result*:
// object state in the store of the acting client, the same state on a second live client, the DOM, and
// after a reload. Synthetic accounts only (*@example.invalid).
//
// Env: BASE, OWNER_FILE (non-admin synthetic owner, testenv setup), ADMIN2_FILE (synthetic admin, testenv setup --admin;
// only used server-side to create invitation-less helper accounts), SHOTS (screenshot dir).
import fs from 'node:fs';
import { launch } from './pw.mjs';
import { BASE, HOST, readCreds, nodeLogin, call, sleep, until } from './lib2.mjs';
export { BASE, readCreds, nodeLogin, call, sleep, until, launch };

// on a thrown step, keep a screenshot of every open page (artifacts/audit/fail-<suite>-<step>-<page>.png)
async function failShots(suite, name) {
  const out = process.env.SHOTS || 'artifacts/audit'; fs.mkdirSync(out, { recursive: true }); const slug = name.toLowerCase().replace(/\W+/g, '-').slice(0, 40);
  for (const c of globalThis.__auditBrowser?.contexts() || []) for (const p of c.pages()) await p.screenshot({ path: `${out}/fail-${suite}-${slug}-${p.label || 'page'}.png` }).catch(() => {});
}
export function counter(suite) {
  const r = { pass: 0, fail: 0, fails: [], log: [], suite };
  r.ok = (c, m) => { (c ? r.pass++ : r.fail++); if (!c) r.fails.push(m); const line = (c ? 'PASS ' : 'FAIL ') + m; r.log.push(line); console.log(line); return !!c; };
  r.step = async (name, fn) => { try { await fn(); } catch (e) { r.ok(false, name + ' threw: ' + String(e.message).split('\n')[0]); console.log('   ' + String(e.message).split('\n').slice(1, 12).join('\n   ')); await failShots(suite, name); } };
  r.done = (errors, http) => {
    const realErr = errors.filter((e) => !/ResizeObserver/.test(e)); r.ok(!realErr.length, 'no page/console errors' + (realErr.length ? ': ' + realErr.slice(0, 4).join(' | ') : ''));
    const badHttp = http.filter((h) => !h.expected); r.ok(!badHttp.length, 'no unexpected 4xx/5xx' + (badHttp.length ? ': ' + badHttp.slice(0, 6).map((h) => `${h.status} ${h.method} ${h.url}`).join(' | ') : ''));
    console.log(`\n${suite}: ${r.pass} passed, ${r.fail} failed`); if (r.fail) console.log('FAILED:\n - ' + r.fails.join('\n - '));
    const out = process.env.SHOTS || 'artifacts/audit'; fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(`${out}/${suite}.json`, JSON.stringify({ pass: r.pass, fail: r.fail, fails: r.fails, log: r.log, errors, http }, null, 1));
    return r.fail ? 1 : 0;
  };
  return r;
}

// one browser context per person; collects page errors, console errors and every same-origin HTTP status >= 400
export async function person(browser, cookie, label, sink, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, acceptDownloads: true, hasTouch: !!opts.mobile, isMobile: !!opts.mobile, deviceScaleFactor: opts.mobile ? 2 : 1, permissions: ['clipboard-read', 'clipboard-write'] });
  if (cookie) { const [name, ...v] = cookie.split('='); await ctx.addCookies([{ name, value: v.join('='), url: BASE, httpOnly: true, sameSite: 'Lax' }]); } // url form also works for host:port
  const p = await ctx.newPage(); p.label = label;
  p.on('pageerror', (e) => sink.errors.push(label + ': ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) sink.errors.push(label + ' console: ' + m.text().slice(0, 200)); });
  p.on('response', (r) => { try { const u = new URL(r.url()); if (u.host === HOST && r.status() >= 400) sink.http.push({ who: label, status: r.status(), method: r.request().method(), url: u.pathname + u.search, expected: !!p.expectHttp?.(r.status(), u.pathname) }); } catch {} });
  p.on('dialog', (d) => { const v = p.nextPrompt; p.nextPrompt = undefined; d.type() === 'prompt' ? d.accept(v ?? 'x') : d.type() === 'confirm' ? (p.rejectConfirm ? d.dismiss() : d.accept()) : d.accept(); });
  return p;
}
export async function openMural(p, id) {
  await p.goto(BASE + '/m/' + id); await p.waitForSelector('#viewport', { timeout: 15000 });
  await p.waitForFunction(() => window.__nm?.getState().status === 'live' && !!window.__nm.getState().you, null, { timeout: 15000 }); await p.waitForTimeout(250);
}
export const st = (p) => p.evaluate(() => { const s = window.__nm.getState(); return { status: s.status, objects: s.objects, sel: s.sel, tool: s.tool, editing: s.editing, view: s.view, role: s.role, state: s.state, timer: s.timer, sessions: s.sessions, comments: s.comments, users: s.users, you: s.you, following: s.following, presenting: s.presenting, presentIdx: s.presentIdx, undo: s.undoS.length, redo: s.redoS.length, banner: s.banner, toast: s.toast, panel: s.panel, laser: s.laser, title: s.title }; });
export const objs = async (p) => (await st(p)).objects;
export const obj = async (p, id) => (await objs(p))[id];
export const ids = async (p) => Object.keys(await objs(p));
// ids that are new compared to a snapshot of ids
export const added = async (p, before) => { const o = await objs(p); return Object.values(o).filter((x) => !before.includes(x.id)); };
// put the camera at a known place: world (wx, wy) is drawn at viewport pixel (0,0) * zoom z
export const cam = (p, x = 0, y = 0, z = 1) => p.evaluate(([x, y, z]) => window.__nm.setState({ view: { x, y, z }, following: null }), [x, y, z]);
// world -> page coordinates (for mouse actions)
export async function scr(p, wx, wy) { return p.evaluate(([wx, wy]) => { const s = window.__nm.getState(); const r = document.getElementById('viewport').getBoundingClientRect(); return { x: r.left + s.view.x + wx * s.view.z, y: r.top + s.view.y + wy * s.view.z }; }, [wx, wy]); }
// mouse.click has no modifiers option: hold them on the keyboard like a person would
export async function clickW(p, wx, wy, opts = {}) { const s = await scr(p, wx, wy); const { modifiers = [], ...o } = opts; for (const k of modifiers) await p.keyboard.down(k); await p.mouse.click(s.x, s.y, o); for (const k of modifiers) await p.keyboard.up(k); }
export async function dragW(p, a, b, opts = {}) { const s = await scr(p, a.x, a.y), e = await scr(p, b.x, b.y); if (opts.mods) for (const k of opts.mods) await p.keyboard.down(k); await p.mouse.move(s.x, s.y); await p.mouse.down(); await p.mouse.move(e.x, e.y, { steps: opts.steps || 10 }); await p.mouse.up(); if (opts.mods) for (const k of opts.mods) await p.keyboard.up(k); }
export const center = (o) => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
export const tool = (p, label) => p.click(`nav.toolbar button[aria-label="${label}"]`);
export const fb = (p, title) => p.click(`.format-bar button[title="${title}"]`);
export async function menuPick(p, ...path) { // .menu → item → submenu item
  let scope = '.menu'; for (let i = 0; i < path.length; i++) { const it = p.locator(`${i ? '.submenu' : scope} > .menu-item`, { hasText: path[i] }).first(); if (i < path.length - 1) { await it.hover(); await it.click(); } else await it.click(); }
}
export const select = (p, list) => p.evaluate((l) => window.__nm.getState().select(l), list);
export const commit = (p, ops) => p.evaluate((ops) => window.__nm.getState().commit(ops), ops);
// canonical board hash (visible objects) – equal hashes on two clients = converged
export const boardHash = (p) => p.evaluate(async () => { const o = window.__nm.getState().objects; const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => k !== '_pv').sort().map((k) => [k, canon(v[k])])) : v); const s = JSON.stringify(Object.keys(o).sort().map((k) => canon(o[k]))); const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16) + ':' + Object.keys(o).length; });
export async function converged(a, b, ms = 6000) { return until(async () => (await boardHash(a)) === (await boardHash(b)), ms); }
export async function setup(browserLabel = 'audit') {
  const owner = readCreds(process.env.OWNER_FILE || process.env.ADMIN_FILE); const ownerCookie = await nodeLogin(owner.email, owner.password);
  const adm = process.env.ADMIN2_FILE ? readCreds(process.env.ADMIN2_FILE) : null; const adminCookie = adm ? await nodeLogin(adm.email, adm.password) : null;
  const ws = (await call(ownerCookie, '/workspaces')).j.workspaces.find((w) => w.role === 'owner').id;
  const browser = await launch(); globalThis.__auditBrowser = browser; return { owner, ownerCookie, adminCookie, ws, browser };
}
// a synthetic account; inWs = member of the owner's workspace (=> member role on all its murals)
export async function account(env, name, inWs = false) {
  const issuer = inWs ? env.ownerCookie : env.adminCookie; if (!issuer) throw new Error('ADMIN2_FILE needed for accounts outside the workspace');
  const inv = await call(issuer, '/invites', 'POST', { workspaceId: inWs ? env.ws : null }); if (!inv.j?.token) throw new Error('invite failed ' + inv.s);
  const email = `e2e-audit-${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.invalid`; const password = 'Pw-' + Math.random().toString(36).slice(2) + '-x';
  const r = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ token: inv.j.token, name, email, password }) });
  if (!r.ok) throw new Error('register failed ' + r.status); const cookie = r.headers.get('set-cookie').split(';')[0]; const j = await r.json();
  return { email, password, cookie, id: j.user.id, name };
}
export async function newMural(env, title, objects) {
  const id = (await call(env.ownerCookie, '/murals', 'POST', { title, wsId: env.ws })).j.id;
  return id;
}
export const purge = (env, id) => call(env.ownerCookie, `/murals/${id}?permanent=1`, 'DELETE');
// tiny PNG (solid colour, w x h) without dependencies
import zlib from 'node:zlib';
export function png(w, h, rgb = [62, 99, 221]) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
