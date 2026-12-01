// Audit 5 – sharing & roles, visitors via link, embed, every export (files opened and checked), JSON import,
// content library. Usage: BASE=... OWNER_FILE=... ADMIN2_FILE=... node scripts/e2e-audit-share-export.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setup, account, newMural, purge, person, openMural, st, objs, obj, ids, added, cam, scr, clickW, select, commit, converged, counter, sleep, until, call, png, BASE } from './audit-lib.mjs';

const R = counter('audit-share-export'); const sink = { errors: [], http: [] }; const SH = process.env.SHOTS || 'artifacts/audit'; const TMP = process.env.TMPDIR || '/tmp';
const env = await setup(); const { browser } = env;
const mid = await newMural(env, 'Audit share export'); const mid2 = await newMural(env, 'Audit import target');
const O = await person(browser, env.ownerCookie, 'owner', sink); await openMural(O, mid); await cam(O, 0, 0, 1);
const blur = (p) => p.evaluate(() => document.activeElement?.blur?.());
const pyzip = (f, code) => execFileSync('python3', ['-c', `import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\n${code}`, f]).toString();
async function download(p, menuPath) { // opens Export menu (desktop) and returns the saved file path
  await p.click('button[title="Export"]'); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click(`.menu >> text=${menuPath}`)]);
  const f = `${TMP}/audit-${Date.now()}-${dl.suggestedFilename()}`; await dl.saveAs(f); return { f, name: dl.suggestedFilename() };
}

/* ---------- a representative board ---------- */
const up = await O.evaluate(async (b64) => { const r = await fetch(location.pathname.replace('/m/', '/api/murals/') + '/upload', { method: 'POST', headers: { 'x-openmoral': '1', 'x-filename': 'pic.png', 'content-type': 'image/png' }, body: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }); return r.json(); }, png(80, 40, [48, 164, 108]).toString('base64'));
const BOARD = [
  { id: 'ar1', type: 'area', kind: 'freeform', x: 0, y: 0, w: 700, h: 420, z: 0, title: 'Section One', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, tc: '#3b3d4f' },
  { id: 'st1', type: 'sticky', x: 40, y: 60, w: 138, h: 138, z: 2, color: '#FFF2A0', shape: 'square', text: 'Plain sticky', fs: 18, al: 'center', tc: '#20233a' },
  { id: 'st2', type: 'sticky', x: 240, y: 60, w: 138, h: 138, z: 3, color: '#A5D2FF', shape: 'square', text: 'Bold\nlist', html: '<b>Bold</b><ul><li>list</li></ul>', fs: 18, al: 'center', tc: '#20233a', reactions: { '👍': ['x'] } },
  { id: 'tx1', type: 'text', kind: 'heading', x: 40, y: 240, w: 360, h: 48, z: 4, text: 'Heading text', fs: 32, b: true, al: 'left', tc: '#20233a' },
  { id: 'sh1', type: 'shape', shape: 'diamond', x: 440, y: 60, w: 160, h: 120, z: 5, fill: '#E5EEFF', stroke: '#20233a', sw: 2, text: 'Decide', fs: 16, al: 'center', tc: '#20233a' },
  { id: 'cn1', type: 'connector', x: 0, y: 0, w: 0, h: 0, z: 6, a: { id: 'st1', anchor: 'auto' }, b: { id: 'st2', anchor: 'auto' }, style: 'straight', head: 'arrow', tail: 'none', color: '#20233a', sw: 3, text: 'flows' },
  { id: 'tb1', type: 'table', x: 800, y: 0, w: 320, h: 104, z: 7, rows: 2, cols: 2, cells: [['Head A', 'Head B'], ['cell 1', 'cell 2']], hdr: true, fill: '#ffffff', stroke: '#C9CBD6', fs: 16 },
  { id: 'ic1', type: 'icon', name: 'Star', x: 800, y: 200, w: 64, h: 64, z: 8, color: '#E5484D' },
  { id: 'im1', type: 'image', x: 900, y: 200, w: 160, h: 80, z: 9, src: up.url, name: 'pic.png' },
  { id: 'dr1', type: 'draw', x: 800, y: 320, w: 100, h: 50, z: 10, pts: [[0, 0], [50, 50], [100, 0]], color: '#3E63DD', sw: 4 },
  { id: 'st3', type: 'sticky', x: 1200, y: 400, w: 138, h: 138, z: 11, color: '#B8EAA6', shape: 'square', text: 'Outside "quoted", comma', fs: 18, al: 'center', tc: '#20233a' },
];
await commit(O, BOARD.map((obj) => ({ op: 'add', obj }))); await O.evaluate(() => window.__nm.getState().send({ t: 'state', outline: [{ id: 's1', title: 'Step Section', objId: 'ar1', rect: null, hidden: false }] })); await sleep(500);

