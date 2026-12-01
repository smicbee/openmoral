// Synthetic test owner for e2e runs, so tests never touch the real admin's workspace.
// Usage: BASE=... ADMIN_FILE=<admin creds> node scripts/testenv.mjs setup <out-file>   -> writes email/password of a fresh test owner (0600)
//        BASE=... ADMIN_FILE=<admin creds> node scripts/testenv.mjs teardown           -> deletes every *@example.invalid account (+ their workspaces/murals)
import fs from 'node:fs';
const BASE = process.env.BASE; const mode = process.argv[2];
const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: creds.email, password: creds.password }) });
if (!login.ok) { console.error('admin login failed', login.status); process.exit(2); }
const H = { cookie: login.headers.get('set-cookie').split(';')[0], 'content-type': 'application/json', origin: BASE };
const call = async (p, method = 'GET', body) => { const r = await fetch(BASE + '/api' + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
if (mode === 'setup') {
  const out = process.argv[3]; const email = `e2e-owner-${Date.now()}@example.invalid`; const password = 'E2e-owner-' + Math.random().toString(36).slice(2) + '-Pw';
  const inv = await call('/invites', 'POST', { workspaceId: null, email });
  const reg = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ token: inv.j.token, name: 'E2E Owner', email, password }) });
  if (!reg.ok) { console.error('register failed', reg.status, await reg.text()); process.exit(2); }
  fs.writeFileSync(out, `url=${BASE}\nemail=${email}\npassword=${password}\n`, { mode: 0o600 }); fs.chmodSync(out, 0o600);
  if (process.argv[4] === '--admin') { // separate synthetic admin, only for the admin-UI test (never Michael's account)
    const u = (await call('/admin/users')).j.users.find((x) => x.email === email); const r = await call('/admin/users/' + u.id, 'PATCH', { isAdmin: true }); console.log('granted admin to test user:', r.s);
  }
  console.log('test owner ready:', email);
} else if (mode === 'teardown') {
  const users = (await call('/admin/users')).j.users.filter((u) => u.email && u.email.endsWith('@example.invalid'));
  for (const u of users) { const r = await call('/admin/users/' + u.id, 'DELETE'); console.log('deleted', u.email, r.s); }
  const left = (await call('/admin/users')).j.users; console.log('remaining accounts:', left.length, left.map((u) => u.email.replace(/^(.).*@/, '$1***@')).join(', '));
}
await call('/auth/logout', 'POST');
