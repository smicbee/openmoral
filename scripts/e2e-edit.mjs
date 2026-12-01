// Editing-interaction test (drag, resize, rotate, undo/redo, connectors follow, copy/paste, align, lock, z-order, mobile viewport)
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:3099';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
let pass = 0, fail = 0; const errors = []; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const a = await ctx.newPage();
a.on('pageerror', (e) => errors.push(e.message));
await a.goto(BASE + '/'); await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
await a.click('text=Create new mural'); await a.click('.modal >> text=Blank mural'); await a.waitForSelector('#viewport'); await a.waitForSelector('.topbar'); await a.waitForTimeout(500); const mid = a.url().split('/m/')[1];
const st = () => a.evaluate(() => { const s = window.__nm.getState(); return { objs: s.objects, sel: s.sel, view: s.view }; });
const add = async (x, y, txt) => { await a.dblclick('#viewport', { position: { x, y } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type(txt); await a.keyboard.press('Enter'); await a.keyboard.press('Escape'); await a.mouse.click(1300, 120); };
await add(500, 400, 'one'); await add(900, 400, 'two'); await add(700, 650, 'three');
let s = await st(); const byText = (t) => Object.values(s.objs).find((o) => o.text === t);
const selText = (t) => a.evaluate((t) => { const st = window.__nm.getState(); const o = Object.values(st.objects).find((o) => o.text === t); st.select([o.id]); }, t);
// drag move
const one = byText('one'); const box = await a.locator('.t-sticky:has-text("one")').boundingBox(); await a.mouse.move(box.x + 60, box.y + 60); await a.mouse.down(); await a.mouse.move(box.x + 160, box.y + 20, { steps: 6 }); await a.mouse.up(); s = await st();
ok(Math.abs(byText('one').x - (one.x + 100)) < 8 && Math.abs(byText('one').y - (one.y - 40)) < 8, 'drag moves sticky (' + Math.round(byText('one').x - one.x) + ',' + Math.round(byText('one').y - one.y) + ')');
await a.keyboard.press('Control+z'); s = await st(); ok(Math.abs(byText('one').x - one.x) < 2, 'undo restores position'); await a.keyboard.press('Control+Shift+z'); s = await st(); ok(Math.abs(byText('one').x - (one.x + 100)) < 8, 'redo re-applies move');
// resize via handle
await a.click('.t-sticky:has-text("two")'); const two0 = byText('two'); const hb = await a.locator('.handle.h-se').boundingBox(); await a.mouse.move(hb.x + 5, hb.y + 5); await a.mouse.down(); await a.mouse.move(hb.x + 65, hb.y + 65, { steps: 6 }); await a.mouse.up(); s = await st(); ok(byText('two').w > two0.w + 30, 'resize handle enlarges sticky (' + two0.w + '→' + byText('two').w + ')');
// rotate
const rb = await a.locator('.handle.rot').boundingBox(); await a.mouse.move(rb.x + 6, rb.y + 6); await a.mouse.down(); await a.mouse.move(rb.x + 120, rb.y + 80, { steps: 6 }); await a.mouse.up(); s = await st(); ok(!!byText('two').rot, 'rotate handle rotates object (' + byText('two').rot + '°)');
// connector via anchor dot follows moves
await a.click('.t-sticky:has-text("three")'); const ab = await a.locator('.anchor.a-r').boundingBox(); const tb = await a.locator('.t-sticky:has-text("two")').boundingBox(); await a.mouse.move(ab.x + 5, ab.y + 5); await a.mouse.down(); await a.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 }); await a.mouse.up(); s = await st();
const conn = Object.values(s.objs).find((o) => o.type === 'connector'); ok(conn && conn.a.id && conn.b.id, 'dragging anchor dot creates attached connector');
const p0 = await a.locator('.t-connector path').first().getAttribute('d'); await a.click('.t-sticky:has-text("three")'); await a.keyboard.press('Shift+ArrowDown'); await a.keyboard.press('Shift+ArrowDown'); await a.waitForTimeout(200); const p1 = await a.locator('.t-connector path').first().getAttribute('d'); ok(p0 !== p1, 'connector follows moved object');
// copy/paste/duplicate
const n0 = Object.keys(s.objs).length; await a.click('.t-sticky:has-text("three")'); await a.keyboard.press('Control+d'); s = await st(); ok(Object.keys(s.objs).length === n0 + 1, 'Ctrl+D duplicates');
await a.keyboard.press('Control+c'); await a.keyboard.press('Control+v'); await a.waitForTimeout(400); s = await st(); ok(Object.keys(s.objs).length >= n0 + 2, 'Ctrl+C / Ctrl+V pastes (' + Object.keys(s.objs).length + ')');
// select all + align left + distribute, group, lock
await a.keyboard.press('Control+a'); await a.click('.t-sticky >> nth=0', { button: 'right' }); await a.hover('.menu >> text=Align'); await a.click('.submenu >> text=Align left'); s = await st(); const xs = Object.values(s.objs).filter((o) => o.type === 'sticky').map((o) => Math.round(o.x)); ok(new Set(xs).size === 1, 'align left aligns all stickies');
await a.keyboard.press('Control+a'); await a.keyboard.press('Control+g'); s = await st(); ok(new Set(Object.values(s.objs).filter((o) => o.type === 'sticky').map((o) => o.grp)).size === 1, 'group assigns shared group id');
await a.keyboard.press('Control+Shift+g'); await a.keyboard.press('Escape'); await selText('one'); await a.keyboard.press('Control+Shift+l'); s = await st(); ok(byText('one').locked === true, 'Ctrl+Shift+L locks');
await a.keyboard.press('Control+Shift+l'); await a.keyboard.press('Delete'); s = await st(); ok(!byText('one'), 'Delete removes object (and connectors detach)');
await a.keyboard.press('Control+z'); s = await st(); ok(!!byText('one'), 'undo restores deleted object');
// zoom/pan
await a.keyboard.press('Alt+1'); await a.waitForTimeout(100); const z1 = (await st()).view.z; await a.mouse.move(700, 450); await a.mouse.wheel(0, -300); await a.waitForTimeout(100); const z2 = (await st()).view.z; ok(z2 > z1, 'wheel zooms in (' + z1.toFixed(2) + '→' + z2.toFixed(2) + ')');
await a.screenshot({ path: SHOT + '/17-edit-session.png' });
// text formatting via format bar
await selText('two'); await a.click('.format-bar button[title="Bold"]'); s = await st(); ok(byText('two').b === true, 'format bar: bold toggles');
await a.click('.format-bar button[title="Sticky note color"]'); await a.click('.swatch-pop .sw >> nth=3'); s = await st(); ok(byText('two').color !== '#FFF2A0', 'format bar: sticky color changes'); // by title: with AI enabled the first button is “AI actions”
// mobile viewport
const m = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }); const mp = await m.newPage(); await mp.goto(BASE + '/'); await mp.fill('input[name=email]', creds.email); await mp.fill('input[name=password]', creds.password); await mp.click('button.primary'); await mp.waitForSelector('.dash'); await mp.screenshot({ path: SHOT + '/18-mobile-dashboard.png' });
await mp.goto(BASE + '/m/' + mid); await mp.waitForSelector('.t-sticky'); await mp.waitForTimeout(500); await mp.screenshot({ path: SHOT + '/19-mobile-editor.png' }); ok((await mp.locator('.toolbar').count()) === 1, 'mobile editor renders toolbar');
const ov = await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); ok(ov, 'mobile: no horizontal page overflow');
console.log('PAGE ERRORS', errors.length, errors.slice(0, 5)); console.log(`RESULT pass=${pass} fail=${fail}`);
await a.evaluate(async (mid) => { await fetch(`/api/murals/${mid}?permanent=1`, { method: 'DELETE' }); }, mid); await browser.close(); process.exit(fail ? 1 : 0);
