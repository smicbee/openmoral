// Audit 1 – creating objects and formatting them, every UI path, verified by effect:
// acting client store + second live client + persistence after reload + undo/redo.
// Usage: BASE=... OWNER_FILE=... ADMIN2_FILE=... node scripts/e2e-audit-objects.mjs
import fs from 'node:fs';
import { setup, account, newMural, purge, person, openMural, st, objs, obj, ids, added, cam, scr, clickW, dragW, center, tool, fb, menuPick, select, commit, converged, boardHash, counter, sleep, until, png, BASE } from './audit-lib.mjs';

const R = counter('audit-objects'); const sink = { errors: [], http: [] }; const SH = process.env.SHOTS || 'artifacts/audit'; fs.mkdirSync(SH, { recursive: true });
const env = await setup(); const { browser } = env;
const member = await account(env, 'Obj Member', true);
const mid = await newMural(env, 'Audit objects');
const O = await person(browser, env.ownerCookie, 'owner', sink); await openMural(O, mid);
const B = await person(browser, member.cookie, 'member', sink); await openMural(B, mid);
const blur = (p) => p.evaluate(() => (document.activeElement)?.blur?.());
const typeEsc = async (p, t) => { await p.waitForSelector('.edit-ta'); await p.keyboard.type(t); await p.keyboard.press('Escape'); await sleep(150); };
const onB = (id, pred, ms = 6000) => until(async () => { const o = await obj(B, id); return o && pred(o) ? o : null; }, ms);
const undo = async (p) => { await blur(p); await p.keyboard.press('Control+z'); await sleep(150); };
const redo = async (p) => { await blur(p); await p.keyboard.press('Control+Shift+z'); await sleep(150); };
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
await cam(O, 0, 0, 1); await cam(B, 0, 0, 1);

/* ---------------- sticky notes ---------------- */
await R.step('sticky: toolbar tool → click places note, editing, text syncs, tool resets', async () => {
  const b0 = await ids(O); await tool(O, 'Sticky note'); await O.waitForSelector('.flyout'); await clickW(O, 700, 200);
  await typeEsc(O, 'Alpha');
  const n = await added(O, b0); const s = n[0];
  R.ok(n.length === 1 && s.type === 'sticky' && s.text === 'Alpha', 'sticky placed with typed text');
  R.ok(s && near(s.x + s.w / 2, 700, 3) && near(s.y + s.h / 2, 200, 3), 'sticky centred at click point');
  R.ok((await st(O)).tool === 'select', 'tool returns to select after placing');
  R.ok(!!(await onB(s.id, (o) => o.text === 'Alpha')), 'member sees the new sticky with text');
  R.ok((await O.locator(`.obj[data-id="${s.id}"] .txt`).innerText()).trim() === 'Alpha', 'DOM shows the text');
});
await R.step('sticky flyout: colour + shape apply to placed note', async () => {
  const b0 = await ids(O); await tool(O, 'Sticky note'); await O.click('.flyout .sw[title="Blue"]'); await O.click('.flyout button[title="Circle"]'); await clickW(O, 900, 200); await typeEsc(O, 'Blue circle');
  const s = (await added(O, b0))[0]; R.ok(s?.color === '#A5D2FF' && s?.shape === 'circle', `colour/shape from flyout (got ${s?.color}/${s?.shape})`);
  R.ok(!!(await onB(s.id, (o) => o.shape === 'circle')), 'member sees circle sticky');
  await O.evaluate(() => window.__nm.setState({ toolOpts: { ...window.__nm.getState().toolOpts, stickyColor: 'yellow', stickyShape: 'square' } }));
});
await R.step('sticky: double-click on empty canvas adds note; Tab creates the next note', async () => {
  const b0 = await ids(O); const p = await scr(O, 700, 420); await O.mouse.dblclick(p.x, p.y); await O.waitForSelector('.edit-ta'); await O.keyboard.type('First');
  await O.keyboard.press('Tab'); await O.waitForSelector('.edit-ta'); await O.keyboard.type('Second'); await O.keyboard.press('Escape'); await sleep(200);
  const n = (await added(O, b0)).sort((a, b) => a.x - b.x);
  R.ok(n.length === 2 && n[0].text === 'First' && n[1].text === 'Second', 'dblclick + Tab produced two notes with text');
  R.ok(n.length === 2 && n[1].x > n[0].x + n[0].w && near(n[1].y, n[0].y), 'Tab note sits to the right, same row');
  R.ok(!!(await onB(n[1]?.id, (o) => o.text === 'Second')), 'member sees Tab note');
});
await R.step('context menu on empty canvas: “Add sticky note here” places at the click', async () => {
  const b0 = await ids(O); await clickW(O, 1100, 420, { button: 'right' }); await O.click('.menu >> text=Add sticky note here'); await typeEsc(O, 'Ctx');
  const s = (await added(O, b0))[0]; R.ok(s?.type === 'sticky' && near(s.x + s.w / 2, 1100, 3) && near(s.y + s.h / 2, 420, 3) && s.text === 'Ctx', 'context-menu sticky at click point with text');
});
await R.step('shortcuts Ctrl+Alt+N/M/X create square/rect/circle stickies at view centre', async () => {
  for (const [k, shape, w] of [['n', 'square', 138], ['m', 'rect', 230], ['x', 'circle', 138]]) {
    await blur(O); const b0 = await ids(O); await O.keyboard.press('Control+Alt+' + k); await typeEsc(O, 'K' + k);
    const s = (await added(O, b0))[0]; R.ok(s?.type === 'sticky' && s.shape === shape && s.w === w && s.text === 'K' + k, `Ctrl+Alt+${k.toUpperCase()} → ${shape} sticky (${s?.shape}/${s?.w})`);
    await O.evaluate((id) => window.__nm.getState().commit([{ op: 'del', id }], { undo: false }), s?.id);
  }
});
await R.step('shortcuts Ctrl+Alt+H/T/R/O create title/text box/rectangle/oval; L/C switch tools; U opens the file chooser', async () => {
  for (const [k, type, check] of [['h', 'text', (o) => o.kind === 'title' && o.fs === 48], ['t', 'text', (o) => o.kind === 'textbox'], ['r', 'shape', (o) => o.shape === 'rect'], ['o', 'shape', (o) => o.shape === 'ellipse']]) {
    await blur(O); const b0 = await ids(O); await O.keyboard.press('Control+Alt+' + k); await typeEsc(O, 'S' + k);
    const s = (await added(O, b0))[0]; R.ok(s?.type === type && check(s) && s.text === 'S' + k, `Ctrl+Alt+${k.toUpperCase()} → ${type} (${s?.kind || s?.shape}) with text`);
    await O.evaluate((id) => window.__nm.getState().commit([{ op: 'del', id }], { undo: false }), s?.id);
  }
  await blur(O); await O.keyboard.press('Control+Alt+l'); R.ok((await st(O)).tool === 'line', 'Ctrl+Alt+L → line tool');
  await O.keyboard.press('Escape'); await O.keyboard.press('Control+Alt+c'); R.ok((await st(O)).tool === 'connector', 'Ctrl+Alt+C → connector tool'); await O.keyboard.press('Escape');
  const [fc] = await Promise.all([O.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null), O.keyboard.press('Control+Alt+u')]); R.ok(!!fc, 'Ctrl+Alt+U opens the image file chooser');
  if (fc) await fc.setFiles([]);
});
await R.step('paste plain text from the clipboard creates a sticky', async () => {
  const b0 = await ids(O); await blur(O);
  await O.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Pasted idea'); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); });
  await sleep(250); const s = (await added(O, b0))[0]; R.ok(s?.type === 'sticky' && s.text === 'Pasted idea', 'pasted text became a sticky'); R.ok(!!(await onB(s?.id, (o) => o.text === 'Pasted idea')), 'member sees pasted sticky');
});

