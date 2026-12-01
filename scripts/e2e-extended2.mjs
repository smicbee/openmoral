// Round-2 feature suite: rich text in exports, SVG/HTML-ZIP/PowerPoint export, profile pictures, embed, WebSocket
// rate limits, format-bar placement, hide-cursors-for-everyone, grid-snap redo, voting area picker, and the items that
// were only "built, not tested" (dashboard card menu, trash/starred, private rooms, eraser, drag&drop/paste,
// distribute, alt-drag, view-only link + reset, admin UI). Synthetic accounts only.
// Usage: BASE=... ADMIN_FILE=<test owner creds> [ADMIN2_FILE=<synthetic admin creds>] SHOTS=dir node scripts/e2e-extended2.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { BASE, readCreds, counter, nodeLogin, call, mkUser, pageFor, openMural, state, commit, sleep, until } from './lib2.mjs';
const SHOT = process.env.SHOTS || 'artifacts/screenshots'; fs.mkdirSync(SHOT, { recursive: true }); const TMP = process.env.TMPDIR || '/tmp';
const T = counter(); const { ok, step } = T; const errors = T.errors;
const owner = readCreds(process.env.ADMIN_FILE); const A = { cookie: await nodeLogin(owner.email, owner.password) };
const wsId = (await call(A.cookie, '/workspaces')).j.workspaces.find((w) => w.role === 'owner').id;
const lobby = (await call(A.cookie, '/workspaces', 'POST', { name: 'Round2 lobby' })).j.id; // invited users land here, not in the owner workspace
const B = await mkUser(A.cookie, lobby, 'Bea Member'); const C = await mkUser(A.cookie, lobby, 'Cid Outsider');
const mid = (await call(A.cookie, '/murals', 'POST', { wsId, title: 'Round 2 suite' })).j.id;
await call(A.cookie, `/murals/${mid}/members`, 'PUT', { userId: B.id, role: 'member' });
const browser = await launch();
const a = await pageFor(browser, A.cookie, 'A', errors); await openMural(a, mid);
const dl = async (p, trigger, ext) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), trigger()]); const f = `${TMP}/nm2-${Date.now()}${ext}`; await d.saveAs(f); return f; };
const exportItem = async (p, label, ext) => dl(p, async () => { await p.click('.tb-right button:has-text("Export")'); await p.click('.menu >> text=' + label); }, ext);
const unzipList = (f) => execFileSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("\\n".join(z.namelist()))', f]).toString().trim().split('\n');
const unzipRead = (f, name) => execFileSync('python3', ['-c', 'import sys,zipfile;sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]).decode("utf-8","replace"))', f, name]).toString();

/* ---------- R1 rich text in exports ---------- */
const RICH = '<b>Bold</b> <i>ital</i> <u>under</u> <s>strike</s><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>';
await step('rich text export', async () => {
  await commit(a, [{ op: 'add', obj: { id: 'area1', type: 'area', kind: 'freeform', x: 0, y: 0, w: 700, h: 420, fill: '#F7F7FA', stroke: '#c9cbd6', sw: 2, tc: '#20233a', title: 'Ideas area', z: 1 } },
    { op: 'add', obj: { id: 'rich1', type: 'sticky', x: 30, y: 30, w: 230, h: 230, color: '#FFF2A8', text: 'Bold ital under strike\none\ntwo\nfirst', html: RICH, fs: 18, z: 5 } },
    { op: 'add', obj: { id: 'plain1', type: 'sticky', x: 300, y: 30, w: 230, h: 230, color: '#FFF2A8', text: 'Bold ital under strike\none\ntwo\nfirst', fs: 18, z: 6 } }]);
  await sleep(500);
  const info = await a.evaluate(async () => { const X = window.__nmExport; const E = window.__nm.getState(); const blocks = X.parseRich(E.objects.rich1.html); const svg = await X.renderSVG([E.objects.rich1], E.objects);
    const c1 = await X.renderPNG([E.objects.rich1], E.objects, 1, '#fff'), c2 = await X.renderPNG([{ ...E.objects.plain1, x: 30 }], { ...E.objects, plain1: { ...E.objects.plain1, x: 30 } }, 1, '#fff');
    const d1 = c1.getContext('2d').getImageData(0, 0, c1.width, c1.height).data, d2 = c2.getContext('2d').getImageData(0, 0, c2.width, c2.height).data; let diff = 0; for (let i = 0; i < Math.min(d1.length, d2.length); i += 4) if (Math.abs(d1[i] - d2[i]) > 40) diff++;
    return { blocks, svg, diff }; });
  const b = info.blocks; ok(b.length === 4 && b[0].runs.some((r) => r.b && r.t.includes('Bold')) && b[0].runs.some((r) => r.i) && b[0].runs.some((r) => r.u) && b[0].runs.some((r) => r.s), 'rich parser keeps bold/italic/underline/strike runs');
  ok(b[1].bullet === '•' && b[2].bullet === '•' && b[3].bullet === '1.', 'rich parser keeps bulleted and numbered list items (' + b.map((x) => x.bullet || '-').join(',') + ')');
  ok(/font-weight="700"[^>]*>Bold</.test(info.svg) && /font-style="italic"[^>]*>ital</.test(info.svg), 'export renderer draws bold and italic runs');
  ok(/>•</.test(info.svg) && />1\.</.test(info.svg), 'export renderer draws list bullets and numbers');
  ok(info.diff > 30, `PNG of formatted sticky differs from the plain-text version (${info.diff} px differ)`);
  const png = await exportItem(a, 'Entire mural as PNG image', '.png'); ok(fs.statSync(png).size > 5000, 'PNG export still downloads');
  const pdf = await exportItem(a, 'Entire mural as PDF', '.pdf'); ok(fs.readFileSync(pdf).slice(0, 4).toString() === '%PDF', 'PDF export still downloads');
});

