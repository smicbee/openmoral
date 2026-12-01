// Extended suite: security hardening, rich text, grid snapping, mind maps, emoji, hand tool, rooms, publish-as-template,
// touch/pinch, reconnect resend, mobile dashboard drawer. Runs as the synthetic test owner (scripts/testenv.mjs).
// Usage: BASE=... ADMIN_FILE=<test owner creds> SHOTS=dir node scripts/e2e-extended.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const step = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ' threw: ' + e.message.split('\n')[0]); } };
const browser = await launch();
const newPage = async (name, opts = {}) => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message)); p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? (globalThis.__prompt || 'E2E template') : undefined)); return p; };
const login = async (p) => { await p.goto(BASE + '/'); await p.fill('input[name=email]', creds.email); await p.fill('input[name=password]', creds.password); await p.click('button.primary'); await p.waitForSelector('.dash'); };
const api = (p, path, method = 'GET', body, headers = {}) => p.evaluate(async ([path, method, body, headers]) => { const r = await fetch(path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; }, [path, method, body, headers]);
const st = (p) => p.evaluate(() => { const s = window.__nm.getState(); return { objects: s.objects, sel: s.sel, view: s.view, status: s.status, editing: s.editing, tool: s.tool }; });

const a = await newPage('A'); await login(a);
const wsId = (await api(a, '/api/workspaces')).j.workspaces.find((w) => w.role === 'owner').id;
const mk = async (title, extra = {}) => (await api(a, '/api/murals', 'POST', { wsId, title, ...extra })).j.id;
const mid = await mk('Extended suite');
const open = async (p, id) => { await p.goto(BASE + '/m/' + id); await p.waitForSelector('.topbar'); await p.waitForFunction(() => window.__nm?.getState().status === 'live'); await p.waitForTimeout(300); };
await open(a, mid);

/* ---------- security ---------- */
await step('security', async () => {
  await a.evaluate(() => { const E = window.__nm.getState(); E.commit([
    { op: 'add', obj: { id: 'xss1', type: 'sticky', x: 0, y: 0, w: 138, h: 138, color: 'red;background:url(https://evil.invalid/x)', text: 'x', html: '<img src=x onerror="window.__pwned=1"><b onclick="window.__pwned=2">bold</b>', z: 1 } },
    { op: 'add', obj: { id: 'xss2', type: 'file', x: 200, y: 0, w: 240, h: 72, src: 'javascript:window.__pwned=3', name: 'evil.txt', z: 2 } },
    { op: 'add', obj: { id: 'xss3', type: 'image', x: 500, y: 0, w: 100, h: 100, src: 'https://evil.invalid/track.png', z: 3 } }]); });
  await a.waitForTimeout(800); await a.reload(); await a.waitForFunction(() => window.__nm?.getState().status === 'live'); await a.waitForTimeout(500);
  const o = (await st(a)).objects;
  ok(o.xss1 && o.xss1.html === '<b>bold</b>' && !('color' in o.xss1), 'server strips HTML payloads and CSS colour injection (' + JSON.stringify(o.xss1?.html) + ')');
  ok(o.xss2 && !('src' in o.xss2), 'server drops javascript: file URL');
  ok(o.xss3 && !('src' in o.xss3), 'server drops external image URL (no tracking pixels)');
  ok(await a.locator('[data-id=xss1] img').count() === 0 && await a.locator('[data-id=xss1] b').count() === 1, 'rich text renders only allowed tags');
  const b = await a.locator('[data-id=xss2]').boundingBox(); await a.mouse.dblclick(b.x + 20, b.y + 20); await a.waitForTimeout(400);
  ok(!(await a.evaluate(() => window.__pwned)), 'no script executed from stored payloads');
  const cross = await api(a, '/api/murals', 'POST', { wsId, title: 'csrf' }, { 'x-test': '1' });
  ok(cross.s === 200, 'same-origin POST still allowed'); if (cross.j?.id) await api(a, `/api/murals/${cross.j.id}?permanent=1`, 'DELETE');
  const r = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { origin: 'https://evil.example.org' } }); ok(r.status === 403, 'cross-origin (sibling subdomain) state change refused (' + r.status + ')');
  const h = await (await fetch(BASE + '/api/health')).json(); ok(h.ok && !('users' in h), 'health endpoint no longer leaks the account count');
  await a.evaluate(() => { const E = window.__nm.getState(); E.select(['xss1', 'xss2', 'xss3']); E.deleteSel(); });
});

