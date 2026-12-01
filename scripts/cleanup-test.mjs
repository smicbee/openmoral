// Removes e2e test accounts (@example.invalid) and, with --murals, all murals listed for the admin (only use while no real data exists).
import fs from 'node:fs';
const BASE = process.env.BASE; const creds = Object.fromEntries(fs.readFileSync(process.env.ADMIN_FILE, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: creds.email, password: creds.password }) });
const cookie = r.headers.get('set-cookie').split(';')[0]; const H = { cookie, 'content-type': 'application/json' };
const j = async (p, m = 'GET') => (await fetch(BASE + '/api' + p, { method: m, headers: H })).json();
for (const u of (await j('/admin/users')).users.filter((u) => u.email.endsWith('@example.invalid'))) { await j('/admin/users/' + u.id, 'DELETE'); console.log('deleted test user', u.email); }
if (process.argv.includes('--murals')) for (const m of (await j('/murals')).murals) { await j(`/murals/${m.id}?permanent=1`, 'DELETE'); console.log('purged mural', m.id, m.title); }
console.log('users now:', (await j('/admin/users')).users.map((u) => u.email).join(', '));