/* ---------------- sticky formatting via format bar ---------------- */
let F; // sticky used for formatting
await R.step('format bar (sticky): colour, shape, border, size, bold/italic/underline, align, text colour – each synced, each undoable', async () => {
  const b0 = await ids(O); await cam(O, 0, 0, 1); const p = await scr(O, 300, 650); await O.mouse.dblclick(p.x, p.y); await typeEsc(O, 'Format me'); F = (await added(O, b0))[0].id;
  await select(O, [F]); await sleep(150);
  const steps = [
    ['colour', async () => { await fb(O, 'Sticky note color'); await O.click('.fb-pop .sw[title="#FFB6DC"]'); }, (o) => o.color === '#FFB6DC'],
    ['shape', async () => { await fb(O, 'Sticky note shape'); await O.click('.fb-menu >> text=Rectangle (5×3)'); }, (o) => o.shape === 'rect' && o.w === 230],
    ['border', () => fb(O, 'Border'), (o) => o.border === true],
    ['font +', () => fb(O, 'Increase font size'), (o) => o.fs > 18],
    ['bold', () => fb(O, 'Bold'), (o) => o.b === true],
    ['italic', () => fb(O, 'Italic'), (o) => o.i === true],
    ['underline', () => fb(O, 'Underline'), (o) => o.u === true],
    ['align', () => fb(O, 'Text alignment'), (o) => o.al === 'right'],
    ['text colour', async () => { await fb(O, 'Text color'); await O.click('.fb-pop .sw[title="#E5484D"]'); }, (o) => o.tc === '#E5484D'],
  ];
  for (const [name, act, pred] of steps) {
    const before = await obj(O, F); await act(); await sleep(150); const after = await obj(O, F);
    R.ok(pred(after), `sticky ${name} applied locally`); R.ok(!!(await onB(F, pred)), `sticky ${name} on member`);
    await undo(O); R.ok(JSON.stringify(await obj(O, F)) === JSON.stringify(before), `sticky ${name} undo restores`); await redo(O); R.ok(pred(await obj(O, F)), `sticky ${name} redo re-applies`);
    await select(O, [F]); await sleep(80);
  }
  const dom = await O.evaluate((id) => { const el = document.querySelector(`.obj[data-id="${id}"] .txt`); const cs = getComputedStyle(el); const bg = getComputedStyle(document.querySelector(`.obj[data-id="${id}"] .sticky-in`)); return { fw: cs.fontWeight, fst: cs.fontStyle, td: cs.textDecorationLine, ta: cs.textAlign, col: cs.color, bg: bg.backgroundColor, border: bg.borderTopWidth }; }, F);
  R.ok(dom.fw === '700' && dom.fst === 'italic' && dom.td.includes('underline') && dom.ta === 'right' && dom.col === 'rgb(229, 72, 77)' && dom.bg === 'rgb(255, 182, 220)' && dom.border === '2px', 'DOM renders all sticky formatting: ' + JSON.stringify(dom));
});
await R.step('rich text while editing: Ctrl+B, bullet list (“* ”), numbered list (“1. ”), strike', async () => {
  const b0 = await ids(O); const p = await scr(O, 700, 650); await O.mouse.dblclick(p.x, p.y); await O.waitForSelector('.edit-ta');
  await O.keyboard.press('Control+b'); await O.keyboard.type('Bold'); await O.keyboard.press('Control+b'); await O.keyboard.press('Shift+Enter'); await O.keyboard.type('* item one'); await O.keyboard.press('Enter'); await O.keyboard.type('item two');
  await O.keyboard.press('Escape'); await sleep(200);
  const s = (await added(O, b0))[0]; R.ok(/<b>Bold<\/b>/.test(s?.html || ''), 'bold run stored as <b>: ' + s?.html);
  R.ok(/<ul><li>item one<\/li><li>item two<\/li><\/ul>/.test(s?.html || ''), 'bulleted list stored');
  R.ok(!!(await onB(s?.id, (o) => o.html === s.html)), 'member has the same rich html');
  R.ok(await B.locator(`.obj[data-id="${s?.id}"] ul li`).count() === 2 && await B.locator(`.obj[data-id="${s?.id}"] b`).count() === 1, 'member DOM renders list + bold');
  const b1 = await ids(O); const q = await scr(O, 900, 650); await O.mouse.dblclick(q.x, q.y); await O.waitForSelector('.edit-ta'); await O.keyboard.type('1. first'); await O.keyboard.press('Enter'); await O.keyboard.type('second'); await O.keyboard.press('Control+Shift+x'); await O.keyboard.type(' gone'); await O.keyboard.press('Escape'); await sleep(200);
  const t = (await added(O, b1))[0]; R.ok(/<ol><li>first<\/li><li>second<strike> gone<\/strike><\/li><\/ol>|<ol><li>first<\/li><li>second<s> gone<\/s><\/li><\/ol>/.test(t?.html || ''), 'numbered list + strike stored: ' + t?.html);
  // rich-text toolbar button while editing
  const p2 = await scr(O, t.x + t.w / 2, t.y + t.h / 2); await O.mouse.dblclick(p2.x, p2.y); await O.waitForSelector('.rt-bar'); await O.keyboard.press('Control+a'); await O.click('.rt-bar button[title="Italic"]'); await O.keyboard.press('Escape'); await sleep(200);
  R.ok(/<i>|<em>/.test((await obj(O, t.id))?.html || ''), 'rich-text bar Italic button formats the selection');
});