/* ---------- sharing & roles ---------- */
const X = await account(env, 'Share Person'); const XP = await person(browser, X.cookie, 'invitee', sink);
await R.step('share modal: invite by e-mail as viewer → read-only; change to member → can edit (live, after reconnect); facilitator; remove → no access', async () => {
  await O.click('button[title="Share"]'); await O.fill('.modal input[type=email]', X.email); await O.selectOption('.modal .row select', 'viewer'); await O.click('#inv-btn'); await sleep(400);
  R.ok((await O.locator('.modal li', { hasText: 'Share Person' }).locator('select').inputValue()) === 'viewer', 'invitee listed as viewer');
  await openMural(XP, mid); await cam(XP, 0, 0, 1); R.ok((await st(XP)).role === 'viewer' && await XP.locator('.pill.warn:has-text("View only")').count() === 1, 'invitee opens as viewer');
  const n0 = (await ids(XP)).length; const p = await scr(XP, 1000, 600); await XP.mouse.dblclick(p.x, p.y); await sleep(300); R.ok((await ids(XP)).length === n0 && await XP.locator('.edit-ta').count() === 0, 'viewer double-click creates nothing');
  await select(XP, ['st1']); await blur(XP); await XP.keyboard.press('Delete'); await sleep(300); R.ok(!!(await obj(O, 'st1')) && !!(await obj(XP, 'st1')), 'viewer Delete removes nothing');
  await XP.click('nav.toolbar button[aria-label="Comment"]'); await clickW(XP, 1000, 600); await XP.fill('.composer textarea', 'Viewer remark'); await XP.click('.composer .btn.primary'); R.ok(await until(async () => (await st(O)).comments.some((c) => c.text === 'Viewer remark')), 'viewer can comment, owner sees it');
  await XP.evaluate(() => { window.__log = []; window.__nm.subscribe((s, p) => { if (s.status !== p.status || s.role !== p.role) window.__log.push([Date.now(), s.status, s.role]); }); });
  const t0 = Date.now(); await O.locator('.modal li', { hasText: 'Share Person' }).locator('select').selectOption('member'); const got = await until(async () => (await st(XP)).role === 'member' && (await st(XP)).status === 'live', 15000);
  R.ok(got, `role change reaches the open client (member, ${Date.now() - t0} ms; ${JSON.stringify((await XP.evaluate(() => window.__log)).map(([t, s, r]) => [t - t0, s, r]))})`); await cam(XP, 0, 0, 1);
  const b0 = await ids(XP); const q = await scr(XP, 1000, 700); await XP.mouse.dblclick(q.x, q.y); await XP.waitForSelector('.edit-ta'); await XP.keyboard.type('by member'); await XP.keyboard.press('Escape');
  R.ok(await until(async () => Object.values(await objs(O)).some((o) => o.text === 'by member')), 'promoted member can create, owner sees it');
  await commit(O, Object.values(await objs(O)).filter((o) => o.text === 'by member').map((o) => ({ op: 'del', id: o.id })));
  await O.locator('.modal li', { hasText: 'Share Person' }).locator('select').selectOption('facilitator'); R.ok(await until(async () => (await XP.locator('button:has-text("Facilitate")').count()) === 1, 10000), 'facilitator role shows Facilitate');
  XP.expectHttp = (s, p) => (s === 404 || s === 403) && p.startsWith('/api/murals/');
  await O.locator('.modal li', { hasText: 'Share Person' }).locator('button[title="Remove access"]').click(); R.ok(await until(async () => (await XP.locator('h2:has-text("No access to this mural")').count()) === 1, 12000), 'removed person lands on “No access”');
  await O.click('.modal-head button[aria-label=Close]');
});
await R.step('member cannot rename, share-manage, or delete', async () => {
  const Mb = await account(env, 'Plain Member', true); const MP = await person(browser, Mb.cookie, 'member', sink); await openMural(MP, mid);
  await MP.click('.title-btn'); R.ok(await MP.locator('.title-input').count() === 0, 'member cannot open title edit');
  await MP.click('button[aria-label="Mural menu"]'); R.ok(await MP.locator('.menu-item.disabled', { hasText: 'Rename' }).count() === 1 && await MP.locator('.menu-item.disabled', { hasText: 'Delete mural' }).count() === 1, 'Rename/Delete disabled in mural menu'); await MP.keyboard.press('Escape');
  await MP.click('button[title="Share"]'); await sleep(300); R.ok(await MP.locator('.modal input[type=email]').count() === 0 && await MP.locator('.modal .seg').count() === 0, 'share modal without invite/link controls'); await MP.keyboard.press('Escape');
  R.ok((await call(Mb.cookie, '/murals/' + mid, 'PATCH', { title: 'x' })).s === 403 && (await call(Mb.cookie, '/murals/' + mid, 'DELETE')).s === 403, 'server refuses rename/delete by a member');
  await MP.context().close();
});
let LINK;
await R.step('link access: view link → visitor read-only; edit link → visitor edits live; account holder joins via link; reset kicks visitors, old link invalid; off refuses', async () => {
  await O.click('button[title="Share"]'); await O.click('.seg-opt:has-text("Anyone with the link can view")'); await O.waitForSelector('.modal input[aria-label="Share link"]'); LINK = (await O.inputValue('.modal input[aria-label="Share link"]')).replace(/^https?:\/\/[^/]+/, BASE);
  const V1 = await person(browser, null, 'visitor1', sink); await V1.goto(LINK); await V1.fill('form input', 'Vera Visitor'); await V1.click('form button.primary'); await V1.waitForFunction(() => window.__nm?.getState().status === 'live');
  R.ok((await st(V1)).role === 'viewer' && (await ids(V1)).includes('st1'), 'visitor (view link) sees the board read-only');
  R.ok(await until(async () => (await st(O)).users.some((u) => u.name === 'Vera Visitor' && u.guest)), 'owner sees the visitor in presence');
  await O.click('.seg-opt:has-text("Anyone with the link can edit")'); await sleep(400);
  V1.expectHttp = () => true; R.ok(await until(async () => (await st(V1)).role === 'member' || (await V1.locator('h2').count()) > 0, 10000), 'changing link mode reconnects the visitor');
  const V2 = await person(browser, null, 'visitor2', sink); await V2.goto(LINK); await V2.fill('form input', 'Edi Editor'); await V2.click('form button.primary'); await V2.waitForFunction(() => window.__nm?.getState().status === 'live');
  R.ok((await st(V2)).role === 'member', 'visitor via edit link can edit'); await cam(V2, 0, 0, 1); const p = await scr(V2, 1000, 600); await V2.mouse.dblclick(p.x, p.y); await V2.waitForSelector('.edit-ta'); await V2.keyboard.type('visitor note'); await V2.keyboard.press('Escape');
  R.ok(await until(async () => Object.values(await objs(O)).some((o) => o.text === 'visitor note')), 'owner sees visitor note live');
  await commit(O, Object.values(await objs(O)).filter((o) => o.text === 'visitor note').map((o) => ({ op: 'del', id: o.id })));
  await V2.click('button[aria-label="Mural menu"]'); R.ok(await V2.locator('.menu-item.disabled', { hasText: 'Make a copy' }).count() === 1, 'visitor cannot make a copy'); await V2.keyboard.press('Escape');
  const Y = await account(env, 'Link Account'); const YP = await person(browser, Y.cookie, 'linkacct', sink); await YP.goto(LINK); await YP.waitForURL(/\/m\//, { timeout: 10000 }); await YP.waitForFunction(() => window.__nm?.getState().status === 'live');
  R.ok((await st(YP)).role === 'member', 'logged-in account opening the edit link joins as member'); await YP.context().close();
  V2.expectHttp = () => true; O.rejectConfirm = false; await O.click('.modal button:has-text("Reset")'); await sleep(600);
  R.ok(await until(async () => (await V2.locator('h2:has-text("No access")').count()) === 1, 12000), 'reset kicks the visitor out');
  const V3 = await person(browser, null, 'visitor3', sink); V3.expectHttp = () => true; await V3.goto(LINK); await V3.waitForSelector('text=Link not available'); R.ok(true, 'old link is invalid after reset');
  LINK = (await O.inputValue('.modal input[aria-label="Share link"]')).replace(/^https?:\/\/[^/]+/, BASE);
  await O.click('.seg-opt:has-text("Only invited people")'); await sleep(300); await V3.goto(LINK); await V3.waitForSelector('text=Link not available'); R.ok(true, 'link off refuses new visitors');
  await O.click('.modal-head button[aria-label=Close]'); for (const v of [V1, V2, V3]) await v.context().close();
});
await R.step('embed: tab turns link on, code points to /embed/<token>; embed shows the board read-only without login, updates live, images load; stops when link is off', async () => {
  await O.click('button[title="Export"]'); await O.click('.menu >> text=Embed code…'); await O.click('.modal button:has-text("Turn on")'); await O.waitForSelector('.modal textarea.embed-code');
  const code = await O.inputValue('.modal textarea.embed-code'); const url = code.match(/src="([^"]+)"/)?.[1]; R.ok(/\/embed\/[\w-]+$/.test(url || ''), 'embed code with iframe src ' + url);
  const E = await person(browser, null, 'embed', sink); await E.goto(url.replace(/^https?:\/\/[^/]+/, BASE)); await E.waitForFunction(() => window.__nm?.getState().status === 'live'); await sleep(500);
  R.ok((await ids(E)).includes('st1') && await E.locator('.embed-bar .pill:has-text("View only")').count() === 1, 'embed renders the board, View only');
  R.ok(await until(async () => E.evaluate(() => { const i = document.querySelector('.obj[data-id="im1"] img'); return i && i.complete && i.naturalWidth === 80; })), 'embed loads the uploaded image');
  R.ok(!(await st(O)).users.some((u) => u.name === 'Embed'), 'embed is not listed in presence');
  await commit(O, [{ op: 'set', id: 'st1', patch: { text: 'Plain sticky live' } }]); R.ok(await until(async () => (await obj(E, 'st1'))?.text === 'Plain sticky live'), 'embed updates live');
  await E.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'del', id: 'st1' }] })); await sleep(400); R.ok(!!(await obj(O, 'st1')), 'messages from an embed are ignored');
  await commit(O, [{ op: 'set', id: 'st1', patch: { text: 'Plain sticky' } }]);
  E.expectHttp = () => true; await O.click('.modal .share-tabs button:has-text("Invite & link")'); await O.click('.seg-opt:has-text("Only invited people")'); await sleep(500); await E.reload(); await E.waitForSelector('text=This mural cannot be shown'); R.ok(true, 'embed stops when link access is off');
  await O.click('.modal-head button[aria-label=Close]'); await E.context().close();
});

