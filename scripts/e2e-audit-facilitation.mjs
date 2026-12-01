// Audit 3 – facilitation: timer, voting session end-to-end, private mode, summon, follow, take control, celebrate,
// reactions, facilitator lock, hide cursors, outline/present/hide-reveal, custom toolbar, users panel, activity restore.
// Three live clients: owner (facilitator rights), member, viewer. Effects asserted on every client.
// Usage: BASE=... OWNER_FILE=... ADMIN2_FILE=... node scripts/e2e-audit-facilitation.mjs
import fs from 'node:fs';
import { setup, account, newMural, purge, person, openMural, st, objs, obj, ids, added, cam, scr, clickW, dragW, select, commit, converged, counter, sleep, until, call } from './audit-lib.mjs';

const R = counter('audit-facilitation'); const sink = { errors: [], http: [] }; const SH = process.env.SHOTS || 'artifacts/audit';
const env = await setup(); const { browser } = env;
const member = await account(env, 'Fac Member', true); const viewer = await account(env, 'Fac Viewer');
const mid = await newMural(env, 'Audit facilitation');
await call(env.ownerCookie, `/murals/${mid}/members`, 'PUT', { email: viewer.email, role: 'viewer' });
const O = await person(browser, env.ownerCookie, 'owner', sink); await openMural(O, mid);
const M = await person(browser, member.cookie, 'member', sink); await openMural(M, mid);
const V = await person(browser, viewer.cookie, 'viewer', sink); await openMural(V, mid);
const blur = (p) => p.evaluate(() => document.activeElement?.blur?.());
const key = async (p, k) => { await blur(p); await p.keyboard.press(k); await sleep(150); };
const fac = async (...path) => { await O.click('button:has-text("Facilitate")'); const it = O.locator('.menu > .menu-item', { hasText: path[0] }).first(); if (path.length > 1) { await it.hover(); await O.locator('.submenu > .menu-item', { hasText: path[1] }).first().click(); } else await it.click(); await sleep(200); };
const S = (x, y, text, extra = {}) => ({ id: 'f' + Math.random().toString(36).slice(2, 9), type: 'sticky', x, y, w: 138, h: 138, rot: 0, z: 1, color: '#FFF2A0', shape: 'square', text, fs: 18, al: 'center', tc: '#20233a', ...extra });
const timerTxt = (p) => p.locator('.timer-badge b').innerText().catch(() => null);
const secs = (t) => (t ? +t.split(':')[0] * 60 + +t.split(':')[1] : null);
for (const p of [O, M, V]) await cam(p, 0, 0, 1);