/* ---------- rich text ---------- */
let visitor;
await step('rich text', async () => {
  await a.dblclick('#viewport', { position: { x: 700, y: 450 } }); await a.waitForSelector('.rich-edit');
  await a.keyboard.type('Hello world'); await a.keyboard.press('Control+a'); await a.keyboard.press('Control+b');
  ok(await a.locator('.rt-bar').count() === 1, 'inline text format bar visible while editing');
  await a.keyboard.press('End'); await a.keyboard.press('Shift+Enter'); await a.keyboard.press('Control+b'); await a.keyboard.type('plain');
  await a.screenshot({ path: SHOT + '/ext-richtext-edit.png' });
  await a.keyboard.press('Control+Enter'); await a.waitForTimeout(500);
  let s = await st(a); const stk = Object.values(s.objects).find((o) => o.type === 'sticky' && (o.text || '').includes('Hello'));
  ok(stk && /<b>Hello world\s*<\/b>/.test(stk.html || '') && !/<b>[^<]*plain/.test(stk.html || ''), 'Ctrl+B makes selected text bold (' + JSON.stringify(stk?.html) + ')');
  ok(stk && stk.text.includes('Hello world') && stk.text.includes('plain'), 'plain text kept in sync for search/CSV');
  // markdown list shortcut in a text object
  await a.click('button[aria-label="Text"]'); await a.click('.fly-item:has-text("Paragraph")'); await a.mouse.click(700, 650); await a.waitForSelector('.rich-edit');
  await a.keyboard.type('* first'); await a.keyboard.press('Enter'); await a.keyboard.type('second'); await a.keyboard.press('Control+Enter'); await a.waitForTimeout(500);
  s = await st(a); const tx = Object.values(s.objects).find((o) => o.type === 'text' && (o.text || '').includes('first'));
  ok(tx && /<ul><li>first<\/li><li>second<\/li><\/ul>/.test(tx.html || ''), '"* " starts a bulleted list (' + JSON.stringify(tx?.html) + ')');
  // remote client sees formatting
  await a.click('.tb-right button.primary'); await a.click('.seg-opt:has-text("Anyone with the link can edit")'); await a.waitForSelector('.modal input[aria-label="Share link"]');
  const link = (await a.inputValue('.modal input[aria-label="Share link"]')).replace(/^https?:\/\/[^/]+/, BASE); await a.keyboard.press('Escape');
  visitor = await newPage('V'); await visitor.goto(link); await visitor.fill('input', 'Visitor Extended'); await visitor.click('button.primary'); await visitor.waitForSelector('#viewport'); await visitor.waitForTimeout(800);
  ok(await visitor.locator(`[data-id="${stk.id}"] b:has-text("Hello world")`).count() === 1, 'second client renders the bold text');
  ok(await visitor.locator(`[data-id="${tx.id}"] li`).count() === 2, 'second client renders the list');
  await a.reload(); await a.waitForFunction(() => window.__nm?.getState().status === 'live'); await a.waitForTimeout(400);
  ok(await a.locator(`[data-id="${stk.id}"] b`).count() === 1, 'formatting persisted after reload');
});

/* ---------- share-mode change kicks visitors ---------- */
await step('share kick', async () => {
  await api(a, '/api/murals/' + mid, 'PATCH', { shareMode: 'none' }); await visitor.waitForTimeout(2500);
  ok(await visitor.evaluate(() => window.__nm.getState().status) === 'denied', 'turning the link off disconnects connected visitors');
  await api(a, '/api/murals/' + mid, 'PATCH', { shareMode: 'edit' });
});

