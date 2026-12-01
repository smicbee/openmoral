// README screenshots with synthetic demo boards. Run against a throw-away instance, never a real one.
// Usage: BASE=http://127.0.0.1:3099 ADMIN_FILE=<credentials file> OUT=docs/screenshots node scripts/screenshots.mjs
import { launch } from './pw.mjs';
import fs from 'node:fs';
const BASE = process.env.BASE; const OUT = process.env.OUT || 'docs/screenshots'; fs.mkdirSync(OUT, { recursive: true });
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const browser = await launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
await p.goto(BASE + '/'); await p.fill('input[name=email]', creds.email); await p.fill('input[name=password]', creds.password); await p.click('button.primary'); await p.waitForSelector('.dash');
const ws = await p.evaluate(async () => (await (await fetch('/api/workspaces')).json()).workspaces.find((w) => w.role === 'owner').id);
const ids = [];
for (const [t, title] of [['retro', 'Sprint retro'], ['bmc', 'Business model'], ['kanban', 'Team board'], ['mindmap', 'Product ideas']]) ids.push(await p.evaluate(async ([ws, t, title]) => (await (await fetch('/api/murals', { method: 'POST', headers: { 'content-type': 'application/json', 'x-openmoral': '1' }, body: JSON.stringify({ wsId: ws, template: t, title }) })).json()).id, [ws, t, title]));
await p.goto(BASE + '/'); await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/dashboard.png' });
await p.goto(BASE + '/m/' + ids[0]); await p.waitForFunction(() => window.__nm?.getState().status === 'live'); await p.waitForTimeout(800);
await p.evaluate(() => { const E = window.__nm.getState(); const st = Object.values(E.objects).filter((o) => o.type === 'sticky'); const texts = ['<b>Fast</b> releases', 'Pairing on the <i>hard</i> bugs', '<ul><li>Flaky CI</li><li>Long reviews</li></ul>', 'Too many <u>meetings</u>', 'Try <b>mob</b> programming', 'Write ADRs']; E.commit(st.slice(0, 6).map((o, i) => ({ op: 'set', id: o.id, patch: { html: texts[i], text: texts[i].replace(/<[^>]+>/g, ' ') } }))); E.select([st[0].id]); });
await p.waitForTimeout(600); await p.screenshot({ path: OUT + '/editor.png' });
await p.click('button.facilitate'); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/facilitate.png' }); await p.keyboard.press('Escape');
await p.goto(BASE + '/m/' + ids[1]); await p.waitForFunction(() => window.__nm?.getState().status === 'live'); await p.waitForTimeout(800); await p.screenshot({ path: OUT + '/canvas.png' });
if (!process.env.KEEP) for (const id of ids) await p.evaluate(async (id) => fetch('/api/murals/' + id + '?permanent=1', { method: 'DELETE', headers: { 'x-openmoral': '1' } }), id);
await browser.close(); console.log('screenshots written to', OUT);
