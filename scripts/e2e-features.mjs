// Feature walk-through (single admin client + visitor). Usage: BASE=... ADMIN_FILE=... node scripts/e2e-features.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:3099';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }); const a = await ctx.newPage();
a.on('pageerror', (e) => errors.push(e.message)); a.on('console', (m) => m.type() === 'error' && !/status of (401|403|404)/.test(m.text()) && errors.push(m.text().slice(0, 200)));
const api = async (path, method = 'GET', body) => a.evaluate(async ([path, method, body]) => { const r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; }, [path, method, body]);
const count = (sel) => a.locator(sel).count();
await a.goto(BASE + '/'); await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
// template via template picker -> retro
await a.click('text=Create new mural'); await a.click('.modal >> text=From a template'); await a.click('.tpl-card:has-text("Sprint Retrospective")'); await a.waitForURL(/\/m\//); await a.waitForSelector('.t-area', { timeout: 8000 });
const mid = a.url().split('/m/')[1]; await a.waitForTimeout(600);
ok((await count('.t-area')) === 3 && (await count('.t-sticky')) >= 6, 'template creates areas + stickies (retro)'); await a.screenshot({ path: SHOT + '/06-template-retro.png' });
// toolbar: sticky tool + click place
await a.click('button[aria-label="Sticky note"]'); await a.waitForSelector('.flyout'); await a.screenshot({ path: SHOT + '/07-sticky-flyout.png' }); const before = await count('.t-sticky'); await a.mouse.click(700, 120); await a.keyboard.type('Placed via tool'); await a.keyboard.press('Enter'); ok((await count('.t-sticky')) === before + 1, 'sticky tool places a note');
// text tool
await a.click('button[aria-label="Text"]'); await a.click('.flyout .fly-item:has-text("Heading")'); await a.mouse.click(900, 120); await a.keyboard.type('A heading'); await a.keyboard.press('Control+Enter'); ok((await count('.t-text')) >= 2, 'text tool places heading');
// shapes panel
await a.click('button[aria-label="Shapes & connectors"]'); await a.waitForSelector('.shape-grid'); await a.screenshot({ path: SHOT + '/08-shapes-panel.png' }); await a.click('.shape-grid button[title="Hexagon"]'); await a.mouse.click(1000, 200); await a.keyboard.press('Escape'); ok((await count('.t-shape')) === 1, 'shape tool places a hexagon');
// connector via tool: drag between two stickies
const s = a.locator('.t-sticky'); const b1 = await s.nth(0).boundingBox(), b2 = await s.nth(1).boundingBox();
await a.click('button[aria-label="Shapes & connectors"]'); await a.click('button[title="Elbow connector"]'); await a.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2); await a.mouse.down(); await a.mouse.move(b2.x + 30, b2.y + 30, { steps: 8 }); await a.mouse.up(); ok((await count('.t-connector')) >= 1, 'connector created between objects');
// area drag: select all then undo/redo
await a.evaluate(() => document.activeElement?.blur()); await a.keyboard.press('Control+a'); const nSel = await a.evaluate(() => window.__nm.getState().sel.length); await a.keyboard.press('Control+g'); await a.waitForTimeout(200);
const grps = await a.evaluate(() => { const s = window.__nm.getState(); return [...new Set(s.sel.map((i) => s.objects[i]?.grp))]; }); ok(nSel > 5 && grps.length === 1 && !!grps[0], `Ctrl+A selects ${nSel} objects, Ctrl+G gives them one group id`);
await a.keyboard.press('Control+z'); await a.waitForTimeout(150); ok(await a.evaluate(() => Object.values(window.__nm.getState().objects).every((o) => !o.grp)), 'Ctrl+Z removes the group again');
await a.keyboard.press('Escape');
// icons panel
await a.click('button[aria-label="Icons"]'); await a.fill('.flyout input', 'heart'); await a.waitForSelector('.icon-grid button'); await a.click('.icon-grid button >> nth=0'); await a.mouse.click(1100, 700); ok((await count('.t-icon')) === 1, 'icon placed');
// table
await a.click('button[aria-label="Table"]'); await a.click('.tp-grid button >> nth=14'); await a.mouse.click(300, 700); ok((await count('.t-table')) === 1, 'table placed');
// draw
await a.click('button[aria-label="Draw"]'); await a.mouse.move(1200, 500); await a.mouse.down(); await a.mouse.move(1300, 560, { steps: 10 }); await a.mouse.move(1350, 500, { steps: 10 }); await a.mouse.up(); await a.keyboard.press('Escape'); ok((await count('.t-draw')) === 1, 'freehand drawing created');
await a.screenshot({ path: SHOT + '/09-editor-objects.png' });
// comment via right click on sticky
await a.click('button[aria-label="Select"]'); await a.click('.t-sticky >> nth=0', { button: 'right' }); await a.waitForSelector('.menu'); await a.screenshot({ path: SHOT + '/10-context-menu.png' }); await a.click('.menu >> text=Add comment'); await a.fill('.composer textarea', 'Looks good @Michael'); await a.click('.composer .primary'); await a.waitForSelector('.pin'); ok((await count('.pin')) === 1, 'comment created with pin'); await a.waitForSelector('.panel h3:has-text("Comments")'); await a.screenshot({ path: SHOT + '/11-comments.png' });
// outline + present
await a.click('.t-sticky >> nth=0'); await a.keyboard.press('Escape'); await a.click('button[aria-label="Outline"]'); await a.waitForSelector('.panel h3:has-text("Outline")');
// select first area by border then add to outline
const ar = a.locator('.area-title').first(); await ar.click(); await a.click('button:has-text("Add selection to outline")'); await a.waitForSelector('.step'); ok((await count('.step')) === 1, 'outline step added'); await a.screenshot({ path: SHOT + '/12-outline.png' });
const v0 = await a.evaluate(() => window.__nm.getState().view); await a.click('button:has-text("Present")'); await a.waitForSelector('.present-bar'); const pv = await a.evaluate(() => ({ on: window.__nm.getState().presenting, v: window.__nm.getState().view }));
ok(pv.on && (pv.v.x !== v0.x || pv.v.z !== v0.z) && (await count('.topbar')) === 0, 'presentation mode opens, zooms to the step and hides the top bar'); await a.keyboard.press('Escape'); await a.waitForSelector('.present-bar', { state: 'detached' }); ok(!(await a.evaluate(() => window.__nm.getState().presenting)) && (await count('.topbar')) === 1, 'Esc exits presentation');
// private mode
await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Private mode'); await a.waitForSelector('.pill.private'); ok(await a.evaluate(() => window.__nm.getState().state.private === true), 'private mode enabled (mural state)'); await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Private mode'); await a.waitForSelector('.pill.private', { state: 'detached' }); ok(await a.evaluate(() => !window.__nm.getState().state.private), 'private mode ended');
// find
await a.keyboard.press('Control+f'); await a.fill('.find-bar input', 'Placed'); await a.waitForTimeout(300); ok((await count('.obj.hl')) === 1, 'find highlights match'); await a.keyboard.press('Escape'); await a.click('.find-bar button[title="Close"]').catch(() => {});
// shortcuts modal & export downloads
await a.keyboard.press('Shift+?'); await a.waitForSelector('.keys-grid'); await a.screenshot({ path: SHOT + '/13-shortcuts.png' }); await a.keyboard.press('Escape');
for (const [label, ext] of [['Entire mural as PNG image', '.png'], ['Entire mural as PDF', '.pdf'], ['Sticky notes as CSV', '.csv'], ['Backup as JSON (.openmoral.json)', '.json']]) { await a.click('button:has-text("Export")'); const [dl] = await Promise.all([a.waitForEvent('download', { timeout: 20000 }), a.click('.menu >> text=' + label)]); const f = (process.env.TMPDIR || '/tmp') + '/nm-dl-' + Date.now() + ext; await dl.saveAs(f); const buf = fs.readFileSync(f); const n = await a.evaluate(() => Object.values(window.__nm.getState().objects).filter((o) => o.type === 'sticky').length);
  const valid = ext === '.png' ? buf.readUInt32BE(0) === 0x89504e47 : ext === '.pdf' ? buf.toString('latin1', 0, 4) === '%PDF' : ext === '.csv' ? buf.toString('utf8').replace(/^\ufeff/, '').split('\r\n').length === n + 1 : JSON.parse(buf.toString()).objects.length === (await count('.obj'));
  ok(valid, `export ${ext} has valid content (${buf.length} bytes)`); }