/* ---------- grid snapping ---------- */
await step('grid snap', async () => {
  await a.evaluate(() => { const E = window.__nm.getState(); E.commit([{ op: 'add', obj: { id: 'snap1', type: 'sticky', x: 1003, y: 1007, w: 138, h: 138, color: '#FFF09A', shape: 'square', text: 'snap', fs: 18, z: 50 } },
    { op: 'add', obj: { id: 'garea', type: 'area', kind: 'grid', x: 1440, y: 960, w: 600, h: 400, cols: 3, rows: 2, title: 'Grid', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, tc: '#3b3d4f', z: -10 } }]); E.zoomTo({ x: 950, y: 900, w: 1150, h: 520 }, 40); });
  await a.waitForTimeout(400);
  await a.click('button[aria-label="Mural menu"]'); await a.click('.menu-item:has-text("Snap to grid")'); await a.waitForTimeout(200);
  let b = await a.locator('[data-id=snap1]').boundingBox(); await a.mouse.move(b.x + 30, b.y + 30); await a.mouse.down(); await a.mouse.move(b.x + 60, b.y + 50, { steps: 4 }); await a.mouse.move(b.x + 77, b.y + 61, { steps: 4 }); await a.mouse.up(); await a.waitForTimeout(300);
  let o = (await st(a)).objects.snap1; ok(o.x % 24 === 0 && o.y % 24 === 0, `snap to grid aligns to the 24px dot grid (${o.x},${o.y})`);
  await a.click('button[aria-label="Mural menu"]'); await a.click('.menu-item:has-text("Snap to grid")');
  // drag into grid area cell (row 0, col 1)
  const area = (await st(a)).objects.garea; const z = (await st(a)).view; const toScr = (x, y) => ({ x: x * z.z + z.x + 0, y: y * z.z + z.y });
  const vp = await a.locator('#viewport').boundingBox(); b = await a.locator('[data-id=snap1]').boundingBox();
  const target = toScr(area.x + 300, area.y + 100); await a.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await a.mouse.down(); await a.mouse.move(vp.x + target.x, vp.y + target.y, { steps: 10 }); await a.mouse.up(); await a.waitForTimeout(400);
  o = (await st(a)).objects.snap1; ok(o.x === area.x + 200 + 10 && o.y === area.y + 10, `object dropped into a grid area cell snaps to the cell slot (${o.x},${o.y})`);
  await a.keyboard.press('Control+z'); await a.waitForTimeout(300); o = (await st(a)).objects.snap1; ok(o.x !== area.x + 210, 'undo reverts move + cell snap in one step');
  await a.screenshot({ path: SHOT + '/ext-grid-area.png' });
});