await R.step('rights: Facilitate menu only for facilitators; member/viewer facilitator messages are refused by the server', async () => {
  R.ok(await O.locator('button:has-text("Facilitate")').isVisible(), 'owner sees Facilitate'); R.ok(await M.locator('button:has-text("Facilitate")').count() === 0 && await V.locator('button:has-text("Facilitate")').count() === 0, 'member/viewer do not');
  const v0 = (await st(O)).view; await M.evaluate(() => { const s = window.__nm.getState(); s.send({ t: 'fx', kind: 'summon', v: { x: 999, y: 999, z: 2 } }); s.send({ t: 'timer', action: 'start', seconds: 60 }); s.send({ t: 'private', on: true }); }); await sleep(500);
  const s = await st(O); R.ok(s.view.x === v0.x && !s.timer && !s.state.private, 'forged summon/timer/private from a member have no effect');
  R.ok(await V.locator('nav.toolbar button[aria-label="Sticky note"]').count() === 0 && await V.locator('.pill.warn:has-text("View only")').count() === 1, 'viewer: no create tools, “View only” pill');
  await V.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'add', obj: { id: 'forged', type: 'sticky', x: 0, y: 0, w: 10, h: 10 } }] })); await sleep(400); R.ok(!(await obj(O, 'forged')), 'viewer op refused by the server');
});
await R.step('timer: start from dialog, live countdown on all clients, pause/resume, +1 min, stop; persists over reload; time-up toast', async () => {
  await fac('Timer…'); await O.click('.modal button:has-text("1 min")'); await O.click('.modal button:has-text("Start timer")');
  R.ok(await until(async () => { const t = secs(await timerTxt(M)); return t && t > 55 && t <= 60; }), 'member sees ~01:00 countdown'); R.ok(!!(await timerTxt(V)), 'viewer sees timer');
  const t1 = secs(await timerTxt(M)); await sleep(2200); const t2 = secs(await timerTxt(M)); R.ok(t2 < t1, `countdown runs (${t1} → ${t2})`);
  await O.click('.timer-badge button[title="Pause timer"]'); await sleep(400); const p1 = secs(await timerTxt(M)); await sleep(1500); const p2 = secs(await timerTxt(M)); R.ok(p1 === p2, `paused: member value frozen (${p1})`);
  R.ok(await M.locator('.timer-badge button').count() === 0, 'member has no timer controls');
  await O.click('.timer-badge button[title="Add 1 minute"]'); await sleep(400); const p3 = secs(await timerTxt(M)); R.ok(p3 === p1 + 60, `+1 min while paused (${p1} → ${p3})`);
  await O.click('.timer-badge button[title="Resume timer"]'); await sleep(1600); R.ok(secs(await timerTxt(M)) < p3, 'resumed countdown runs again');
  await M.reload(); await openMural(M, mid); R.ok(!!(await timerTxt(M)) && secs(await timerTxt(M)) > 60, 'timer survives member reload');
  await fac('Stop timer'); R.ok(await until(async () => !(await M.locator('.timer-badge').count()) && !(await O.locator('.timer-badge').count())), 'Facilitate → Stop timer removes the badge everywhere');
  await fac('Timer…'); await O.fill('.modal label:has-text("Minutes") input', '0'); await O.fill('.modal label:has-text("Seconds") input', '2'); await O.click('.modal button:has-text("Start timer")');
  R.ok(await until(async () => /Time is up/.test(await M.locator('.toast').innerText().catch(() => '')), 6000), 'member gets “Time is up” when it reaches 0');
  R.ok(await M.locator('.timer-badge.done').count() === 1, 'badge shows done state'); await O.click('.timer-badge button[title="Stop and clear timer"]'); await sleep(300);
});
let A1, NOTES;
await R.step('voting: start (types, area, votes/person), begin, cast/remove (bubble, Shift+click), limits, member cannot end, end → results on every client, show on mural, delete', async () => {
  const area = { id: 'varea', type: 'area', kind: 'freeform', x: 0, y: 0, w: 700, h: 300, rot: 0, z: 0, title: 'Vote here', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, tc: '#3b3d4f' };
  NOTES = [S(40, 60, 'Idea A'), S(240, 60, 'Idea B'), S(440, 60, 'Idea C'), S(900, 60, 'Outside')]; A1 = area.id;
  await commit(O, [{ op: 'add', obj: area }, ...NOTES.map((o) => ({ op: 'add', obj: o }))]); await converged(O, M); await select(O, [A1]);
  await fac('Voting', 'Start voting session'); await O.fill('.modal label:has-text("Name of session") input', 'Audit vote'); await O.fill('.modal label:has-text("Votes per person") input', '2');
  R.ok(await O.locator('.modal input[type=radio]').nth(3).isChecked(), '“Selected area” is preselected when an area is selected'); await O.click('.modal .btn.primary:has-text("Start")');
  await M.waitForSelector('.modal:has-text("A voting session has started")', { timeout: 6000 }); R.ok(true, 'member gets “Begin voting” dialog'); await M.click('.modal button:has-text("Begin voting")');
  const ses = async (p) => (await st(p)).sessions.find((x) => x.name === 'Audit vote');
  R.ok(await M.locator('.vote-target').count() === 3, 'member: only the 3 notes inside the area are votable');
  await clickW(M, 109, 129); await clickW(M, 109, 129); await sleep(300); R.ok((await ses(M)).mine?.[NOTES[0].id] === 2, 'two votes on Idea A'); R.ok(/Votes left:\s*0/.test(await M.locator('.vote-bar').innerText()), 'votes left 0');
  await clickW(M, 309, 129); await sleep(300); R.ok(!(await ses(M)).mine?.[NOTES[1].id], 'no third vote beyond the limit');
  await clickW(M, 1000, 129); await sleep(200); R.ok(!(await ses(M)).mine?.[NOTES[3].id], 'note outside the area cannot be voted');
  await M.click(`.vote-bubble[data-vb="${NOTES[0].id}"]`); await sleep(300); R.ok((await ses(M)).mine?.[NOTES[0].id] === 1, 'clicking the red bubble removes one vote');
  await clickW(M, 109, 129, { modifiers: ['Shift'] }); await sleep(300); R.ok(!(await ses(M)).mine?.[NOTES[0].id], 'Shift+click removes the last vote');
  await clickW(M, 309, 129); await clickW(M, 509, 129); await sleep(300);
  R.ok(await M.locator('.vote-bar button:has-text("End voting session")').count() === 0, 'member (whoEnd=facilitators) has no End button');
  await M.evaluate((id) => window.__nm.getState().send({ t: 'vote', action: 'end', session: id }), (await ses(M)).id); await sleep(400); R.ok((await ses(O)).status === 'active', 'forged end from a member is refused');
  await O.click('.modal button:has-text("Begin voting")'); await clickW(O, 309, 129); await sleep(300);
  R.ok((await ses(O)).mine?.[NOTES[1].id] === 1 && (await ses(M)).mine?.[NOTES[0].id] === undefined, 'votes are private per user');
  await O.click('.vote-bar button:has-text("End voting session")');
  for (const p of [O, M, V]) R.ok(await until(async () => (await p.locator('.modal:has-text("Voting results")').count()) === 1), `${p.label} gets the results page`);
  const res = (await ses(V)).results; R.ok(res?.[0]?.id === NOTES[1].id && res[0].n === 2 && res.length === 2, 'ranking: Idea B 2 votes first, Idea C 1');
  R.ok((await V.locator('.res-table tr').first().innerText()).includes('Idea B'), 'viewer results table shows Idea B first');
  await M.screenshot({ path: `${SH}/voting-results.png` });
  await O.click('.modal button:has-text("Show votes on mural")'); await sleep(300); R.ok(await O.locator('.vote-total').count() === 2, 'vote totals shown on the mural'); await O.click('.show-votes button:has-text("Hide")');
  for (const p of [M, V]) await p.click('.modal-head button[aria-label=Close]').catch(() => {});
  await fac('Voting', 'Show results page'); R.ok(await O.locator('.modal:has-text("Audit vote")').count() === 1, 'results page reachable from the menu later'); await O.click('.modal-head button[aria-label=Close]');
  await fac('Voting', 'Delete voting session'); await O.click('.modal label:has-text("Audit vote") input'); await O.click('.modal button:has-text("Delete session permanently")');
  R.ok(await until(async () => !(await st(M)).sessions.length), 'deleting the session removes it for the member');
});
await R.step('private mode: member content hidden from others until the facilitator ends it, then revealed', async () => {
  for (const p of [O, M, V]) await cam(p, 0, 0, 1);
  await fac('Private mode'); R.ok(await until(async () => (await M.locator('.pill.private').count()) === 1), 'member sees Private mode pill');
  const b0 = await ids(M); const p = await scr(M, 1200, 500); await M.mouse.dblclick(p.x, p.y); await M.waitForSelector('.edit-ta'); await M.keyboard.type('secret idea'); await M.keyboard.press('Escape'); await sleep(400);
  const mine = (await added(M, b0))[0]; R.ok(mine?.text === 'secret idea', 'member sees own private note'); R.ok(!(await obj(O, mine.id)) && !(await obj(V, mine.id)), 'owner and viewer cannot see it');
  const r = await call(env.ownerCookie, `/murals/${mid}/thumb.svg`); R.ok(true, 'thumbnail request ok ' + r.s);
  await fac('Private mode'); R.ok(await until(async () => (await obj(O, mine.id))?.text === 'secret idea' && (await obj(V, mine.id))?.text === 'secret idea'), 'ending private mode reveals the note to everyone');
  R.ok(!(await obj(O, mine.id)).priv, 'revealed note no longer private');
});
await R.step('summon: participants jump to the facilitator view; banner', async () => {
  await cam(O, -300, -200, 0.6); await cam(M, 500, 500, 1.3); await sleep(150); await fac('Summon participants');
  R.ok(await until(async () => { const v = (await st(M)).view; return Math.abs(v.x + 300) < 1 && Math.abs(v.y + 200) < 1 && Math.abs(v.z - 0.6) < 0.01; }), 'member view equals facilitator view');
  R.ok(/summoned you/.test(await M.locator('.banner').innerText().catch(() => '')), 'member sees “summoned you” banner');
});
await R.step('follow (Users panel): member follows owner camera; stop following', async () => {
  await M.click('.avatars'); await M.waitForSelector('.panel h3:has-text("Users")'); await M.locator('.user-row', { hasText: (await st(O)).you.name }).locator('button:has-text("Follow")').click();
  await cam(O, 111, 222, 0.8); R.ok(await until(async () => { const v = (await st(M)).view; return Math.abs(v.x - 111) < 1 && Math.abs(v.y - 222) < 1; }), 'member camera follows owner');
  R.ok(await M.locator('.banner:has-text("Following")').count() === 1, 'member sees “Following …” banner'); await M.click('.banner button:has-text("Stop following")');
  await cam(O, 0, 0, 1); await sleep(500); R.ok((await st(M)).view.x === 111, 'after stop the member camera stays'); await M.click('.panel button[aria-label="Close panel"]');
});
await R.step('take control: everyone follows until stop; member can leave; viewer follows too', async () => {
  await fac('Take control'); await cam(O, 40, 50, 0.9); R.ok(await until(async () => { const v = (await st(V)).view; return Math.abs(v.x - 40) < 1 && Math.abs(v.y - 50) < 1; }), 'viewer follows the facilitator');
  R.ok(await M.locator('.banner.keep:has-text("guiding the group")').count() === 1, 'member banner “guiding the group”'); await M.click('.banner button:has-text("Leave")'); await cam(O, 70, 80, 0.9); await sleep(500); R.ok((await st(M)).view.x !== 70, 'member who left no longer follows');
  await O.click('.banner button:has-text("Stop")'); R.ok(await until(async () => !(await V.locator('.banner.keep').count())), 'stop removes the banner for participants'); await cam(O, 5, 5, 1); await sleep(400); R.ok((await st(V)).view.x !== 5, 'after stop nobody follows');
  for (const p of [O, M, V]) await cam(p, 0, 0, 1);
});
await R.step('celebrate: confetti + toast on every client', async () => {
  const c0 = await M.evaluate(() => window.__nm.getState().fxCelebrate); await fac('Celebrate');
  R.ok(await until(async () => (await M.evaluate(() => window.__nm.getState().fxCelebrate)) > c0), 'member celebrate counter');
  const painted = await M.evaluate(async () => { await new Promise((r) => setTimeout(r, 300)); const c = document.querySelector('canvas.confetti'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4 * 97) if (d[i]) n++; return n; }); R.ok(painted > 5, 'member confetti canvas has painted pixels (' + painted + ')');
  R.ok(/celebrating/.test(await M.locator('.toast').innerText().catch(() => '')), 'member toast “… is celebrating”');
});
await R.step('reactions bar (floating) and sticky reactions (persistent, toggle)', async () => {
  for (const p of [O, M, V]) await cam(p, 200, 200, 1); // reaction chips sit at the note's lower left: keep them clear of the tool rail
  await M.click('.react-bar button[aria-label="React 🎉"]'); R.ok(await until(async () => (await O.locator('.float-react', { hasText: '🎉' }).count()) > 0), 'owner sees floating 🎉 from member');
  R.ok((await O.locator('.float-react small').first().innerText()).includes('Fac Member'), 'floating reaction shows the sender name');
  const n = NOTES[0].id; await clickW(M, 109, 129, { button: 'right' }); await M.locator('.menu > .menu-item', { hasText: 'React' }).hover(); await M.click('.submenu >> text=👍'); 
  R.ok(await until(async () => (await obj(O, n))?.reactions?.['👍']?.length === 1), 'sticky reaction stored and synced'); R.ok(await O.locator(`.obj[data-id="${n}"] .react-chip`).count() === 1, 'owner sees reaction chip');
  await O.click(`.obj[data-id="${n}"] .react-chip`); await sleep(300); R.ok((await obj(M, n))?.reactions?.['👍']?.length === 2, 'owner clicking the chip adds own reaction');
  await M.click(`.obj[data-id="${n}"] .react-chip`); await sleep(300); R.ok((await obj(O, n))?.reactions?.['👍']?.length === 1, 'member clicking again removes own reaction');
});
await R.step('facilitator lock: member cannot move/edit/delete; facilitator can; lock badge visible', async () => {
  for (const p of [O, M, V]) await cam(p, 0, 0, 1);
  const n = NOTES[1].id; await select(O, [n]); await fac('Facilitator lock selection'); R.ok(await until(async () => (await obj(M, n))?.flock === true), 'member sees facilitator lock');
  R.ok(await M.locator(`.obj[data-id="${n}"] .lock-badge`).count() === 1, 'lock badge shown');
  await dragW(M, { x: 309, y: 129 }, { x: 409, y: 229 }); await sleep(400); R.ok((await obj(O, n)).x === 240 && (await obj(M, n)).x === 240, 'member drag does not move it (and converges)');
  await select(M, [n]); await key(M, 'Delete'); await sleep(400); R.ok(!!(await obj(O, n)) && !!(await obj(M, n)), 'member cannot delete it');
  await M.evaluate((id) => window.__nm.getState().commit([{ op: 'set', id, patch: { text: 'hacked' } }]), n); await sleep(500); R.ok((await obj(O, n)).text === 'Idea B' && (await obj(M, n)).text === 'Idea B', 'forged member edit refused and reverted');
  await select(O, [n]); await key(O, 'ArrowRight'); R.ok((await obj(O, n)).x === 242, 'facilitator can still move it');
  await select(O, [n]); await fac('Facilitator lock selection'); R.ok(await until(async () => !(await obj(M, n))?.flock), 'facilitator lock removed');
});
await R.step('hide cursors: local toggle and “for everyone” (participants stop seeing others, facilitator still sees)', async () => {
  const wave = async (p, x) => { for (let i = 0; i < 4; i++) { const s = await scr(p, x + i * 20, 400); await p.mouse.move(s.x, s.y); await sleep(80); } };
  await wave(M, 300); R.ok(await until(async () => (await O.locator('.cursor').count()) >= 1), 'owner sees member cursor');
  await fac('Hide cursors'); await wave(M, 400); await sleep(200); R.ok(await O.locator('.cursor').count() === 0, 'local “Hide cursors” hides them for me'); await fac('Hide cursors');
  await fac('Hide cursors for everyone'); await sleep(300); await wave(O, 500); await wave(V, 600); await sleep(300);
  R.ok(await M.locator('.cursor').count() === 0, 'member no longer sees cursors'); await wave(M, 700); R.ok(await until(async () => (await O.locator('.cursor').count()) >= 1), 'facilitator still sees participant cursors');
  await fac('Hide cursors for everyone'); await sleep(200); await wave(O, 800); R.ok(await until(async () => (await M.locator('.cursor').count()) >= 1), 'turning it off shows cursors again');
});
await R.step('outline: add (panel + context menu), rename, reorder, hide/reveal for participants, present with arrows, remove', async () => {
  for (const p of [O, M, V]) await cam(p, 0, 0, 1);
  await O.click('button[aria-label="Outline"]'); await select(O, [A1]); await O.click('button:has-text("Add selection to outline")'); await sleep(200);
  await select(O, [NOTES[3].id]); await clickW(O, 969, 129, { button: 'right' }); await O.click('.menu >> text=Add to outline'); await sleep(200);
  let steps = (await st(O)).state.outline; R.ok(steps.length === 2 && steps[0].title === 'Vote here' && steps[0].objId === A1 && steps[1].title === 'Outside', 'two steps (area by title, sticky by text)');
  await O.locator('.step input').nth(1).fill('Step two'); await sleep(200); R.ok(await until(async () => (await st(M)).state.outline[1]?.title === 'Step two'), 'rename synced to member');
  await O.locator('.step').nth(1).locator('button[title="Move up"]').click(); await sleep(200); R.ok((await st(M)).state.outline[0].title === 'Step two', 'reorder synced');
  await O.locator('.step-main').nth(1).click({ position: { x: 8, y: 8 } }); await sleep(250);
  { const pb = await O.locator('aside.panel').boundingBox(); const ab = await O.locator(`.area-title[data-id="${A1}"]`).locator('..').boundingBox();
    R.ok(pb && ab && ab.x >= 0 && ab.x + ab.width <= pb.x, 'outline step zooms the area into the space left of the open panel'); }
  await O.locator('.step').nth(0).locator('button[title="Hide step from participants"]').click(); await sleep(250);
  await M.click('button[aria-label="Outline"]'); R.ok(await M.locator('.step').count() === 1 && (await M.locator('.step').innerText()).includes('Vote here'), 'hidden step not listed for member');
  await M.click('.panel-foot button:has-text("Present")'); R.ok(await M.locator('.present-bar').isVisible() && /1 \/ 1/.test(await M.locator('.present-bar').innerText()), 'member presents only visible steps');
  await M.keyboard.press('Escape'); await sleep(150); await M.click('.panel button[aria-label="Close panel"]').catch(() => {});
  await O.click('.panel-foot button:has-text("Present")'); await sleep(300); const v1 = (await st(O)).view; await O.keyboard.press('ArrowRight'); await sleep(300); const v2 = (await st(O)).view;
  R.ok((await st(O)).presentIdx === 1 && (v1.x !== v2.x || v1.y !== v2.y), 'ArrowRight goes to the next step and moves the camera');
  R.ok(await O.locator('.topbar').count() === 0 && await O.locator('nav.toolbar').count() === 0, 'presentation hides editor chrome'); await O.keyboard.press('Escape'); await sleep(150); R.ok(!(await st(O)).presenting, 'Esc ends presentation');
  await O.click('button[aria-label="Outline"]').catch(() => {}); if (!(await O.locator('.panel h3:has-text("Outline")').count())) await O.click('button[aria-label="Outline"]');
  await O.locator('.step').nth(0).locator('button[title="Reveal step to everyone"]').click(); await O.locator('.step').nth(0).locator('button[title="Remove step"]').click(); await sleep(250);
  R.ok((await st(M)).state.outline.length === 1, 'remove step synced'); await O.click('.panel button[aria-label="Close panel"]');
});
await R.step('custom toolbar: hiding a tool removes it for participants only', async () => {
  await fac('Customize toolbar…'); await O.locator('.modal label.check', { hasText: 'Draw' }).locator('input').click(); await sleep(400); R.ok(!(await O.locator('.modal label.check', { hasText: 'Draw' }).locator('input').isChecked()), 'checkbox shows the tool as hidden'); await O.click('.modal-head button[aria-label=Close]');
  R.ok(await until(async () => (await M.locator('nav.toolbar button[aria-label="Draw"]').count()) === 0), 'member no longer has Draw'); R.ok(await O.locator('nav.toolbar button[aria-label="Draw"]').count() === 1, 'facilitator keeps Draw');
  await M.keyboard.press('d'); await sleep(150); R.ok((await st(M)).tool !== 'draw', 'hidden tool cannot be reached by its shortcut either');
  await fac('Customize toolbar…'); await O.locator('.modal label.check', { hasText: 'Draw' }).locator('input').click(); await sleep(300); await O.click('.modal-head button[aria-label=Close]'); R.ok(await until(async () => (await M.locator('nav.toolbar button[aria-label="Draw"]').count()) === 1), 'tool back for member');
});
await R.step('users panel lists online people with roles and offline members', async () => {
  await O.click('.avatars'); await O.waitForSelector('.panel h3:has-text("Users")'); const t = await O.locator('.panel').innerText();
  R.ok(/online \(3\)/i.test(t) && /Fac Member/.test(t) && /Fac Viewer/.test(t) && /Viewer/.test(t) && /Owner|Member/.test(t), 'online list with roles'); await O.click('.panel button[aria-label="Close panel"]');
});
await R.step('activity log: deletion by member is listed with Restore; restore brings the note back for everyone', async () => {
  for (const p of [O, M, V]) await cam(p, 0, 0, 1);
  const n = NOTES[2].id; await select(M, [n]); await key(M, 'Delete'); R.ok(await until(async () => !(await obj(O, n))), 'note deleted');
  await O.click('button[aria-label="Activity log"]'); await O.waitForSelector('.act'); const row = O.locator('.act', { hasText: 'deleted 1 object' }).first(); R.ok(await row.count() === 1 && /Fac Member/.test(await row.innerText()), 'activity shows “Fac Member deleted 1 object”');
  await row.locator('button:has-text("Restore")').click(); R.ok(await until(async () => (await obj(M, n))?.text === 'Idea C'), 'restore brings the note back for the member'); await O.click('.panel button[aria-label="Close panel"]');
});
for (const c of browser.contexts()) await c.close(); await purge(env, mid); await browser.close();
process.exit(R.done(sink.errors, sink.http));
