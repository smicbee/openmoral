// Shared helpers for the round-2 suites (e2e-extended2, e2e-multiuser, load-ws). Synthetic accounts only.
import fs from 'node:fs';
export const BASE = process.env.BASE;
export const HOST = new URL(BASE).host;
export const readCreds = (f) => Object.fromEntries(fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
export function counter() {
  const r = { pass: 0, fail: 0, errors: [], fails: [] };
  r.ok = (c, m) => { (c ? r.pass++ : r.fail++); if (!c) r.fails.push(m); console.log((c ? 'PASS ' : 'FAIL ') + m); };
  r.step = async (name, fn) => { try { await fn(); } catch (e) { r.ok(false, name + ' threw: ' + String(e.message).split('\n')[0]); } };
  return r;
}
// node-side HTTP with a session cookie
export async function nodeLogin(email, password) {
  const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw new Error('login failed ' + r.status); return r.headers.get('set-cookie').split(';')[0];
}
export const call = async (cookie, p, method = 'GET', body, extra = {}) => { const r = await fetch(BASE + '/api' + p, { method, headers: { cookie, origin: BASE, ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j, h: r.headers }; };
// registers a synthetic user through an invitation of the given workspace; returns {email, password, cookie, id}
export async function mkUser(ownerCookie, wsId, name) {
  const inv = await call(ownerCookie, '/invites', 'POST', { workspaceId: wsId }); if (!inv.j?.token) throw new Error('invite failed ' + inv.s);
  const email = `e2e-${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.invalid`; const password = 'Pw-' + Math.random().toString(36).slice(2) + '-x';
  const r = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ token: inv.j.token, name, email, password }) });
  if (!r.ok) throw new Error('register failed ' + r.status + ' ' + (await r.text())); const cookie = r.headers.get('set-cookie').split(';')[0]; const j = await r.json();
  return { email, password, cookie, id: j.user.id, name };
}
export async function visitorCookie(token, name) {
  const r = await fetch(BASE + '/api/visit/' + token, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ name }) });
  if (!r.ok) throw new Error('visit failed ' + r.status); return { cookie: r.headers.get('set-cookie').split(';')[0], id: (await r.json()).user.id, name };
}
// url form: also valid for host:port instances (a cookie domain cannot carry a port)
export const cookieObj = (cookie) => { const [name, ...v] = cookie.split('='); return { name, value: v.join('='), url: BASE, httpOnly: true, sameSite: 'Lax' }; };
export async function pageFor(browser, cookie, label, errors, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...opts }); if (cookie) await ctx.addCookies([cookieObj(cookie)]);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(label + ': ' + e.message)); p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? (globalThis.__prompt ?? 'x') : undefined)); p.label = label; return p;
}
export async function openMural(p, id) { await p.goto(BASE + '/m/' + id); await p.waitForSelector('.topbar', { timeout: 15000 }); await p.waitForFunction(() => window.__nm?.getState().status === 'live', null, { timeout: 15000 }); await p.waitForTimeout(250); }
export const state = (p) => p.evaluate(() => { const s = window.__nm.getState(); return { objects: s.objects, users: s.users, role: s.role, status: s.status, state: s.state, timer: s.timer, sessions: s.sessions, view: s.view, you: s.you }; });
// canonical hash of the visible board (ids + every field), independent of key order
export const boardHash = (p) => p.evaluate(async () => { const o = window.__nm.getState().objects; const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v); const s = JSON.stringify(Object.keys(o).sort().map((k) => canon(o[k]))); const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16) + ':' + Object.keys(o).length; });
export const commit = (p, ops) => p.evaluate((ops) => window.__nm.getState().commit(ops), ops);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 8000, step = 150) { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(step); } return v; }