/* ---------------- text ---------------- */
await R.step('text tool: Title/Heading/Paragraph/Text box kinds, drag-box width, format kind + background', async () => {
  await cam(O, 0, -5000, 1); let y = 5250;
  for (const [kind, label, fs] of [['title', 'Title', 48], ['heading', 'Heading', 32], ['paragraph', 'Paragraph', 20], ['textbox', 'Text box', 18]]) {
    const b0 = await ids(O); await tool(O, 'Text'); await O.click(`.flyout .fly-item:has-text("${label}")`); await clickW(O, 700, y); await typeEsc(O, label + ' text');
    const t = (await added(O, b0))[0]; R.ok(t?.type === 'text' && t.kind === kind && t.fs === fs && t.text === label + ' text', `text tool “${label}” → kind ${t?.kind} fs ${t?.fs}`); y += 90;
  }
  const b0 = await ids(O); await tool(O, 'Text'); await O.click('.flyout .fly-item:has-text("Text box")'); await dragW(O, { x: 800, y: 5650 }, { x: 1250, y: 5710 }); await typeEsc(O, 'Wide box');
  const t = (await added(O, b0))[0]; R.ok(t && t.text === 'Wide box' && near(t.w, 450, 4) && near(t.x, 800, 3), `drag-box sets text width (${t?.w})`);
  await select(O, [t.id]); await sleep(100); await fb(O, 'Text style'); await O.click('.fb-menu >> text=Heading'); await sleep(120);
  R.ok((await obj(O, t.id)).kind === 'heading' && (await obj(O, t.id)).fs === 32, 'format bar text style → heading');
  await fb(O, 'Background'); await O.click('.fb-pop .sw[title="#FFF2A0"]'); R.ok(!!(await onB(t.id, (o) => o.fill === '#FFF2A0' && o.kind === 'heading')), 'text background + style synced');
});

/* ---------------- shapes ---------------- */
let SHP;
await R.step('shape tool: hexagon by click, ellipse by drag box; format: change shape, fill, border, width, dashed', async () => {
  await cam(O, 0, -6000, 1); const b0 = await ids(O); await tool(O, 'Shapes & connectors'); await O.click('.shape-grid button[title="Hexagon"]'); await clickW(O, 1200, 6200); await typeEsc(O, 'Hex');
  const h = (await added(O, b0))[0]; SHP = h?.id; R.ok(h?.type === 'shape' && h.shape === 'hexagon' && h.text === 'Hex' && near(h.x + h.w / 2, 1200, 3), 'hexagon placed at click with text');
  const b1 = await ids(O); await tool(O, 'Shapes & connectors'); await O.fill('.flyout .search-box input', 'oval'); await O.click('.shape-grid button[title="Oval"]'); await dragW(O, { x: 800, y: 6400 }, { x: 1100, y: 6600 }); await O.keyboard.press('Escape'); await sleep(150);
  const e = (await added(O, b1))[0]; R.ok(e?.shape === 'ellipse' && near(e.w, 300, 4) && near(e.h, 200, 4), `oval sized by drag box (${e?.w}x${e?.h})`);
  await select(O, [SHP]); await sleep(100);
  await fb(O, 'Change shape'); await O.click('.fb-menu >> text=Star'); await sleep(100); R.ok((await obj(O, SHP)).shape === 'star', 'change shape → star');
  await fb(O, 'Fill color'); await O.click('.fb-pop .sw[title="#30A46C"]'); await sleep(100); R.ok((await obj(O, SHP)).fill === '#30A46C', 'fill colour');
  await fb(O, 'Fill color'); await O.click('.fb-pop .sw[title="none"]'); await sleep(100); R.ok((await obj(O, SHP)).fill === 'none', 'fill none (transparent)');
  await fb(O, 'Border color'); await O.click('.fb-pop .sw[title="#3E63DD"]'); await sleep(100); R.ok((await obj(O, SHP)).stroke === '#3E63DD', 'border colour');
  await fb(O, 'Border width'); await O.click('.fb-menu >> text=6 px'); await sleep(100); R.ok((await obj(O, SHP)).sw === 6, 'border width 6');
  await fb(O, 'Dashed border'); await sleep(100); R.ok((await obj(O, SHP)).dash === true, 'dashed border');
  R.ok(!!(await onB(SHP, (o) => o.shape === 'star' && o.fill === 'none' && o.stroke === '#3E63DD' && o.sw === 6 && o.dash)), 'member sees every shape format');
  const dom = await B.evaluate((id) => { const pth = document.querySelector(`.obj[data-id="${id}"] path`); return { fill: pth.getAttribute('fill'), stroke: pth.getAttribute('stroke'), dash: pth.getAttribute('stroke-dasharray') }; }, SHP);
  R.ok(dom.fill === 'none' && dom.stroke === '#3E63DD' && !!dom.dash, 'member DOM draws star outline dashed: ' + JSON.stringify(dom));
});

