// Click-everything audit: opens every editor menu / toolbar / format-bar button and records the visible effect,
// console errors and HTTP >= 400 responses. Usage: BASE=... ADMIN_FILE=<test owner creds> OUT=dir node scripts/audit-crawl.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const OUT = process.env.OUT || 'artifacts/audit'; fs.mkdirSync(OUT, { recursive: true });
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const browser = await launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage();
const errs = [], http = [], rows = []; let cur = '';
p.on('pageerror', (e) => errs.push(cur + ' :: ' + e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(cur + ' :: console ' + m.text().slice(0, 160)));
p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) http.push(cur + ' :: ' + r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, '')); });
const dialogs = []; p.on('dialog', async (d) => { dialogs.push(cur + ' :: ' + d.type() + ': ' + d.message()); await d.dismiss(); });
const downloads = []; p.on('download', (d) => downloads.push(cur + ' :: ' + d.suggestedFilename()));
await p.goto(BASE + '/'); await p.fill('input[name=email]', creds.email); await p.fill('input[name=password]', creds.password); await p.click('button.primary'); await p.waitForSelector('.dash');
const ws = await p.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => w.role === 'owner').id);
const mid = await p.evaluate(async (ws) => (await (await fetch('/api/murals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wsId: ws, title: 'Audit mural', template: 'retro' }) })).json()).id, ws);
const MURAL = BASE + '/m/' + mid;
await p.goto(MURAL); await p.waitForSelector('.topbar'); await p.waitForTimeout(800);
// seed one of each object type (re-seeded whenever a crawl step deleted something)
const seed = () => p.evaluate(() => {
  const E = window.__nm.getState(); const z = E.nextZ(); const id = (s) => 'au' + s;
  const objs = [
    { id: id('st'), type: 'sticky', x: 1500, y: 100, w: 138, h: 138, color: '#FFF09A', shape: 'square', text: 'Audit sticky', fs: 18, al: 'center', tc: '#20233a', z: z },
    { id: id('tx'), type: 'text', kind: 'heading', x: 1700, y: 100, w: 300, h: 48, text: 'Audit heading', fs: 32, b: true, al: 'left', tc: '#20233a', z: z + 1 },
    { id: id('sh'), type: 'shape', shape: 'rect', x: 1500, y: 300, w: 160, h: 120, fill: '#ffffff', stroke: '#20233a', sw: 2, text: 'Shape', fs: 16, al: 'center', tc: '#20233a', z: z + 2 },
    { id: id('ic'), type: 'icon', name: 'Star', x: 1700, y: 300, w: 64, h: 64, color: '#3E63DD', z: z + 3 },
    { id: id('ar'), type: 'area', kind: 'grid', x: 1500, y: 500, w: 520, h: 360, title: 'Grid area', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, tc: '#3b3d4f', cols: 3, rows: 3, z: -5 },
    { id: id('tb'), type: 'table', rows: 2, cols: 2, x: 2100, y: 100, w: 320, h: 104, cells: [['a', 'b'], ['c', 'd']], hdr: true, fill: '#ffffff', stroke: '#C9CBD6', fs: 16, z: z + 4 },
    { id: id('dr'), type: 'draw', x: 2100, y: 300, w: 100, h: 50, pts: [[0, 0], [50, 50], [100, 0]], color: '#20233a', sw: 4, z: z + 5 },
    { id: id('cn'), type: 'connector', x: 0, y: 0, w: 0, h: 0, a: { id: id('st'), anchor: 'auto' }, b: { id: id('sh'), anchor: 'auto' }, style: 'straight', head: 'arrow', tail: 'none', color: '#20233a', sw: 3, z: z + 6 },
  ];
  const missing = objs.filter((o) => !E.objects[o.id]); if (missing.length) E.commit(missing.map((obj) => ({ op: 'add', obj })), { undo: false });
});
await seed(); await p.waitForTimeout(500);
const state = async () => p.evaluate(() => ({ editing: window.__nm?.getState().editing, presenting: window.__nm?.getState().presenting, view: (({ x, y, z }) => [Math.round(x), Math.round(y), +z.toFixed(2)])(window.__nm?.getState().view || {}), composer: !!document.querySelector('.thread.composer'), findbar: !!document.querySelector('.find-bar'), titleInput: !!document.querySelector('.title-input'), privatePill: !!document.querySelector('.pill.private'), flags: ['snap', 'gridSnap', 'hideCursors', 'control'].filter((k) => window.__nm?.getState()[k]).join(','), minimap: !!document.querySelector('.minimap'), objHash: (() => { const t = JSON.stringify(window.__nm?.getState().objects || {}); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; })(), modal: [...document.querySelectorAll('.modal h3')].map((x) => x.textContent).join('|'), toast: document.querySelector('.toast')?.textContent || '', fly: document.querySelector('.flyout-head b')?.textContent || '', panel: document.querySelector('.side-panel h3, .panel h3, aside h3')?.textContent || '', banner: document.querySelector('.banner')?.textContent || '', url: location.pathname, tool: window.__nm?.getState().tool, n: Object.keys(window.__nm?.getState().objects || {}).length, sel: window.__nm?.getState().sel.length }));
const reset = async () => { for (let i = 0; i < 3; i++) await p.keyboard.press('Escape'); await p.evaluate(() => { document.querySelectorAll('.modal .icon-btn[aria-label=Close]').forEach((b) => b.click()); }); if (!p.url().includes('/m/' + mid)) { await p.goto(MURAL); await p.waitForSelector('.topbar'); await p.waitForTimeout(600); } await p.evaluate(() => { const E = window.__nm.getState(); if (E.control) E.send({ t: 'fx', kind: 'control', on: false }); window.__nm.setState({ tool: 'select', presenting: false, panel: null, editing: null, control: false, banner: null }); }); await seed(); await p.waitForTimeout(150); };
const record = async (area, label, before) => { await p.waitForTimeout(450); const after = await state(); const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k])).map((k) => `${k}=${JSON.stringify(after[k]).slice(0, 60)}`); rows.push({ area, label, effect: changed.join(' ; ') || 'NO VISIBLE EFFECT' }); };
async function crawlMenu(area, openFn) {
  cur = area + ' (open)'; await reset(); await openFn(); await p.waitForTimeout(250);
  const items = await p.$$eval('.menu:not(.submenu) > .menu-item', (els) => els.map((e) => ({ label: e.querySelector('.mi-label')?.textContent, dis: e.classList.contains('disabled'), sub: !!e.querySelector('svg.lucide-chevron-right') })));
  for (const it of items) {
    if (it.dis) { rows.push({ area, label: it.label, effect: 'disabled' }); continue; }
    if (it.sub) {
      await reset(); await openFn(); await p.waitForTimeout(200); await p.locator('.menu:not(.submenu) > .menu-item', { hasText: it.label }).first().hover(); await p.waitForTimeout(200);
      const subs = await p.$$eval('.submenu > .menu-item', (els) => els.map((e) => ({ label: e.querySelector('.mi-label')?.textContent, dis: e.classList.contains('disabled') })));
      for (const s of subs) {
        if (s.dis) { rows.push({ area, label: it.label + ' › ' + s.label, effect: 'disabled' }); continue; }
        cur = area + ' › ' + it.label + ' › ' + s.label; await reset(); await p.evaluate(() => window.__nm.getState().select(['aust', 'ausx', 'auic'].filter((i) => window.__nm.getState().objects[i])));
        if (area.startsWith('ctx-obj')) await p.evaluate(() => window.__nm.getState().select(['aust', 'aush', 'auic', 'autx'])); 
        await openFn(); await p.waitForTimeout(150); await p.locator('.menu:not(.submenu) > .menu-item', { hasText: it.label }).first().hover(); await p.waitForTimeout(150);
        const before = await state(); await p.locator('.submenu > .menu-item', { hasText: s.label }).first().click(); await record(area, it.label + ' › ' + s.label, before);
      }
      continue;
    }
    if (/Back to dashboard|Delete mural/.test(it.label)) { /* still click: dialogs auto-dismissed, navigation handled by reset */ }
    cur = area + ' › ' + it.label; await reset(); await openFn(); await p.waitForTimeout(150);
    const before = await state(); await p.locator('.menu:not(.submenu) > .menu-item', { hasText: it.label }).first().click(); await record(area, it.label, before);
  }
}
const safe = async (fn) => { try { await fn(); } catch (e) { rows.push({ area: cur, label: 'CRAWLER ERROR', effect: e.message.split('\n')[0] }); } };
const topBtn = (sel) => async () => { await p.click(sel); };
await safe(() => crawlMenu('mural-menu', topBtn('button[aria-label="Mural menu"]')));
await safe(() => crawlMenu('facilitate', topBtn('button.facilitate')));
await safe(() => crawlMenu('export', topBtn('.tb-right button:has-text("Export")')));
await safe(() => crawlMenu('help', topBtn('button[aria-label=Help]')));
await safe(() => crawlMenu('zoom', topBtn('.zoom-val')));
await safe(() => crawlMenu('ctx-empty', async () => { await p.evaluate(() => window.__nm.getState().fitAll()); await p.waitForTimeout(200); await p.mouse.click(1380, 120, { button: 'right' }); }));
await safe(() => crawlMenu('ctx-obj', async () => { await p.evaluate(() => { const E = window.__nm.getState(); E.select(['aust', 'aush', 'auic', 'autx']); }); const b = await p.locator('[data-id=aust]').boundingBox(); await p.mouse.click(b.x + 20, b.y + 20, { button: 'right' }); }));
// top-bar icon buttons
for (const lab of ['Undo', 'Redo', 'Activity log', 'Outline', 'Present', 'Comments', 'Find', 'Zoom out', 'Zoom in', 'Zoom to fit', 'Toggle mini-map']) {
  cur = 'topbar › ' + lab; await reset(); const b = p.locator(`button[aria-label="${lab}"]`).first(); if (!(await b.count())) { rows.push({ area: 'topbar', label: lab, effect: 'MISSING' }); continue; }
  if (await b.isDisabled()) { rows.push({ area: 'topbar', label: lab, effect: 'disabled' }); continue; } const before = await state(); await b.click(); await record('topbar', lab, before);
}
for (const lab of ['Share']) { cur = 'topbar › ' + lab; await reset(); const before = await state(); await p.click('.tb-right button.primary'); await record('topbar', lab, before); }
{ cur = 'topbar › avatars'; await reset(); const before = await state(); await p.click('button.avatars'); await record('topbar', 'Users (avatars)', before); }
// toolbar tools
const tools = await p.$$eval('nav.toolbar button.tool', (els) => els.map((e) => e.getAttribute('aria-label')));
for (const t of tools) { cur = 'toolbar › ' + t; await reset(); const before = await state(); await p.click(`nav.toolbar button[aria-label="${t}"]`); await record('toolbar', t, before); }
// format bar buttons per object type
for (const [id, kind] of [['aust', 'sticky'], ['autx', 'text'], ['aush', 'shape'], ['auic', 'icon'], ['auar', 'area'], ['autb', 'table'], ['audr', 'draw'], ['aucn', 'connector']]) {
  await reset(); await p.evaluate((id) => { const E = window.__nm.getState(); E.select([id]); E.zoomTo(window.__nm.getState().objects[id] && { x: 1300, y: 0, w: 1400, h: 1000 }); }, id); await p.waitForTimeout(250);
  const btns = await p.$$eval('.format-bar .fb-btn', (els) => els.map((e, i) => ({ i, t: e.getAttribute('title') || e.getAttribute('aria-label') || '?' })));
  if (!btns.length) rows.push({ area: 'format:' + kind, label: '(no format bar)', effect: 'MISSING' });
  for (const b of btns) {
    if (/Delete|More options/.test(b.t)) { rows.push({ area: 'format:' + kind, label: b.t, effect: 'skipped (covered elsewhere)' }); continue; }
    cur = 'format:' + kind + ' › ' + b.t; await reset(); await p.evaluate((id) => window.__nm.getState().select([id]), id); await p.waitForTimeout(150);
    const snap = await p.evaluate((id) => JSON.stringify(window.__nm.getState().objects[id]), id); const before = await state();
    const el = p.locator('.format-bar .fb-btn').nth(b.i); if (!(await el.count())) { rows.push({ area: 'format:' + kind, label: b.t, effect: 'vanished' }); continue; }
    try { await el.click({ timeout: 5000 }); } catch (e) { rows.push({ area: 'format:' + kind, label: b.t, effect: 'CLICK FAILED: ' + e.message.split('\n')[0] }); continue; } await p.waitForTimeout(300);
    const pop = await p.$$eval('.fb-pop button, .fb-pop label, .fb-menu .menu-item', (e) => e.length);
    if (pop) { const first = p.locator('.fb-pop button, .fb-menu .menu-item').nth(Math.min(1, pop - 1)); await first.click().catch(() => {}); }
    await p.waitForTimeout(300); const after = await p.evaluate((id) => JSON.stringify(window.__nm.getState().objects[id]), id);
    const st = await state(); const ch = after !== snap ? 'object changed' : ''; rows.push({ area: 'format:' + kind, label: b.t, effect: [ch, pop ? `popup(${pop})` : '', st.modal && 'modal=' + st.modal, st.toast && 'toast=' + st.toast, st.n !== before.n ? 'n=' + st.n : '', st.tool !== before.tool ? 'tool=' + st.tool : ''].filter(Boolean).join(' ; ') || 'NO VISIBLE EFFECT' });
    await p.evaluate(([id, s]) => { const E = window.__nm.getState(); if (E.objects[id]) E.commit([{ op: 'add', obj: JSON.parse(s) }]); }, [id, snap]);
  }
}
await p.screenshot({ path: OUT + '/audit-end.png' });
// dashboard crawl
await p.goto(BASE + '/'); await p.waitForSelector('.dash'); cur = 'dashboard';
const links = await p.$$eval('.dash nav a, .dash aside a, .side a', (els) => els.map((e) => e.textContent.trim()).filter(Boolean));
for (const l of [...new Set(links)]) { cur = 'dashboard › ' + l; await p.goto(BASE + '/'); await p.waitForSelector('.dash'); const loc = p.locator('a', { hasText: l }).first(); const before = await p.evaluate(() => location.pathname + '|' + document.querySelector('main h1, .dash h1')?.textContent); await loc.click().catch(() => {}); await p.waitForTimeout(600); const after = await p.evaluate(() => location.pathname + '|' + document.querySelector('main h1, .dash h1')?.textContent + '|' + [...document.querySelectorAll('.modal h3')].map((x) => x.textContent).join(',')); rows.push({ area: 'dashboard', label: l, effect: before === after ? 'NO VISIBLE EFFECT' : after }); await p.screenshot({ path: `${OUT}/dash-${l.replace(/\W+/g, '_')}.png` }); }
await p.evaluate(async (mid) => fetch('/api/murals/' + mid + '?permanent=1', { method: 'DELETE' }), mid);
fs.writeFileSync(OUT + '/audit.json', JSON.stringify({ rows, errs, http, dialogs, downloads }, null, 1));
for (const r of rows) console.log(`${r.area.padEnd(16)} | ${String(r.label).padEnd(44)} | ${r.effect}`);
console.log('\nERRORS', errs.length); errs.forEach((e) => console.log(' ', e)); console.log('HTTP>=400', http.length); http.forEach((e) => console.log(' ', e)); console.log('DIALOGS'); dialogs.forEach((e) => console.log(' ', e)); console.log('DOWNLOADS'); downloads.forEach((e) => console.log(' ', e));
await browser.close();