/* ---------- R11 SVG ---------- */
await step('svg export', async () => {
  const f = await exportItem(a, 'Entire mural as SVG (vector)', '.svg'); const svg = fs.readFileSync(f, 'utf8');
  const valid = await a.evaluate((s) => { const d = new DOMParser().parseFromString(s, 'image/svg+xml'); return !d.querySelector('parsererror') && d.documentElement.nodeName === 'svg'; }, svg);
  ok(valid && svg.includes('Ideas area') && svg.includes('>Bold<'), 'SVG export is valid XML with area title and formatted text');
});

/* ---------- R3 HTML ZIP + R4 PPTX ---------- */
let imgId;
await step('html zip export', async () => {
  // an uploaded image must travel with the offline export
  const pngB64 = await a.evaluate(() => { const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); g.fillStyle = '#e0294a'; g.fillRect(0, 0, 120, 80); return c.toDataURL('image/png').split(',')[1]; });
  const up = await a.evaluate(async ([mid, b64]) => { const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); const r = await fetch(`/api/murals/${mid}/upload`, { method: 'POST', headers: { 'x-openmoral': '1', 'x-filename': 'red.png', 'content-type': 'image/png' }, body: bin }); return r.json(); }, [mid, pngB64]);
  imgId = 'img1'; await commit(a, [{ op: 'add', obj: { id: imgId, type: 'image', x: 560, y: 300, w: 120, h: 80, src: up.url, name: 'red.png', z: 7 } }]); await sleep(400);
  const f = await exportItem(a, 'HTML website (ZIP, works offline)', '.zip'); const names = unzipList(f);
  ok(names.includes('index.html') && names.includes('board.png') && names.includes('board.svg') && names.some((n) => /^images\/001\.png$/.test(n)), 'HTML ZIP contains index.html, board.png, board.svg and the uploaded image (' + names.join(', ') + ')');
  const html = unzipRead(f, 'index.html');
  ok(html.includes('<h2>Ideas area</h2>') && html.includes('<b>Bold</b>') && html.includes('<li>one</li>') && html.includes('images/001.png'), 'index.html lists the area with its rich-text sticky and links the image');
  ok(!/<script/i.test(html) && !/https?:\/\//.test(html.replace(/<meta[^>]+>/g, '')) && /default-src 'none'/.test(html), 'index.html is static: no scripts, no external URLs, restrictive CSP');
});
await step('pptx export', async () => {
  await commit(a, [{ op: 'add', obj: { id: 'area2', type: 'area', kind: 'freeform', x: 0, y: 520, w: 500, h: 300, fill: '#E5EEFF', stroke: '#c9cbd6', sw: 2, tc: '#20233a', title: 'Second area', z: 2 } }, { op: 'add', obj: { id: 's2', type: 'sticky', x: 40, y: 560, w: 138, h: 138, color: '#C7F0D4', text: 'In area two', fs: 18, z: 8 } }]); await sleep(400);
  const f = await exportItem(a, 'PowerPoint (.pptx)', '.pptx'); const names = unzipList(f); const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  ok(slides.length === 3, `PowerPoint has 1 overview + 1 slide per titled area (${slides.length} slides)`);
  const s2 = unzipRead(f, 'ppt/slides/slide2.xml'), s3 = unzipRead(f, 'ppt/slides/slide3.xml'); const notes = names.filter((n) => /notesSlide\d+\.xml$/.test(n)).map((n) => unzipRead(f, n)).join(' ');
  ok(s2.includes('Ideas area') && s3.includes('Second area') && names.some((n) => n.startsWith('ppt/media/')), 'slides carry area titles and board images');
  ok(notes.includes('In area two'), 'speaker notes contain the sticky texts of the area');
});

