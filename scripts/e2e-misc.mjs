// Misc feature checks: uploads, library, activity restore, table cell edit, follow / take control (visitor via share link), outline hide/reveal
import { launch } from './pw.mjs'; import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:3099';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
let pass = 0, fail = 0; const errors = []; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
// tiny PNG fixture
fs.writeFileSync('/tmp/nm-test.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAAnUlEQVR4nO3QQQ0AIBDAsAP/nmFhR5pWwZ3d3QWpAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAKQApACkAMYDBXkBZLdz8jYAAAAASUVORK5CYII=', 'base64')); fs.writeFileSync('/tmp/nm-test.txt', 'hello file');
const browser = await launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const a = await ctx.newPage(); a.on('pageerror', (e) => errors.push(e.message)); a.on('dialog', (d) => d.accept('Lib item'));
const st = () => a.evaluate(() => { const s = window.__nm.getState(); return { objs: s.objects, view: s.view }; });
await a.goto(BASE + '/'); await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
await a.click('text=Create new mural'); await a.click('.modal >> text=Blank mural'); await a.waitForSelector('.topbar'); await a.waitForTimeout(600); const mid = a.url().split('/m/')[1];
// upload image + file
await a.setInputFiles('input[type=file][accept="image/*"]', '/tmp/nm-test.png'); await a.waitForSelector('.t-image'); await a.waitForTimeout(500); const nat = await a.locator('.t-image img').evaluate((i) => i.naturalWidth); ok(nat > 0, 'image upload: stored and served back (naturalWidth ' + nat + ')');
await a.setInputFiles('input[type=file]:not([accept])', '/tmp/nm-test.txt'); await a.waitForSelector('.t-file'); ok(await a.evaluate(() => Object.values(window.__nm.getState().objects).some((o) => o.type === 'file' && o.name === 'nm-test.txt' && /^\/uploads\//.test(o.src))), 'file upload creates a file object pointing to the upload');
await a.keyboard.press('Escape'); await a.mouse.click(1300, 150);
// sticky + library
await a.dblclick('#viewport', { position: { x: 700, y: 500 } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type('lib-note'); await a.keyboard.press('Enter');
await a.click('.t-sticky:has-text("lib-note")', { button: 'right' }); await a.click('.menu >> text=Save to content library'); await a.waitForTimeout(600);
await a.click('button[aria-label="Content library"]'); await a.waitForSelector('.fly-item.lib, .lib', { timeout: 5000 }); const n0 = await a.locator('.t-sticky').count(); await a.click('.lib >> nth=0'); await a.waitForTimeout(400); ok((await a.locator('.t-sticky').count()) === n0 + 1, 'content library: save selection and re-insert');
// activity restore
await a.keyboard.press('Escape'); await a.click('.t-sticky:has-text("lib-note") >> nth=-1'); await a.keyboard.press('Delete'); const n1 = await a.locator('.t-sticky').count();
await a.click('button[aria-label="Activity log"]'); await a.waitForSelector('.act'); await a.waitForSelector('.act button:has-text("Restore")'); await a.click('.act button:has-text("Restore") >> nth=0'); await a.waitForTimeout(800); ok((await a.locator('.t-sticky').count()) === n1 + 1, 'activity log: restore deleted object'); await a.screenshot({ path: SHOT + '/20-activity.png' }); await a.click('.panel .icon-btn[aria-label="Close panel"]');
// table cell editing
await a.click('button[aria-label="Table"]'); await a.click('.tp-grid button >> nth=7'); await a.mouse.click(300, 650); await a.dblclick('.t-table'); await a.fill('.t-table input >> nth=0', 'Header A'); await a.mouse.click(1300, 150); await a.waitForTimeout(400); const tb = Object.values((await st()).objs).find((o) => o.type === 'table'); ok(tb.cells[0][0] === 'Header A', 'table: cell text edited and saved');
// share link edit + visitor follows
await a.click('button:has-text("Share")'); await a.click('.seg-opt:has-text("Anyone with the link can edit")'); await a.waitForSelector('.modal input[aria-label="Share link"]'); const link = (await a.inputValue('.modal input[aria-label="Share link"]')).replace(/^https?:\/\/[^/]+/, BASE); await a.keyboard.press('Escape'); await a.click('.modal-head [aria-label=Close]').catch(() => {});
const v = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const b = await v.newPage(); b.on('pageerror', (e) => errors.push('V ' + e.message)); await b.goto(link); await b.fill('input', 'Visitor Vic'); await b.click('button.primary'); await b.waitForSelector('#viewport'); await b.waitForSelector('.t-sticky'); await b.waitForTimeout(500);
await b.click('.avatars'); await b.waitForSelector('.user-row'); await b.click(`.user-row:has-text("${process.env.OWNER_NAME || 'E2E Owner'}") button:has-text("Follow")`); const zv0 = (await b.evaluate(() => window.__nm.getState().view.z));
await a.mouse.move(700, 450); await a.mouse.wheel(0, -500); await b.waitForFunction((z) => Math.abs(window.__nm.getState().view.z - z) > 0.2, zv0, { timeout: 6000 }); ok(true, 'FOLLOW: visitor view tracks the followed user');
await b.evaluate(() => window.__nm.setState({ following: null }));
await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Take control'); await a.waitForSelector('.banner:has-text("guiding")'); await b.waitForSelector('.banner:has-text("guiding")', { timeout: 5000 }); ok(true, 'TAKE CONTROL: banner on facilitator and participants'); const zc0 = await b.evaluate(() => window.__nm.getState().view.z);
await a.mouse.move(700, 450); await a.mouse.wheel(0, 600); await b.waitForFunction((z) => Math.abs(window.__nm.getState().view.z - z) > 0.2, zc0, { timeout: 6000 }); ok(true, 'TAKE CONTROL: participant view follows facilitator'); await a.click('.banner button:has-text("Stop")');
// outline hide/reveal
await a.click('button[aria-label="Outline"]'); await a.click('.t-sticky >> nth=-1'); await a.click('button:has-text("Add selection to outline")'); await a.waitForSelector('.step'); await a.click('.step button[title^="Hide step"]'); await b.click('button[aria-label="Outline"]'); await b.waitForSelector('.panel h3:has-text("Outline")'); await b.waitForTimeout(500); ok((await b.locator('.step').count()) === 0, 'OUTLINE: hidden step invisible to participant'); await a.click('.step button[title^="Reveal"]'); await b.waitForSelector('.step', { timeout: 5000 }); ok(true, 'OUTLINE: revealed step appears for participant');
// customize toolbar
await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Customize toolbar'); await a.click('.modal label:has-text("Draw") input'); await a.keyboard.press('Escape'); await b.waitForFunction(() => !document.querySelector('button[aria-label="Draw"]'), null, { timeout: 5000 }); ok(true, 'CUSTOM TOOLBAR: hidden tool disappears for participant');
console.log('PAGE ERRORS', errors.length, errors.slice(0, 4)); console.log(`RESULT pass=${pass} fail=${fail}`);
await a.evaluate(async (mid) => { await fetch(`/api/murals/${mid}?permanent=1`, { method: 'DELETE' }); }, mid); await browser.close(); process.exit(fail ? 1 : 0);