/* ---------- mind map ---------- */
await step('mind map', async () => {
  await a.evaluate(() => window.__nm.getState().zoomTo({ x: 2400, y: 0, w: 1200, h: 700 }, 20)); await a.waitForTimeout(200);
  await a.click('button[aria-label="Mind map"]'); await a.mouse.click(500, 450); await a.waitForSelector('.rich-edit');
  await a.keyboard.type('Product launch'); await a.keyboard.press('Tab'); await a.waitForTimeout(250); await a.keyboard.type('Marketing'); await a.keyboard.press('Enter'); await a.waitForTimeout(250); await a.keyboard.type('Sales'); await a.keyboard.press('Tab'); await a.waitForTimeout(250); await a.keyboard.type('Leads'); await a.keyboard.press('Control+Enter'); await a.waitForTimeout(500);
  let s = await st(a); const nodes = Object.values(s.objects).filter((o) => o.mm === 'root' || o.mm === 'node'); const edges = Object.values(s.objects).filter((o) => o.mm === 'edge');
  const by = (t) => nodes.find((n) => n.text === t);
  ok(nodes.length === 4 && edges.length === 3, `mind map: Tab adds child, Enter adds sibling (${nodes.length} nodes, ${edges.length} edges)`);
  ok(by('Marketing')?.mmParent === by('Product launch')?.id && by('Sales')?.mmParent === by('Product launch')?.id && by('Leads')?.mmParent === by('Sales')?.id, 'mind map hierarchy is correct');
  ok(by('Sales').x === by('Marketing').x && by('Sales').y > by('Marketing').y, 'siblings stack vertically');
  await a.screenshot({ path: SHOT + '/ext-mindmap.png' });
  await a.evaluate((id) => window.__nm.getState().select([id]), by('Sales').id); await a.keyboard.press('Delete'); await a.waitForTimeout(300);
  s = await st(a); ok(!Object.values(s.objects).some((o) => o.text === 'Leads') && Object.values(s.objects).filter((o) => o.mm === 'edge').length === 1, 'deleting a node removes its subtree and edges');
  await a.keyboard.press('Control+z'); await a.waitForTimeout(300); s = await st(a); ok(Object.values(s.objects).some((o) => o.text === 'Leads'), 'undo restores the subtree');
});

/* ---------- emoji + hand ---------- */
await step('emoji + hand', async () => {
  await a.click('button[aria-label="Images, emoji and files"]'); await a.click('.emoji-grid button >> nth=8'); await a.waitForTimeout(300);
  const s = await st(a); const em = Object.values(s.objects).find((o) => o.kind === 'emoji'); ok(!!em && em.text === '💡', 'emoji sticker added from the Images panel');
  await a.keyboard.press('Escape'); await a.click('button[aria-label="Hand (pan the canvas)"]'); const v0 = (await st(a)).view; const nb = await a.locator(`[data-id="${em.id}"]`).boundingBox();
  await a.mouse.move(nb.x + 10, nb.y + 10); await a.mouse.down(); await a.mouse.move(nb.x + 150, nb.y + 80, { steps: 5 }); await a.mouse.up(); const s2 = await st(a);
  ok(s2.view.x !== v0.x && s2.objects[em.id].x === em.x, 'hand tool pans instead of moving objects');
  await a.click('button[aria-label="Select"]');
});

/* ---------- reconnect: ops made while offline reach the server ---------- */
await step('reconnect', async () => {
  const b = await newPage('B'); await login(b); await open(b, mid);
  await a.evaluate(() => window.__nm.getState()._drop()); await a.evaluate(() => { const E = window.__nm.getState(); E.commit([{ op: 'add', obj: { id: 'offline1', type: 'sticky', x: 3000, y: 3000, w: 138, h: 138, color: '#FFF09A', text: 'made offline', z: 99 } }]); });
  await a.waitForFunction(() => window.__nm.getState().status === 'live', null, { timeout: 15000 });
  await b.waitForFunction(() => !!window.__nm.getState().objects.offline1, null, { timeout: 8000 }).catch(() => {});
  ok(await b.evaluate(() => !!window.__nm.getState().objects.offline1), 'change made during a dropped connection is delivered after reconnect');
  await b.context().close();
});