/* ---------- R2 profile pictures ---------- */
const b = await pageFor(browser, B.cookie, 'B', errors);
await step('avatars', async () => {
  const mkPng = (w, h) => a.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#3E63DD'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) / 3, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; }, [w, h]);
  const raw = Buffer.from(await mkPng(400, 260), 'base64');
  const bad1 = await call(A.cookie, '/me/avatar', 'POST', undefined, {}); ok(bad1.s === 400, 'avatar upload without client header refused');
  const post = (buf, ct = 'image/png') => fetch(BASE + '/api/me/avatar', { method: 'POST', headers: { cookie: A.cookie, origin: BASE, 'x-openmoral': '1', 'content-type': ct }, body: buf });
  ok((await post(raw)).status === 400, 'non-square PNG refused (server enforces the square crop)');
  ok((await post(Buffer.from('GIF89a........'), 'image/gif')).status === 415, 'non-PNG upload refused (415)');
  ok((await post(Buffer.alloc(1100000, 1))).status === 413, 'upload over 1 MB refused (413)');
  const vis = await fetch(BASE + '/api/me/avatar', { method: 'POST', headers: { origin: BASE, 'x-openmoral': '1', 'content-type': 'image/png' }, body: raw }); ok(vis.status === 401, 'anonymous avatar upload refused');
  // real UI path: profile modal -> choose a 400x260 image -> client crops it to a 256 px square
  await a.goto(BASE + '/'); await a.waitForSelector('.dash'); await a.click('.user-chip'); await a.click('.menu >> text=Profile & password'); await a.waitForSelector('.ava-edit');
  await a.setInputFiles('input[aria-label="Upload profile picture"]', { name: 'me.png', mimeType: 'image/png', buffer: raw }); await a.waitForSelector('.ava-edit .avatar img'); await a.waitForSelector('text=Profile picture updated');
  const me = (await call(A.cookie, '/me')).j.user; ok(/^\/api\/avatars\/[\w-]+\.png\?v=/.test(me.avatar || ''), 'profile modal upload stores a picture');
  const img = await fetch(BASE + me.avatar, { headers: { cookie: A.cookie } }); const buf = Buffer.from(await img.arrayBuffer());
  ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && buf.readUInt32BE(16) === 256 && buf.readUInt32BE(20) === 256, 'stored picture is a 256×256 PNG (center-cropped)');
  ok((await fetch(BASE + me.avatar)).status === 401, 'pictures are not public');
  await a.screenshot({ path: SHOT + '/ext2-avatar-profile.png' }); await a.keyboard.press('Escape');
  ok(await a.locator('.user-chip .avatar img').count() === 1, 'dashboard user chip shows the picture');
  await openMural(a, mid); await openMural(b, mid);
  await a.mouse.move(700, 500); await a.mouse.move(720, 520); await b.waitForSelector('.cursor .cur-ava', { timeout: 6000 });
  ok(await b.locator('.avatars .avatar img').count() >= 1, 'other participant sees the picture in the top-bar avatars');
  ok(await b.locator('.cursor .cur-ava').count() === 1, 'other participant sees the picture on the live cursor');
  await b.click('.avatars'); await b.waitForSelector('.panel .user-row'); ok(await b.locator('.panel .user-row .avatar img').count() >= 1, 'users panel shows the picture'); await b.click('.panel .icon-btn[aria-label="Close panel"]');
  await a.evaluate(() => window.__nm.getState().send({ t: 'comment', action: 'add', x: 100, y: 100, text: 'Comment with picture' })); await b.waitForSelector('.pin'); await b.click('.pin'); await b.waitForSelector('.thread .msg');
  ok(await b.locator('.thread .msg .avatar img').count() === 1, 'comment thread shows the author picture');
  await b.screenshot({ path: SHOT + '/ext2-avatars-editor.png' }); await b.click('.thread .icon-btn[title="Close"]');
});

/* ---------- R6 hide cursors for everyone ---------- */
await step('hide cursors for everyone', async () => {
  await b.mouse.move(600, 400); await b.mouse.move(610, 410); await a.waitForSelector('.cursor', { timeout: 5000 });
  await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Hide cursors for everyone'); await sleep(600);
  ok((await state(b)).state.hideCursors === true, 'participants receive the hide-cursors flag');
  await a.mouse.move(500, 300); await a.mouse.move(520, 330); await sleep(700);
  ok(await b.locator('.cursor').count() === 0, 'member no longer sees other cursors');
  await b.mouse.move(640, 420); await b.mouse.move(660, 440); await sleep(700); ok(await a.locator('.cursor').count() >= 1, 'facilitator still sees participant cursors');
  await a.click('button:has-text("Facilitate")'); await a.click('.menu >> text=Hide cursors for everyone'); await sleep(500); await a.mouse.move(530, 340); await a.mouse.move(540, 350);
  ok(await until(async () => (await b.locator('.cursor').count()) >= 1, 4000), 'cursors visible again after the facilitator turns it off');
});

