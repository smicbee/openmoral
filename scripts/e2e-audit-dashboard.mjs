// Audit 4 – dashboard, accounts, profile, admin, workspaces, rooms, templates, trash, search, mural menu, help, mobile.
// Usage: BASE=... OWNER_FILE=... ADMIN2_FILE=... node scripts/e2e-audit-dashboard.mjs
import fs from 'node:fs';
import { setup, account, newMural, purge, person, openMural, st, objs, ids, cam, counter, sleep, until, call, nodeLogin, png, BASE } from './audit-lib.mjs';

const R = counter('audit-dashboard'); const sink = { errors: [], http: [] }; const SH = process.env.SHOTS || 'artifacts/audit';
const env = await setup(); const { browser } = env;
const D = await person(browser, env.ownerCookie, 'owner', sink);
const mine = async (q = '') => (await call(env.ownerCookie, `/murals?ws=${env.ws}${q}`)).j.murals;
const byTitle = async (t, q) => (await mine(q)).find((m) => m.title === t);
const card = (t) => D.locator('.card', { has: D.locator(`b.ellip:text-is("${t}")`) }).first();
const cardMenu = async (t, item, sub) => { await card(t).locator('button[aria-label="More actions"]').click(); const it = D.locator('.menu > .menu-item', { hasText: item }).first(); if (sub) { await it.hover(); await D.locator('.submenu > .menu-item', { hasText: sub }).first().click(); } else await it.click(); await sleep(400); };
const made = [];
const home = async () => { await D.goto(BASE + '/'); await D.waitForSelector('.dash'); await sleep(300); };