/* ---------------- connectors ---------------- */
let CA, CB, CON;
await R.step('connector tool: drag from object to object attaches both ends; follows when an end moves (also on member)', async () => {
  await cam(O, -0, -1200, 1); await cam(B, 0, -1200, 1);
  const b0 = await ids(O); await O.evaluate(() => { const E = window.__nm.getState(); const mk = (x, t) => E.mk('sticky', { x, y: 1300, w: 138, h: 138, color: '#FFF2A0', shape: 'square', text: t, fs: 18, al: 'center', tc: '#20233a' }); const a = mk(100, 'From'), b = mk(600, 'To'); E.commit([{ op: 'add', obj: a }, { op: 'add', obj: b }]); });
  [CA, CB] = (await added(O, b0)).sort((a, b) => a.x - b.x).map((o) => o.id);
  const b1 = await ids(O); await tool(O, 'Shapes & connectors'); await O.click('.shape-grid button[title="Straight connector"]'); await dragW(O, { x: 169, y: 1369 }, { x: 669, y: 1369 });
  const c = (await added(O, b1))[0]; CON = c?.id; R.ok(c?.type === 'connector' && c.a.id === CA && c.b.id === CB && c.head === 'arrow', 'connector attached to both stickies with arrow head');
  R.ok(!!(await onB(CON, (o) => o.a.id === CA && o.b.id === CB)), 'member sees attached connector');
  const pathBefore = await B.evaluate((id) => document.querySelector(`path[data-id="${id}"]`)?.getAttribute('d'), CON);
  await select(O, [CB]); await dragW(O, { x: 669, y: 1369 }, { x: 669, y: 1569 }); await sleep(300);
  const pathAfter = await until(async () => { const d = await B.evaluate((id) => document.querySelector(`path[data-id="${id}"]`)?.getAttribute('d'), CON); return d !== pathBefore ? d : null; });
  R.ok(!!pathAfter, 'connector path re-routes on member after moving an attached sticky');
  R.ok((await obj(O, CON)).b.id === CB, 'connector still attached after move');
});
await R.step('connector from the blue anchor dot of a selected object', async () => {
  await select(O, [CA]); await sleep(150); const a = await O.locator('.anchor.a-b').boundingBox(); const t = await scr(O, 669, 1569);
  const b0 = await ids(O); await O.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await O.mouse.down(); await O.mouse.move(t.x, t.y, { steps: 10 }); await O.mouse.up(); await sleep(200);
  const c = (await added(O, b0))[0]; R.ok(c?.type === 'connector' && c.a.id === CA && c.a.anchor === 'b' && c.b.id === CB, 'anchor drag creates connector from bottom anchor to target');
  await O.evaluate((id) => window.__nm.getState().commit([{ op: 'del', id }], { undo: false }), c?.id);
});
await R.step('connector format: style, start/end arrowheads, colour, width, dashed, label', async () => {
  await select(O, [CON]); await sleep(150);
  await fb(O, 'Connector style'); await O.click('.fb-menu >> text=Elbow'); await sleep(100);
  await fb(O, 'Start of line'); await O.click('.fb-menu >> text=Diamond'); await sleep(100);
  await fb(O, 'End of line'); await O.click('.fb-menu >> text=Filled triangle'); await sleep(100);
  await fb(O, 'Line color'); await O.click('.fb-pop .sw[title="#E5484D"]'); await sleep(100);
  await fb(O, 'Line width'); await O.click('.fb-menu >> text=5 px'); await sleep(100);
  await fb(O, 'Dashed line'); await sleep(100);
  await fb(O, 'Add label'); await O.waitForSelector('.conn-label .edit-ta'); await O.keyboard.type('yes'); await O.keyboard.press('Enter'); await sleep(200);
  const c = await obj(O, CON); R.ok(c.style === 'elbow' && c.tail === 'diamond' && c.head === 'triangle' && c.color === '#E5484D' && c.sw === 5 && c.dash === true && c.text === 'yes', 'all connector formats applied: ' + JSON.stringify({ s: c.style, t: c.tail, h: c.head, c: c.color, w: c.sw, d: c.dash, l: c.text }));
  R.ok(!!(await onB(CON, (o) => o.style === 'elbow' && o.text === 'yes' && o.head === 'triangle')), 'member sees connector formats + label');
  R.ok((await B.locator(`.conn-label[data-id="${CON}"]`).innerText()).trim() === 'yes', 'member DOM shows label');
  const heads = await B.evaluate((id) => document.querySelector(`path[data-id="${id}"]`).parentElement.querySelectorAll('path').length, CON); R.ok(heads >= 4, 'member draws both arrowheads (' + heads + ' paths)');
});
await R.step('duplicating a sticky together with its connector keeps the connector end at the other sticky (not at 0,0)', async () => {
  await select(O, [CA, CON]); const b0 = await ids(O); await blur(O); await O.keyboard.press('Control+d'); await sleep(250);
  const c = (await added(O, b0)).find((o) => o.type === 'connector'); const cb = await obj(O, CB); const s = (await added(O, b0)).find((o) => o.type === 'sticky');
  R.ok(c && c.a.id === s?.id && !c.b.id && Math.abs(c.b.x - (cb.x + cb.w / 2 + 30)) < 2 && Math.abs(c.b.y - (cb.y + cb.h / 2 + 30)) < 2, `free end near the uncopied target (${c ? JSON.stringify(c.b) : 'none'})`);
  await O.evaluate((l) => window.__nm.getState().commit(l.map((id) => ({ op: 'del', id })), { undo: false }), (await added(O, b0)).map((o) => o.id));
});
await R.step('line tool: free line without arrowhead; moving it with arrow keys moves both ends', async () => {
  const b0 = await ids(O); await tool(O, 'Shapes & connectors'); await O.click('.shape-grid button[title^="Line"]'); await dragW(O, { x: 900, y: 1300 }, { x: 1200, y: 1420 });
  const l = (await added(O, b0))[0]; R.ok(l?.type === 'connector' && l.head === 'none' && !l.a.id && !l.b.id && near(l.b.x - l.a.x, 300, 3), 'line placed with free ends, no head');
  await select(O, [l.id]); await blur(O); await O.keyboard.press('Shift+ArrowRight'); await sleep(150); const m = await obj(O, l.id);
  R.ok(near(m.a.x, l.a.x + 20) && near(m.b.x, l.b.x + 20), 'Shift+Arrow moves both line ends by 20');
});