/* ---------- touch: pinch zoom + one-finger pan ---------- */
await step('touch', async () => {
  const t = await newPage('T', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await login(t); await open(t, mid);
  const cdp = await t.context().newCDPSession(t); const z0 = (await st(t)).view.z;
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  await touch('touchStart', [[150, 400], [240, 400]]); for (let i = 1; i <= 8; i++) await touch('touchMove', [[150 - i * 12, 400], [240 + i * 12, 400]]); await touch('touchEnd', []);
  await t.waitForTimeout(200); const z1 = (await st(t)).view.z; ok(z1 > z0 * 1.3, `two-finger pinch zooms in (${z0.toFixed(2)} -> ${z1.toFixed(2)})`);
  await t.evaluate(() => window.__nm.setState({ view: { x: 0, y: 0, z: 1 } })); await t.waitForTimeout(100);
  await touch('touchStart', [[200, 600]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[200 + i * 10, 600 + i * 6]]); await touch('touchEnd', []); await t.waitForTimeout(200);
  const v = (await st(t)).view; ok(v.x > 30 && v.y > 20, `one-finger drag on empty canvas pans (${v.x},${v.y})`);
  await t.screenshot({ path: SHOT + '/ext-mobile-editor.png' });
  await t.context().close();
});

/* ---------- mobile editor top bar ---------- */
await step('mobile top bar', async () => {
  const t = await newPage('MT', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await login(t); await open(t, mid);
  const g = await t.evaluate(() => { const r = document.querySelector('.tb-right'); const out = [...document.querySelectorAll('.topbar button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((b) => b.right > innerWidth + 0.5 || b.left < -0.5); return { overflow: out.length, sw: document.documentElement.scrollWidth, cw: innerWidth, map: !!document.querySelector('.minimap') }; });
  ok(g.overflow === 0 && g.sw <= g.cw, 'mobile top bar: every visible button fits the 390px viewport');
  ok(!g.map, 'mini-map hidden by default on phones');
  await t.click('button[aria-label="More actions"]'); await t.waitForSelector('.menu'); await t.click('.menu-item:has-text("Export")'); await t.waitForTimeout(200);
  const sub = await t.evaluate(() => { const m = document.querySelector('.submenu'); if (!m) return null; const r = m.getBoundingClientRect(); return { l: r.left, r: r.right }; }); ok(sub && sub.l >= 0 && sub.r <= 390, 'More › Export submenu stays on screen');
  await t.screenshot({ path: SHOT + '/ext-mobile-more.png' });
  const mh = await t.evaluate(() => Math.min(...[...document.querySelectorAll('.menu > .menu-item')].map((e) => e.getBoundingClientRect().height))); ok(mh >= 44, 'menu items are 44px touch targets on phones (' + mh + ')');
  const overlap = await t.evaluate(() => { const a = document.querySelector('.tb-left').getBoundingClientRect(), b = document.querySelector('.tb-right').getBoundingClientRect(); return a.right > b.left + 0.5; }); ok(!overlap, 'title area and right actions do not overlap');
  await t.keyboard.press('Escape'); await t.click('button[aria-label="More actions"]'); await t.click('.menu-item:has-text("Comments")'); await t.waitForSelector('.panel h3:has-text("Comments")'); ok(true, 'More › Comments opens the comments panel');
  await t.context().close();
});

/* ---------- publish as template ---------- */
await step('publish template', async () => {
  globalThis.__prompt = 'Extended E2E template';
  await a.click('.tb-right button:has-text("Export")'); await a.click('.menu-item:has-text("Publish as template")'); await a.waitForSelector('.toast:has-text("Published")');
  ok(true, 'publish as template from the Export menu');
  await a.goto(BASE + '/templates'); await a.waitForSelector('.tpl-card:has-text("Extended E2E template")'); ok(true, 'published template listed on the Templates page');
  await a.click('.tpl-card:has-text("Extended E2E template")'); await a.waitForURL(/\/m\//); await a.waitForFunction(() => window.__nm?.getState().status === 'live'); await a.waitForTimeout(400);
  const n = Object.keys((await st(a)).objects).length; ok(n >= 5, 'new mural from the published template contains its objects (' + n + ')');
  const newId = a.url().split('/m/')[1]; await api(a, `/api/murals/${newId}?permanent=1`, 'DELETE');
  await a.goto(BASE + '/templates'); await a.waitForSelector('.tpl-wrap:has-text("Extended E2E template") .tpl-del'); await a.click('.tpl-wrap:has-text("Extended E2E template") .tpl-del'); await a.waitForTimeout(600);
  ok(await a.locator('.tpl-card:has-text("Extended E2E template")').count() === 0, 'published template can be deleted');
});

/* ---------- rooms UI ---------- */
await step('rooms', async () => {
  await a.goto(BASE + '/'); await a.waitForSelector('.dash'); await a.click('button[aria-label="New room"]'); await a.fill('.modal input[placeholder="e.g. Product team"]', 'Extended room'); await a.click('.modal button:has-text("Create room")');
  await a.waitForURL(/\/rooms\//); await a.waitForSelector('.side-link:has-text("Extended room")'); ok(true, 'room created from the sidebar and opened');
  const roomId = a.url().split('/rooms/')[1];
  await a.click('.dash-main .btn.primary:has-text("Create new mural"), .empty .btn.primary'); await a.click('.modal >> text=Blank mural'); await a.waitForURL(/\/m\//); const m2 = a.url().split('/m/')[1];
  const meta = (await api(a, '/api/murals/' + m2)).j.mural; ok(meta.roomId === roomId, 'mural created inside the room belongs to it');
  await a.goto(BASE + '/rooms/' + roomId); await a.waitForSelector('.card'); ok(await a.locator('.card').count() === 1, 'room page lists its mural');
  await a.click('button:has-text("Room settings")'); await a.fill('.modal label:has-text("Name") input', 'Extended room renamed'); await a.click('.modal button:has-text("Save")'); await a.waitForSelector('.side-link:has-text("Extended room renamed")'); ok(true, 'room renamed in settings');
  const other = (await api(a, '/api/workspaces', 'POST', { name: 'Extended other ws' })).j.id; const foreignRoom = (await api(a, `/api/workspaces/${other}/rooms`)).j.rooms[0].id;
  const bad = await api(a, '/api/murals/' + m2, 'PATCH', { roomId: foreignRoom }); ok(bad.s === 400, 'moving a mural into a room of another workspace is refused (' + bad.s + ')');
  await a.click('button:has-text("Room settings")'); await a.click('.modal button:has-text("Delete room")'); await a.waitForTimeout(600);
  ok(await a.locator('.side-link:has-text("Extended room renamed")').count() === 0 && (await api(a, '/api/murals/' + m2)).j.mural.roomId === null, 'room deleted, its murals stay in the workspace');
  await api(a, `/api/murals/${m2}?permanent=1`, 'DELETE');
});

/* ---------- mobile dashboard drawer ---------- */
await step('mobile drawer', async () => {
  const m = await newPage('M', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await login(m);
  const geo = () => m.evaluate(() => { const s = document.querySelector('.side').getBoundingClientRect(); return { left: s.left, right: s.right, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
  let g = await geo(); ok(g.right <= 0 && g.sw <= g.cw, 'closed drawer is off-screen, no horizontal overflow');
  const bb = await m.locator('.burger').boundingBox(); ok(bb && bb.width >= 44 && bb.height >= 44, 'hamburger button is a 44px touch target');
  await m.click('.burger'); await m.waitForTimeout(350); g = await geo(); ok(g.left === 0 && g.right > 250, 'drawer opens with navigation');
  const linkH = await m.evaluate(() => Math.min(...[...document.querySelectorAll('.side .side-link')].map((e) => e.getBoundingClientRect().height))); ok(linkH >= 44, 'drawer links are at least 44px tall (' + linkH + ')');
  await m.screenshot({ path: SHOT + '/ext-mobile-drawer.png' });
  await m.click('.side-link:has-text("Trash")'); await m.waitForTimeout(500); g = await geo(); ok(m.url().endsWith('/trash') && g.right <= 0, 'navigating closes the drawer');
  await m.context().close();
});

await api(a, `/api/murals/${mid}?permanent=1`, 'DELETE');
console.log('PAGE ERRORS', errors.length); errors.slice(0, 10).forEach((e) => console.log(' ', e));
console.log(`RESULT pass=${pass} fail=${fail}`); await browser.close(); process.exit(fail ? 1 : 0);