/* ---------- R9 format bar placement ---------- */
await step('format bar placement', async () => {
  await commit(a, [{ op: 'add', obj: { id: 'fa', type: 'area', kind: 'freeform', x: 2000, y: 2000, w: 640, h: 380, fill: '#FFF2DB', stroke: '#c9cbd6', sw: 2, tc: '#20233a', title: 'Area title must stay visible', z: 20 } }, { op: 'add', obj: { id: 'fs1', type: 'sticky', x: 2030, y: 2012, w: 138, h: 138, color: '#FFF2A8', text: 'Top of area', fs: 18, z: 21 } }]);
  await a.evaluate(() => { const E = window.__nm.getState(); E.zoomTo({ x: 1900, y: 1700, w: 900, h: 800 }, 40); E.select(['fs1']); }); await sleep(500);
  const geo = await a.evaluate(() => { const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }; const bar = document.querySelector('.format-bar'); const title = document.querySelector('[data-id="fa"] .area-title, .area-title[data-id="fa"]'); const st = document.querySelector('[data-id="fs1"]'); return { bar: r(bar), title: r(title), sticky: r(st), side: bar.dataset.side }; });
  const hit = (p, q) => p.l < q.r && p.r > q.l && p.t < q.b && p.b > q.t;
  ok(!hit(geo.bar, geo.title), `format bar does not cover the area title (bar ${Math.round(geo.bar.t)}–${Math.round(geo.bar.b)}, title ${Math.round(geo.title.t)}–${Math.round(geo.title.b)}, side ${geo.side})`);
  ok(!hit(geo.bar, geo.sticky), 'format bar does not cover the selected sticky');
  await a.screenshot({ path: SHOT + '/ext2-formatbar.png' });
  await a.evaluate(() => window.__nm.setState({ editing: 'fs1' })); await a.waitForSelector('.rt-bar'); await sleep(300);
  const g2 = await a.evaluate(() => { const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }; return { bar: r(document.querySelector('.rt-bar')), title: r(document.querySelector('.area-title[data-id="fa"]')) }; });
  ok(!hit(g2.bar, g2.title), 'inline text bar while editing does not cover the area title either'); await a.keyboard.press('Escape');
  // a sticky far below a title keeps the bar directly above it
  await commit(a, [{ op: 'set', id: 'fs1', patch: { y: 2200 } }]); await a.evaluate(() => window.__nm.getState().select(['fs1'])); await sleep(400);
  const g3 = await a.evaluate(() => { const b = document.querySelector('.format-bar'); return b.dataset.side; }); ok(g3 === 'above', 'with free space the bar stays above the selection (' + g3 + ')');
  await commit(a, [{ op: 'del', id: 'fs1' }, { op: 'del', id: 'fa' }]);
});

/* ---------- R10 grid snap redo ---------- */
await step('grid snap redo', async () => {
  await commit(a, [{ op: 'add', obj: { id: 'grid1', type: 'area', kind: 'grid', cols: 2, rows: 1, x: 4000, y: 0, w: 600, h: 300, fill: '#F7F7FA', stroke: '#c9cbd6', sw: 2, tc: '#20233a', title: 'Grid', z: 30 } }]);
  await a.evaluate(() => { const E = window.__nm.getState(); E.zoomTo({ x: 3950, y: -100, w: 700, h: 500 }, 20); window.__nm.setState({ tool: 'sticky' }); }); await sleep(400);
  const pt = await a.evaluate(() => { const E = window.__nm.getState(); const v = E.view; const r = document.getElementById('viewport').getBoundingClientRect(); return { x: r.left + (4450 * v.z + v.x), y: r.top + (200 * v.z + v.y) }; });
  await a.mouse.click(pt.x, pt.y); await sleep(500); await a.keyboard.press('Escape'); await sleep(300);
  const placed = Object.values((await state(a)).objects).find((o) => o.type === 'sticky' && o.x >= 4300 && o.y < 300);
  ok(placed && placed.x === 4310 && placed.y === 10, `placed sticky snaps into the grid cell slot (${placed?.x},${placed?.y})`);
  await a.evaluate(() => { const E = window.__nm.getState(); E.select([]); }); await a.evaluate(() => window.__nm.getState().undo()); await sleep(300);
  // undo may first revert the (empty) text edit; undo until the sticky is gone
  for (let i = 0; i < 3 && (await state(a)).objects[placed.id]; i++) { await a.evaluate(() => window.__nm.getState().undo()); await sleep(250); }
  ok(!(await state(a)).objects[placed.id], 'undo removes the placed sticky');
  await a.evaluate(() => window.__nm.getState().redo()); await sleep(400); const re = (await state(a)).objects[placed.id];
  ok(re && re.x === placed.x && re.y === placed.y, `redo re-creates it in the grid slot (${re?.x},${re?.y})`);
});

/* ---------- R12 voting area picker ---------- */
await step('voting area picker', async () => {
  await a.evaluate(() => window.__nm.getState().select([])); await a.click('button:has-text("Facilitate")'); await a.hover('.menu >> text=Voting'); await a.click('.menu >> text=Start voting session');
  await a.click('.modal label:has-text("Selected area") input'); await a.waitForSelector('select[aria-label="Area to vote in"]');
  await a.selectOption('select[aria-label="Area to vote in"]', { label: 'Second area' }); await a.click('.modal button:has-text("Start")'); await sleep(700);
  const s = (await state(a)).sessions.find((x) => x.status === 'active'); ok(s && s.area && s.area.y === 520, 'voting session limited to the area chosen in the dialog (no pre-selection needed)');
  await a.evaluate((id) => window.__nm.getState().send({ t: 'vote', action: 'end', session: id }), s.id); await sleep(400); await a.evaluate(() => window.__nm.setState({ votingUi: null }));
  await a.keyboard.press('Escape');
});