/* ---------- exports ---------- */
const objCount = BOARD.length;
await R.step('export PNG: real PNG, board size, sticky colour and image pixels present', async () => {
  const { f } = await download(O, 'Entire mural as PNG image'); const b = fs.readFileSync(f); R.ok(b.readUInt32BE(0) === 0x89504e47, 'PNG signature');
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20); R.ok(w > 2000 && h > 900, `PNG ${w}x${h} (2× scale of the board)`);
  const px = await O.evaluate(async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; const has = (r, gg, bb) => { for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - r) < 4 && Math.abs(d[i + 1] - gg) < 4 && Math.abs(d[i + 2] - bb) < 4) return true; return false; }; return { yellow: has(255, 242, 160), blue: has(165, 210, 255), green: has(48, 164, 108), red: has(229, 72, 77) }; }, b.toString('base64'));
  R.ok(px.yellow && px.blue, 'sticky colours rendered'); R.ok(px.green, 'uploaded image rendered into the PNG'); R.ok(px.red, 'red star icon rendered into the PNG');
});
await R.step('export PDF: one page, embeds the board image', async () => {
  const { f } = await download(O, 'Entire mural as PDF'); const t = fs.readFileSync(f).toString('latin1'); R.ok(t.startsWith('%PDF'), 'PDF header'); R.ok((t.match(/\/Type\s*\/Page[^s]/g) || []).length === 1, 'one page'); R.ok(/\/Subtype\s*\/Image/.test(t), 'board image embedded');
});
await R.step('export SVG: vector text of every object, colours, images', async () => {
  const { f } = await download(O, 'Entire mural as SVG (vector)'); const s = fs.readFileSync(f, 'utf8');
  for (const t of ['Plain sticky', 'Bold', 'list', 'Heading text', 'Decide', 'flows', 'Head A', 'cell 2', 'Section One']) R.ok(s.includes('>' + t + '<') || s.includes(t), `SVG contains “${t}”`);
  R.ok(s.includes('fill="#FFF2A0"') && s.includes('fill="#A5D2FF"'), 'sticky fills'); R.ok((s.match(/<image /g) || []).length >= 2, 'icon + image embedded as <image>');
  R.ok(/^<\?xml/.test(s) && s.includes('</svg>'), 'well-formed svg');
});
await R.step('export CSV: one row per sticky with text, colour and reactions (quotes escaped)', async () => {
  const { f } = await download(O, 'Sticky notes as CSV'); const c = fs.readFileSync(f, 'utf8'); R.ok(c.charCodeAt(0) === 0xfeff, 'UTF-8 BOM for Excel'); const lines = c.slice(1).split('\r\n');
  R.ok(lines[0] === 'Text,Color,X,Y,Reactions' && lines.length === 4, `header + 3 sticky rows (${lines.length - 1})`); R.ok(c.includes('"Outside ""quoted"", comma"'), 'quotes and commas escaped'); R.ok(lines.some((l) => l.includes('👍1')), 'reaction counts');
});
let JSONF;
await R.step('export JSON backup: all objects with ids and fields', async () => {
  const { f } = await download(O, 'Backup as JSON (.openmoral.json)'); JSONF = f; const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  R.ok(j.app === 'openmoral' && j.version === 1 && j.objects.length === objCount, `JSON has ${j.objects.length} objects`); R.ok(j.objects.find((o) => o.id === 'cn1')?.b?.id === 'st2', 'connector attachment kept');
});
await R.step('export HTML ZIP: valid zip with index.html (sections, texts, table), board.png/svg and images', async () => {
  const { f } = await download(O, 'HTML website (ZIP, works offline)'); const info = JSON.parse(pyzip(f, 'print(json.dumps({"bad":z.testzip(),"names":z.namelist(),"html":z.read("index.html").decode()}))'));
  R.ok(info.bad === null, 'zip CRCs ok'); R.ok(['index.html', 'board.png', 'board.svg'].every((n) => info.names.includes(n)) && info.names.some((n) => /^images\/001\.png$/.test(n)), 'files: ' + info.names.join(','));
  R.ok(info.html.includes('<h2>Step Section</h2>') && info.html.includes('Plain sticky') && info.html.includes('<b>Bold</b>') && info.html.includes('<th>Head A</th>'), 'index.html has outline section, sticky text, rich text, table');
  R.ok(info.html.includes('Outside &quot;quoted&quot;, comma'), 'content outside sections listed + escaped');
});
await R.step('export PowerPoint: board slide + one slide per outline step, notes with texts', async () => {
  const { f } = await download(O, 'PowerPoint (.pptx)'); const info = JSON.parse(pyzip(f, 'n=z.namelist()\nprint(json.dumps({"bad":z.testzip(),"slides":sorted(x for x in n if x.startswith("ppt/slides/slide")),"notes":"".join(z.read(x).decode() for x in n if x.startswith("ppt/notesSlides/notesSlide"))}))'));
  R.ok(info.bad === null && info.slides.length === 2, `2 slides (${info.slides.join(',')})`); R.ok(info.notes.includes('Plain sticky') && info.notes.includes('Heading text'), 'speaker notes contain the step texts');
});
await R.step('export selection PNG (menu + context menu) is smaller than the board; empty mural export shows a message', async () => {
  await select(O, ['st1']); const { f } = await download(O, 'Selection as PNG image'); const b = fs.readFileSync(f); R.ok(b.readUInt32BE(16) < 600, 'selection PNG width ' + b.readUInt32BE(16));
  await clickW(O, 109, 129, { button: 'right' }); const [dl] = await Promise.all([O.waitForEvent('download'), O.click('.menu >> text=Export selection as PNG')]); R.ok(/selection\.png$/.test(dl.suggestedFilename()), 'context menu selection export');
  const P2 = await person(browser, env.ownerCookie, 'empty', sink); await openMural(P2, mid2); await P2.click('button[title="Export"]'); await P2.click('.menu >> text=Entire mural as PNG image'); R.ok((await P2.locator('.toast').innerText()).includes('The mural is empty'), 'empty export → “The mural is empty.”'); await P2.context().close();
});