/* ---------------- icons, emoji ---------------- */
await R.step('icons: search + pick + place; colour change', async () => {
  const b0 = await ids(O); await tool(O, 'Icons'); await O.fill('.flyout .search-box input', 'heart'); await O.waitForSelector('.icon-grid button[title="Heart"]'); await O.click('.icon-grid button[title="Heart"]'); await clickW(O, 1400, 1700);
  const ic = (await added(O, b0))[0]; R.ok(ic?.type === 'icon' && ic.name === 'Heart' && near(ic.x + ic.w / 2, 1400, 3), 'Heart icon placed at click');
  await select(O, [ic.id]); await sleep(100); await fb(O, 'Icon color'); await O.click('.fb-pop .sw[title="#E5484D"]');
  R.ok(!!(await onB(ic.id, (o) => o.color === '#E5484D')), 'member sees recoloured icon');
  R.ok(await B.locator(`.obj[data-id="${ic.id}"] svg`).count() === 1, 'member renders the icon svg');
});
await R.step('emoji sticker from the Images flyout', async () => {
  const b0 = await ids(O); await tool(O, 'Images, emoji and files'); await O.click('.emoji-grid button[aria-label="Add emoji 🚀"]'); await sleep(150);
  const e = (await added(O, b0))[0]; R.ok(e?.type === 'text' && e.kind === 'emoji' && e.text === '🚀', 'emoji object added'); R.ok(!!(await onB(e?.id, (o) => o.text === '🚀')), 'member sees emoji');
});

/* ---------------- areas & frameworks ---------------- */
let GRID;
await R.step('areas: freeform by drag box with title; grid area; grid snapping of a dropped sticky; area move carries content', async () => {
  await cam(O, 0, -2200, 1);
  const b0 = await ids(O); await tool(O, 'Frameworks & areas'); await O.click('.fly-item:has-text("Freeform area")'); await dragW(O, { x: 100, y: 2300 }, { x: 600, y: 2650 }); await O.waitForSelector('.area-title .edit-ta'); await O.keyboard.type('Free zone'); await O.keyboard.press('Enter'); await sleep(150);
  const a = (await added(O, b0))[0]; R.ok(a?.type === 'area' && a.title === 'Free zone' && near(a.w, 500, 3) && near(a.h, 350, 3), 'freeform area sized and titled');
  const b1 = await ids(O); await tool(O, 'Frameworks & areas'); await O.click('.fly-item:has-text("Grid area")'); await dragW(O, { x: 700, y: 2300 }, { x: 1300, y: 2900 }); await O.keyboard.press('Enter'); await sleep(150);
  const g = (await added(O, b1))[0]; GRID = g?.id; R.ok(g?.kind === 'grid' && g.cols === 3 && g.rows === 3, 'grid area 3×3');
  // sticky inside freeform area, then move the area → sticky follows
  const b2 = await ids(O); await O.evaluate(() => { const E = window.__nm.getState(); E.commit([{ op: 'add', obj: E.mk('sticky', { x: 200, y: 2400, w: 138, h: 138, color: '#FFF2A0', shape: 'square', text: 'inside', fs: 18, al: 'center', tc: '#20233a' }) }]); });
  const s = (await added(O, b2))[0]; await O.click(`.area-title[data-id="${a.id}"]`); await sleep(100);
  const t = await O.locator(`.area-title[data-id="${a.id}"]`).boundingBox(); await O.mouse.move(t.x + 10, t.y + 5); await O.mouse.down(); await O.mouse.move(t.x + 110, t.y + 55, { steps: 8 }); await O.mouse.up(); await sleep(200);
  const a2 = await obj(O, a.id), s2 = await obj(O, s.id); R.ok(near(a2.x - a.x, s2.x - s.x, 1) && a2.x !== a.x, `area drag moves contained sticky (area dx ${a2.x - a.x}, sticky dx ${s2.x - s.x})`);
  R.ok(!!(await onB(s.id, (o) => o.x === s2.x && o.y === s2.y)), 'member sees moved content');
  // drag sticky into grid cell (1,1) → snaps to cell slot
  await select(O, [s.id]); const c0 = center(s2); const cell = { x: g.x + g.w / 2, y: g.y + g.h / 2 }; await dragW(O, c0, cell); await sleep(300);
  const s3 = await obj(O, s.id); const cw = g.w / 3, ch = g.h / 3; R.ok(g.h === 600, 'grid area 600 high'); R.ok(near(s3.x, g.x + cw + 10, 2) && near(s3.y, g.y + ch + 10, 2), `sticky snaps to grid cell slot (${s3.x},${s3.y} vs ${Math.round(g.x + cw + 10)},${Math.round(g.y + ch + 10)})`);
  await select(O, [GRID]); await sleep(150);
  const clickable = await O.evaluate(() => { const b = document.querySelector('.format-bar')?.getBoundingClientRect(); if (!b) return false; const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!el?.closest('.format-bar'); });
  R.ok(clickable, 'format bar of a viewport-filling selection is visible and clickable (not under the top bar)');
  await fb(O, 'Add column'); await fb(O, 'Add row'); await sleep(120); R.ok((await obj(O, GRID)).cols === 4 && (await obj(O, GRID)).rows === 4, 'grid add column + row');
  await fb(O, 'Remove column / row'); await sleep(120); R.ok((await obj(O, GRID)).cols === 3, 'grid remove column/row');
  await fb(O, 'Background color'); await O.click('.fb-pop .sw[title="#E3F7E1"]'); await sleep(100); await fb(O, 'Area type'); await O.click('.fb-menu >> text=Freeform'); await sleep(100);
  R.ok(!!(await onB(GRID, (o) => o.fill === '#E3F7E1' && o.kind === 'freeform')), 'area background + type synced');
  await fb(O, 'Area type'); await O.click('.fb-menu >> text=Grid');
});
await R.step('frameworks: 2×2 matrix, columns, timeline, Venn create the right objects at the view centre', async () => {
  for (const [label, n, check] of [['2×2 matrix', 4, (l) => l.every((o) => o.type === 'area')], ['Columns', 3, (l) => l.map((o) => o.title).sort().join() === 'Doing,Done,To do'], ['Timeline', 3, (l) => l.some((o) => o.title === 'Future')], ['Venn diagram', 2, (l) => l.every((o) => o.type === 'shape' && o.shape === 'ellipse')]]) {
    const b0 = await ids(O); await tool(O, 'Frameworks & areas'); await O.click(`.fly-item:has-text("${label}")`); await sleep(150); const l = await added(O, b0);
    R.ok(l.length === n && check(l), `${label}: ${l.length} objects`); await O.evaluate((ids) => window.__nm.getState().commit(ids.map((id) => ({ op: 'del', id })), { undo: false }), l.map((o) => o.id));
  }
});