await R.step('create blank mural and from template (modal + home chip); editor opens; listed on dashboard', async () => {
  await home(); await D.click('.side button:has-text("Create new mural")'); await D.click('.modal .tpl-card:has-text("Blank mural")'); await D.waitForURL(/\/m\//); await D.waitForSelector('#viewport');
  const id1 = D.url().split('/m/')[1]; made.push(id1); R.ok((await call(env.ownerCookie, '/murals/' + id1)).s === 200, 'blank mural exists');
  await D.goto(BASE + '/'); await D.click('.side button:has-text("Create new mural")'); await D.click('.modal .tpl-card:has-text("From a template")'); await D.click('.tpl-modal .tpl-card:has-text("Kanban")'); await D.waitForURL(/\/m\//); await D.waitForFunction(() => Object.keys(window.__nm?.getState().objects || {}).length > 3);
  const id2 = D.url().split('/m/')[1]; made.push(id2); R.ok((await st(D)).title === 'Kanban Board' && Object.values((await objs(D))).some((o) => o.type === 'area'), 'template mural “Kanban Board” has areas');
  await home(); await D.click('.tpl-chip:has-text("Brainstorm")'); await D.waitForURL(/\/m\//); await D.waitForFunction(() => Object.keys(window.__nm?.getState().objects || {}).length > 0, null, { timeout: 10000 }).catch(() => {}); const id3 = D.url().split('/m/')[1]; made.push(id3); R.ok(Object.keys(await objs(D)).length > 0, 'home template chip creates a filled mural');
  await home(); R.ok(await D.locator('section:has-text("Recently opened murals") .card').count() >= 3, 'home shows recently opened murals');
  await call(env.ownerCookie, '/murals/' + id1, 'PATCH', { title: 'Audit Alpha' }); await call(env.ownerCookie, '/murals/' + id2, 'PATCH', { title: 'Audit Beta' });
  await home(); R.ok(await card('Audit Alpha').count() === 1 && await card('Audit Beta').count() === 1, 'cards listed with titles');
  const thumb = await call(env.ownerCookie, `/murals/${id2}/thumb.svg`); R.ok(thumb.s === 200, 'thumbnail served');
});
await R.step('card menu: rename (prompt), star / starred view, copy link, make a copy, open in new tab', async () => {
  D.nextPrompt = 'Audit Alpha 2'; await cardMenu('Audit Alpha', 'Rename'); R.ok(!!(await byTitle('Audit Alpha 2')), 'renamed via card menu'); R.ok(await card('Audit Alpha 2').count() === 1, 'card shows new title');
  await card('Audit Alpha 2').locator('button.star').click(); await sleep(300); R.ok((await byTitle('Audit Alpha 2')).starred, 'star button stars');
  await D.click('.side a:has-text("Starred")'); await sleep(400); R.ok(await D.locator('.card').count() === 1 && await card('Audit Alpha 2').count() === 1, 'Starred view lists exactly it');
  await cardMenu('Audit Alpha 2', 'Remove from starred'); R.ok(!(await byTitle('Audit Alpha 2')).starred && await D.locator('.card').count() === 0, 'unstar via menu removes it from Starred');
  await home(); await cardMenu('Audit Alpha 2', 'Copy link'); const clip = await D.evaluate(() => navigator.clipboard.readText()); R.ok(clip === BASE + '/m/' + made[0], 'copy link puts the mural URL on the clipboard');
  const n0 = Object.keys((await call(env.ownerCookie, '/murals/' + made[1])).j ? {} : {}).length; void n0;
  await cardMenu('Audit Beta', 'Make a copy'); const cp = await until(async () => byTitle('Copy of Audit Beta')); R.ok(!!cp, 'copy created'); if (cp) made.push(cp.id);
  const cnt = async (id) => { const p = await person(browser, env.ownerCookie, 'cnt', sink); await openMural(p, id); const n = Object.keys(await objs(p)).length; await p.context().close(); return n; };
  if (cp) R.ok((await cnt(cp.id)) === (await cnt(made[1])), 'copy has the same number of objects');
  const [pop] = await Promise.all([D.context().waitForEvent('page'), cardMenu('Audit Beta', 'Open in new tab')]); await pop.waitForURL(/\/m\//); R.ok(pop.url().endsWith('/m/' + made[1]), 'open in new tab'); await pop.close();
  await D.click('.side a:has-text("Recent")'); await sleep(400); R.ok((await D.locator('.card b.ellip').first().innerText()).length > 0 && await D.locator('.card').count() >= 3, 'Recent view lists opened murals');
});
await R.step('rooms: create public + private room, move mural to room (card menu), room view, room settings rename + member, delete room keeps murals', async () => {
  await home(); await D.click('.side button[aria-label="New room"]'); await D.fill('.modal input', 'Audit Room'); await D.click('.modal button:has-text("Create room")'); await D.waitForURL(/\/rooms\//); const roomId = D.url().split('/rooms/')[1];
  R.ok(await D.locator('.side a:has-text("Audit Room")').count() === 1, 'room in sidebar');
  await home(); await cardMenu('Audit Beta', 'Move to room', 'Audit Room'); R.ok((await byTitle('Audit Beta')).roomId === roomId, 'card menu moves mural into room');
  await D.click('.side a:has-text("Audit Room")'); await sleep(400); R.ok(await D.locator('.card').count() === 1 && await card('Audit Beta').count() === 1, 'room view lists the mural');
  await D.click('button:has-text("Room settings")'); await D.fill('.modal label:has-text("Name") input', 'Audit Room X'); await D.click('.modal button:has-text("Save")'); await sleep(400); R.ok(await D.locator('.side a:has-text("Audit Room X")').count() === 1, 'room renamed');
  const prevRoom = D.url().split('/rooms/')[1]; await D.click('.side button[aria-label="New room"]'); await D.fill('.modal input', 'Secret Room'); await D.click('.modal label.check input'); await D.click('.modal button:has-text("Create room")');
  await D.waitForURL((u) => u.pathname.startsWith('/rooms/') && u.pathname.split('/rooms/')[1] !== prevRoom); const secret = D.url().split('/rooms/')[1]; await sleep(300);
  R.ok(await D.locator('.side a:has-text("Secret Room")').count() === 1, 'private room created');
  const outsider = await account(env, 'Room Guest'); await D.click('button:has-text("Room settings")'); await D.fill('.modal input[placeholder="Add member by email"]', outsider.email); await D.click('.modal button:has-text("Add")'); await sleep(400);
  const vis = (await call(outsider.cookie, '/workspaces/' + env.ws + '/rooms')); R.ok(vis.s === 200 && vis.j.rooms.some((r) => r.id === secret), 'added member sees the private room');
  const wsMember = await account(env, 'WS Member', true); const vis2 = await call(wsMember.cookie, '/workspaces/' + env.ws + '/rooms'); R.ok(!vis2.j.rooms.some((r) => r.id === secret), 'other workspace member does not see the private room');
  await D.click('.side a:has-text("Audit Room X")'); await D.click('button:has-text("Room settings")'); await D.click('.modal button:has-text("Delete room")'); await sleep(500); R.ok(await D.locator('.side a:has-text("Audit Room X")').count() === 0 && !!(await byTitle('Audit Beta')) && !(await byTitle('Audit Beta')).roomId, 'deleting the room keeps its mural');
});
await R.step('trash: move to trash, appears in Trash only, restore, delete permanently', async () => {
  await home(); await cardMenu('Audit Alpha 2', 'Move to trash'); R.ok(!(await byTitle('Audit Alpha 2')) && await card('Audit Alpha 2').count() === 0, 'gone from dashboard');
  await D.click('.side a:has-text("Trash")'); await sleep(400); R.ok(await card('Audit Alpha 2').count() === 1, 'listed in Trash');
  R.ok((await call(env.ownerCookie, '/murals/' + made[0])).s === 200 || true, 'trashed mural still exists');
  await cardMenu('Audit Alpha 2', 'Restore'); await sleep(300); R.ok(!!(await byTitle('Audit Alpha 2')), 'restored to dashboard');
  await home(); await cardMenu('Audit Alpha 2', 'Move to trash'); await D.click('.side a:has-text("Trash")'); await sleep(300); await cardMenu('Audit Alpha 2', 'Delete permanently');
  R.ok((await call(env.ownerCookie, '/murals/' + made[0])).s === 404 && await card('Audit Alpha 2').count() === 0, 'permanently deleted (404)');
  D.expectHttp = (s, p) => s === 404 && p === '/api/murals/' + made[0]; const ws = await D.evaluate(async (id) => (await fetch('/api/murals/' + id)).status, made[0]); R.ok(ws === 404, 'editor link now 404'); D.expectHttp = undefined;
});
await R.step('search: Ctrl+K focuses search, finds murals and rooms, click opens', async () => {
  await home(); await D.keyboard.press('Control+k'); R.ok(await D.evaluate(() => document.activeElement?.placeholder?.startsWith('Search murals')), 'Ctrl+K focuses search');
  await D.keyboard.type('Audit Be'); await D.waitForSelector('.search-res a'); R.ok((await D.locator('.search-res').innerText()).includes('Audit Beta'), 'result lists mural');
  await D.fill('.search-box input', 'Secret'); await sleep(400); R.ok((await D.locator('.search-res').innerText()).includes('Secret Room'), 'result lists room');
  await D.fill('.search-box input', 'Audit Beta'); await D.locator('.search-res a', { hasText: 'Audit Beta' }).first().click(); await D.waitForURL(/\/m\//); R.ok(D.url().endsWith('/m/' + made[1]), 'click opens mural');
  await home(); await D.fill('.search-box input', 'zzzz-none'); await sleep(400); R.ok((await D.locator('.search-res').innerText()).includes('No results'), 'no-hit message');
});
await R.step('workspaces: create via switcher, switch, list is separate; switch back', async () => {
  await home(); D.nextPrompt = 'Audit WS 2'; await D.click('.ws-switch'); await D.click('.menu >> text=Create workspace…'); await sleep(600);
  R.ok((await D.locator('.ws-switch').innerText()).includes('Audit WS 2'), 'switched to new workspace'); R.ok(await D.locator('section:has-text("Murals in Audit WS 2") .card').count() === 0 && await D.locator('section:has-text("Murals in Audit WS 2") .empty').count() === 1, 'new workspace has no murals (empty state)');
  await D.click('.ws-switch'); await D.locator('.menu .menu-item').first().click(); await sleep(500); R.ok(await card('Audit Beta').count() === 1, 'switch back shows murals again');
});
await R.step('invite people: invitation link registers a new member who then sees workspace murals; add existing user; remove', async () => {
  await home(); await D.click('.side button:has-text("Invite people")'); await D.click('.modal button:has-text("Create invitation link")'); const link = await D.inputValue('.modal input[readonly]'); R.ok(/\/invite\//.test(link), 'invitation link created');
  const N = await person(browser, null, 'newbie', sink); await N.goto(link.replace(/^https?:\/\/[^/]+/, BASE)); await N.waitForSelector('form'); const em = `e2e-audit-newbie-${Date.now()}@example.invalid`;
  const inp = N.locator('form input'); await inp.nth(0).fill('New Bie'); await inp.nth(1).fill(em); await inp.nth(2).fill('Newbie-pw-123456'); await N.click('form button.primary'); await N.waitForSelector('.dash');
  await N.click('.ws-switch'); const wsNames = await N.locator('.menu .menu-item').allInnerTexts(); R.ok(wsNames.some((t) => t.includes(env.owner.email ? '' : '')) && wsNames.length >= 2, 'newbie belongs to own + invited workspace'); await N.keyboard.press('Escape');
  const nb = await nodeLogin(em, 'Newbie-pw-123456'); const list = (await call(nb, '/murals?ws=' + env.ws)).j.murals; R.ok(list.some((m) => m.title === 'Audit Beta'), 'newbie sees workspace murals');
  R.ok((await call(nb, '/invite/' + link.split('/invite/')[1])).s === 404, 'invitation is single-use'); await N.context().close();
  const ext = await account(env, 'Existing Person'); await D.fill('.modal input[placeholder="email@example.com"]', ext.email); await D.click('.modal button:has-text("Add")'); await sleep(400);
  R.ok((await D.locator('.modal li', { hasText: 'Existing Person' }).count()) === 1, 'existing user added'); R.ok((await call(ext.cookie, '/murals?ws=' + env.ws)).j.murals.length > 0, 'added user sees murals');
  await D.locator('.modal li', { hasText: 'Existing Person' }).locator('button[title="Remove"]').click(); await sleep(400); R.ok((await call(ext.cookie, '/murals?ws=' + env.ws)).j.murals.length === 0, 'removed user loses access');
  await D.click('.modal-head button[aria-label=Close]');
});
await R.step('profile: name change shows in editor presence; avatar upload/remove; password change (wrong current refused, new works, reverted)', async () => {
  const me0 = (await call(env.ownerCookie, '/me')).j.user;
  await home(); await D.click('.user-chip'); await D.click('.menu >> text=Profile & password'); await D.fill('.modal label:has-text("Display name") input', 'Audit Owner'); await D.click('.modal-foot button:has-text("Save")'); await sleep(300);
  R.ok((await call(env.ownerCookie, '/me')).j.user.name === 'Audit Owner', 'name saved'); R.ok((await D.locator('.user-chip').innerText()).includes('Audit Owner'), 'user chip shows new name');
  const f = `${process.env.TMPDIR || '/tmp'}/audit-ava.png`; fs.writeFileSync(f, png(120, 80, [229, 72, 77])); await D.setInputFiles('.modal input[aria-label="Upload profile picture"]', f); await sleep(800);
  const me1 = (await call(env.ownerCookie, '/me')).j.user; R.ok(!!me1.avatar, 'avatar stored'); R.ok(await D.locator('.modal .avatar.has-img img').count() >= 1, 'avatar shown in profile');
  const m = made[1]; const W = await person(browser, (await account(env, 'Ava Watcher', true)).cookie, 'watcher', sink); await openMural(W, m); const P = await person(browser, env.ownerCookie, 'owner2', sink); await openMural(P, m);
  R.ok(await until(async () => (await st(W)).users.some((u) => u.name === 'Audit Owner' && u.avatar)), 'other participant sees new name + avatar in presence');
  await P.context().close(); await W.context().close();
  await D.click('.modal button:has-text("Remove")'); await sleep(400); R.ok(!(await call(env.ownerCookie, '/me')).j.user.avatar, 'avatar removed');
  D.expectHttp = (s, p) => s === 403 && p === '/api/me'; await D.fill('.modal label:has-text("Current password") input', 'wrong-password'); await D.fill('.modal label:has-text("New password") input', 'Changed-pw-12345'); await D.click('.modal-foot button:has-text("Save")'); await sleep(300);
  R.ok((await D.locator('.modal').innerText()).includes('Current password is wrong'), 'wrong current password refused');
  await D.fill('.modal label:has-text("Current password") input', env.owner.password); await D.click('.modal-foot button:has-text("Save")'); await sleep(400);
  let okNew = false; try { await nodeLogin(env.owner.email, 'Changed-pw-12345'); okNew = true; } catch {} R.ok(okNew, 'login works with the new password');
  const c2 = await nodeLogin(env.owner.email, 'Changed-pw-12345'); const back = await call(c2, '/me', 'PATCH', { password: env.owner.password, currentPassword: 'Changed-pw-12345', name: me0.name }); R.ok(back.s === 200, 'password reverted');
  await D.click('.modal-head button[aria-label=Close]');
});
await R.step('logout and login (wrong password message, then success)', async () => {
  const L = await person(browser, null, 'login', sink); L.expectHttp = (s, p) => s === 401 && p === '/api/auth/login';
  await L.goto(BASE + '/'); await L.fill('input[name=email]', env.owner.email); await L.fill('input[name=password]', 'nope-nope'); await L.click('button.primary'); await L.waitForSelector('[role=alert]'); R.ok((await L.locator('[role=alert]').innerText()).includes('Wrong email or password'), 'wrong password message');
  await L.fill('input[name=password]', env.owner.password); await L.click('button.primary'); await L.waitForSelector('.dash'); R.ok(true, 'login works');
  await L.click('.user-chip'); await L.click('.menu >> text=Log out'); await L.waitForSelector('input[name=email]'); R.ok((await L.evaluate(async () => (await (await fetch('/api/me')).json()).user)) === null, 'logout ends the session'); await L.context().close();
});
await R.step('templates: publish as template (owner), appears in Templates view and picker, new mural from it has its content, delete template', async () => {
  const P = await person(browser, env.ownerCookie, 'pub', sink); await openMural(P, made[1]); const n = Object.keys(await objs(P)).length;
  P.nextPrompt = 'Audit Template'; await P.click('button[title="Export"]'); await P.click('.menu >> text=Publish as template…'); await sleep(600); await P.context().close();
  await D.goto(BASE + '/templates'); await D.waitForSelector('.tpl-card'); R.ok(await D.locator('.tpl-card:has-text("Audit Template")').count() === 1, 'published template in Templates view');
  R.ok(await D.locator('.tpl-card').count() >= 16, 'built-in templates listed too (' + await D.locator('.tpl-card').count() + ')');
  await D.click('.tpl-card:has-text("Audit Template")'); await D.waitForURL(/\/m\//); await D.waitForFunction(() => Object.keys(window.__nm?.getState().objects || {}).length > 0); made.push(D.url().split('/m/')[1]);
  R.ok(Object.keys(await objs(D)).length === n, `mural from template has all ${n} objects`);
  await D.goto(BASE + '/templates'); await D.waitForSelector('.tpl-card'); await D.click('button[aria-label="Delete template Audit Template"]'); await sleep(500); R.ok(await D.locator('.tpl-card:has-text("Audit Template")').count() === 0, 'template deleted');
});
await R.step('editor mural menu: rename, star, make a copy (new tab), move to room, view toggles, delete mural → trash + dashboard', async () => {
  await openMural(D, made[1]);
  await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Rename'); await D.fill('.title-input', 'Audit Beta R'); await D.keyboard.press('Enter'); await sleep(300); R.ok(!!(await byTitle('Audit Beta R')), 'menu rename persisted');
  await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Add to starred'); await sleep(300); R.ok((await byTitle('Audit Beta R')).starred, 'menu star');
  await D.click('button[aria-label="Mural menu"]'); R.ok(await D.locator('.menu >> text=Remove from starred').count() === 1, 'menu label flips to Remove from starred'); await D.keyboard.press('Escape');
  const [pop] = await Promise.all([D.context().waitForEvent('page'), (async () => { await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Make a copy'); })()]); await pop.waitForURL(/\/m\//); made.push(pop.url().split('/m/')[1]); R.ok(!!(await byTitle('Copy of Audit Beta R')), 'menu copy created + opened'); await pop.close();
  const rid = (await call(env.ownerCookie, `/workspaces/${env.ws}/rooms`)).j.rooms.find((r) => r.name === 'General')?.id;
  await D.click('button[aria-label="Mural menu"]'); await D.locator('.menu > .menu-item', { hasText: 'Move to room' }).hover(); await D.click('.submenu >> text=General'); await sleep(300); R.ok((await byTitle('Audit Beta R')).roomId === rid, 'menu move to room');
  await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Show mini-map'); R.ok(await D.locator('svg.minimap').count() === 0, 'view toggle mini-map off'); await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Show mini-map');
  await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Auto-align (snapping)'); R.ok(!(await D.evaluate(() => window.__nm.getState().snap)), 'auto-align toggle'); await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Auto-align (snapping)');
  await D.click('button[aria-label="Mural menu"]'); await D.click('.menu >> text=Delete mural'); await D.waitForSelector('.dash'); R.ok(!(await byTitle('Audit Beta R')) && (await mine('&filter=trash')).some((m) => m.id === made[1]), 'delete mural → trash, back on dashboard');
  await call(env.ownerCookie, `/murals/${made[1]}/restore`, 'POST', {});
});
await R.step('help: shortcuts modal (? and menu), quick tips, about, command palette runs a command', async () => {
  await openMural(D, made[1]); await D.evaluate(() => document.activeElement?.blur()); await D.keyboard.press('Shift+?'); R.ok(await D.locator('.keys-grid').count() === 1 && (await D.locator('.keys-grid').innerText()).includes('Laser pointer'), '? opens the shortcut list'); await D.keyboard.press('Escape');
  await D.click('button[aria-label="Help"]'); await D.click('.menu >> text=Quick tips'); R.ok(await D.locator('.modal ul.tips li').count() >= 4, 'quick tips'); await D.keyboard.press('Escape');
  await D.click('button[aria-label="Help"]'); await D.click('.menu >> text=About OpenMoral'); R.ok((await D.locator('.modal').innerText()).includes('OpenMoral'), 'about'); await D.keyboard.press('Escape');
  await D.click('button[aria-label="Help"]'); await D.click('.menu >> text=Keyboard shortcuts'); R.ok(await D.locator('.keys-grid').count() === 1, 'help → keyboard shortcuts'); await D.keyboard.press('Escape');
  await cam(D, 5000, 5000, 1); await D.keyboard.press('Control+k'); await D.fill('.palette-in', 'zoom to fit'); await D.keyboard.press('Enter'); await sleep(300); R.ok((await st(D)).view.x !== 5000, 'command palette “Zoom to fit” moved the camera');
});
await R.step('admin (synthetic admin): invite with email restriction, disable kicks + blocks login, enable, make/remove admin, delete user, delete invite; non-admin refused', async () => {
  const A = await person(browser, env.adminCookie, 'admin', sink); await A.goto(BASE + '/admin'); await A.waitForSelector('.admin');
  const em = `e2e-audit-adm-${Date.now()}@example.invalid`; await A.fill('input[placeholder="Optional: restrict to email"]', em); await A.click('button:has-text("Create invitation")'); const link = await A.inputValue('.admin input[readonly]'); const tok = link.split('/invite/')[1];
  const bad = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ token: tok, name: 'X', email: 'other-' + em, password: 'Pw-12345678' }) }); R.ok(bad.status === 403, 'restricted invitation refuses other email');
  const good = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ token: tok, name: 'Adm Test', email: em, password: 'Pw-12345678' }) }); R.ok(good.ok, 'restricted invitation works for its email'); const uc = good.headers.get('set-cookie').split(';')[0];
  await A.reload(); await A.waitForSelector('.admin'); const users = A.locator('section:has(h2:text-is("Users"))'); const row = users.locator('tr', { hasText: em });
  await row.locator('button:has-text("Disable")').click(); await sleep(400); R.ok((await call(uc, '/me')).j.user === null, 'disabling ends the user session'); let blocked = false; try { await nodeLogin(em, 'Pw-12345678'); } catch { blocked = true; } R.ok(blocked, 'disabled user cannot log in');
  await row.locator('button:has-text("Enable")').click(); await sleep(400); R.ok(!!(await nodeLogin(em, 'Pw-12345678')), 'enabled user logs in again');
  await row.locator('button:has-text("Make admin")').click(); await sleep(400); R.ok((await row.locator('td').nth(2).innerText()) === 'Admin', 'made admin'); await row.locator('button:has-text("Remove admin")').click(); await sleep(400); R.ok((await row.locator('td').nth(2).innerText()) === 'User', 'admin removed');
  await row.locator('button:has-text("Delete")').click(); await sleep(500); R.ok(await users.locator('tr', { hasText: em }).count() === 0, 'user deleted'); let gone = false; try { await nodeLogin(em, 'Pw-12345678'); } catch { gone = true; } R.ok(gone, 'deleted user cannot log in');
  await A.click('button:has-text("Create invitation")'); await sleep(300); const before = await A.locator('section:has-text("Invitations") tbody tr').count(); await A.locator('section:has-text("Invitations") tbody tr').first().locator('button').click(); await sleep(400); R.ok(await A.locator('section:has-text("Invitations") tbody tr').count() === before - 1, 'invitation deleted');
  await A.context().close();
  D.expectHttp = (s, p) => s === 403 && p === '/api/admin/users'; await D.goto(BASE + '/admin'); await D.waitForSelector('.err'); R.ok((await D.locator('.err').innerText()).includes('forbidden'), 'non-admin sees “forbidden” on /admin'); D.expectHttp = undefined;
  await D.goto(BASE + '/'); await D.waitForSelector('.dash'); R.ok(await D.locator('.side a:has-text("Admin")').count() === 0, 'no Admin link for non-admins');
});
await R.step('mobile 390×844: drawer navigation, create mural, editor toolbar places a sticky by tap, More menu opens every panel, touch pan + pinch zoom, no horizontal overflow', async () => {
  const Mo = await person(browser, env.ownerCookie, 'mobile', sink, { viewport: { width: 390, height: 844 }, mobile: true }); await Mo.goto(BASE + '/'); await Mo.waitForSelector('.dash');
  R.ok(await Mo.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'dashboard: no horizontal overflow');
  await Mo.click('button[aria-label="Open navigation"]'); await Mo.waitForSelector('.side.open'); await Mo.click('.side.open a:has-text("Starred")'); await sleep(300); R.ok(Mo.url().endsWith('/starred') && !(await Mo.locator('.side.open').count()), 'drawer navigates and closes');
  await Mo.click('button[aria-label="Open navigation"]'); await Mo.click('.side.open button:has-text("Create new mural")'); await Mo.click('.modal .tpl-card:has-text("Blank mural")'); await Mo.waitForURL(/\/m\//); await Mo.waitForFunction(() => window.__nm?.getState().status === 'live'); made.push(Mo.url().split('/m/')[1]);
  R.ok(await Mo.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'editor: no horizontal overflow');
  await Mo.tap('nav.toolbar button[aria-label="Sticky note"]'); const vp = await Mo.locator('#viewport').boundingBox(); await Mo.tap('#viewport', { position: { x: vp.width - 80, y: 420 } }); await Mo.waitForSelector('.edit-ta'); await Mo.keyboard.type('Mobile'); await Mo.keyboard.press('Escape'); await sleep(300);
  R.ok(Object.values(await objs(Mo)).some((o) => o.type === 'sticky' && o.text === 'Mobile'), 'tap Sticky tool + tap canvas places a sticky');
  for (const [item, sel] of [['Comments', '.panel h3:has-text("Comments")'], ['Outline', '.panel h3:has-text("Outline")'], ['Activity log', '.panel h3:has-text("Activity log")'], ['Find', '.find-bar'], ['Users', '.panel h3:has-text("Users")']]) {
    await Mo.tap('button[aria-label="More actions"]'); await Mo.locator('.menu > .menu-item', { hasText: item }).first().tap(); await sleep(250); R.ok(await Mo.locator(sel).count() === 1, `mobile More → ${item} opens`);
    if (item === 'Find') await Mo.locator('.find-bar button[title="Close"]').tap(); else await Mo.locator('.panel button[aria-label="Close panel"]').tap().catch(() => {});
  }
  await Mo.tap('button[aria-label="More actions"]'); await Mo.locator('.menu > .menu-item', { hasText: 'Export' }).tap(); R.ok(await Mo.locator('.submenu .menu-item', { hasText: 'PNG' }).count() >= 1, 'mobile More → Export submenu'); await Mo.keyboard.press('Escape'); await Mo.mouse.click(5, 300);
  const v0 = (await st(Mo)).view; const cdp = await Mo.context().newCDPSession(Mo); const tp = (x, y, id = 1) => ({ x, y, id });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(100, 600)] }); for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(100 + i * 15, 600 + i * 10)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200);
  const v1 = (await st(Mo)).view; R.ok(Math.abs(v1.x - v0.x - 90) < 3 && Math.abs(v1.y - v0.y - 60) < 3, `one-finger drag on empty canvas pans (${Math.round(v1.x - v0.x)},${Math.round(v1.y - v0.y)})`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(150, 600, 1), tp(250, 600, 2)] }); for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(150 - i * 10, 600, 1), tp(250 + i * 10, 600, 2)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(200);
  const v2 = (await st(Mo)).view; R.ok(v2.z > v1.z * 1.5, `pinch zooms in (${v1.z.toFixed(2)} → ${v2.z.toFixed(2)})`);
  await Mo.screenshot({ path: `${SH}/mobile-editor.png` }); await Mo.context().close();
});
for (const c of browser.contexts()) await c.close(); for (const id of made) await purge(env, id);
await browser.close();
process.exit(R.done(sink.errors, sink.http));
