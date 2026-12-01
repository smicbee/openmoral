// Audit 2 – selecting, moving, grouping, locking, aligning, layers, clipboard, undo/redo, resize/rotate,
// snapping, find, zoom/pan/minimap, keyboard safety inside text fields. Two live clients, effects asserted.
// Usage: BASE=... OWNER_FILE=... ADMIN2_FILE=... node scripts/e2e-audit-editing.mjs
import fs from 'node:fs';
import { setup, account, newMural, purge, person, openMural, st, objs, obj, ids, added, cam, scr, clickW, dragW, center, tool, fb, menuPick, select, commit, converged, boardHash, counter, sleep, until } from './audit-lib.mjs';

const R = counter('audit-editing'); const sink = { errors: [], http: [] };
const env = await setup(); const { browser } = env;
const member = await account(env, 'Edit Member', true);
const mid = await newMural(env, 'Audit editing'); const mid2 = await newMural(env, 'Audit editing 2');
const O = await person(browser, env.ownerCookie, 'owner', sink); await openMural(O, mid);
const B = await person(browser, member.cookie, 'member', sink); await openMural(B, mid);
const blur = (p) => p.evaluate(() => document.activeElement?.blur?.());
const key = async (p, k) => { await blur(p); await p.keyboard.press(k); await sleep(150); };
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
const onB = (id, pred, ms = 6000) => until(async () => { const o = await obj(B, id); return pred(o) ? true : null; }, ms);
const S = (x, y, text, extra = {}) => ({ id: 'n' + Math.random().toString(36).slice(2, 9), type: 'sticky', x, y, w: 138, h: 138, rot: 0, color: '#FFF2A0', shape: 'square', text, fs: 18, al: 'center', tc: '#20233a', ...extra });
async function board(list) { // replace board content
  const all = Object.values(await objs(O)); const lk = all.filter((o) => o.locked); if (lk.length) await commit(O, lk.map((o) => ({ op: 'set', id: o.id, patch: { locked: null } }))); // locked objects cannot be deleted
  await commit(O, all.map((o) => ({ op: 'del', id: o.id }))); await O.evaluate(() => window.__nm.setState({ undoS: [], redoS: [], sel: [] }));
  let z = 1; await commit(O, list.map((o) => ({ op: 'add', obj: { ...o, z: z++ } }))); await O.evaluate(() => window.__nm.setState({ undoS: [], redoS: [] })); await converged(O, B);
  // camera: content starts at screen (260,160), clear of the tool rail and the top bar
  const fx = list.length ? Math.min(...list.map((o) => o.x)) : 0, fy = list.length ? Math.min(...list.map((o) => o.y)) : 0;
  await cam(O, 260 - fx, 160 - fy, 1); await cam(B, 260 - fx, 160 - fy, 1);
  return list.map((o) => o.id);
}
await cam(O, 0, 0, 1); await cam(B, 0, 0, 1);

