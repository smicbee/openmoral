// End-to-end test of AI assist in real browsers. Synthetic accounts only (*@example.invalid).
// Registers the provider through the admin UI, runs every AI function once, checks preview/accept/discard,
// realtime delivery to a second client, undo, viewer denial and that the API key never reaches a client.
// Afterwards the test provider is removed and the AI settings are restored.
//
// BASE=<instance> ADMIN_FILE=<synthetic admin creds (testenv setup <f> --admin)> \
// AI_BASE_URL=<http://host:port/v1> AI_MODEL=<model> [AI_KIND=openai-compatible|anthropic] [AI_KEY=...] [AI_EXTRA='{"reasoning_effort":"none"}'] \
// [AI_TIMEOUT=300] [SHOTS=artifacts/ai] node scripts/e2e-ai.mjs
// AI_USE_EXISTING=1: do NOT register or delete a provider; run against the already configured default provider (AI_BASE_URL/AI_KIND are ignored,
// AI_MODEL must equal its model, AI_KEY is only used to prove the key never reaches a browser). AI settings are still restored afterwards.
import fs from 'node:fs';
import { launch } from './pw.mjs';
import { BASE, readCreds, counter, nodeLogin, call, mkUser, pageFor, openMural, state, commit, sleep, until, boardHash } from './lib2.mjs';