/* ---------------- tables ---------------- */
await R.step('table: pick 3×4, edit cells, add/remove row/column, header toggle', async () => {
  await cam(O, 0, -3000, 1);
  const b0 = await ids(O); await tool(O, 'Table'); await O.click('.tp-grid button[aria-label="3 by 4"]'); await clickW(O, 500, 3300);
  const t = (await added(O, b0))[0]; R.ok(t?.type === 'table' && t.rows === 3 && t.cols === 4 && t.cells.length === 3 && t.cells[0].length === 4, 'table 3×4 placed');
  await O.keyboard.press('Escape'); await select(O, [t.id]); await sleep(100); await fb(O, 'Edit cells'); await O.waitForSelector('.tbl input');
  await O.locator('.tbl input').nth(0).fill('Name'); await O.locator('.tbl input').nth(5).fill('B2'); await blur(O); await sleep(250);
  const t2 = await obj(O, t.id); R.ok(t2.cells[0][0] === 'Name' && t2.cells[1][1] === 'B2', 'cells edited and committed on blur'); R.ok(!!(await onB(t.id, (o) => o.cells[1][1] === 'B2')), 'member sees cell edits');
  await select(O, [t.id]); await sleep(100); await fb(O, 'Add row'); await sleep(80); await fb(O, 'Add column'); await sleep(80); await fb(O, 'Header row'); await sleep(120);
  const t3 = await obj(O, t.id); R.ok(t3.rows === 4 && t3.cols === 5 && t3.cells[1][1] === 'B2' && t3.hdr === false, 'add row/col keeps content, header toggled off');
  await fb(O, 'Remove last row'); await fb(O, 'Remove last column'); await sleep(120); const t4 = await obj(O, t.id); R.ok(t4.rows === 3 && t4.cols === 4 && t4.cells[0][0] === 'Name', 'remove row/col');
  R.ok(await B.locator(`.obj[data-id="${t.id}"] td`).count() === 12, 'member renders 12 cells');
});

/* ---------------- drawing ---------------- */
await R.step('draw: pen stroke, highlighter, colour/width, eraser removes stroke; D toggles draw', async () => {
  const b0 = await ids(O); await blur(O); await O.keyboard.press('d'); R.ok((await st(O)).tool === 'draw', 'D toggles draw mode');
  await O.click('.flyout .sw.sq[style*="rgb(229, 72, 77)"]'); await dragW(O, { x: 1000, y: 3200 }, { x: 1200, y: 3300 }, { steps: 15 });
  const d = (await added(O, b0))[0]; R.ok(d?.type === 'draw' && d.pts.length > 5 && d.color === '#E5484D' && d.sw === 4, `pen stroke (${d?.pts?.length} pts, ${d?.color})`);
  await O.click('.flyout button[title="Highlighter"]'); const b1 = await ids(O); await dragW(O, { x: 1000, y: 3400 }, { x: 1250, y: 3400 }, { steps: 12 });
  const h = (await added(O, b1))[0]; R.ok(h?.hl === true && h.sw === 16, 'highlighter stroke (hl, 16px)');
  R.ok(!!(await onB(h?.id, (o) => o.hl)), 'member sees strokes');
  await O.click('.flyout button[title="Eraser"]'); await dragW(O, { x: 1100, y: 3380 }, { x: 1100, y: 3420 }, { steps: 6 }); await sleep(200);
  R.ok(!(await obj(O, h.id)) && !!(await obj(O, d.id)), 'eraser removed only the crossed stroke'); R.ok(await until(async () => !(await obj(B, h.id))), 'member: erased stroke gone');
  await undo(O); R.ok(!!(await obj(O, h.id)), 'undo restores erased stroke');
  await O.keyboard.press('Escape'); R.ok((await st(O)).tool === 'select', 'Esc leaves draw mode');
  await select(O, [d.id]); await sleep(100); await fb(O, 'Stroke width'); await O.click('.fb-menu >> text=14 px'); R.ok(!!(await onB(d.id, (o) => o.sw === 14)), 'draw format width synced');
});

