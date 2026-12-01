// End-to-end test: two clients, realtime sync, persistence checks, permissions. Usage: BASE=http://127.0.0.1:3099 ADMIN_FILE=... node scripts/e2e.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:3099';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
const BMAIL = `e2e-test-b-${Date.now()}@example.invalid`; let pass = 0, fail = 0; const log = [];
const ok = (c, m) => { (c ? pass++ : fail++); log.push((c ? 'PASS ' : 'FAIL ') + m); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const errors = [];
const browser = await launch();
async function newClient(name) { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(name + ' console: ' + m.text().slice(0, 200))); return { ctx, p }; }
const api = async (p, path, method = 'GET', body) => p.evaluate(async ([path, method, body]) => { const r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; }, [path, method, body]);
const A = await newClient('A'); const a = A.p;
await a.goto(BASE + '/'); await a.waitForSelector('input[name=email]');
// wrong password
await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', 'wrong-password'); await a.click('button.primary'); await a.waitForSelector('.err');
ok(await a.locator('.err').count() > 0, 'login with wrong password is rejected');
await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
ok(true, 'owner login works'); await a.screenshot({ path: SHOT + '/01-dashboard.png' });
// public registration closed
const reg = await api(a, '/auth/register', 'POST', { token: 'nope', name: 'x', email: 'x@y.de', password: 'abcdefgh1' }); ok(reg.s === 403, 'registration without invitation is refused (403)');
// create mural from template picker
await a.click('text=Create new mural'); await a.click('.modal >> text=Blank mural'); await a.waitForURL(/\/m\//); await a.waitForSelector('#viewport'); await a.waitForSelector('.topbar');
const muralUrl = a.url(); const mid = muralUrl.split('/m/')[1];
// add sticky by double click
await a.dblclick('#viewport', { position: { x: 600, y: 400 } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type('Hello from A'); await a.keyboard.press('Enter');
await a.waitForSelector('.t-sticky'); ok((await a.locator('.t-sticky').count()) === 1, 'sticky created via double-click');
// invite user B via API
const lobby = await api(a, '/workspaces', 'POST', { name: 'E2E lobby' }); const inv = await api(a, '/invites', 'POST', { workspaceId: lobby.j.id }); ok(inv.s === 200 && inv.j.token, 'workspace owner can create invitation');
const B = await newClient('B'); const b = B.p; await b.goto(BASE + '/invite/' + inv.j.token); await b.waitForSelector('input[type=password]');
const inputs = b.locator('form input'); await inputs.nth(0).fill('Test Bee'); await inputs.nth(1).fill(BMAIL); await inputs.nth(2).fill('Sup3r-test-pw-' + Date.now()); await b.click('button.primary'); await b.waitForSelector('.dash');
ok(true, 'invited user B registers and lands on dashboard');
// B has no access yet
await b.goto(BASE + '/m/' + mid); await b.waitForSelector('text=No access to this mural'); ok(true, 'non-member B is denied access to mural (UI)');
const noWs = await b.evaluate(async (mid) => { const r = await fetch('/api/murals/' + mid); return r.status; }, mid); ok(noWs === 404, 'REST for non-member returns 404 (' + noWs + ')');
const wsDenied = await b.evaluate(async (mid) => new Promise((res) => { const w = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws?mural=' + mid); w.onopen = () => res('open'); w.onerror = () => res('rejected'); w.onclose = () => res('rejected'); }), mid); ok(wsDenied === 'rejected', 'WebSocket for non-member is rejected');
// share B as member
const sh = await api(a, `/murals/${mid}/members`, 'PUT', { email: BMAIL, role: 'member' }); ok(sh.s === 200, 'A shares mural with B as member');
await b.goto(BASE + '/m/' + mid); await b.waitForSelector('.t-sticky'); ok((await b.locator('.t-sticky').count()) === 1, 'B sees existing sticky after join');
// realtime A -> B
await a.dblclick('#viewport', { position: { x: 900, y: 400 } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type('Second note'); await a.keyboard.press('Enter');
await b.waitForFunction(() => document.querySelectorAll('.t-sticky').length === 2, null, { timeout: 5000 }); ok(true, 'REALTIME: B sees A\'s new sticky live');
// realtime B -> A
await b.dblclick('#viewport', { position: { x: 700, y: 650 } }); await b.waitForSelector('.edit-ta'); await b.keyboard.type('From B'); await b.keyboard.press('Enter');
await a.waitForFunction(() => document.querySelectorAll('.t-sticky').length === 3, null, { timeout: 5000 }); ok(true, 'REALTIME: A sees B\'s new sticky live');
// cursors
await b.mouse.move(500, 300); await b.mouse.move(520, 320); await a.waitForSelector('.cursor', { timeout: 5000 }); ok(true, 'live cursor of B visible on A');
await a.screenshot({ path: SHOT + '/02-editor.png' });
// facilitation effects across clients (A facilitator/owner, B member)
const fac = async (item) => { await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=' + item); };
await fac('Summon participants'); await b.waitForSelector('.banner:has-text("summoned")', { timeout: 5000 }); ok(true, 'FX: summon shows banner on B');
await fac('Celebrate'); await b.waitForSelector('.toast:has-text("celebrating")', { timeout: 5000 }); ok(true, 'FX: celebrate reaches B');
await b.click('.react-bar button >> nth=0'); await a.waitForSelector('.float-react', { timeout: 5000 }); ok(true, 'FX: reaction from B floats on A');
await a.mouse.move(400, 300); await a.keyboard.down('h'); await a.mouse.move(450, 330, { steps: 5 }); await a.mouse.move(520, 360, { steps: 5 }); await b.waitForSelector('svg.laser', { timeout: 5000 });
const laserAB = await Promise.all([a.locator('svg.laser circle').count(), b.evaluate(() => { const c = document.querySelector('svg.laser circle'); return c ? { cx: +c.getAttribute('cx'), cy: +c.getAttribute('cy') } : null; })]);
ok(laserAB[0] > 0 && !!laserAB[1] && Number.isFinite(laserAB[1].cx), 'FX: laser pointer trail visible on A and B (' + (laserAB[1] ? Math.round(laserAB[1].cx) + ',' + Math.round(laserAB[1].cy) : 'none') + ')');
await a.keyboard.up('h'); await a.waitForTimeout(150); ok(await b.locator('svg.laser').count() > 0, 'FX: laser trail fades after release');
await b.click('button[aria-label="Facilitate"]', { timeout: 1500 }).catch(() => {}); ok((await b.locator('button:has-text("Facilitate")').count()) === 0, 'member B has no Facilitate menu');
// private mode: A adds while private -> B must not see; after end B sees
await a.keyboard.press('Escape'); await a.mouse.click(1250, 150); await fac('Private mode'); await b.waitForSelector('.pill.private'); const nB = await b.locator('.t-sticky').count();
await a.dblclick('#viewport', { position: { x: 1100, y: 300 } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type('SECRET'); await a.keyboard.press('Enter'); await b.waitForTimeout(800);
ok((await b.locator('.t-sticky').count()) === nB && (await a.locator('.t-sticky').count()) === nB + 1, 'PRIVATE MODE: B does not see A\'s new note');
await fac('Private mode'); await b.waitForFunction((n) => document.querySelectorAll('.t-sticky').length === n + 1, nB, { timeout: 5000 }); ok(true, 'PRIVATE MODE: note appears for B after mode ends');
// facilitator lock: A locks SECRET sticky; B cannot delete it
await a.click('.t-sticky:has-text("SECRET")', { button: 'right' }); await a.click('.menu >> text=Facilitator lock'); await b.waitForTimeout(500);
await b.click('.t-sticky:has-text("SECRET")'); await b.keyboard.press('Delete'); await b.waitForTimeout(700); ok((await a.locator('.t-sticky:has-text("SECRET")').count()) === 1, 'FACILITATOR LOCK: member cannot delete locked note');
// viewer permission: downgrade B to viewer and verify edit rejection
await api(a, `/murals/${mid}/members`, 'PUT', { email: BMAIL, role: 'viewer' }); await b.waitForTimeout(1500); await b.waitForSelector('.t-sticky', { timeout: 8000 });
await b.dblclick('#viewport', { position: { x: 300, y: 700 } }).catch(() => {}); await b.waitForTimeout(800); ok((await a.locator('.t-sticky').count()) === 4, 'viewer B cannot add objects (server rejects)');
// facilitate: timer + voting by A (owner)
await a.click('button:has-text("Facilitate")'); await a.click('text=Timer…'); await a.click('button:has-text("Start timer")'); await a.waitForSelector('.timer-badge'); ok(true, 'timer started'); await b.waitForSelector('.timer-badge', { timeout: 5000 }); ok(true, 'timer visible on B');
await a.screenshot({ path: SHOT + '/03-timer.png' });
await a.click('button:has-text("Facilitate")'); await a.hover('text=Voting'); await a.click('text=Start voting session'); await a.waitForSelector('text=Name of session'); await a.screenshot({ path: SHOT + '/04-vote-dialog.png' }); await a.click('.modal-foot .primary');
await a.waitForSelector('.vote-bar'); await b.waitForSelector('text=Begin voting', { timeout: 5000 }); ok(true, 'voting session started and B notified');
await a.click('.modal-foot button:has-text("Begin voting")').catch(() => {}); 
await b.click('.modal-foot button:has-text("Begin voting")'); await b.waitForTimeout(300);
// B (viewer) votes on a sticky by clicking
const st = b.locator('.t-sticky').first(); const box = await st.boundingBox(); await b.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await b.waitForSelector('.vote-bubble', { timeout: 5000 }); ok(true, 'B cast a vote (red bubble)');
await a.click('.vote-bar button:has-text("End voting session")'); await a.waitForSelector('text=Voting results'); const rows = await a.locator('.res-table tbody tr').count(); ok(rows >= 1, 'results page lists voted object'); await a.screenshot({ path: SHOT + '/05-vote-results.png' });
await a.keyboard.press('Escape');
// persistence: reload A
await a.reload(); await a.waitForSelector('.t-sticky'); ok((await a.locator('.t-sticky').count()) === 4, 'objects persisted after reload');
// cleanup test data
const del = await api(a, `/murals/${mid}?permanent=1`, 'DELETE'); ok(del.s === 200, 'test mural purged (accounts: scripts/testenv.mjs teardown)');
fs.writeFileSync(SHOT + '/../e2e-last.json', JSON.stringify({ mid, muralUrl, pass, fail, errors, log }, null, 1));
console.log('BOARD', mid); console.log('PAGE ERRORS', errors.length); errors.slice(0, 10).forEach((e) => console.log(' ', e));
console.log(`RESULT pass=${pass} fail=${fail}`); await browser.close(); process.exit(fail ? 1 : 0);
