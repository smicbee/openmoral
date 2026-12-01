// Laser pointer: two real browsers, all activation paths, trail geometry, fade, no object edits.
// Usage: BASE=http://127.0.0.1:3099 ADMIN_FILE=... node scripts/e2e-laser.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:3099';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const SHOT = process.env.SHOTS || 'artifacts/laser'; fs.mkdirSync(SHOT, { recursive: true });
const BMAIL = `e2e-laser-b-${Date.now()}@example.invalid`;
let pass = 0, fail = 0; const log = [];
const ok = (c, m) => { (c ? pass++ : fail++); log.push((c ? 'PASS ' : 'FAIL ') + m); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const errors = [];
const browser = await launch();
async function client(name, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, hasTouch: true, isMobile: !!opts.mobile });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/i.test(m.text()) && errors.push(name + ' console: ' + m.text().slice(0, 220)));
  return { ctx, p };
}
const api = async (p, path, method = 'GET', body) => p.evaluate(async ([path, method, body]) => {
  const r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {} return { s: r.status, j };
}, [path, method, body]);
const laserDom = () => [...document.querySelectorAll('svg.laser')].map((svg) => {
  const c = svg.querySelector('circle'); const box = c ? c.getBoundingClientRect() : null;
  const lines = [...svg.querySelectorAll('line')].filter((l) => +l.getAttribute('stroke-width') < 8);
  return {
    cid: svg.getAttribute('data-cid') || '',
    cx: c ? +c.getAttribute('cx') : null, cy: c ? +c.getAttribute('cy') : null,
    fill: c ? c.getAttribute('fill') : '',
    segs: lines.length,
    box: box ? { x: box.x, y: box.y, w: box.width, h: box.height } : null,
    op: c ? c.getAttribute('opacity') : '',
  };
});
const worldOf = async (p) => p.evaluate(() => {
  const s = window.__nm.getState(); const o = Object.values(s.objects).find((x) => x.type === 'sticky');
  return { x: o?.x, y: o?.y, n: Object.keys(s.objects).length, sel: s.sel.length, view: s.view, laser: !!s.laser, color: s.you?.color || '' };
});
async function touchStroke(page, points) {
  const s = await page.context().newCDPSession(page);
  await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0].x, y: points[0].y, id: 1 }] });
  for (const pt of points.slice(1)) {
    await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
    await page.waitForTimeout(30);
  }
  await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await s.detach();
}