/* ---------- R5 embed ---------- */
let token;
await step('embed', async () => {
  await a.click('.tb-right button:has-text("Share")'); await a.click('.share-tabs button:has-text("Embed")'); await a.waitForSelector('text=Turn on “Anyone with the link can view”');
  ok(true, 'embed tab explains that link access is needed first'); await a.click('button:has-text("Turn on")'); await a.waitForSelector('textarea.embed-code');
  const code = await a.inputValue('textarea.embed-code'); token = code.match(/\/embed\/([\w-]+)/)?.[1];
  ok(/^<iframe src="https?:\/\/[^"]+\/embed\/[\w-]+"/.test(code), 'embed code is an iframe snippet'); await a.waitForTimeout(1500); await a.screenshot({ path: SHOT + '/ext2-embed-dialog.png' }); await a.keyboard.press('Escape');
  const h = await fetch(BASE + '/embed/' + token); const csp = h.headers.get('content-security-policy') || '';
  ok(/frame-ancestors \*/.test(csp) && !h.headers.get('x-frame-options'), 'embed route may be framed by other sites');
  const h2 = await fetch(BASE + '/m/' + mid); ok(/frame-ancestors 'self'/.test(h2.headers.get('content-security-policy') || '') && h2.headers.get('x-frame-options') === 'SAMEORIGIN', 'the normal editor stays unframeable');
  // a third-party page (opaque origin, no cookies) embeds the mural
  // a third-party page on another origin (local http server, no cookies for the mural host) embeds the mural
  const http = await import('node:http'); const srv = http.createServer((q, s2) => { s2.setHeader('content-type', 'text/html'); s2.end(`<!doctype html><h1 style="font:16px sans-serif">Partner wiki</h1>${code}`); }); await new Promise((r2) => srv.listen(0, '127.0.0.1', r2));
  const host = await pageFor(browser, null, 'host', errors); await host.goto(`http://127.0.0.1:${srv.address().port}/`);
  const fr = await until(async () => host.frames().find((f) => f.url().includes('/embed/')), 8000); await fr.waitForSelector('[data-id="rich1"]', { timeout: 15000 });
  ok(true, 'embedded mural renders in a foreign page without an account');
  ok(await fr.locator('.embed-bar >> text=View only').count() === 1 && await fr.locator('nav.toolbar').count() === 0, 'embed is view-only (no toolbar)');
  const imgOk = await until(() => fr.evaluate(() => { const i = document.querySelector('[data-id="img1"] img'); return i && i.complete && i.naturalWidth > 0; }), 8000); ok(imgOk, 'uploaded images load inside the embed (share token, no cookie)');
  const n0 = Object.keys((await state(a)).objects).length;
  await fr.evaluate(() => { const E = window.__nm.getState(); E.send({ t: 'ops', ops: [{ op: 'add', obj: { id: 'evil', type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'evil' } }] }); E.send({ t: 'comment', action: 'add', x: 0, y: 0, text: 'evil' }); });
  const box = await fr.locator('#viewport').boundingBox(); await host.mouse.dblclick(box.x + box.width / 2, box.y + box.height - 40); await sleep(800);
  ok(Object.keys((await state(a)).objects).length === n0 && !(await state(a)).objects.evil, 'writes from the embed are ignored by the server');
  await commit(a, [{ op: 'add', obj: { id: 'live1', type: 'sticky', x: 300, y: 300, w: 138, h: 138, color: '#FFD2E6', text: 'Live into embed', fs: 18, z: 40 } }]);
  ok(await until(async () => (await fr.locator('[data-id="live1"]').count()) === 1, 6000), 'changes appear live in the embed');
  ok((await state(a)).users.every((u) => u.name !== 'Embed'), 'embed viewers are not listed as participants');
  await host.screenshot({ path: SHOT + '/ext2-embed.png' });
  await call(A.cookie, '/murals/' + mid, 'PATCH', { shareMode: 'none' }); ok(await until(async () => (await fr.locator('text=This mural cannot be shown').count()) === 1, 8000), 'turning link access off stops the embed');
  ok((await fetch(BASE + `/uploads/${mid}/x.png?et=${token}`)).status === 404, 'share token no longer unlocks uploads after link access is off');
  await host.context().close(); srv.close();
});

