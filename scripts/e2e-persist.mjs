// Usage: node scripts/e2e-persist.mjs prepare|verify  (restart the service between the two calls)
import { launch } from './pw.mjs'; import fs from 'node:fs';
const BASE = process.env.BASE; const mode = process.argv[2]; const STATE = (process.env.TMPDIR || '/tmp') + '/nm-persist.json';
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const browser = await launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const a = await ctx.newPage();
await a.goto(BASE + '/'); await a.fill('input[name=email]', creds.email); await a.fill('input[name=password]', creds.password); await a.click('button.primary'); await a.waitForSelector('.dash');
if (mode === 'prepare') {
  await a.click('text=Create new mural'); await a.click('.modal >> text=Blank mural'); await a.waitForSelector('.topbar'); await a.waitForTimeout(500); const mid = a.url().split('/m/')[1];
  await a.dblclick('#viewport', { position: { x: 500, y: 400 } }); await a.waitForSelector('.edit-ta'); await a.keyboard.type('persist-me'); await a.keyboard.press('Control+a'); await a.keyboard.press('Control+b'); await a.keyboard.press('Enter'); await a.waitForTimeout(800);
  fs.writeFileSync(STATE, JSON.stringify({ mid })); console.log('PREPARED', mid);
} else {
  const { mid } = JSON.parse(fs.readFileSync(STATE)); await a.goto(BASE + '/m/' + mid); await a.waitForSelector('.t-sticky', { timeout: 10000 });
  const txt = await a.locator('.t-sticky').first().innerText(); const bold = await a.locator('.t-sticky b:has-text("persist-me")').count(); console.log(txt.includes('persist-me') ? 'PASS persisted after restart: ' + txt : 'FAIL'); console.log(bold ? 'PASS rich-text formatting persisted after restart' : 'FAIL rich text lost');
  await a.evaluate(async (mid) => { await fetch(`/api/murals/${mid}?permanent=1`, { method: 'DELETE' }); }, mid); console.log('cleaned');
  await browser.close(); process.exit(txt.includes('persist-me') && bold ? 0 : 1);
}
await browser.close();
