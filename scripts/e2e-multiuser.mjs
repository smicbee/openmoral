// Multi-user suite: 8 concurrent browser clients (owner, facilitator, 3 members, viewer, 2 link visitors) against the
// public URL. Concurrent create/move/edit (also of the same object), convergence by state hash on every client, after
// reload and after a service restart; presence/cursors/join/leave; voting, timer, summon/take control, private mode,
// facilitator lock with many participants; rights (viewer/visitor refusals, demotion and removal mid-session);
// a dropped connection during edits; a flooding client next to normal users. Synthetic accounts only.
// Usage: BASE=... ADMIN_FILE=<test owner creds> SHOTS=dir [RESTART=1] node scripts/e2e-multiuser.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs'; import { execSync } from 'node:child_process';
import { BASE, readCreds, counter, nodeLogin, call, mkUser, visitorCookie, pageFor, openMural, state, boardHash, commit, sleep, until } from './lib2.mjs';
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true });
const T = counter(); const { ok, step } = T; const errors = T.errors; const t0 = Date.now(); const log = (m) => console.log(`  [${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const owner = readCreds(process.env.ADMIN_FILE); const ownerCookie = await nodeLogin(owner.email, owner.password);
const wsId = (await call(ownerCookie, '/workspaces')).j.workspaces.find((w) => w.role === 'owner').id;
const lobby = (await call(ownerCookie, '/workspaces', 'POST', { name: 'Multiuser lobby' })).j.id;
const mid = (await call(ownerCookie, '/murals', 'POST', { wsId, title: 'Multi-user workshop' })).j.id;
const F = await mkUser(ownerCookie, lobby, 'Fiona Facilitator'), M1 = await mkUser(ownerCookie, lobby, 'Max Member'), M2 = await mkUser(ownerCookie, lobby, 'Mia Member'), M3 = await mkUser(ownerCookie, lobby, 'Mo Member'), V = await mkUser(ownerCookie, lobby, 'Vic Viewer');
for (const [u, role] of [[F, 'facilitator'], [M1, 'member'], [M2, 'member'], [M3, 'member'], [V, 'viewer']]) await call(ownerCookie, `/murals/${mid}/members`, 'PUT', { userId: u.id, role });
const share = (await call(ownerCookie, '/murals/' + mid, 'PATCH', { shareMode: 'edit' })).j.mural.shareToken;
const G2 = await visitorCookie(share, 'Gus Guest');
const browser = await launch(); const vp = { width: 1100, height: 720 };
const C = {}; // label -> page
C.A = await pageFor(browser, ownerCookie, 'A', errors, { viewport: vp }); C.F = await pageFor(browser, F.cookie, 'F', errors, { viewport: vp });
C.M1 = await pageFor(browser, M1.cookie, 'M1', errors, { viewport: vp }); C.M2 = await pageFor(browser, M2.cookie, 'M2', errors, { viewport: vp }); C.M3 = await pageFor(browser, M3.cookie, 'M3', errors, { viewport: vp });
C.V = await pageFor(browser, V.cookie, 'V', errors, { viewport: vp }); C.G1 = await pageFor(browser, null, 'G1', errors, { viewport: vp }); C.G2 = await pageFor(browser, G2.cookie, 'G2', errors, { viewport: vp });
const all = () => Object.values(C); const editors = () => ['A', 'F', 'M1', 'M2', 'M3', 'G1', 'G2'].map((k) => C[k]);
const hashes = async () => Promise.all(all().map((p) => boardHash(p)));
const converged = async (ms = 20000) => until(async () => { const h = await hashes(); return new Set(h).size === 1 ? h[0] : null; }, ms, 400);
const live = (p) => p.waitForFunction(() => window.__nm?.getState().status === 'live', null, { timeout: 30000 });

/* ---------- join & presence ---------- */
await step('join and presence', async () => {
  await C.G1.goto(BASE + '/s/' + share); await C.G1.fill('input', 'Gina Guest'); await C.G1.click('button.primary'); await C.G1.waitForSelector('.topbar', { timeout: 15000 }); await live(C.G1);
  await Promise.all(Object.entries(C).filter(([k]) => k !== 'G1').map(([, p]) => openMural(p, mid)));
  ok(await until(async () => (await Promise.all(all().map(async (p) => (await state(p)).users.length))).every((n) => n === 8), 10000), 'all 8 clients see 8 participants');
  const u = (await state(C.M1)).users; const role = (n) => u.find((x) => x.name === n);
  ok(role('E2E Owner')?.role === 'owner' && role('Fiona Facilitator')?.role === 'facilitator' && role('Max Member')?.role === 'member' && role('Vic Viewer')?.role === 'viewer' && role('Gina Guest')?.guest && role('Gus Guest')?.guest, 'presence carries the right roles and visitor flags');
  ok((await state(C.V)).role === 'viewer' && (await state(C.G1)).role === 'member' && (await state(C.F)).role === 'facilitator', 'each client got its role from the server');
  await C.V.goto('about:blank'); ok(await until(async () => (await state(C.A)).users.length === 7, 6000), 'leave: a closing participant disappears from presence');
  await openMural(C.V, mid); ok(await until(async () => (await Promise.all(all().map(async (p) => (await state(p)).users.length))).every((n) => n === 8), 8000), 'join: rejoining participant appears on every client');
});

/* ---------- live cursors ---------- */
await step('live cursors', async () => {
  for (let r = 0; r < 4; r++) await Promise.all(all().map((p, i) => p.mouse.move(150 + i * 105 + r * 6, 200 + (i % 4) * 110 + r * 5)));
  await sleep(800);
  const counts = await Promise.all(all().map((p) => p.locator('.cursor').count())); ok(counts.every((n) => n === 7), 'every client sees the 7 other live cursors (' + counts.join(',') + ')');
  const names = await C.A.locator('.cursor span').allInnerTexts(); ok(['Fiona Facilitator', 'Max Member', 'Mia Member', 'Mo Member', 'Vic Viewer', 'Gina Guest', 'Gus Guest'].every((n) => names.includes(n)), 'cursor labels show the participant names');
  await commit(C.A, [{ op: 'add', obj: { id: 'title', type: 'text', kind: 'title', x: 140, y: 120, w: 700, h: 60, text: 'Workshop with 8 people', fs: 40, b: true, z: 1 } }]); await sleep(300);
  for (let r = 0; r < 3; r++) await Promise.all(all().filter((p) => p !== C.A).map((p, i) => p.mouse.move(180 + i * 110 + r * 4, 300 + (i % 3) * 120 + r * 3))); await sleep(700);
  await C.A.screenshot({ path: SHOT + '/ext2-multiuser-cursors.png' });
});

/* ---------- concurrent create / move / edit ---------- */
let refHash;
await step('concurrent editing converges', async () => {
  await commit(C.A, [{ op: 'add', obj: { id: 'hot', type: 'sticky', x: 0, y: 700, w: 160, h: 160, color: '#FFF2A8', text: 'hot', fs: 18, z: 2 } }]); await sleep(500);
  // 7 editors x 30 stickies, in bursts, all at once
  await Promise.all(editors().map((p, i) => p.evaluate(async ([i]) => { const E = window.__nm.getState(); for (let b = 0; b < 6; b++) { const ops = []; for (let k = 0; k < 5; k++) { const n = b * 5 + k; ops.push({ op: 'add', obj: { id: `c${i}-${n}`, type: 'sticky', x: 200 + n * 30, y: 900 + i * 180, w: 120, h: 120, color: ['#FFF2A8', '#C7F0D4', '#CFE3FF', '#FFD2E6'][n % 4], text: `p${i} n${n}`, fs: 16, z: 10 + i * 100 + n } }); } E.commit(ops); await new Promise((r) => setTimeout(r, 60 + Math.random() * 80)); } }, [i])));
  // every editor also adds one sticky through the real UI (double-click)
  await Promise.all(editors().map(async (p, i) => { await p.mouse.dblclick(120 + i * 90, 560); await p.keyboard.type('ui ' + i); await p.keyboard.press('Escape'); }));
  log('created'); const h1 = await converged(); ok(!!h1 && +h1.split(':')[1] === 7 * 30 + 7 + 2, `after concurrent creation all 8 clients hold the same board (${h1})`);
  // concurrent moves of the same objects, concurrent text/colour edits of one object, delete-vs-edit races
  const targets = Array.from({ length: 40 }, (_, k) => `c${k % 7}-${(k * 7) % 30}`);
  await Promise.all(editors().map((p, i) => p.evaluate(async ([i, targets]) => { const E = window.__nm.getState(); for (let r = 0; r < 12; r++) {
    const id = targets[(i * 5 + r * 3) % targets.length]; const o = window.__nm.getState().objects[id];
    if (o) { for (let s = 0; s < 4; s++) { E.live(id, { x: o.x + (i - 3) * 9 * s, y: o.y + r * 4 }); await new Promise((q) => setTimeout(q, 25)); } E.flushLive(); }
    E.commit([{ op: 'set', id: 'hot', patch: { text: `edited by ${i} round ${r}`, ...(r % 3 === 0 ? { color: ['#FFF2A8', '#C7F0D4', '#CFE3FF', '#FFD2E6', '#FFE2B8', '#E0D4FF', '#FFC9C9'][i] } : {}), ...(i === 2 ? { w: 160 + r } : {}) } }]);
    if (r === 6 && i % 2 === 0) E.commit([{ op: 'del', id: targets[(i + 11) % targets.length] }]);
    if (r === 6 && i % 2 === 1) E.commit([{ op: 'set', id: targets[(i + 10) % targets.length], patch: { text: 'race ' + i } }]);
    await new Promise((q) => setTimeout(q, 20 + Math.random() * 60)); } }, [i, targets])));
  log('moved/edited'); refHash = await converged(); ok(!!refHash, `after concurrent moves, same-object edits and delete/edit races all 8 clients converge (${refHash || (await hashes()).join(' ')})`);
  const hot = await Promise.all(all().map(async (p) => (await state(p)).objects.hot?.text)); ok(new Set(hot).size === 1 && /^edited by \d round 11$/.test(hot[0]), 'the concurrently edited sticky has one final value everywhere (' + hot[0] + ')');
});

await step('reload and service restart keep the state', async () => {
  await Promise.all(all().map((p) => p.reload().then(() => live(p)))); await sleep(800);
  const h = await converged(10000); ok(h === refHash, `after all 8 clients reload: identical hash ${h}`);
  if (process.env.RESTART === '1') {
    execSync('systemctl --user restart ' + (process.env.SERVICE_NAME || 'openmoral.service')); log('service restarted');
    ok(await until(async () => (await Promise.all(all().map((p) => p.evaluate(() => window.__nm.getState().status)))).every((s) => s === 'live'), 30000, 500), 'all 8 clients reconnect by themselves after a service restart');
    const h2 = await converged(15000); ok(h2 === refHash, `after the service restart: identical hash ${h2}`);
    ok(await until(async () => (await state(C.A)).users.length === 8, 8000), 'presence complete again after restart');
  }
});

/* ---------- voting with everybody ---------- */
await step('voting with 8 participants', async () => {
  await C.A.evaluate(() => window.__nm.getState().send({ t: 'vote', action: 'start', name: 'Team vote', perPerson: 3, whoEnd: 'facilitators', types: ['sticky'], area: null }));
  const sid = await until(async () => (await state(C.A)).sessions.find((s) => s.status === 'active')?.id, 6000); ok(!!sid, 'facilitator starts a voting session that reaches everyone');
  await until(async () => (await Promise.all(all().map(async (p) => !!(await state(p)).sessions.find((s) => s.id === sid)))).every(Boolean), 6000);
  // deterministic plan: votes on c0-1 / c1-2 / c2-3; everyone tries a 4th vote which must be refused
  const plan = { A: ['c0-1', 'c0-1', 'c1-2'], F: ['c0-1', 'c1-2', 'c2-3'], M1: ['c0-1', 'c0-1', 'c0-1'], M2: ['c1-2', 'c1-2', 'c2-3'], M3: ['c2-3', 'c0-1', 'c1-2'], V: ['c2-3', 'c2-3', 'c0-1'], G1: ['c1-2', 'c0-1', 'c2-3'], G2: ['c0-1', 'c2-3', 'c2-3'] };
  const exp = {}; for (const v of Object.values(plan)) for (const id of v) exp[id] = (exp[id] || 0) + 1;
  await Promise.all(Object.entries(plan).map(([k, ids]) => C[k].evaluate(async ([sid, ids]) => { const E = window.__nm.getState(); for (const id of [...ids, 'c0-1']) { E.send({ t: 'vote', action: 'cast', session: sid, objId: id, delta: 1 }); await new Promise((r) => setTimeout(r, 40)); } }, [sid, ids])));
  ok(await until(async () => (await state(C.A)).sessions.find((s) => s.id === sid)?.left === 0, 8000), 'the “still voting” counter reaches 0 when all 8 have used their votes');
  await C.A.evaluate((sid) => window.__nm.getState().send({ t: 'vote', action: 'end', session: sid }), sid);
  const res = await until(async () => { const s = (await state(C.G2)).sessions.find((x) => x.id === sid); return s?.status === 'ended' && s.results; }, 6000);
  const got = Object.fromEntries((res || []).map((r) => [r.id, r.n])); ok(JSON.stringify(Object.keys(exp).sort().map((k) => [k, exp[k]])) === JSON.stringify(Object.keys(got).sort().map((k) => [k, got[k]])), `results count every vote exactly once, 4th votes refused (${JSON.stringify(got)} vs ${JSON.stringify(exp)})`);
  const voters = (await state(C.M3)).sessions.find((x) => x.id === sid)?.voters; ok(voters === 8, 'results show 8 voters on every client');
  for (const p of all()) await p.evaluate(() => window.__nm.setState({ votingUi: null }));
});

/* ---------- timer ---------- */
await step('timer in sync', async () => {
  await C.F.evaluate(() => window.__nm.getState().send({ t: 'timer', action: 'start', seconds: 300 })); await until(async () => (await Promise.all(all().map(async (p) => !!(await state(p)).timer?.running))).every(Boolean), 6000);
  const rem = () => Promise.all(all().map((p) => p.evaluate(() => { const s = window.__nm.getState(); const t = s.timer; return t.running ? (t.endsAt - (Date.now() - s.timerSkew)) / 1000 : t.remaining; })));
  const r1 = await rem(); ok(Math.max(...r1) - Math.min(...r1) < 1.5, `running timer agrees on all 8 clients (spread ${(Math.max(...r1) - Math.min(...r1)).toFixed(2)} s)`);
  await C.F.evaluate(() => window.__nm.getState().send({ t: 'timer', action: 'pause' })); await sleep(900); const r2 = await rem(); ok(new Set(r2.map((x) => Math.round(x))).size === 1, 'paused timer shows the same remaining time everywhere (' + Math.round(r2[0]) + ' s)');
  const bad = await C.M1.evaluate(async () => { const E = window.__nm.getState(); E.send({ t: 'timer', action: 'reset' }); await new Promise((r) => setTimeout(r, 700)); return !!window.__nm.getState().timer; }); ok(bad, 'a member cannot stop the timer');
  await C.F.evaluate(() => window.__nm.getState().send({ t: 'timer', action: 'reset' })); ok(await until(async () => (await Promise.all(all().map(async (p) => !(await state(p)).timer))).every(Boolean), 5000), 'facilitator resets the timer for everyone');
});

/* ---------- summon / take control / follow ---------- */
await step('summon, take control, follow', async () => {
  await C.A.evaluate(() => { const E = window.__nm.getState(); window.__nm.setState({ view: { x: -321, y: -654, z: 0.75 } }); E.send({ t: 'fx', kind: 'summon', v: { x: -321, y: -654, z: 0.75 } }); });
  ok(await until(async () => (await Promise.all(all().filter((p) => p !== C.A).map(async (p) => { const v = (await state(p)).view; return v.x === -321 && v.y === -654 && v.z === 0.75; }))).every(Boolean), 6000), 'summon brings all 7 others to the facilitator’s view');
  await C.A.evaluate(() => window.__nm.setState({ control: true, banner: { msg: 'guiding', keep: true, mine: true } })); await sleep(500);
  await C.A.evaluate(() => window.__nm.setState({ view: { x: 111, y: 222, z: 1.25 } }));
  ok(await until(async () => (await Promise.all(all().filter((p) => p !== C.A).map(async (p) => { const v = (await state(p)).view; return Math.abs(v.x - 111) < 1 && Math.abs(v.y - 222) < 1 && v.z === 1.25; }))).every(Boolean), 6000), 'take control: everyone follows the facilitator’s panning');
  await C.A.evaluate(() => { window.__nm.getState().send({ t: 'fx', kind: 'control', on: false }); window.__nm.setState({ control: false, banner: null }); }); await sleep(400);
  ok((await Promise.all(all().filter((p) => p !== C.A).map(async (p) => (await p.evaluate(() => window.__nm.getState().following)) === null))).every(Boolean), 'stopping control releases every follower');
  // member follows another member via the users panel
  const mcid = (await state(C.M2)).you.cid; await C.M3.evaluate((cid) => window.__nm.setState({ following: cid }), mcid); await C.M2.evaluate(() => window.__nm.setState({ view: { x: -50, y: 40, z: 0.9 } }));
  ok(await until(async () => { const v = (await state(C.M3)).view; return Math.abs(v.x + 50) < 1 && v.z === 0.9; }, 5000), 'follow: a member follows another member'); await C.M3.evaluate(() => window.__nm.setState({ following: null }));
});

/* ---------- private mode ---------- */
await step('private mode with many', async () => {
  await C.F.evaluate(() => window.__nm.getState().send({ t: 'private', on: true })); await until(async () => (await Promise.all(all().map(async (p) => !!(await state(p)).state.private))).every(Boolean), 6000);
  const authors = ['A', 'M1', 'M2', 'G1', 'G2']; await Promise.all(authors.map((k, i) => commit(C[k], [{ op: 'add', obj: { id: 'secret-' + k, type: 'sticky', x: 1600 + i * 160, y: 0, w: 140, h: 140, color: '#FFD2E6', text: 'secret of ' + k, fs: 16, z: 900 + i } }]))); await sleep(1500);
  const vis = await Promise.all(all().map(async (p) => Object.keys((await state(p)).objects).filter((k) => k.startsWith('secret-')).sort().join(',')));
  const labels = Object.keys(C); ok(labels.every((k, i) => vis[i] === (authors.includes(k) ? 'secret-' + k : '')), 'in private mode every client sees only its own private stickies (' + vis.map((v, i) => labels[i] + '=' + (v || '-')).join(' ') + ')');
  await C.F.evaluate(() => window.__nm.getState().send({ t: 'private', on: false }));
  ok(await until(async () => (await Promise.all(all().map(async (p) => Object.keys((await state(p)).objects).filter((k) => k.startsWith('secret-')).length))).every((n) => n === 5), 8000), 'ending private mode reveals all 5 to all 8 clients');
  const h = await converged(10000); ok(!!h, 'boards converge again after the reveal (' + h + ')');
});

/* ---------- facilitator lock ---------- */
await step('facilitator lock', async () => {
  await C.A.evaluate(() => { const E = window.__nm.getState(); E.commit([{ op: 'set', id: 'c3-3', patch: { flock: true } }]); }); await until(async () => (await state(C.M1)).objects['c3-3']?.flock, 5000);
  const before = (await state(C.A)).objects['c3-3'];
  await Promise.all(['M1', 'M2', 'G1'].map((k, i) => C[k].evaluate(([i]) => { const E = window.__nm.getState(); E.applyLocal([{ op: 'set', id: 'c3-3', patch: { x: 5000 + i, text: 'hijack' } }]); E.send({ t: 'ops', ops: [{ op: 'set', id: 'c3-3', patch: { x: 5000 + i, text: 'hijack' } }] }); }, [i]))); await sleep(1200);
  const after = await Promise.all(all().map(async (p) => (await state(p)).objects['c3-3'])); ok(after.every((o) => o.x === before.x && o.text === before.text), 'members and visitors cannot move or edit a facilitator-locked sticky; their optimistic change is rolled back by the server');
  await C.F.evaluate(() => window.__nm.getState().commit([{ op: 'set', id: 'c3-3', patch: { text: 'facilitator edit' } }])); ok(await until(async () => (await Promise.all(all().map(async (p) => (await state(p)).objects['c3-3']?.text === 'facilitator edit'))).every(Boolean), 5000), 'facilitator can still edit it, everyone sees it');
  const h = await converged(10000); ok(!!h, 'boards converged after lock conflicts');
});

/* ---------- rights ---------- */
await step('rights and revocation during the session', async () => {
  const n0 = Object.keys((await state(C.A)).objects).length;
  await C.V.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'add', obj: { id: 'viewer-write', type: 'sticky', x: 0, y: 0, w: 50, h: 50, text: 'x' } }] }));
  await C.V.evaluate(() => window.__nm.getState().send({ t: 'timer', action: 'start', seconds: 10 })); await sleep(800);
  ok(!(await state(C.A)).objects['viewer-write'] && !(await state(C.A)).timer && Object.keys((await state(C.A)).objects).length === n0, 'viewer write and facilitator actions are refused');
  ok(await C.V.locator('nav.toolbar button[aria-label="Sticky note"]').count() === 0, 'viewer UI offers no editing tools');
  await commit(C.G1, [{ op: 'add', obj: { id: 'guest-edit', type: 'sticky', x: 2400, y: 0, w: 120, h: 120, color: '#C7F0D4', text: 'from edit-link visitor', fs: 16, z: 950 } }]); ok(await until(async () => !!(await state(C.A)).objects['guest-edit'], 5000), 'edit-link visitor can add content');
  // link switched to view-only: visitors are reconnected as viewers immediately
  await call(ownerCookie, '/murals/' + mid, 'PATCH', { shareMode: 'view' });
  ok(await until(async () => (await state(C.G1)).role === 'viewer' && (await state(C.G2)).role === 'viewer', 12000), 'switching the link to view-only turns both visitors into viewers at once');
  await C.G1.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'set', id: 'guest-edit', patch: { text: 'after downgrade' } }] })); await sleep(700);
  ok((await state(C.A)).objects['guest-edit'].text === 'from edit-link visitor', 'downgraded visitor can no longer edit');
  // member demoted to viewer while working
  await call(ownerCookie, `/murals/${mid}/members`, 'PUT', { userId: M2.id, role: 'viewer' });
  ok(await until(async () => (await state(C.M2)).role === 'viewer', 12000), 'demoting a member takes effect immediately (reconnected as viewer)');
  await C.M2.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'set', id: 'hot', patch: { text: 'demoted write' } }] })); await sleep(700); ok((await state(C.A)).objects.hot.text !== 'demoted write', 'demoted member cannot write any more');
  ok(await C.M2.locator('.pill.warn:has-text("View only")').count() === 1, 'demoted member sees the View only badge');
  // member removed completely
  await call(ownerCookie, `/murals/${mid}/members/${M3.id}`, 'DELETE');
  ok(await until(async () => (await C.M3.locator('text=No access to this mural').count()) === 1, 12000), 'removed member is shown “No access” right away');
  ok(await until(async () => !(await state(C.A)).users.some((u) => u.name === 'Mo Member'), 6000), 'removed member disappears from presence');
  await call(ownerCookie, `/murals/${mid}/members`, 'PUT', { userId: M2.id, role: 'member' }); await call(ownerCookie, '/murals/' + mid, 'PATCH', { shareMode: 'edit' });
  await until(async () => (await state(C.M2)).role === 'member' && (await state(C.G1)).role === 'member', 12000);
  delete C.M3; // removed from the session
});

/* ---------- dropped connection while editing ---------- */
await step('dropped connection during edits', async () => {
  await C.M1.evaluate(() => { const E = window.__nm.getState(); E._drop(); for (let i = 0; i < 12; i++) E.commit([{ op: 'add', obj: { id: 'offline-' + i, type: 'sticky', x: 2600 + i * 20, y: 300, w: 100, h: 100, color: '#CFE3FF', text: 'offline ' + i, fs: 14, z: 980 + i } }]); E.commit([{ op: 'set', id: 'hot', patch: { color: '#E0D4FF' } }]); });
  await Promise.all(['A', 'F', 'G1'].map((k, i) => commit(C[k], [{ op: 'add', obj: { id: 'online-' + k, type: 'sticky', x: 2600 + i * 140, y: 500, w: 120, h: 120, color: '#FFF2A8', text: 'online ' + k, fs: 14, z: 990 + i } }, { op: 'set', id: 'c4-4', patch: { text: 'edited while M1 offline by ' + k } }])));
  ok(await until(async () => (await C.M1.evaluate(() => window.__nm.getState().status)) === 'live', 15000), 'disconnected client reconnects on its own');
  const h = await converged(15000); ok(!!h, `after reconnect the client that was offline converges with everyone (${h})`);
  const s = await state(C.A); ok(Array.from({ length: 12 }, (_, i) => 'offline-' + i).every((id) => s.objects[id]) && s.objects.hot.color === '#E0D4FF' && ['A', 'F', 'G1'].every((k) => s.objects['online-' + k]), 'changes made while offline were delivered, changes of others were received');
});

/* ---------- flooding client next to normal users ---------- */
let floodRes;
await step('rate limit under flooding', async () => {
  const flood = C.G2.evaluate(async (mid) => { const proto = location.protocol === 'https:' ? 'wss' : 'ws'; const s = new WebSocket(`${proto}://${location.host}/ws?mural=${mid}`); const got = { thr: 0, acks: 0 }; await new Promise((r) => (s.onopen = r)); s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'throttled') got.thr++; if (m.t === 'ack') got.acks++; };
    const end = Date.now() + 8000; let i = 0; while (Date.now() < end) { for (let k = 0; k < 200; k++) s.send(JSON.stringify({ t: 'cursor', x: k, y: k })); for (let k = 0; k < 40; k++, i++) s.send(JSON.stringify({ t: 'ops', n: i, ops: [{ op: 'set', id: 'hot', patch: { w: 160 + (i % 40) } }] })); await new Promise((r) => setTimeout(r, 20)); }
    await new Promise((r) => setTimeout(r, 1500)); const open = s.readyState === 1; s.close(); return { ...got, sent: i, open }; }, mid);
  const lat = []; await sleep(1000);
  for (let r = 0; r < 10; r++) { const id = 'lat-' + r; const t = Date.now(); await commit(C.F, [{ op: 'add', obj: { id, type: 'sticky', x: 3000 + r * 30, y: 0, w: 80, h: 80, color: '#FFF2A8', text: id, fs: 12, z: 1000 + r } }]); await until(async () => !!(await C.M1.evaluate((id) => !!window.__nm.getState().objects[id], id)), 5000, 20); lat.push(Date.now() - t); await sleep(250); }
  floodRes = await flood; lat.sort((x, y) => x - y);
  ok(floodRes.open && floodRes.thr > 0, `flooding visitor is throttled (${floodRes.thr} warnings, ${floodRes.acks}/${floodRes.sent} edits accepted) but stays connected`);
  ok(lat[lat.length - 1] < 2500, `normal participants keep syncing during the flood (median ${lat[5]} ms, max ${lat[lat.length - 1]} ms incl. polling)`);
  const h = await converged(15000); ok(!!h, 'all clients converge after the flood (' + h + ')');
});

await C.A.evaluate(() => window.__nm.getState().fitAll()); await sleep(400); await C.A.screenshot({ path: SHOT + '/ext2-multiuser-board.png' });
await browser.close();
const del = await call(ownerCookie, `/murals/${mid}?permanent=1`, 'DELETE'); ok(del.s === 200, 'test mural deleted (visitor sessions purged with it)');
const real = errors.filter((e) => !/Failed to load resource|WebSocket/.test(e)); console.log('page errors:', real.length ? real : 'none');
if (floodRes) console.log('flood stats', JSON.stringify(floodRes));
console.log(`\nRESULT ${T.pass} passed, ${T.fail} failed  (${((Date.now() - t0) / 1000).toFixed(0)} s)`); if (T.fail) console.log('FAILED:', T.fails.join(' | '));
process.exit(T.fail ? 1 : 0);