/* ---------- R7 WebSocket rate limit ---------- */
await step('ws rate limit', async () => {
  await openMural(b, mid); await openMural(a, mid);
  const res = await a.evaluate(async (mid) => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'; const s = new WebSocket(`${proto}://${location.host}/ws?mural=${mid}`); const got = { throttled: [], acks: 0, closed: null };
    await new Promise((r) => (s.onopen = r)); s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'throttled') got.throttled.push(m); if (m.t === 'ack') got.acks++; }; s.onclose = (e) => (got.closed = e.code);
    for (let i = 0; i < 3000; i++) s.send(JSON.stringify({ t: 'cursor', x: i, y: i }));
    for (let i = 0; i < 600; i++) s.send(JSON.stringify({ t: 'ops', n: i, ops: [{ op: 'add', obj: { id: 'fl' + i, type: 'sticky', x: 6000 + (i % 30) * 10, y: Math.floor(i / 30) * 10, w: 20, h: 20, text: 'f' } }] }));
    await new Promise((r) => setTimeout(r, 9000)); const open = s.readyState === 1; s.close(); return { ...got, open };
  }, mid);
  ok(res.open && res.closed === null, 'flooding connection is throttled, not disconnected');
  ok(res.throttled.some((m) => m.kind === 'cursor') && res.throttled.some((m) => m.kind === 'ops'), 'flooder gets throttle warnings for cursor and edit floods');
  ok(res.acks >= 100 && res.acks < 600, `edits beyond the queue are dropped (${res.acks}/600 acknowledged)`);
  ok(res.throttled.length < 20, `warnings are rate-limited themselves (${res.throttled.length})`);
  // a normal user is unaffected meanwhile
  const t0 = Date.now(); await commit(b, [{ op: 'add', obj: { id: 'normal1', type: 'sticky', x: 100, y: 900, w: 138, h: 138, color: '#FFF2A8', text: 'Normal user', fs: 18, z: 50 } }]);
  const seen = await until(async () => !!(await state(a)).objects.normal1, 4000); ok(seen && Date.now() - t0 < 4000, `normal participant edits still sync (${Date.now() - t0} ms)`);
  const ids = Object.keys((await state(a)).objects).filter((k) => k.startsWith('fl')); if (ids.length) await commit(a, ids.map((id) => ({ op: 'del', id })));
});

/* ---------- R13 previously untested paths ---------- */
await step('editor: eraser, distribute, alt-drag, drop, paste', async () => {
  await openMural(a, mid); await a.evaluate(() => { const E = window.__nm.getState(); E.zoomTo({ x: -200, y: 1000, w: 1400, h: 900 }, 0); }); await sleep(300);
  const W = async (x, y) => a.evaluate(([x, y]) => { const v = window.__nm.getState().view; const r = document.getElementById('viewport').getBoundingClientRect(); return { x: r.left + x * v.z + v.x, y: r.top + y * v.z + v.y }; }, [x, y]);
  // eraser
  await commit(a, [{ op: 'add', obj: { id: 'stroke1', type: 'draw', x: 0, y: 1300, w: 300, h: 10, pts: [[0, 5], [100, 5], [200, 5], [300, 5]], color: '#20233a', sw: 6, z: 60 } }]); await sleep(300);
  await a.evaluate(() => window.__nm.setState({ tool: 'draw', toolOpts: { ...window.__nm.getState().toolOpts, draw: { mode: 'eraser', color: '#20233a', width: 4 } } }));
  const p1 = await W(150, 1260), p2 = await W(150, 1350); await a.mouse.move(p1.x, p1.y); await a.mouse.down(); await a.mouse.move(p2.x, p2.y, { steps: 8 }); await a.mouse.up(); await sleep(500);
  ok(!(await state(a)).objects.stroke1, 'eraser removes a drawn stroke'); await a.evaluate(() => window.__nm.setState({ tool: 'select' }));
  // distribute horizontally
  await commit(a, [0, 1, 2].map((i) => ({ op: 'add', obj: { id: 'd' + i, type: 'sticky', x: [0, 150, 700][i], y: 1500, w: 100, h: 100, color: '#FFF2A8', text: 'd' + i, fs: 16, z: 61 + i } }))); await sleep(300);
  await a.evaluate(() => window.__nm.getState().select(['d0', 'd1', 'd2'])); const c1 = await W(160, 1550); await a.mouse.click(c1.x, c1.y, { button: 'right' }); await a.hover('.menu >> text=Distribute'); await a.click('.submenu >> text=Horizontally'); await sleep(400);
  const o = (await state(a)).objects; ok(o.d1.x - (o.d0.x + o.d0.w) === o.d2.x - (o.d1.x + o.d1.w), `distribute equalises gaps (${o.d0.x},${o.d1.x},${o.d2.x})`);
  // alt-drag duplicates
  const n0 = Object.keys(o).length; const s0 = await W(50, 1550), s1 = await W(50, 1750);
  await a.evaluate(() => window.__nm.getState().select([])); await a.keyboard.down('Alt'); await a.mouse.move(s0.x, s0.y); await a.mouse.down(); await a.mouse.move(s1.x, s1.y, { steps: 6 }); await a.mouse.up(); await a.keyboard.up('Alt'); await sleep(500);
  const o2 = (await state(a)).objects; const copy = Object.values(o2).find((x) => x.type === 'sticky' && x.text === 'd0' && x.id !== 'd0');
  ok(Object.keys(o2).length === n0 + 1 && o2.d0.y === 1500 && copy && copy.y > 1650, `Alt-drag leaves the original and moves a copy (copy y=${copy?.y})`);
  // drag & drop of an image file
  const drop = await W(900, 1300); const before = Object.keys(o2).length;
  await a.evaluate(async ([x, y]) => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; c.getContext('2d').fillRect(0, 0, 60, 40); const blob = await new Promise((r) => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'drop.png', { type: 'image/png' })); const vp = document.getElementById('viewport'); for (const t of ['dragenter', 'dragover', 'drop']) vp.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt })); }, [drop.x, drop.y]);
  ok(await until(async () => Object.values((await state(a)).objects).some((x) => x.type === 'image' && x.name === 'drop.png'), 8000), 'dropping an image file onto the canvas uploads and places it');
  // paste plain text
  await a.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Pasted idea'); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  ok(await until(async () => Object.values((await state(a)).objects).some((x) => x.type === 'sticky' && x.text === 'Pasted idea'), 4000), 'pasting text creates a sticky note'); void before;
});