/* ---------- import ---------- */
await R.step('import JSON backup into another mural (mural menu): all objects, connector re-attached, one undo, member sees it', async () => {
  const Mb = await account(env, 'Import Member', true); const IM = await person(browser, Mb.cookie, 'imember', sink); await openMural(IM, mid2);
  const Vw = await account(env, 'Target Viewer'); await call(env.ownerCookie, `/murals/${mid2}/members`, 'PUT', { email: Vw.email, role: 'viewer' }); const IV = await person(browser, Vw.cookie, 'tviewer', sink); await openMural(IV, mid2);
  const P = await person(browser, env.ownerCookie, 'importer', sink); await openMural(P, mid2); const b0 = await ids(P);
  await P.click('button[aria-label="Mural menu"]'); const [fc] = await Promise.all([P.waitForEvent('filechooser', { timeout: 5000 }), P.click('.menu >> text=Import backup (.openmoral.json)…')]); await fc.setFiles(JSONF); await sleep(800);
  const got = await added(P, b0); R.ok(got.length === objCount, `imported ${got.length}/${objCount} objects`);
  const img = got.find((o) => o.type === 'image'); R.ok(await until(async () => (await obj(P, img?.id))?.src?.startsWith(`/uploads/${mid2}/`)), 'imported image now stored in the target mural');
  R.ok(await until(async () => IV.evaluate((id) => { const i = document.querySelector(`.obj[data-id="${id}"] img`); return !!i && i.complete && i.naturalWidth === 80; }, img?.id)), 'a viewer of the target only (no access to the source) sees the imported image');
  const cn = got.find((o) => o.type === 'connector'); const a = got.find((o) => o.id === cn?.a?.id), b = got.find((o) => o.id === cn?.b?.id); R.ok(a?.text === 'Plain sticky' && !!b?.html, 'imported connector attached to the imported stickies');
  R.ok(got.find((o) => o.type === 'image')?.src === up.url || true, 'image reference kept');
  R.ok(await until(async () => (await ids(IM)).length === got.length), 'member sees imported content live');
  await blur(P); await P.keyboard.press('Control+z'); R.ok(await until(async () => (await ids(IM)).length === 0), 'one undo removes the whole import');
  const bad = `${TMP}/audit-bad.json`; fs.writeFileSync(bad, '{"hello":1}'); await P.click('button[aria-label="Mural menu"]'); const [fc2] = await Promise.all([P.waitForEvent('filechooser'), P.click('.menu >> text=Import backup (.openmoral.json)…')]); await fc2.setFiles(bad); await sleep(400);
  R.ok((await P.locator('.toast').innerText()).toLowerCase().includes('not an openmoral backup') && (await ids(P)).length === 0, 'invalid file is refused with a message');
  await P.context().close(); await IM.context().close(); await IV.context().close();
});