const R = counter(); const errors = []; const T = (+process.env.AI_TIMEOUT || 300) * 1000; const SHOTS = process.env.SHOTS || 'artifacts/ai'; fs.mkdirSync(SHOTS, { recursive: true });
const KEY = process.env.AI_KEY || 'sk-e2e-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); // Ollama & co. ignore unknown keys
const KIND = process.env.AI_KIND || 'openai-compatible'; const MODEL = process.env.AI_MODEL; const URL_ = process.env.AI_BASE_URL;
const EXISTING = !!process.env.AI_USE_EXISTING;
if (!MODEL || (!URL_ && !EXISTING)) { console.error('AI_BASE_URL and AI_MODEL are required'); process.exit(2); }
const creds = readCreds(process.env.ADMIN_FILE); const adminCookie = await nodeLogin(creds.email, creds.password);
const before = (await call(adminCookie, '/admin/ai')).j; if (!before) { console.error('ADMIN_FILE must be an admin (testenv setup <f> --admin)'); process.exit(2); }
const ws = (await call(adminCookie, '/workspaces')).j.workspaces.find((w) => w.role === 'owner')?.id;
const timings = []; const seen = []; // every response body / websocket frame clients received → scanned for the key
const browser = await launch(); let providerId = null;
const watch = (p) => { p.on('response', async (r) => { try { if (r.url().includes('/api/')) seen.push(await r.text()); } catch {} }); p.on('websocket', (w) => w.on('framereceived', (f) => seen.push(String(f.payload)))); };
try {
  /* ---------- admin UI: register provider ---------- */
  const A = await pageFor(browser, adminCookie, 'admin', errors); watch(A);
  for (const x of before.providers) if (x.name === 'E2E test provider') await call(adminCookie, `/admin/ai/providers/${x.id}`, 'DELETE'); // leftovers of an aborted run
  await call(adminCookie, '/admin/ai/settings', 'PUT', { perMinute: 120, perDay: 1000 }); // the suite sends ~20 requests within minutes
  if (EXISTING) await R.step('existing default provider is used (nothing registered)', async () => {
    await call(adminCookie, '/admin/ai/settings', 'PUT', { enabled: true });
    const d = (await call(adminCookie, '/admin/ai')).j; const p = d.providers.find((x) => x.isDefault);
    R.ok(p && p.hasKey && p.model === MODEL && d.settings.enabled, `default provider "${p?.name}" (${p?.model}) with key, AI enabled`);
  });
  else await R.step('admin registers the provider through the UI', async () => {
    await A.goto(BASE + '/admin'); await A.waitForSelector('#ai-h');
    await A.click('button:has-text("Add provider")'); const m = A.locator('.modal');
    await m.locator('label:has-text("Name") input').fill('E2E test provider');
    await m.locator('select').first().selectOption(KIND);
    await m.locator('label:has-text("Base URL") input').fill(URL_);
    await m.locator('label:has-text("API key") input').fill(KEY);
    await m.locator('button:has-text("Load models")').click();
    await A.waitForFunction(() => /models? found|HTTP|reach|failed/i.test(document.querySelector('.modal-foot [role=status]')?.textContent || ''), null, { timeout: 30000 });
    const st = await m.locator('.modal-foot [role=status]').textContent(); R.ok(/found/.test(st), 'load models: ' + st);
    const opts = await m.locator('select[aria-label="Available models"] option').allTextContents(); R.ok(opts.includes(MODEL), `model dropdown lists ${MODEL}`);
    await m.locator('label:has-text("Model") input[list]').fill(MODEL);
    if (process.env.AI_EXTRA) await m.locator('label:has-text("Extra request fields") textarea').fill(process.env.AI_EXTRA);
    await m.locator('label:has-text("Timeout") input').fill(String(Math.round(T / 1000)));
    await m.locator('label:has-text("Max tokens") input').fill('3000');
    await m.locator('label:has-text("default provider") input').check();
    await m.locator('.modal-foot button:has-text("Test connection")').click();
    await A.waitForFunction(() => /answered|empty|HTTP|reach|failed|answer/i.test(document.querySelector('.modal-foot [role=status]')?.textContent || ''), null, { timeout: T });
    const tt = await m.locator('.modal-foot [role=status]').textContent(); R.ok(/answered in/.test(tt), 'test connection: ' + tt);
    await A.screenshot({ path: `${SHOTS}/admin-provider-form.png` });
    await m.locator('.modal-foot button:has-text("Save")').click(); await A.waitForSelector('.modal', { state: 'detached' });
    const enable = A.locator('label:has-text("Enable AI assist") input'); if (!(await enable.isChecked())) await enable.check();
    await until(async () => (await call(adminCookie, '/admin/ai')).j.settings.enabled, 5000);
    const d = (await call(adminCookie, '/admin/ai')).j; const p = d.providers.find((x) => x.name === 'E2E test provider'); providerId = p?.id;
    R.ok(p && p.isDefault && p.hasKey && p.model === MODEL && d.settings.enabled, 'provider saved as default with key, AI enabled');
    await A.reload(); await A.waitForSelector('[data-provider="E2E test provider"]'); await A.locator('#ai-h').scrollIntoViewIfNeeded(); await A.screenshot({ path: `${SHOTS}/admin-ai.png`, fullPage: true });
  });
  if (!EXISTING && !providerId) throw new Error('provider setup failed');

  /* ---------- board + clients ---------- */
  const mid = (await call(adminCookie, '/murals', 'POST', { title: 'AI e2e retro', wsId: ws })).j.id;
  const member = await mkUser(adminCookie, ws, 'AI Member'); const viewer = await mkUser(adminCookie, null, 'AI Viewer');
  await call(adminCookie, `/murals/${mid}/members`, 'PUT', { email: viewer.email, role: 'viewer' });
  const O = await pageFor(browser, adminCookie, 'owner', errors); watch(O); await openMural(O, mid);
  const B = await pageFor(browser, member.cookie, 'member', errors); watch(B); await openMural(B, mid);
  const notes = ['Daily standups take too long', 'Great team spirit this sprint', 'The CI pipeline is flaky and slows us down', 'Customers love the new dashboard', 'Onboarding docs are outdated', 'Deployments were smooth', 'Too many meetings on Fridays', 'Pair programming helped a lot'];
  const ids = notes.map((_, i) => 'st' + i);
  await commit(O, [...notes.map((t, i) => ({ op: 'add', obj: { id: ids[i], type: 'sticky', x: (i % 4) * 160, y: Math.floor(i / 4) * 160, w: 138, h: 138, color: '#FFF2A0', shape: 'square', text: t, fs: 18, al: 'center', tc: '#20233a', z: i + 1 } })),
    { op: 'add', obj: { id: 'mmroot', type: 'shape', shape: 'rounded', mm: 'root', mmRoot: 'mmroot', mmDepth: 0, x: 0, y: 420, w: 220, h: 72, fill: '#20233a', stroke: '#20233a', tc: '#ffffff', fs: 20, b: true, text: 'Team offsite', z: 30 } },
    { op: 'add', obj: { id: 'para', type: 'text', kind: 'paragraph', x: 700, y: 0, w: 360, h: 120, text: 'We agreed that the release process needs a checklist. Anna will draft it by Friday. Also someone should fix the flaky CI tests.', fs: 20, tc: '#20233a', al: 'left', z: 31 } }]);
  await until(async () => Object.keys((await state(B)).objects).length >= 10); await O.evaluate(() => window.__nm.getState().fitAll());
  const count = async (p) => Object.keys((await state(p)).objects).length;

  // UI: the AI entry points exist for editors
  R.ok(await O.locator('nav.toolbar button[aria-label="AI assist"]').count() === 1, 'toolbar shows “AI assist” for editors');
  const V = await pageFor(browser, viewer.cookie, 'viewer', errors); watch(V); await openMural(V, mid);
  await V.waitForTimeout(800); R.ok(await V.locator('nav.toolbar button[aria-label="AI assist"]').count() === 0, 'viewer: no AI entry in the toolbar');
  const vr = await call(viewer.cookie, `/murals/${mid}/ai`, 'POST', { action: 'ideas', prompt: 'x' }); R.ok(vr.s === 403, 'viewer: AI request refused by the server (' + vr.s + ')');
  await V.context().close();

  // run helper: start via UI, wait for preview, accept or discard, measure
  async function finish(label, { discard = false } = {}) {
    const t0 = Date.now();
    await O.waitForSelector('.ai-job.pv, .ai-job.err', { timeout: T });
    if (await O.locator('.ai-job.err').count()) { const msg = await O.locator('.ai-job.err').textContent(); timings.push([label, Date.now() - t0, 'error']); await O.locator('.ai-job.err button[aria-label="Close"]').click(); throw new Error(msg); }
    timings.push([label, Date.now() - t0, 'ok']); const h0 = await boardHash(B);
    if (discard) await O.locator('.ai-job button:has-text("Discard")').click(); else await O.locator('.ai-job .btn.primary:has-text("Accept")').click();
    await O.waitForSelector('.ai-job', { state: 'detached', timeout: 5000 });
    if (!discard) { // every accepted result: reaches the member, one Undo reverts it there, Redo brings it back
      const h1 = await until(async () => { const h = await boardHash(B); return h !== h0 ? h : null; }); R.ok(!!h1, `${label}: member sees the accepted result`);
      await O.locator('button[aria-label="Undo"]').click(); R.ok(await until(async () => (await boardHash(B)) === h0), `${label}: one Undo reverts it for the member`);
      await O.locator('button[aria-label="Redo"]').click(); R.ok(await until(async () => (await boardHash(B)) === h1), `${label}: Redo re-applies it for the member`);
    }
  }
  const select = (list) => O.evaluate((l) => window.__nm.getState().select(l), list);
  async function selAction(list, item, sub) {
    await select(list); await O.evaluate(() => window.__nm.getState().fitSel()); await sleep(250); await O.waitForSelector('.format-bar .ai-btn'); await O.locator('.format-bar .ai-btn').click();
    const it = O.locator('.menu.fb-menu > .menu-item', { hasText: item }).first();
    if (sub) { await it.hover(); await O.locator('.menu.fb-menu .submenu .menu-item', { hasText: sub }).first().click(); } else await it.click();
  }
  const hub = async (tab, prompt, n) => { if (!(await O.locator('.ai-fly').count())) await O.locator('nav.toolbar button[aria-label="AI assist"]').click(); await O.locator(`.ai-tab:has-text("${tab}")`).click(); await O.locator('.ai-prompt').fill(prompt); if (n) await O.locator('.ai-row select').selectOption(String(n)); await O.locator('.ai-go').click(); };

  await R.step('hub: generate ideas → preview only local → accept → second client → undo', async () => {
    const n0 = await count(B); await hub('Ideas', 'Ideas for a fun but productive team offsite', 5);
    await O.waitForSelector('.ai-job .ai-spin', { timeout: 10000 }); await O.screenshot({ path: `${SHOTS}/ai-running.png` });
    await O.waitForSelector('.ai-job.pv, .ai-job.err', { timeout: T });
    const pvLocal = await count(O); await sleep(600); R.ok(pvLocal > n0 && (await count(B)) === n0, `preview visible only locally (owner ${pvLocal}, member ${await count(B)})`);
    await O.screenshot({ path: `${SHOTS}/ai-ideas-preview.png` });
    await finish('ideas'); const nb = await until(async () => { const c = await count(B); return c > n0 ? c : 0; }); R.ok(nb >= n0 + 3, `member sees ${nb - n0} new sticky notes`);
    await O.locator('button[aria-label="Undo"]').click(); R.ok(await until(async () => (await count(B)) === n0), 'undo removes all generated notes in one step (also for the member)');
    await O.locator('button[aria-label="Redo"]').click(); await until(async () => (await count(B)) === nb);
    await O.locator('.ai-fly button[aria-label="Close"]').click().catch(() => {});
  });
  await R.step('discard leaves the board unchanged', async () => {
    // the discard path is client-side: with an existing (billed) provider it runs on a canned answer, so every AI action is called only once for real
    const canned = (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: 'event: result\ndata: ' + JSON.stringify({ result: { summary: 'Canned summary for the discard check' } }) + '\n\n' }) : r.continue());
    if (EXISTING) await O.route('**/api/murals/*/ai', canned);
    const h0 = JSON.stringify(Object.keys((await state(O)).objects).sort()); await selAction(ids.slice(0, 4), 'Summarize'); await O.waitForSelector('.ai-job.pv', { timeout: T }); const pv = Object.keys((await state(O)).objects).length;
    await finish('summarize (discard)', { discard: true }); if (EXISTING) await O.unroute('**/api/murals/*/ai', canned);
    R.ok(pv === JSON.parse(h0).length + 1 && JSON.stringify(Object.keys((await state(O)).objects).sort()) === h0, 'discard: preview note removed, no object added');
  });
  const textOf = async (p, id) => (await state(p)).objects[id]?.text;
  await R.step('more like these', async () => { const n0 = await count(B); await selAction(ids.slice(0, 2), 'More like these'); await finish('similar'); R.ok(await until(async () => (await count(B)) > n0), 'member sees similar ideas'); });
  await R.step('summarize', async () => { const n0 = await count(B); await selAction(ids, 'Summarize'); await finish('summarize'); const s = await until(async () => { const o = Object.values((await state(B)).objects).find((x) => x.type === 'sticky' && x.shape === 'rect' && x.w === 360); return o?.text; }); R.ok(s && s.length > 10 && (await count(B)) === n0 + 1, 'summary note visible for member: “' + String(s).slice(0, 80) + '…”'); });
  await R.step('rewrite → shorten', async () => { const t0 = await textOf(B, ids[2]); await selAction([ids[2]], 'Rewrite', 'Shorten'); await finish('rewrite/shorten'); const t1 = await until(async () => { const t = await textOf(B, ids[2]); return t !== t0 ? t : null; }); R.ok(!!t1, `shortened (${t0.length} → ${t1?.length} chars): “${t1}”`); });
  await R.step('translate → German', async () => { const t0 = await textOf(B, ids[3]); await selAction([ids[3]], 'Translate', 'German'); await finish('translate'); const t1 = await until(async () => { const t = await textOf(B, ids[3]); return t !== t0 ? t : null; }); R.ok(!!t1, `translated: “${t1}”`); });
  await R.step('fix spelling via command palette', async () => {
    await commit(O, [{ op: 'set', id: ids[4], patch: { text: 'Onbording docs are outdatted and misssing exampels' } }]); await sleep(300); await select([ids[4]]);
    await O.keyboard.press('Control+k'); await O.waitForSelector('.palette-in'); await O.fill('.palette-in', 'fix spelling'); await O.keyboard.press('Enter'); await finish('fix spelling');
    const t1 = await until(async () => { const t = await textOf(B, ids[4]); return t && t !== 'Onbording docs are outdatted and misssing exampels' ? t : null; }); R.ok(!!t1, `fixed: “${t1 || await textOf(B, ids[4])}”`);
  });
  await R.step('classify sentiment', async () => { await selAction(ids, 'Classify sentiment'); await finish('sentiment'); const tags = await until(async () => { const o = (await state(B)).objects; const t = ids.map((i) => o[i]?.tag).filter(Boolean); return t.length >= 6 ? t : null; }); R.ok(tags && tags.every((t) => ['positive', 'neutral', 'negative'].includes(t)), 'member sees sentiment tags + colours: ' + (tags || []).join(',')); });
  await R.step('categorize with given categories', async () => { globalThis.__prompt = 'Process, People, Product'; await selAction(ids, 'Categorize'); await finish('categorize'); const tags = await until(async () => { const o = (await state(B)).objects; const t = ids.map((i) => o[i]?.tag).filter((t) => ['Process', 'People', 'Product'].includes(t)); return t.length >= 6 ? t : null; }); R.ok(!!tags, 'categories applied: ' + (tags || []).join(',')); });
  await R.step('extract action items', async () => { await selAction(['para', ...ids.slice(0, 3)], 'Extract action items'); await finish('actions'); const a = await until(async () => Object.values((await state(B)).objects).find((x) => x.type === 'area' && x.title === 'Action items')); R.ok(!!a, 'action items area visible for member'); });
  await R.step('expand mind map', async () => { await selAction(['mmroot'], 'Expand mind map'); await finish('mindmap'); const k = await until(async () => { const n = Object.values((await state(B)).objects).filter((x) => x.mm === 'node' && x.mmParent === 'mmroot'); return n.length >= 2 ? n : null; }); R.ok(!!k, `mind map got ${k?.length} branches: ${(k || []).map((x) => x.text).join(', ')}`); });
  await R.step('cluster by topic', async () => {
    const n0 = await count(B);
    await selAction(ids, 'Cluster by topic'); await O.waitForSelector('.ai-job.pv, .ai-job.err', { timeout: T }); await O.screenshot({ path: `${SHOTS}/ai-cluster-preview.png` }); await finish('cluster');
    const areas = await until(async () => { const o = Object.values((await state(B)).objects).filter((x) => x.type === 'area' && x.title !== 'Action items'); return o.length >= 2 ? o : null; });
    R.ok(!!areas && (await count(B)) > n0, `member sees ${areas?.length} titled clusters: ${(areas || []).map((a) => a.title).join(' | ')}`);
    const st = (await state(B)).objects; const inArea = ids.filter((i) => areas.some((a) => st[i].x >= a.x && st[i].y >= a.y && st[i].x + st[i].w <= a.x + a.w && st[i].y + st[i].h <= a.y + a.h)).length; R.ok(inArea === ids.length, `all ${ids.length} sticky notes moved into a cluster (${inArea})`);
    await O.evaluate((l) => { const s = window.__nm.getState(); s.zoomTo({ x: Math.min(...l.map((i) => s.objects[i].x)) - 60, y: Math.min(...l.map((i) => s.objects[i].y)) - 120, w: 1400, h: 700 }, 40); s.select([]); }, ids); await sleep(500); await O.screenshot({ path: `${SHOTS}/ai-clustered.png` });
  });
  await R.step('hub: text → flow chart', async () => { const n0 = await count(B); await hub('Flow chart', 'How a customer return is processed: request, check receipt, approve or reject, refund'); await finish('diagram'); const c = await until(async () => { const o = Object.values((await state(B)).objects); const conns = o.filter((x) => x.type === 'connector' && !x.mm && x.head === 'arrow'); return conns.length >= 3 ? conns : null; }); R.ok(!!c && (await count(B)) > n0 + 3, `flow chart with ${c?.length} arrows visible for member`); await O.locator('.ai-fly button[aria-label="Close"]').click().catch(() => {}); await O.evaluate(() => window.__nm.getState().select([])); await sleep(600); await O.screenshot({ path: `${SHOTS}/ai-flowchart.png` }); });
  await R.step('hub: generate board from prompt', async () => { const n0 = await count(B); await hub('Board', 'Kick-off workshop for redesigning a mobile banking app'); await finish('board'); R.ok(await until(async () => (await count(B)) > n0 + 4), 'generated board (title, areas, notes) visible for member'); await O.locator('.ai-fly button[aria-label="Close"]').click().catch(() => {}); await O.evaluate(() => window.__nm.getState().select([])); await sleep(600); await O.screenshot({ path: `${SHOTS}/ai-board.png` }); });

  // persistence after reload: B reloads and still sees everything
  await R.step('results persisted', async () => { const n = await count(O); await B.reload(); await openMural(B, mid); R.ok((await count(B)) === n, `member after reload sees all ${n} objects`); });
  await A.goto(BASE + '/admin'); await A.waitForSelector('#ai-h');
  R.ok(seen.length > 20 && seen.every((t) => !t.includes(KEY)), `API key never in any of ${seen.length} responses/frames received by browsers`);
  R.ok(!(await call(member.cookie, `/murals/${mid}/ai`)).j?.provider?.baseUrl, 'members only learn provider name and model, not URL or key');
  await O.context().close(); await B.context().close(); await A.context().close();
} finally {
  for (const x of (await call(adminCookie, '/admin/ai')).j.providers) if (!EXISTING && (x.id === providerId || x.name === 'E2E test provider')) await call(adminCookie, `/admin/ai/providers/${x.id}`, 'DELETE');
  await call(adminCookie, '/admin/ai/settings', 'PUT', before.settings);
  const after = (await call(adminCookie, '/admin/ai')).j; console.log(`cleanup: providers now ${after.providers.length} (before ${before.providers.length}), AI enabled=${after.settings.enabled} (before ${before.settings.enabled})`);
  await browser.close();
}
console.log('\ntimings (model answer):'); for (const [l, ms, s] of timings) console.log(`  ${l.padEnd(22)} ${(ms / 1000).toFixed(1).padStart(6)} s  ${s}`);
const realErr = errors.filter((e) => !/ResizeObserver/.test(e)); R.ok(!realErr.length, 'no JavaScript errors' + (realErr.length ? ': ' + realErr.slice(0, 3).join(' | ') : ''));
console.log(`\n${R.pass} passed, ${R.fail} failed`); if (R.fail) { console.log('FAILED:\n - ' + R.fails.join('\n - ')); process.exit(1); }