await step('share: view-only link and reset', async () => {
  const m = (await call(A.cookie, '/murals/' + mid, 'PATCH', { shareMode: 'view' })).j.mural; const link = BASE + '/s/' + m.shareToken;
  const v = await pageFor(browser, null, 'V', errors); await v.goto(link); await v.fill('input', 'Viewer Vera'); await v.click('button.primary'); await v.waitForFunction(() => window.__nm?.getState().status === 'live', null, { timeout: 15000 });
  ok((await state(v)).role === 'viewer' && await v.locator('.pill.warn:has-text("View only")').count() === 1, 'visitor via view link is a viewer');
  await v.evaluate(() => window.__nm.getState().send({ t: 'ops', ops: [{ op: 'add', obj: { id: 'vv1', type: 'sticky', x: 0, y: 0, w: 50, h: 50, text: 'nope' } }] })); await sleep(600);
  ok(!(await state(a)).objects.vv1, 'view-link visitor cannot write');
  const r = (await call(A.cookie, '/murals/' + mid, 'PATCH', { regenerate: true })).j.mural; ok(r.shareToken && r.shareToken !== m.shareToken, 'reset creates a new link');
  ok(await until(async () => (await v.locator('text=No access to this mural').count()) === 1, 8000), 'visitor of the old link is removed');
  ok((await fetch(BASE + '/api/visit/' + m.shareToken)).status === 404, 'old link no longer works');
  await call(A.cookie, '/murals/' + mid, 'PATCH', { shareMode: 'none' }); await v.context().close();
});

await step('dashboard: card menu, starred, trash, rooms', async () => {
  const m2 = (await call(A.cookie, '/murals', 'POST', { wsId, title: 'Card menu target' })).j.id;
  await a.goto(BASE + '/murals'); await a.waitForSelector('.card');
  const card = () => a.locator('.card', { hasText: 'Card menu target' }).first(); const menu = async () => { await card().locator('button[aria-label="More actions"]').click(); await a.waitForSelector('.menu'); };
  globalThis.__prompt = 'Renamed by card menu'; await menu(); await a.click('.menu >> text=Rename'); await a.waitForSelector('.card:has-text("Renamed by card menu")'); ok(true, 'card menu: rename');
  const cardR = () => a.locator('.card').filter({ has: a.locator('b.ellip', { hasText: /^Renamed by card menu$/ }) }).first();
  await cardR().locator('button[aria-label="More actions"]').click(); await a.click('.menu >> text=Add to starred'); await sleep(500);
  await a.click('nav >> text=Starred'); await a.waitForSelector('.card:has-text("Renamed by card menu")'); ok(true, 'starred view lists the starred mural');
  await cardR().locator('button[aria-label="More actions"]').click(); await a.click('.menu >> text=Make a copy'); await sleep(800);
  ok((await call(A.cookie, '/murals?ws=' + wsId)).j.murals.some((x) => x.title === 'Copy of Renamed by card menu'), 'card menu: make a copy');
  const roomName = 'Room for move ' + Date.now().toString(36); const room = (await call(A.cookie, `/workspaces/${wsId}/rooms`, 'POST', { name: roomName })).j.id; await a.goto(BASE + '/murals'); await a.waitForSelector('.card');
  await cardR().locator('button[aria-label="More actions"]').click(); await a.hover('.menu >> text=Move to room'); await a.click(`.submenu .menu-item:has-text("${roomName}")`); await sleep(500);
  ok((await call(A.cookie, '/murals/' + m2)).j.mural.roomId === room, 'card menu: move to room');
  await cardR().locator('button[aria-label="More actions"]').click(); await a.click('.menu >> text=Move to trash'); await sleep(600);
  await a.click('nav >> text=Trash'); await a.waitForSelector('.card:has-text("Renamed by card menu")'); ok(true, 'trash lists the deleted mural');
  await cardR().locator('button[aria-label="More actions"]').click(); await a.click('.menu >> text=Restore'); await sleep(500); ok(!(await call(A.cookie, '/murals/' + m2)).j.mural.deleted, 'restore from trash');
  await call(A.cookie, '/murals/' + m2, 'DELETE'); await a.reload(); await a.waitForSelector('.card:has-text("Renamed by card menu")');
  await cardR().locator('button[aria-label="More actions"]').click(); await a.click('.menu >> text=Delete permanently'); await sleep(600); ok((await call(A.cookie, '/murals/' + m2)).s === 404, 'delete permanently');
  // private room: only listed for its members
  const lobbyRoom = (await call(A.cookie, `/workspaces/${lobby}/rooms`, 'POST', { name: 'Secret room', private: true })).j.id;
  const pm = (await call(A.cookie, '/murals', 'POST', { wsId: lobby, roomId: lobbyRoom, title: 'Private room mural' })).j.id;
  const seesC0 = (await call(C.cookie, `/workspaces/${lobby}/rooms`)).j.rooms.some((r) => r.id === lobbyRoom); const cMural0 = (await call(C.cookie, '/murals/' + pm)).s;
  await call(A.cookie, '/rooms/' + lobbyRoom, 'PATCH', { addMember: C.email });
  const seesC1 = (await call(C.cookie, `/workspaces/${lobby}/rooms`)).j.rooms.some((r) => r.id === lobbyRoom); const cMural1 = (await call(C.cookie, '/murals/' + pm)).s;
  ok(!seesC0 && cMural0 === 404 && seesC1 && cMural1 === 200, `private room hidden from non-members (${cMural0}) and opened to added members (${cMural1})`);
});