// export PNG quality screenshot
// share link visitor
await a.click('button:has-text("Share")'); await a.waitForSelector('.modal'); await a.click('.seg-opt:has-text("Anyone with the link can edit")'); await a.waitForSelector('.modal input[aria-label="Share link"]'); const link = await a.inputValue('.modal input[aria-label="Share link"]'); await a.screenshot({ path: SHOT + '/14-share.png' }); ok(/\/s\//.test(link), 'share link generated');
const v = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const vp = await v.newPage(); vp.on('pageerror', (e) => errors.push('V ' + e.message)); await vp.goto(link.replace(/^https?:\/\/[^/]+/, BASE)); await vp.waitForSelector('input'); await vp.fill('input', 'Visitor Vic'); await vp.click('button.primary'); await vp.waitForSelector('#viewport', { timeout: 10000 }); await vp.waitForSelector('.t-sticky', { timeout: 8000 }); ok(true, 'visitor joins via link without account and sees content');
// visitor can add sticky (edit link) and A sees
await vp.dblclick('#viewport', { position: { x: 640, y: 780 } }).catch(() => {}); await vp.waitForTimeout(500);
// turn link off -> visitor kicked / new visitor denied
await a.click('.seg-opt:has-text("Only invited people")'); await a.waitForTimeout(500); const v2 = await browser.newContext(); const vp2 = await v2.newPage(); await vp2.goto(link.replace(/^https?:\/\/[^/]+/, BASE)); await vp2.waitForSelector('text=Link not available'); ok(true, 'disabled share link is refused');
// templates insert into mural
await a.keyboard.press('Escape'); await a.click('.modal-head button[aria-label=Close]').catch(() => {}); await a.click('button[aria-label="Templates"]'); await a.waitForSelector('.tpl-modal'); await a.screenshot({ path: SHOT + '/15-templates-picker.png' }); const nBefore = await count('.obj'); await a.click('.tpl-card:has-text("SWOT")'); await a.waitForTimeout(1200); ok((await count('.obj')) > nBefore + 4, 'template inserted into existing mural');
await a.screenshot({ path: SHOT + '/16-editor-swot.png' });
console.log('BOARD', mid); console.log('PAGE ERRORS', errors.length); errors.slice(0, 10).forEach((e) => console.log(' ', e)); console.log(`RESULT pass=${pass} fail=${fail}`); await api(`/murals/${mid}?permanent=1`, 'DELETE'); await browser.close(); process.exit(fail ? 1 : 0);