const A = await client('A'); const a = A.p;
await a.goto(BASE + '/'); await a.waitForSelector('input[name=email]');
await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary');
await a.waitForSelector('.dash', { timeout: 15000 });
await a.click('text=Create new mural'); await a.click('.modal >> text=Blank mural');
await a.waitForURL(/\/m\//); await a.waitForSelector('#viewport');
const mid = new URL(a.url()).pathname.split('/m/')[1];
await a.dblclick('#viewport', { position: { x: 640, y: 420 } });
await a.waitForSelector('.edit-ta'); await a.keyboard.type('LASER-TARGET'); await a.keyboard.press('Escape');
await a.waitForTimeout(250);
const before = await worldOf(a);

const lobby = await api(a, '/workspaces', 'POST', { name: 'Laser lobby' });
const inv = await api(a, '/invites', 'POST', { workspaceId: lobby.j.id });
ok(inv.s === 200 && inv.j.token, 'invitation for member B');
const B = await client('B'); const b = B.p;
await b.goto(BASE + '/invite/' + inv.j.token); await b.waitForSelector('input[type=password]');
const inputs = b.locator('form input');
await inputs.nth(0).fill('Laser Bee'); await inputs.nth(1).fill(BMAIL); await inputs.nth(2).fill('Sup3r-test-pw-' + Date.now());
await b.click('button.primary'); await b.waitForSelector('.dash', { timeout: 15000 });
ok((await api(a, `/murals/${mid}/members`, 'PUT', { email: BMAIL, role: 'member' })).s === 200, 'B joined as member');
await b.goto(BASE + '/m/' + mid); await b.waitForSelector('.t-sticky', { timeout: 10000 });
await a.waitForTimeout(400);

// --- Facilitate menu toggles the laser (not a toast-only hint) ---
await a.click('button:has-text("Facilitate")');
await a.click('.menu >> text=Laser pointer');
await a.waitForTimeout(200);
const menuOn = await a.evaluate(() => document.body.classList.contains('laser-on') && !!window.__nm.getState().laser);
ok(menuOn, 'Facilitate menu turns the laser on');
ok(!(await a.evaluate(() => (document.querySelector('.toast')?.textContent || '').includes('Hold the H key'))), 'menu does not only tell you to hold H');

// mouse stroke: sender AND member see a trail; screen position matches B's camera
const vp = await a.locator('#viewport').boundingBox();
const mx = vp.x + 520, my = vp.y + 280;
await a.evaluate(() => window.__nm.setState({ view: { x: 200, y: 80, z: 0.5 }, following: null }));
await b.evaluate(() => window.__nm.setState({ view: { x: -40, y: 30, z: 1.75 }, following: null }));
await a.waitForTimeout(80);
await a.mouse.move(mx - 90, my - 50);
await a.mouse.move(mx, my, { steps: 12 });
await a.waitForTimeout(80);
await a.mouse.move(mx + 2, my + 1);
await a.waitForTimeout(250);
const local = await a.evaluate(laserDom);
const remote = await b.evaluate(laserDom);
const expect = await a.evaluate(({ mx, my }) => window.__nm.getState().toWorld(mx, my), { mx, my });
const bView = await b.evaluate(() => window.__nm.getState().view);
const pred = { x: expect.x * bView.z + bView.x, y: expect.y * bView.z + bView.y };
const hit = remote.find((l) => l.cx != null);
const screenErr = hit ? Math.hypot(hit.cx - pred.x, hit.cy - pred.y) : 999;
ok(local.some((l) => l.cx != null && l.segs >= 1), 'sender sees own laser trail (local echo)');
ok(!!hit && hit.segs >= 1, 'member B sees laser trail overlay');
ok(screenErr < 28, `B laser head within 28px of camera mapping (err=${Math.round(screenErr)} pred=${Math.round(pred.x)},${Math.round(pred.y)} got=${hit ? Math.round(hit.cx) + ',' + Math.round(hit.cy) : 'none'})`);
const color = await a.evaluate(() => window.__nm.getState().you.color);
ok(!!hit && hit.fill === color, 'trail uses the facilitator colour (' + (hit?.fill || 'none') + ')');
await b.screenshot({ path: SHOT + '/laser-b-mouse.png' });

// while laser is on, dragging must not move, select, or pan
const midState = await worldOf(a);
const sticky = await a.locator('.t-sticky').boundingBox();
await a.mouse.move(sticky.x + sticky.width / 2, sticky.y + sticky.height / 2);
await a.mouse.down();
await a.mouse.move(sticky.x + sticky.width / 2 + 140, sticky.y + sticky.height / 2 + 90, { steps: 8 });
await a.mouse.up();
await a.waitForTimeout(200);
const afterDrag = await worldOf(a);
const bObj = await worldOf(b);
ok(afterDrag.x === before.x && afterDrag.y === before.y && afterDrag.n === before.n, 'objects unchanged while lasering (no drag)');
ok(afterDrag.sel === 0, 'laser does not select objects');
ok(afterDrag.view.x === midState.view.x && afterDrag.view.y === midState.view.y && afterDrag.view.z === midState.view.z, 'laser does not pan the canvas');
ok(bObj.x === before.x && bObj.y === before.y, 'B still sees the sticky where A left it');

// Esc ends the mode; the trail fades over ~1s instead of vanishing
await a.keyboard.press('Escape');
await a.waitForTimeout(120);
ok(!(await a.evaluate(() => document.body.classList.contains('laser-on'))), 'Esc ends laser mode');
ok((await b.evaluate(laserDom)).some((l) => l.cx != null), 'trail still visible shortly after stop (fade, not delete)');
await a.waitForTimeout(1500);
ok((await b.locator('svg.laser').count()) === 0 && (await a.locator('svg.laser').count()) === 0, 'trail gone after ~1s');

// click the menu again to end a latched laser
await a.click('button:has-text("Facilitate")');
await a.click('.menu >> text=Laser pointer');
await a.waitForTimeout(100);
ok(await a.evaluate(() => document.body.classList.contains('laser-on')), 'second menu open turns laser on');
await a.click('button:has-text("Facilitate")');
await a.click('.menu >> text=Laser pointer');
await a.waitForTimeout(100);
ok(!(await a.evaluate(() => document.body.classList.contains('laser-on'))), 'clicking Laser pointer again turns it off');

// shortcut from the shortcut list: hold H
await a.mouse.move(mx - 40, my + 30);
await a.keyboard.down('h');
await a.mouse.move(mx + 70, my + 80, { steps: 8 });
await a.waitForTimeout(200);
ok(await a.evaluate(() => document.body.classList.contains('laser-on')) && (await a.evaluate(laserDom)).length > 0, 'Hold H shows a local trail');
ok((await b.evaluate(laserDom)).length > 0, 'Hold H trail is live on B');
await a.keyboard.up('h');
await a.waitForTimeout(100);
ok(!(await a.evaluate(() => document.body.classList.contains('laser-on'))), 'releasing H ends hold-mode');
ok((await b.evaluate(laserDom)).length > 0, 'Hold-H trail fades after release');
await a.waitForTimeout(1500);

// mobile More → Facilitate → Laser, then a real touch stroke
const M = await client('M', { viewport: { width: 390, height: 844 }, mobile: true });
const m = M.p;
await m.goto(BASE + '/'); await m.waitForSelector('input[name=email]');
await m.fill('input[name=email]', creds.email); await m.fill('input[name=password]', creds.password); await m.click('button.primary');
await m.waitForSelector('.dash', { timeout: 15000 });
await m.goto(BASE + '/m/' + mid); await m.waitForSelector('#viewport', { timeout: 15000 });
await m.waitForTimeout(400);
ok(await m.locator('button[aria-label="More actions"]').isVisible(), 'mobile More button visible');
ok(!(await m.locator('button:has-text("Facilitate")').isVisible()), 'desktop Facilitate button hidden on mobile');
await m.click('button[aria-label="More actions"]');
await m.locator('.menu-item', { hasText: 'Facilitate' }).first().click();
await m.locator('.submenu >> text=Laser pointer').click();
await m.waitForTimeout(200);
ok(await m.evaluate(() => document.body.classList.contains('laser-on')), 'mobile More → Facilitate → Laser turns the laser on');
const mvp = await m.locator('#viewport').boundingBox();
await touchStroke(m, [
  { x: mvp.x + 80, y: mvp.y + 180 },
  { x: mvp.x + 160, y: mvp.y + 220 },
  { x: mvp.x + 240, y: mvp.y + 280 },
  { x: mvp.x + 280, y: mvp.y + 340 },
]);
await m.waitForTimeout(300);
const touchRemote = await b.evaluate(laserDom);
ok(touchRemote.some((l) => l.segs >= 1 && l.cx != null), 'touch stroke while laser is on is visible on B');
ok((await worldOf(b)).x === before.x && (await worldOf(b)).y === before.y, 'touch laser does not move objects');
await b.screenshot({ path: SHOT + '/laser-b-touch.png' });
await m.keyboard.press('Escape').catch(() => {});

const del = await api(a, `/murals/${mid}?permanent=1`, 'DELETE');
ok(del.s === 200, 'test mural purged');
ok(errors.length === 0, 'no page errors (' + errors.length + ')');
if (errors.length) errors.slice(0, 8).forEach((e) => console.log(' ERR', e));
console.log(`RESULT pass=${pass} fail=${fail}`);
fs.writeFileSync(SHOT + '/e2e-laser.json', JSON.stringify({ pass, fail, errors, log }, null, 1));
await browser.close();
process.exit(fail ? 1 : 0);