if (process.env.ADMIN2_FILE) await step('admin UI', async () => {
  const ad = readCreds(process.env.ADMIN2_FILE); const adCookie = await nodeLogin(ad.email, ad.password); const p = await pageFor(browser, adCookie, 'ADM', errors);
  const D = await mkUser(A.cookie, lobby, 'Dora Disposable'); await p.goto(BASE + '/admin'); await p.waitForSelector('table');
  const row = () => p.locator('tr', { hasText: D.email }); ok((await row().innerText()).includes('@example.invalid'), 'admin table lists the synthetic user');
  await row().locator('button:has-text("Disable")').click(); await p.waitForSelector(`tr:has-text("${D.email}") >> text=Disabled`); ok((await call(D.cookie, '/me')).j.user === null, 'disable signs the user out');
  ok((await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: D.email, password: D.password }) })).status === 401, 'disabled user cannot log in');
  await row().locator('button:has-text("Enable")').click(); await p.waitForSelector(`tr:has-text("${D.email}") >> text=Active`); ok(!!(await nodeLogin(D.email, D.password)), 'enable lets the user log in again');
  await row().locator('button:has-text("Make admin")').click(); await p.waitForSelector(`tr:has-text("${D.email}") >> text=Admin`); await row().locator('button:has-text("Remove admin")').click(); await p.waitForSelector(`tr:has-text("${D.email}") >> td:text-is("User")`); ok(true, 'admin role can be granted and removed');
  await row().locator('button:has-text("Delete")').click(); await until(async () => (await row().count()) === 0, 5000); ok((await row().count()) === 0, 'admin can delete a user');
  await p.context().close();
});

/* ---------- deploy robustness: a lazy chunk of an older build is gone ---------- */
await step('stale chunk after deploy', async () => {
  const p = await pageFor(browser, A.cookie, 'A-stale', errors); await openMural(p, mid);
  let blocked = 0; await p.route(/\/assets\/jspdf[^/]*\.js$/, (r) => { if (blocked++ === 0) return r.fulfill({ status: 404, body: 'gone' }); return r.continue(); });
  const nav = p.waitForEvent('framenavigated', { timeout: 15000 }).then(() => true).catch(() => false);
  await p.click('.tb-right button:has-text("Export")'); await p.click('.menu >> text=Entire mural as PDF');
  ok(await nav, 'a missing lazy chunk (old build) makes the tab reload itself instead of failing');
  await p.waitForFunction(() => window.__nm?.getState().status === 'live', null, { timeout: 20000 });
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), (async () => { await p.click('.tb-right button:has-text("Export")'); await p.click('.menu >> text=Entire mural as PDF'); })()]);
  ok(!!d, 'after the reload the export works'); errors.splice(0, errors.length, ...errors.filter((e) => !e.startsWith('A-stale'))); await p.context().close();
  ok((await fetch(BASE + '/assets/definitely-missing.js')).status === 404, 'missing assets answer 404 (not the HTML app shell)');
});

await browser.close();
const real = errors.filter((e) => !/Failed to load resource/.test(e)); console.log('page errors:', real.length ? real : 'none');
console.log(`\nRESULT ${T.pass} passed, ${T.fail} failed`); if (T.fail) console.log('FAILED:', T.fails.join(' | '));
process.exit(T.fail ? 1 : 0);