await R.step('select: click, Shift+click add/remove, marquee, Esc deselects, Ctrl+A (unlocked) / Ctrl+Shift+A (incl. locked)', async () => {
  const [a, b, c, d] = await board([S(100, 100, 'a'), S(300, 100, 'b'), S(500, 100, 'c'), S(700, 100, 'd', { locked: true })]);
  await clickW(O, 169, 169); R.ok(JSON.stringify((await st(O)).sel) === JSON.stringify([a]), 'click selects one');
  await clickW(O, 369, 169, { modifiers: ['Shift'] }); R.ok((await st(O)).sel.length === 2, 'Shift+click adds');
  await clickW(O, 169, 169, { modifiers: ['Shift'] }); R.ok(JSON.stringify((await st(O)).sel) === JSON.stringify([b]), 'Shift+click removes');
  await key(O, 'Escape'); R.ok((await st(O)).sel.length === 0, 'Esc deselects');
  await dragW(O, { x: 50, y: 50 }, { x: 480, y: 300 }); R.ok((await st(O)).sel.sort().join() === [a, b].sort().join(), 'marquee selects the two notes inside');
  await key(O, 'Control+a'); R.ok((await st(O)).sel.length === 3 && !(await st(O)).sel.includes(d), 'Ctrl+A selects all unlocked');
  await key(O, 'Control+Shift+a'); R.ok((await st(O)).sel.length === 4, 'Ctrl+Shift+A also selects locked');
  await key(O, 'Escape');
});
await R.step('move: drag one / several, arrow keys 2px and Shift 20px, member sees, undo/redo restore', async () => {
  const [a, b] = await board([S(100, 300, 'a'), S(300, 300, 'b')]);
  await clickW(O, 169, 369); await dragW(O, { x: 169, y: 369 }, { x: 219, y: 409 }); R.ok(near((await obj(O, a)).x, 150) && near((await obj(O, a)).y, 340), 'drag moves the note');
  R.ok(await onB(a, (o) => o.x === 150 && o.y === 340), 'member sees the move');
  await select(O, [a, b]); await dragW(O, { x: 369, y: 369 }, { x: 369, y: 469 }); R.ok(near((await obj(O, a)).y, 440) && near((await obj(O, b)).y, 400), 'drag moves the whole selection');
  await key(O, 'ArrowRight'); R.ok(near((await obj(O, a)).x, 152) && near((await obj(O, b)).x, 302), 'ArrowRight moves 2px');
  await key(O, 'Shift+ArrowDown'); R.ok(near((await obj(O, a)).y, 460), 'Shift+ArrowDown moves 20px');
  await key(O, 'Control+z'); R.ok(near((await obj(O, a)).y, 440), 'undo arrow move'); await key(O, 'Control+z'); await key(O, 'Control+z'); R.ok(near((await obj(O, a)).y, 340) && near((await obj(O, b)).y, 300), 'undo multi-drag'); await key(O, 'Control+z');
  R.ok(near((await obj(O, a)).x, 100) && near((await obj(O, a)).y, 300), 'undo first drag → original position'); R.ok(await onB(a, (o) => o.x === 100 && o.y === 300), 'member sees undo');
  await key(O, 'Control+y'); R.ok(near((await obj(O, a)).x, 150), 'Ctrl+Y redo');
  await O.click('button[aria-label="Undo"]'); await sleep(120); R.ok(near((await obj(O, a)).x, 100), 'toolbar Undo button'); await O.click('button[aria-label="Redo"]'); await sleep(120); R.ok(near((await obj(O, a)).x, 150), 'toolbar Redo button');
});
await R.step('group: Ctrl+G, click on a member selects the group, drag moves the group, Ctrl+Shift+G ungroups; context menu + format bar paths', async () => {
  const [a, b, c] = await board([S(100, 600, 'a'), S(300, 600, 'b'), S(600, 600, 'c')]);
  await select(O, [a, b]); await key(O, 'Control+g'); const g = (await obj(O, a)).grp; R.ok(!!g && (await obj(O, b)).grp === g, 'Ctrl+G sets a shared group id'); R.ok(await onB(b, (o) => o.grp === g), 'member sees group');
  await key(O, 'Escape'); await clickW(O, 169, 669); R.ok((await st(O)).sel.sort().join() === [a, b].sort().join(), 'clicking one member selects the group');
  await dragW(O, { x: 169, y: 669 }, { x: 169, y: 719 }); R.ok(near((await obj(O, b)).y, 650), 'dragging one member moves the group');
  await key(O, 'Control+Shift+g'); R.ok(!(await obj(O, a)).grp && !(await obj(O, b)).grp, 'Ctrl+Shift+G ungroups');
  await select(O, [a, c]); await clickW(O, 669, 669, { button: 'right' }); await O.click('.menu >> text=Group'); await sleep(150); R.ok(!!(await obj(O, c)).grp && (await obj(O, a)).grp === (await obj(O, c)).grp, 'context menu Group');
  await key(O, 'Escape'); await clickW(O, 169, 669); await sleep(150); R.ok((await st(O)).sel.length === 2, 'click selects the new group'); await fb(O, 'Ungroup (Ctrl+Shift+G)'); await sleep(150); R.ok(!(await obj(O, c)).grp && !(await obj(O, a)).grp, 'format bar Ungroup');
});
await R.step('lock: locked object cannot be moved, nudged, edited or deleted; unlock restores', async () => {
  const [a, b] = await board([S(100, 900, 'lock me'), S(400, 900, 'free')]);
  await select(O, [a]); await key(O, 'Control+Shift+l'); R.ok((await obj(O, a)).locked === true, 'Ctrl+Shift+L locks'); R.ok(await onB(a, (o) => o.locked), 'member sees lock');
  await dragW(O, { x: 169, y: 969 }, { x: 269, y: 1069 }); R.ok((await obj(O, a)).x === 100 && (await obj(O, a)).y === 900, 'drag does not move a locked note');
  await select(O, [a]); await key(O, 'ArrowRight'); R.ok((await obj(O, a)).x === 100, 'arrow key does not move a locked note');
  const p = await scr(O, 169, 969); await O.mouse.dblclick(p.x, p.y); await sleep(150); R.ok((await st(O)).editing !== a, 'double-click does not edit a locked note');
  await select(O, [a]); await key(O, 'Delete'); R.ok(!!(await obj(O, a)), 'Delete does not remove a locked note');
  await select(O, [a, b]); await key(O, 'Delete'); R.ok(!!(await obj(O, a)) && !(await obj(O, b)), 'Delete of a mixed selection removes only the unlocked note'); await key(O, 'Control+z');
  // member: Delete key / context menu on a locked note
  await select(B, [a]); await key(B, 'Delete'); await sleep(300); R.ok(!!(await obj(O, a)) && !!(await obj(B, a)), 'member cannot delete a locked note either');
  await B.evaluate((id) => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'del', id }, { op: 'set', id, patch: { x: 999, text: 'forged' } }] }), a); await sleep(500);
  R.ok((await obj(O, a))?.x === 100 && (await obj(O, a))?.text === 'lock me', 'server refuses forged delete/move/edit of a locked note');
  await select(B, [a]); await sleep(150); const fbVisible = await B.locator('.format-bar button[title="Sticky note color"]').count(); R.ok(fbVisible === 0, 'format bar offers no formatting for a locked note (only unlock)');
  await select(O, [a]); await sleep(150); await O.click('.format-bar button[title="Unlock"]'); await sleep(150); R.ok(!(await obj(O, a)).locked, 'format-bar Unlock'); await dragW(O, { x: 169, y: 969 }, { x: 189, y: 969 }); R.ok((await obj(O, a)).x === 120, 'unlocked note moves again');
});
await R.step('align & distribute (context menu) – exact coordinates on owner and member', async () => {
  const [a, b, c] = await board([S(100, 1200, 'a', { w: 100 }), S(300, 1260, 'b', { w: 160 }), S(700, 1320, 'c', { w: 138 })]);
  const run = async (sub, item) => { await select(O, [a, b, c]); await clickW(O, 150, 1250, { button: 'right' }); await O.locator('.menu > .menu-item', { hasText: sub }).hover(); await O.click(`.submenu >> text=${item}`); await sleep(200); };
  await run('Align', 'Align left'); R.ok([a, b, c].every((i) => true) && (await obj(O, b)).x === 100 && (await obj(O, c)).x === 100, 'align left'); await key(O, 'Control+z');
  await run('Align', 'Align right'); { const R_ = 838; R.ok((await obj(O, a)).x + 100 === R_ && (await obj(O, b)).x + 160 === R_, 'align right'); } await key(O, 'Control+z');
  await run('Align', 'Align top'); R.ok((await obj(O, b)).y === 1200 && (await obj(O, c)).y === 1200, 'align top'); await key(O, 'Control+z');
  await run('Align', 'Align bottom'); R.ok((await obj(O, a)).y === 1320, 'align bottom'); await key(O, 'Control+z');
  await run('Align', 'Align middle'); R.ok((await obj(O, a)).y === 1260 && (await obj(O, c)).y === 1260, 'align middle'); await key(O, 'Control+z');
  await run('Align', 'Align center'); { const cx = 100 + 738 / 2; R.ok(near((await obj(O, a)).x + 50, cx, 1) && near((await obj(O, b)).x + 80, cx, 1), 'align center'); } await key(O, 'Control+z');
  await run('Distribute', 'Horizontally'); { const A = await obj(O, a), Bo = await obj(O, b), C = await obj(O, c); const g1 = Bo.x - (A.x + A.w), g2 = C.x - (Bo.x + Bo.w); R.ok(near(g1, g2, 1), `distribute horizontally equal gaps (${g1}/${g2})`); }
  R.ok(await converged(O, B), 'member converged after align/distribute');
});
await R.step('layers: Ctrl+] / Ctrl+[ / Ctrl+Shift+] / Ctrl+Shift+[ and context submenu change stacking (DOM order too)', async () => {
  const [a, b, c] = await board([S(100, 1500, 'a'), S(150, 1520, 'b'), S(200, 1540, 'c')]);
  const order = async (p) => { const o = await objs(p); return [a, b, c].sort((x, y) => o[x].z - o[y].z).join(''); };
  await select(O, [a]); await key(O, 'Control+]'); R.ok((await order(O)) === [b, a, c].join(''), 'bring forward'); await key(O, 'Control+Shift+]'); R.ok((await order(O)) === [b, c, a].join(''), 'bring to front');
  await key(O, 'Control+['); R.ok((await order(O)) === [b, a, c].join(''), 'send backward'); await key(O, 'Control+Shift+['); R.ok((await order(O)) === [a, b, c].join(''), 'send to back');
  await select(O, [a]); await clickW(O, 110, 1510, { button: 'right' }); await O.locator('.menu > .menu-item', { hasText: 'Layer' }).hover(); await O.click('.submenu >> text=Bring to front'); await sleep(200);
  R.ok((await order(O)) === [b, c, a].join(''), 'context menu Bring to front'); R.ok(await until(async () => (await order(B)) === [b, c, a].join('')), 'member stacking equals owner');
  // a real US keyboard sends key '}' (not ']') for Ctrl+Shift+]
  await select(O, [b]); await O.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '}', code: 'BracketRight', ctrlKey: true, shiftKey: true, bubbles: true }))); await sleep(150);
  R.ok((await order(O)) === [c, a, b].join(''), 'Ctrl+Shift+] with key “}” brings to front'); await select(O, [b]); await O.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true, bubbles: true }))); await sleep(150);
  R.ok((await order(O)) === [b, c, a].join(''), 'Ctrl+Shift+[ with key “{” sends to back');
  const top = await B.evaluate(() => { const el = document.elementFromPoint(...(() => { const s = window.__nm.getState(); const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + s.view.x + 210 * s.view.z, r.top + s.view.y + 1560 * s.view.z]; })()); return el?.closest('[data-id]')?.getAttribute('data-id'); }); R.ok(top === a, 'member: topmost element at overlap is the front note');
});
await R.step('clipboard: Ctrl+C/V pastes a copy, Ctrl+X cuts, Ctrl+D duplicates (+30), Alt+drag duplicates, context-menu paste at click, paste into another mural', async () => {
  const [a] = await board([S(100, 1800, 'copy me', { color: '#A5D2FF' })]);
  await select(O, [a]); await key(O, 'Control+c'); const b0 = await ids(O);
  await O.evaluate(async () => { const t = await navigator.clipboard.readText().catch(() => ''); const dt = new DataTransfer(); dt.setData('text/plain', t); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }); await sleep(200);
  const p1 = (await added(O, b0)); R.ok(p1.length === 1 && p1[0].text === 'copy me' && p1[0].color === '#A5D2FF' && p1[0].id !== a, 'Ctrl+C/V creates a copy with same content');
  await select(O, [a]); const b1 = await ids(O); await key(O, 'Control+d'); const d = (await added(O, b1))[0]; R.ok(d && d.x === 130 && d.y === 1830, 'Ctrl+D duplicates offset by 30');
  await select(O, [d.id]); await key(O, 'Control+x'); R.ok(!(await obj(O, d.id)), 'Ctrl+X removes');
  await clickW(O, 700, 1900, { button: 'right' }); const b2 = await ids(O); await O.click('.menu >> text=Paste'); await sleep(200); const pc = (await added(O, b2))[0]; R.ok(pc && near(pc.x + 69, 700, 2) && near(pc.y + 69, 1900, 2), 'context-menu Paste places at the click point');
  const b3 = await ids(O); await select(O, [a]); await O.keyboard.down('Alt'); await dragW(O, { x: 169, y: 1869 }, { x: 169, y: 2069 }); await O.keyboard.up('Alt'); await sleep(150);
  const al = (await added(O, b3))[0]; R.ok(al && al.text === 'copy me' && near(al.y, 2000, 2) && (await obj(O, a)).y === 1800, 'Alt+drag leaves the original and drops a copy');
  R.ok(await converged(O, B), 'member converged after clipboard ops');
  // cross-mural paste through the system clipboard
  await select(O, [a]); await key(O, 'Control+c'); const txt = await O.evaluate(() => navigator.clipboard.readText()); await openMural(O, mid2); const b4 = await ids(O);
  await O.evaluate((t) => { const dt = new DataTransfer(); dt.setData('text/plain', t); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, txt); await sleep(300);
  R.ok((await added(O, b4)).some((o) => o.text === 'copy me'), 'copy from one mural pastes into another'); await openMural(O, mid); await cam(O, 0, 0, 1);
});
await R.step('delete: Delete, Backspace, context menu, format bar; undo restores', async () => {
  const l = await board([S(100, 2300, 'd1'), S(300, 2300, 'd2'), S(500, 2300, 'd3'), S(700, 2300, 'd4')]);
  await select(O, [l[0]]); await key(O, 'Delete'); await select(O, [l[1]]); await key(O, 'Backspace');
  await clickW(O, 569, 2369, { button: 'right' }); await O.click('.menu .menu-item.danger:has-text("Delete")'); await sleep(150);
  await select(O, [l[3]]); await sleep(120); await O.click('.format-bar button[title="Delete (Del)"]'); await sleep(150);
  R.ok((await ids(O)).length === 0, 'all four delete paths removed their note'); R.ok(await until(async () => (await ids(B)).length === 0), 'member board empty');
  for (let i = 0; i < 4; i++) await key(O, 'Control+z'); R.ok((await ids(O)).length === 4, 'undo ×4 restores all'); R.ok(await converged(O, B), 'member converged');
});
await R.step('resize & rotate via handles; sticky keeps aspect ratio on corner drag; Shift snaps rotation to 15°', async () => {
  const [a, sh] = await board([S(100, 2600, 'r'), { id: 'shp1', type: 'shape', shape: 'rect', x: 400, y: 2600, w: 160, h: 120, rot: 0, fill: '#ffffff', stroke: '#20233a', sw: 2, text: '', fs: 16, al: 'center', tc: '#20233a' }]);
  await select(O, [sh]); await sleep(150); const h = await O.locator('.handle.h-se').boundingBox(); await O.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await O.mouse.down(); await O.mouse.move(h.x + 80, h.y + 40, { steps: 8 }); await O.mouse.up(); await sleep(150);
  const s1 = await obj(O, sh); R.ok(near(s1.w, 240, 6) && near(s1.h, 160, 6) && s1.x === 400 && s1.y === 2600, `shape resized from se corner, top-left fixed (${s1.w}x${s1.h})`);
  await select(O, [a]); await sleep(150); const h2 = await O.locator('.handle.h-se').boundingBox(); await O.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2); await O.mouse.down(); await O.mouse.move(h2.x + 100, h2.y + 20, { steps: 8 }); await O.mouse.up(); await sleep(150);
  const a1 = await obj(O, a); R.ok(a1.w === a1.h && a1.w > 138, `sticky corner resize keeps square (${a1.w}x${a1.h})`);
  await select(O, [sh]); await sleep(150); const r = await O.locator('.handle.rot').boundingBox(); const c = await scr(O, s1.x + s1.w / 2, s1.y + s1.h / 2);
  await O.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await O.mouse.down(); await O.keyboard.down('Shift'); await O.mouse.move(c.x + 200, c.y + 10, { steps: 8 }); await O.keyboard.up('Shift'); await O.mouse.up(); await sleep(150);
  const rot = (await obj(O, sh)).rot; R.ok(rot % 15 === 0 && rot > 60 && rot < 120, `rotation with Shift snaps to 15° (${rot})`); R.ok(await onB(sh, (o) => o.rot === rot && o.w === s1.w), 'member sees resize + rotation');
  await key(O, 'Control+z'); R.ok((await obj(O, sh)).rot === 0, 'undo rotation');
});
await R.step('auto-align guides snap to a neighbour edge; Ctrl overrides; grid snapping (menu) uses 24 px', async () => {
  const [a, b] = await board([S(100, 2900, 'anchor'), S(400, 3100, 'mover')]);
  await select(O, [b]); await dragW(O, { x: 469, y: 3169 }, { x: 469 - 296, y: 3169 + 40 }); const bx = (await obj(O, b)).x; R.ok(bx === 100, `drag 4px off the edge snaps to x=100 (got ${bx})`);
  await select(O, [b]); { const s0 = await scr(O, 169, 3209), s1 = await scr(O, 173, 3239); await O.mouse.move(s0.x, s0.y); await O.mouse.down(); await O.mouse.move(s0.x + 2, s0.y + 10, { steps: 3 }); await O.keyboard.down('Control'); await O.mouse.move(s1.x, s1.y, { steps: 6 }); await O.mouse.up(); await O.keyboard.up('Control'); } R.ok((await obj(O, b)).x === 104, 'holding Ctrl while dragging disables auto-align');
  await O.click('button[aria-label="Mural menu"]'); await O.click('.menu >> text=Snap to grid'); await sleep(100);
  await select(O, [a]); await dragW(O, { x: 169, y: 2969 }, { x: 207, y: 3011 }); const g = await obj(O, a); R.ok(g.x % 24 === 0 && g.y % 24 === 0, `grid snap puts the note on 24 px (${g.x},${g.y})`);
  await O.click('button[aria-label="Mural menu"]'); await O.click('.menu >> text=Snap to grid'); R.ok(!(await O.evaluate(() => window.__nm.getState().gridSnap)), 'grid snap toggled off again');
});
await R.step('find: Ctrl+F highlights matches, Enter selects + zooms to each, colour filter, Esc closes', async () => {
  const [a, b, c] = await board([S(100, 3500, 'apple pie'), S(2000, 3500, 'Apple juice', { color: '#A5D2FF' }), S(400, 3500, 'banana')]);
  await key(O, 'Control+f'); await O.fill('.find-bar input', 'apple'); await sleep(200);
  R.ok(await O.locator('.obj.hl').count() === 2, 'two matches highlighted'); R.ok((await O.locator('.find-bar .muted').innerText()).includes('2'), 'counter shows 2');
  await O.press('.find-bar input', 'Enter'); await sleep(150); const s1 = (await st(O)).sel; await O.press('.find-bar input', 'Enter'); await sleep(150); const s2 = (await st(O)).sel;
  R.ok(s1.length === 1 && s2.length === 1 && s1[0] !== s2[0] && [a, b].includes(s1[0]) && [a, b].includes(s2[0]), 'Enter steps through both results');
  const v = (await st(O)).view; const vb = await O.locator('#viewport').boundingBox(); const tgt = await obj(O, s2[0]); const sx = tgt.x * v.z + v.x; R.ok(sx > 0 && sx < vb.width, 'view moved so the result is visible');
  await O.fill('.find-bar input', ''); await O.click('.find-bar .swatches button[title="Find blue sticky notes"]'); await sleep(150); R.ok(await O.locator('.obj.hl').count() === 1, 'colour filter finds the blue note');
  await O.press('.find-bar input', 'Escape'); R.ok(await O.locator('.find-bar').count() === 0 && await O.locator('.obj.hl').count() === 0, 'Esc closes find and clears highlights');
});
await R.step('zoom & pan: Z / Alt+Z, zoom bar, zoom menu 50/200/100 %, fit (Alt+1, Ctrl+0), fit selection (Alt+2), wheel zoom, wheel-pan setting, Space+drag, Hand tool, minimap', async () => {
  const all = await board([S(0, 0, 'tl'), S(3000, 2000, 'br')]); await cam(O, 0, 0, 1);
  const z = async () => (await st(O)).view.z;
  await key(O, 'z'); R.ok(near(await z(), 1.25, 0.01), 'Z zooms in'); await key(O, 'Alt+z'); R.ok(near(await z(), 1.0, 0.01), 'Alt+Z zooms out');
  await O.click('button[aria-label="Zoom in"]'); R.ok(near(await z(), 1.25, 0.01), 'zoom bar +'); await O.click('button[aria-label="Zoom out"]'); R.ok(near(await z(), 1.0, 0.01), 'zoom bar −');
  await O.click('.zoom-val'); await O.click('.menu >> text=50%'); R.ok(near(await z(), 0.5, 0.01), 'zoom menu 50%'); await O.click('.zoom-val'); await O.click('.menu >> text=200%'); R.ok(near(await z(), 2, 0.01), 'zoom menu 200%');
  await O.click('.zoom-val'); await O.click('.menu >> text=Actual size (100%)'); R.ok(near(await z(), 1, 0.01), 'zoom menu 100%'); R.ok((await O.locator('.zoom-val').innerText()).trim() === '100%', 'zoom label shows 100%');
  await O.click('.zoom-val'); await O.click('.menu >> text=50%'); await key(O, 'Control+Alt+0'); R.ok(near(await z(), 1, 0.01), 'Ctrl+Alt+0 → actual size');
  const vis = async (id) => { const v = (await st(O)).view; const o = await obj(O, id); const vb = await O.locator('#viewport').boundingBox(); return o.x * v.z + v.x >= 0 && o.y * v.z + v.y >= 0 && (o.x + o.w) * v.z + v.x <= vb.width && (o.y + o.h) * v.z + v.y <= vb.height; };
  await key(O, 'Alt+1'); R.ok((await vis(all[0])) && (await vis(all[1])), 'Alt+1 fits all content'); await cam(O, 0, 0, 1); await key(O, 'Control+0'); R.ok((await vis(all[0])) && (await vis(all[1])), 'Ctrl+0 fits all content');
  await select(O, [all[1]]); await key(O, 'Alt+2'); R.ok((await vis(all[1])) && !(await vis(all[0])) && (await z()) > 1, 'Alt+2 zooms to the selection'); await key(O, 'Escape');
  await cam(O, 0, 0, 1); const vb = await O.locator('#viewport').boundingBox(); await O.mouse.move(vb.x + 400, vb.y + 300); await O.mouse.wheel(0, -300); await sleep(150); R.ok((await z()) > 1.2, 'wheel zooms (default setting)');
  await O.click('.zoom-val'); await O.click('.menu >> text=Scroll wheel pans (Ctrl+scroll zooms)'); await cam(O, 0, 0, 1); await O.mouse.move(vb.x + 400, vb.y + 300); await O.mouse.wheel(0, 200); await sleep(150); const v2 = (await st(O)).view; R.ok(v2.z === 1 && v2.y === -200, 'wheel pans in pan mode');
  await O.click('.zoom-val'); await O.click('.menu >> text=Scroll wheel zooms'); R.ok((await O.evaluate(() => localStorage.getItem('nm_scroll'))) === 'zoom', 'scroll setting persisted in localStorage');
  await cam(O, 0, 0, 1); await O.mouse.move(vb.x + 500, vb.y + 500); await O.keyboard.down('Space'); await O.mouse.down(); await O.mouse.move(vb.x + 600, vb.y + 550, { steps: 5 }); await O.mouse.up(); await O.keyboard.up('Space'); const v3 = (await st(O)).view; R.ok(v3.x === 100 && v3.y === 50, `Space+drag pans (${v3.x},${v3.y})`);
  R.ok((await ids(O)).every(Boolean) && (await obj(O, all[0])).x === 0, 'Space+drag did not move objects');
  await cam(O, 0, 0, 1); await O.click('nav.toolbar button[aria-label="Hand (pan the canvas)"]'); await dragW(O, { x: 69, y: 69 }, { x: 169, y: 169 }); const v4 = (await st(O)).view; R.ok(v4.x === 100 && v4.y === 100 && (await obj(O, all[0])).x === 0, 'Hand tool pans even when starting on a note, without moving it'); await key(O, 'Escape'); await O.click('nav.toolbar button[aria-label="Select"]');
  await cam(O, 0, 0, 1); const mm = await O.locator('svg.minimap').boundingBox(); await O.mouse.click(mm.x + mm.width - 20, mm.y + mm.height - 15); await sleep(150); R.ok(await vis(all[1]), 'minimap click navigates to that region');
  await O.click('button[aria-label="Toggle mini-map"]'); R.ok(await O.locator('svg.minimap').count() === 0, 'minimap toggles off'); await O.click('button[aria-label="Toggle mini-map"]');
});
await R.step('keyboard safety: shortcuts typed inside text editors / inputs do not act on the canvas', async () => {
  const [a, b] = await board([S(100, 100, ''), S(400, 100, 'keep')]); await cam(O, 0, 0, 1);
  const p = await scr(O, 169, 169); await O.mouse.dblclick(p.x, p.y); await O.waitForSelector('.edit-ta');
  await O.keyboard.type('dvcz h'); await O.keyboard.press('Control+a'); await O.keyboard.press('Backspace'); await O.keyboard.type('typed dz'); await O.keyboard.press('Escape'); await sleep(150);
  const s = await st(O); R.ok((await obj(O, a)).text === 'typed dz' && (await ids(O)).length === 2 && s.tool === 'select' && !s.laser && s.view.z === 1, 'letters, Ctrl+A, Backspace inside a note only edit its text');
  await O.click('.title-btn'); await O.waitForSelector('.title-input'); await O.keyboard.press('Control+a'); await O.keyboard.type('Renamed dz'); await O.keyboard.press('Delete'); await O.keyboard.press('Enter'); await sleep(300);
  R.ok((await ids(O)).length === 2 && (await st(O)).view.z === 1, 'typing in the title field does not delete/zoom'); R.ok(await until(async () => (await st(B)).title === 'Renamed dz'), 'title rename reaches the member live');
  await key(O, 'Control+f'); await O.keyboard.type('d'); await O.keyboard.press('Delete'); R.ok((await st(O)).tool === 'select' && (await ids(O)).length === 2, 'typing in find does not toggle draw or delete'); await O.press('.find-bar input', 'Escape');
});
await R.step('text edit commits on click outside (blur) and is undoable as one step', async () => {
  const [a] = await board([S(100, 100, 'old')]); const p = await scr(O, 169, 169); await O.mouse.dblclick(p.x, p.y); await O.waitForSelector('.edit-ta'); await O.keyboard.press('Control+a'); await O.keyboard.type('new text');
  await clickW(O, 800, 600); await sleep(200); R.ok((await obj(O, a)).text === 'new text', 'click outside commits'); R.ok(await onB(a, (o) => o.text === 'new text'), 'member sees it');
  await key(O, 'Control+z'); R.ok((await obj(O, a)).text === 'old', 'undo restores previous text');
});
await R.step('large selections: 600 notes created, Select all + Delete removes all of them on the server too', async () => {
  await board([]); const ops = Array.from({ length: 600 }, (_, i) => ({ op: 'add', obj: S((i % 30) * 150, Math.floor(i / 30) * 150, 'bulk ' + i) })); await commit(O, ops);
  R.ok(await until(async () => (await ids(B)).length === 600, 10000), `member receives all 600 notes (${(await ids(B)).length})`);
  const P = await person(browser, env.ownerCookie, 'reload', sink); await openMural(P, mid); R.ok((await ids(P)).length === 600, `server stored all 600 (${(await ids(P)).length})`);
  await key(O, 'Control+a'); await key(O, 'Delete'); R.ok(await until(async () => (await ids(B)).length === 0, 10000), `member board empty after delete (${(await ids(B)).length})`);
  await P.reload(); await openMural(P, mid); R.ok((await ids(P)).length === 0, `server deleted all (${(await ids(P)).length} left)`); await P.context().close();
});
await R.step('persistence: reload owner and member, boards identical', async () => { const h = await boardHash(O); await B.reload(); await openMural(B, mid); R.ok((await boardHash(B)) === h, 'member reload equals owner'); });
for (const c of browser.contexts()) await c.close(); await purge(env, mid); await purge(env, mid2); await browser.close();
process.exit(R.done(sink.errors, sink.http));