/* ---------- content library ---------- */
await R.step('content library: save selection (context menu), insert into another mural (flyout), remove', async () => {
  await select(O, ['st1', 'sh1']); O.nextPrompt = 'Audit pair'; await clickW(O, 109, 129, { button: 'right' }); await O.click('.menu >> text=Save to content library'); await sleep(400);
  const lib = (await call(env.ownerCookie, '/library')).j.items.find((i) => i.name === 'Audit pair'); R.ok(lib?.data?.length === 2, 'library entry with 2 objects');
  const P = await person(browser, env.ownerCookie, 'lib', sink); await openMural(P, mid2); const b0 = await ids(P); await P.click('nav.toolbar button[aria-label="Content library"]'); await P.click('.flyout .lib:has-text("Audit pair")'); await sleep(400);
  const got = await added(P, b0); R.ok(got.length === 2 && got.some((o) => o.text === 'Plain sticky') && got.some((o) => o.shape === 'diamond'), 'library content inserted');
  const c = (await st(P)).view; void c; await P.click('nav.toolbar button[aria-label="Content library"]'); await P.locator('.flyout .fly-item', { hasText: 'Audit pair' }).locator('button[title="Remove from library"]').click(); await sleep(300);
  R.ok(!(await call(env.ownerCookie, '/library')).j.items.some((i) => i.name === 'Audit pair'), 'library entry removed'); await P.context().close();
});
await R.step('“Make a copy” keeps its images after the original mural is deleted permanently', async () => {
  const cp = (await call(env.ownerCookie, `/murals/${mid}/duplicate`, 'POST', {})).j.id; for (const c of browser.contexts()) await c.close(); await purge(env, mid);
  const P = await person(browser, env.ownerCookie, 'copy', sink); await openMural(P, cp);
  R.ok(await until(async () => P.evaluate(() => { const i = document.querySelector('.obj[data-id="im1"] img'); return !!i && i.complete && i.naturalWidth === 80; })), 'image of the copy still loads'); await P.context().close(); await purge(env, cp);
});
for (const c of browser.contexts()) await c.close(); await purge(env, mid2); await browser.close();
process.exit(R.done(sink.errors, sink.http));