/* ---------------- images & files ---------------- */
await R.step('image upload via Images flyout: placed with natural aspect, member loads it, alt text, lightbox', async () => {
  const f = `${process.env.TMPDIR || '/tmp'}/audit-img.png`; fs.writeFileSync(f, png(200, 100));
  const b0 = await ids(O); await tool(O, 'Images, emoji and files'); const [fc] = await Promise.all([O.waitForEvent('filechooser'), O.click('.fly-item:has-text("Image")')]); await fc.setFiles(f);
  const im = await until(async () => (await added(O, b0)).find((o) => o.type === 'image')); R.ok(im && im.w === 200 && im.h === 100 && /^\/uploads\//.test(im.src), `image object ${im?.w}x${im?.h}`);
  const loaded = await until(async () => B.evaluate((id) => { const i = document.querySelector(`.obj[data-id="${id}"] img`); return i && i.complete && i.naturalWidth === 200; }, im.id)); R.ok(!!loaded, 'member loads the uploaded image (naturalWidth 200)');
  await select(O, [im.id]); await sleep(100); O.nextPrompt = 'Blue bar'; await fb(O, 'Alt text'); await sleep(150); R.ok(!!(await onB(im.id, (o) => o.alt === 'Blue bar')), 'alt text synced');
  const c = await scr(O, im.x + 100, im.y + 50); await O.mouse.dblclick(c.x, c.y); await O.waitForSelector('.lightbox img'); R.ok(true, 'double-click opens lightbox'); await O.click('.lightbox'); 
});
await R.step('file upload: file card, member sees name, double-click opens the download', async () => {
  const f = `${process.env.TMPDIR || '/tmp'}/audit-notes.txt`; fs.writeFileSync(f, 'hello audit');
  const b0 = await ids(O); await tool(O, 'Images, emoji and files'); const [fc] = await Promise.all([O.waitForEvent('filechooser'), O.click('.fly-item:has-text("File")')]); await fc.setFiles(f);
  const fl = await until(async () => (await added(O, b0)).find((o) => o.type === 'file')); R.ok(fl?.name === 'audit-notes.txt' && fl.size === 11, 'file object with name/size');
  R.ok(!!(await onB(fl.id, (o) => o.name === 'audit-notes.txt')), 'member sees file card');
  const body = await O.evaluate(async (u) => (await fetch(u)).text(), fl.src); R.ok(body === 'hello audit', 'uploaded file content downloads unchanged');
  const c = await scr(O, fl.x + 100, fl.y + 30); const [pop] = await Promise.all([O.context().waitForEvent('page', { timeout: 4000 }).catch(() => null), O.mouse.dblclick(c.x, c.y)]); R.ok(!!pop, 'double-click on file opens it'); await pop?.close();
});

/* ---------------- mind map ---------------- */
await R.step('image by drag & drop at the drop point and by pasting an image from the clipboard', async () => {
  const b64 = png(60, 60, [214, 64, 159]).toString('base64'); const at = await scr(O, 1200, 3500); const b0 = await ids(O);
  await O.evaluate(({ b64, x, y }) => { const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'drop.png', { type: 'image/png' }); const dt = new DataTransfer(); dt.items.add(f); document.getElementById('viewport').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, { b64, x: at.x, y: at.y });
  const d = await until(async () => (await added(O, b0)).find((o) => o.type === 'image')); R.ok(d && near(d.x + d.w / 2, 1200, 2) && near(d.y + d.h / 2, 3500, 2) && d.w === 60, 'dropped image centred at the drop point');
  R.ok(!!(await onB(d?.id, (o) => o.src === d.src)), 'member sees dropped image');
  const b1 = await ids(O); await blur(O); await O.evaluate((b64) => { const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'paste.png', { type: 'image/png' }); const dt = new DataTransfer(); dt.items.add(f); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, b64);
  const p = await until(async () => (await added(O, b1)).find((o) => o.type === 'image')); R.ok(!!p && p.name === 'paste.png', 'pasted image uploaded and placed');
});
/* ---------------- mind map ---------------- */
await R.step('mind map: tool → root, Tab child, Enter sibling, format-bar child, delete removes subtree + edges', async () => {
  await cam(O, 0, -4000, 1); await tool(O, 'Mind map'); const b0 = await ids(O); await clickW(O, 300, 4300); await O.waitForSelector('.edit-ta');
  await O.keyboard.type('Root'); await O.keyboard.press('Tab'); await O.waitForSelector('.edit-ta'); await O.keyboard.type('Child A'); await O.keyboard.press('Enter'); await O.waitForSelector('.edit-ta'); await O.keyboard.type('Child B'); await O.keyboard.press('Escape'); await sleep(250);
  const l = await added(O, b0); const root = l.find((o) => o.mm === 'root'); const kids = l.filter((o) => o.mm === 'node'); const edges = l.filter((o) => o.mm === 'edge');
  R.ok(root?.text === 'Root' && kids.length === 2 && kids.every((k) => k.mmParent === root.id) && kids.map((k) => k.text).sort().join() === 'Child A,Child B', 'root + two children (Tab child, Enter sibling)');
  R.ok(edges.length === 2 && edges.every((e) => e.a.id === root.id), 'two edges from the root');
  await select(O, [kids[0].id]); await sleep(100); await O.click('.format-bar button[aria-label="Add child node"]'); await O.waitForSelector('.edit-ta'); await O.keyboard.type('Grandchild'); await O.keyboard.press('Escape'); await sleep(200);
  const gc = (await added(O, b0)).find((o) => o.text === 'Grandchild'); R.ok(gc?.mmParent === kids[0].id && gc.mmDepth === 2, 'format bar adds grandchild');
  R.ok(!!(await onB(gc?.id, (o) => o.text === 'Grandchild')), 'member sees mind map');
  // duplicating the whole map gives an independent map (its nodes point to the copies, not into the original)
  const all = (await added(O, b0)).map((o) => o.id); await select(O, all); const bd = await ids(O); await blur(O); await O.keyboard.press('Control+d'); await sleep(300);
  const dup = await added(O, bd); const dupIds = new Set(dup.map((o) => o.id)); const dRoot = dup.find((o) => o.mm === 'root');
  R.ok(dup.length === all.length && dup.filter((o) => o.mm === 'node').every((o) => dupIds.has(o.mmParent)) && dup.filter((o) => o.mm === 'node' || o.mm === 'root').every((o) => o.mmRoot === dRoot?.id) && dup.filter((o) => o.mm === 'edge').every((o) => dupIds.has(o.a.id) && dupIds.has(o.b.id)), 'Ctrl+D of a mind map: copies reference only copies');
  await select(O, [root.id]); await blur(O); await O.keyboard.press('Delete'); await sleep(200);
  R.ok(dup.every((o) => true) && (await Promise.all(dup.map((o) => obj(O, o.id)))).every(Boolean), 'deleting the original root keeps the duplicated map intact');
  await O.evaluate((l) => window.__nm.getState().commit(l.map((id) => ({ op: 'del', id })), { undo: false }), dup.map((o) => o.id)); await sleep(150);
  const left = (await added(O, b0)).length; R.ok(left === 0, `deleting the root removes the whole map (${left} left)`); R.ok(await until(async () => (await added(B, b0)).length === 0), 'member: map gone');
  await undo(O); R.ok((await added(O, b0)).length === l.length + 2, 'undo restores the whole map');
});

/* ---------------- comments ---------------- */
await R.step('comments: tool → pin, member sees + replies, resolve hides pin, reopen, delete; object comment follows the object', async () => {
  await cam(O, 0, -4000, 1); await cam(B, 0, -4000, 1);
  await tool(O, 'Comment'); await clickW(O, 900, 4200); await O.waitForSelector('.composer textarea'); await O.fill('.composer textarea', 'Audit comment'); await O.click('.composer .btn.primary'); await sleep(250);
  const c = (await st(O)).comments.find((x) => x.text === 'Audit comment'); R.ok(c && c.x === 900 && c.y === 4200, 'comment stored at click point');
  R.ok(await until(async () => (await st(B)).comments.some((x) => x.id === c.id)), 'member receives comment'); await sleep(200); R.ok(await B.locator('.pin').count() >= 1, 'member sees a pin');
  await B.click('.pin'); await B.fill('.thread-reply input', 'Reply from member'); await B.keyboard.press('Enter'); R.ok(await until(async () => (await st(O)).comments.some((x) => x.parent === c.id && x.text === 'Reply from member')), 'owner receives reply');
  await O.click('.pin'); await O.click('.thread button[aria-label="Edit comment"]'); await O.fill('.thread .msg-edit-in', 'Audit comment (edited)'); await O.press('.thread .msg-edit-in', 'Enter');
  R.ok(await until(async () => (await st(B)).comments.find((x) => x.id === c.id)?.text === 'Audit comment (edited)'), 'own comment edited, member sees new text');
  R.ok(await B.locator('.thread button[aria-label="Edit comment"]').count() <= 1, 'member can only edit own messages');
  await O.click('.thread button[title="Resolve"]'); await sleep(250); R.ok((await st(B)).comments.find((x) => x.id === c.id)?.resolved === true, 'resolve synced');
  R.ok(await B.locator('.pin').count() === 0 || (await B.locator('.pin:not(.resolved)').count()) === 0, 'resolved pin hidden for member (panel closed)');
  await O.evaluate((id) => window.__nm.setState({ openComment: id }), c.id); await O.click('.thread button[title="Reopen"]'); await sleep(200); R.ok((await st(B)).comments.find((x) => x.id === c.id)?.resolved === false, 'reopen synced');
  await O.evaluate((id) => window.__nm.setState({ openComment: id }), c.id); await O.click('.thread button[title="Delete thread"]'); R.ok(await until(async () => !(await st(B)).comments.some((x) => x.id === c.id || x.parent === c.id)), 'delete removes thread incl. replies for member');
  // mention autocomplete + comments panel filters
  await tool(O, 'Comment'); await clickW(O, 700, 4500); await O.waitForSelector('.composer textarea'); await O.fill('.composer textarea', 'Ping @Obj'); await O.waitForSelector('.mention-list button'); await O.click('.mention-list button:has-text("Obj Member")');
  R.ok((await O.inputValue('.composer textarea')) === 'Ping @Obj ', 'mention autocomplete inserts @Obj');
  await O.keyboard.type('thanks'); R.ok((await O.inputValue('.composer textarea')) === 'Ping @Obj thanks', 'typing continues in the comment after picking a mention'); await O.keyboard.press('Control+Enter'); await sleep(250);
  await O.evaluate(() => window.__nm.setState({ panel: 'comments' })); const open1 = await O.locator('.panel .thread-card').count(); const mc = (await st(O)).comments.find((x) => x.text.startsWith('Ping @Obj'));
  await O.evaluate((id) => window.__nm.getState().send({ t: 'comment', action: 'resolve', id, resolved: true }), mc?.id); await sleep(250);
  await O.click('.panel .tabs button:has-text("Resolved")'); const res = await O.locator('.panel .thread-card').count(); await O.click('.panel .tabs button:has-text("Open")'); const open2 = await O.locator('.panel .thread-card').count();
  R.ok(open1 >= 1 && res === 1 && open2 === open1 - 1, `comments panel filters (open ${open1}→${open2}, resolved ${res})`);
  await O.evaluate((id) => window.__nm.getState().send({ t: 'comment', action: 'delete', id }), mc?.id); await O.evaluate(() => window.__nm.setState({ panel: null }));
  // object comment via context menu: pin moves with object
  const b0 = await ids(O); await O.evaluate(() => { const E = window.__nm.getState(); E.commit([{ op: 'add', obj: E.mk('sticky', { x: 1200, y: 4200, w: 138, h: 138, color: '#FFF2A0', shape: 'square', text: 'commented', fs: 18, al: 'center', tc: '#20233a' }) }]); });
  const s = (await added(O, b0))[0]; await O.evaluate(() => window.__nm.setState({ panel: null })); await clickW(O, 1269, 4269, { button: 'right' }); await O.click('.menu >> text=Add comment'); await O.fill('.composer textarea', 'On object'); await O.keyboard.press('Control+Enter'); await sleep(250);
  const oc = (await st(O)).comments.find((x) => x.text === 'On object'); R.ok(oc?.objId === s.id, 'context-menu comment attached to object');
  const pin0 = await B.locator('.pin').first().boundingBox(); await commit(O, [{ op: 'set', id: s.id, patch: { x: 1400 } }]); await sleep(400); const pin1 = await B.locator('.pin').first().boundingBox();
  R.ok(pin0 && pin1 && near(pin1.x - pin0.x, 200, 3), `object comment pin follows the object on member (${pin0 && pin1 ? Math.round(pin1.x - pin0.x) : '?'}px)`);
});

/* ---------------- persistence ---------------- */
await R.step('everything persists: both clients converge; member reload == owner board', async () => {
  R.ok(await converged(O, B), 'owner and member boards identical');
  const h = await boardHash(O); await B.reload(); await openMural(B, mid); R.ok((await boardHash(B)) === h, 'after reload the member board equals the owner board (' + h + ')');
  await O.evaluate(() => window.__nm.getState().fitAll()); await sleep(500); await O.screenshot({ path: `${SH}/objects-board.png` });
});

for (const c of browser.contexts()) await c.close(); await purge(env, mid);
await browser.close();
process.exit(R.done(sink.errors, sink.http));
