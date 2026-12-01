// Targeted checks for buttons the generic crawler cannot judge. Usage: BASE=... ADMIN_FILE=<test owner> node scripts/verify-targets.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
let pass = 0, fail = 0; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await launch(); const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(BASE + '/'); await p.fill('input[name=email]', creds.email); await p.fill('input[name=password]', creds.password); await p.click('button.primary'); await p.waitForSelector('.dash');
const ws = await p.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => w.role === 'owner').id);
const mid = await p.evaluate(async (ws) => (await (await fetch('/api/murals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wsId: ws, title: 'Targets' }) })).json()).id, ws);
await p.goto(BASE + '/m/' + mid); await p.waitForFunction(() => window.__nm?.getState().status === 'live');
await p.evaluate(() => { const E = window.__nm.getState(); const s = (id, x, y) => ({ op: 'add', obj: { id, type: 'sticky', x, y, w: 100, h: 100, color: '#FFF09A', text: id, z: 5 } });
  E.commit([s('d1', 0, 0), s('d2', 150, 40), s('d3', 300, 400), { op: 'add', obj: { id: 'ar', type: 'area', kind: 'freeform', x: 500, y: 0, w: 300, h: 200, title: 'Area', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, z: -1 } }, { op: 'add', obj: { id: 'tb', type: 'table', rows: 2, cols: 2, x: 0, y: 600, w: 240, h: 100, cells: [['', ''], ['', '']], hdr: true, fill: '#fff', stroke: '#ccc', fs: 16, z: 6 } }, { op: 'add', obj: { id: 'cn', type: 'connector', x: 0, y: 0, w: 0, h: 0, a: { id: 'd1' }, b: { id: 'd3' }, style: 'straight', head: 'arrow', color: '#20233a', sw: 3, z: 7 } }]); E.zoomTo({ x: -50, y: -50, w: 900, h: 800 }, 40); });
await p.waitForTimeout(500);
const st = () => p.evaluate(() => { const s = window.__nm.getState(); return { o: s.objects, editing: s.editing }; });
// distribute vertically via context menu
await p.evaluate(() => window.__nm.getState().select(['d1', 'd2', 'd3'])); let b = await p.locator('[data-id=d2]').boundingBox(); await p.mouse.click(b.x + 50, b.y + 50, { button: 'right' });
await p.hover('.menu-item:has-text("Distribute")'); await p.click('.submenu .menu-item:has-text("Vertically")'); await p.waitForTimeout(300);
let o = (await st()).o; ok(Math.abs((o.d2.y - (o.d1.y + o.d1.h)) - (o.d3.y - (o.d2.y + o.d2.h))) <= 1, `distribute vertically equalises gaps (${o.d1.y},${o.d2.y},${o.d3.y})`);
// format bar: add comment
await p.keyboard.press('Escape'); await p.evaluate(() => window.__nm.getState().select(['d1'])); await p.waitForTimeout(200); await p.click('.format-bar button[title="Add comment"]'); await p.waitForSelector('.thread.composer'); ok(true, 'format bar "Add comment" opens the comment composer');
await p.fill('.thread.composer textarea', 'target comment'); await p.keyboard.press('Control+Enter'); await p.waitForSelector('.pin'); ok(true, 'comment posted and pinned');
// area title / table cells / connector label
await p.evaluate(() => window.__nm.getState().select(['ar'])); await p.waitForTimeout(200); await p.click('.format-bar button[title="Edit title"]'); await p.waitForTimeout(200); ok((await st()).editing === 'ar', 'area "Edit title" enters title editing'); await p.keyboard.type(' renamed'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok((await st()).o.ar.title === 'Area renamed', 'area title saved');
await p.evaluate(() => window.__nm.getState().select(['tb'])); await p.waitForTimeout(200); await p.click('.format-bar button[title="Edit cells"]'); await p.waitForTimeout(200); ok((await st()).editing === 'tb' && await p.locator('.t-table input').count() === 4, 'table "Edit cells" makes the cells editable');
await p.keyboard.press('Escape'); await p.mouse.click(1300, 800); await p.waitForTimeout(200);
await p.evaluate(() => { window.__nm.setState({ editing: null }); window.__nm.getState().select(['cn']); }); await p.waitForTimeout(200); await p.click('.format-bar button[title="Add label"]'); await p.waitForTimeout(200); ok((await st()).editing === 'cn', 'connector "Add label" opens the label editor'); await p.keyboard.type('yes'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok((await st()).o.cn.text === 'yes', 'connector label saved');
await p.evaluate(async (mid) => fetch('/api/murals/' + mid + '?permanent=1', { method: 'DELETE' }), mid);
console.log('PAGE ERRORS', errs.length); console.log(`RESULT pass=${pass} fail=${fail}`); await browser.close(); process.exit(fail ? 1 : 0);
