import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { db, DATA, uid, now, tx, hashPw, checkPw, sha, PALETTE } from './db.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import { cleanFields, cleanColor } from './sanitize.js';
import { mountAi } from './ai.js';

const PORT = +process.env.PORT || 3041;
const DIST = path.resolve(process.cwd(), 'dist');
const RANK = { viewer: 1, member: 2, facilitator: 3, owner: 4 };
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});
app.use(express.json({ limit: '2mb' }));
// Same-origin guard for state-changing API calls (SameSite=Lax does not stop sibling-subdomain requests).
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const o = req.headers.origin; if (!o) return next();
  try { if (new URL(o).host === req.headers.host) return next(); } catch {}
  res.status(403).json({ error: 'cross-origin request refused' });
});

/* ---------- seed admin ---------- */
function seedAdmin() {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return;
  const email = process.env.ADMIN_EMAIL || 'admin@example.com';
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(15).toString('base64url');
  const id = uid();
  tx(() => {
    db.prepare('INSERT INTO users(id,email,name,pw,is_admin,color,created) VALUES(?,?,?,?,1,?,?)').run(id, email, 'Admin', hashPw(pw), PALETTE[5], now());
    const ws = uid();
    db.prepare('INSERT INTO workspaces(id,name,owner,created) VALUES(?,?,?,?)').run(ws, 'Admin workspace', id, now());
    db.prepare('INSERT INTO ws_members VALUES(?,?,?)').run(ws, id, 'owner');
    db.prepare('INSERT INTO rooms(id,ws_id,name,color,private,created,created_by) VALUES(?,?,?,?,0,?,?)').run(uid(), ws, 'General', '#3E63DD', now(), id);
  });
  if (process.env.ADMIN_PASSWORD) { console.log('admin seeded for', email, '(password from ADMIN_PASSWORD)'); return; }
  // No password given: generate one and store it in a 0600 file (never logged).
  const f = process.env.ADMIN_CREDENTIALS_FILE || path.join(DATA, 'admin-credentials.txt');
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f, `url=${process.env.PUBLIC_URL || 'http://localhost:' + PORT}\nemail=${email}\npassword=${pw}\n`, { mode: 0o600 });
  fs.chmodSync(f, 0o600);
  console.log('admin seeded; credentials written to', f);
}
seedAdmin();
function purgeStale() {
  db.prepare('DELETE FROM sessions WHERE expires<?').run(now());
  db.prepare('DELETE FROM sessions WHERE visit_mural IS NOT NULL AND visit_mural NOT IN (SELECT id FROM murals)').run(); // visitors of deleted murals
  const g = db.prepare("SELECT id FROM users WHERE is_guest=1 AND id NOT IN (SELECT user_id FROM sessions)").all();
  for (const { id } of g) { for (const t of ['mural_members', 'stars', 'recents', 'library']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(id); db.prepare('DELETE FROM users WHERE id=?').run(id); }
  db.prepare('DELETE FROM invites WHERE expires<? AND used_by IS NULL').run(now() - 30 * 864e5);
}
purgeStale(); setInterval(purgeStale, 6 * 3600e3).unref();

/* ---------- auth helpers ---------- */
const cookieOf = (req, n) => { const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(n + '=')); return m ? decodeURIComponent(m.slice(n.length + 1)) : null; };
function userFromCookie(header) {
  const m = (header || '').split(/;\s*/).find((c) => c.startsWith('nm_session='));
  if (!m) return null;
  const tok = decodeURIComponent(m.slice(11));
  const s = db.prepare('SELECT * FROM sessions WHERE hash=? AND expires>?').get(sha(tok), now());
  if (!s) return null;
  const u = db.prepare('SELECT * FROM users WHERE id=? AND disabled=0').get(s.user_id);
  if (!u) return null;
  return { ...u, visit_mural: s.visit_mural };
}
function startSession(req, res, userId, visit) {
  const tok = crypto.randomBytes(32).toString('base64url');
  const days = visit ? 7 : 30;
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(sha(tok), userId, now() + days * 864e5, visit || null);
  const secure = (req.headers['x-forwarded-proto'] || req.protocol) === 'https' ? '; Secure' : '';
  res.append('Set-Cookie', `nm_session=${encodeURIComponent(tok)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${secure}`);
}
const auth = (req, res, next) => { const u = userFromCookie(req.headers.cookie); if (!u) return res.status(401).json({ error: 'unauthenticated' }); req.user = u; next(); };
const avatarUrl = (id, v) => (v ? `/api/avatars/${id}.png?v=${v}` : null);
const pubUser = (u) => ({ id: u.id, name: u.name, email: u.is_guest ? null : u.email, isAdmin: !!u.is_admin, isGuest: !!u.is_guest, color: u.color, avatar: avatarUrl(u.id, u.avatar) });
const avatarOf = (id) => avatarUrl(id, db.prepare('SELECT avatar FROM users WHERE id=?').get(id)?.avatar);
const attempts = new Map();
function throttled(key, max = 10) { const t = now(); const a = (attempts.get(key) || []).filter((x) => t - x < 600000); if (a.length) attempts.set(key, a); else attempts.delete(key); return a.length >= max; }
const hit = (key) => attempts.set(key, [...(attempts.get(key) || []), now()]);

/* ---------- permissions ---------- */
function wsRole(uidv, ws) { return db.prepare('SELECT role FROM ws_members WHERE ws_id=? AND user_id=?').get(ws, uidv)?.role || null; }
function muralRow(id) { return db.prepare('SELECT * FROM murals WHERE id=?').get(id); }
function roleOf(user, m) {
  if (!user || !m) return null;
  let best = null; const up = (r) => { if (r && (!best || RANK[r] > RANK[best])) best = r; };
  const mm = db.prepare('SELECT role FROM mural_members WHERE mural_id=? AND user_id=?').get(m.id, user.id); up(mm?.role);
  const wr = m.ws_id ? wsRole(user.id, m.ws_id) : null;
  if (wr) {
    let open = true;
    if (m.room_id) { const r = db.prepare('SELECT * FROM rooms WHERE id=?').get(m.room_id); if (r?.private && !db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(r.id, user.id) && wr === 'member') open = false; }
    if (open) up(wr === 'member' ? 'member' : 'owner');
  }
  if (user.is_admin) up('owner');
  if (m.share_mode !== 'none' && m.share_token) { if (user.is_guest && user.visit_mural === m.id) up(m.share_mode === 'edit' ? 'member' : 'viewer'); }
  return best;
}
const need = (min) => (req, res, next) => {
  const m = muralRow(req.params.id); if (!m) return res.status(404).json({ error: 'not found' });
  const r = roleOf(req.user, m);
  if (!r || RANK[r] < RANK[min]) return res.status(r ? 403 : 404).json({ error: r ? 'forbidden' : 'not found' });
  req.mural = m; req.role = r; next();
};
const muralOut = (m, user, role) => ({
  id: m.id, title: m.title, wsId: m.ws_id, roomId: m.room_id, createdBy: m.created_by, created: m.created, updated: m.updated, role,
  shareMode: m.share_mode, shareToken: RANK[role] >= RANK.facilitator ? m.share_token : null, deleted: m.deleted, isTemplate: !!m.is_template, desc: m.tpl_desc,
  starred: !!db.prepare('SELECT 1 FROM stars WHERE user_id=? AND mural_id=?').get(user.id, m.id),
});
function accessibleMurals(user) {
  const ws = user.is_admin ? db.prepare('SELECT id FROM workspaces').all().map((x) => x.id) : db.prepare('SELECT ws_id id FROM ws_members WHERE user_id=?').all(user.id).map((x) => x.id);
  const rows = new Map();
  for (const w of ws) for (const m of db.prepare('SELECT * FROM murals WHERE ws_id=?').all(w)) rows.set(m.id, m);
  for (const x of db.prepare('SELECT mural_id FROM mural_members WHERE user_id=?').all(user.id)) { const m = muralRow(x.mural_id); if (m) rows.set(m.id, m); }
  const out = [];
  for (const m of rows.values()) { const r = roleOf(user, m); if (r) out.push([m, r]); }
  return out;
}
function logAct(mural, user, action, summary, detail) {
  const last = db.prepare('SELECT * FROM activity WHERE mural_id=? ORDER BY id DESC LIMIT 1').get(mural);
  if (action === 'add' && last && last.user_id === user.id && last.action === 'add' && now() - last.ts < 20000) {
    db.prepare('UPDATE activity SET summary=?,ts=? WHERE id=?').run(summary, now(), last.id); return;
  }
  db.prepare('INSERT INTO activity(mural_id,user_id,user_name,action,summary,detail,ts) VALUES(?,?,?,?,?,?,?)').run(mural, user.id, user.name, action, summary, detail ? JSON.stringify(detail) : null, now());
  db.prepare('DELETE FROM activity WHERE mural_id=? AND id<(SELECT MAX(id)-400 FROM activity WHERE mural_id=?)').run(mural, mural);
}

/* ---------- auth routes ---------- */
app.get('/api/health', (req, res) => res.json({ ok: true, ts: now() }));
app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(); const key = req.ip + '|' + email;
  if (throttled(key) || throttled('ip|' + req.ip, 40)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  const u = db.prepare('SELECT * FROM users WHERE lower(email)=? AND disabled=0 AND is_guest=0').get(email);
  if (!u || !checkPw(String(req.body.password || ''), u.pw)) { hit(key); hit('ip|' + req.ip); return res.status(401).json({ error: 'Wrong email or password.' }); }
  startSession(req, res, u.id); res.json({ user: pubUser(u) });
});
app.post('/api/auth/logout', (req, res) => { const t = cookieOf(req, 'nm_session'); if (t) db.prepare('DELETE FROM sessions WHERE hash=?').run(sha(t)); res.append('Set-Cookie', 'nm_session=; Path=/; Max-Age=0'); res.json({ ok: true }); });
// session probe: 200 with user:null when logged out, so the login page does not log a console error
app.get('/api/me', (req, res) => { const u = userFromCookie(req.headers.cookie); res.json({ user: u ? pubUser(u) : null }); });
app.patch('/api/me', auth, (req, res) => {
  const { name, password, currentPassword } = req.body;
  if (name) db.prepare('UPDATE users SET name=? WHERE id=?').run(String(name).slice(0, 60), req.user.id);
  if (password) { if (String(password).length < 8) return res.status(400).json({ error: 'Password must have at least 8 characters.' }); if (!checkPw(String(currentPassword || ''), req.user.pw)) return res.status(403).json({ error: 'Current password is wrong.' }); db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPw(password), req.user.id); }
  if (name) refreshPresenceOf(req.user.id);
  res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});
// Profile pictures: the client crops to a square and re-encodes as PNG; the server only accepts square PNGs (32–512 px, ≤ 1 MB).
const AVA_DIR = path.join(DATA, 'avatars');
function pngSize(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function refreshPresenceOf(userId) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId); if (!u) return;
  for (const [mid, set] of rooms) { let hit_ = false; for (const c of set) if (c.user.id === userId) { c.user = { ...c.user, avatar: u.avatar, name: u.name }; hit_ = true; } if (hit_) broadcastRoom(mid, { t: 'presence', users: presence(mid) }); }
}
app.post('/api/me/avatar', auth, express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
  if (req.user.is_guest) return res.status(403).json({ error: 'Visitors cannot upload a profile picture.' });
  if (req.get('x-openmoral') !== '1') return res.status(400).json({ error: 'bad request' });
  const buf = req.body; const sz = Buffer.isBuffer(buf) ? pngSize(buf) : null;
  if (!sz) return res.status(415).json({ error: 'Profile pictures must be PNG images.' });
  if (sz.w !== sz.h || sz.w < 32 || sz.w > 512) return res.status(400).json({ error: 'Profile pictures must be square, 32–512 px.' });
  const tmp = path.join(AVA_DIR, req.user.id + '.tmp'); fs.writeFileSync(tmp, buf, { mode: 0o600 }); fs.renameSync(tmp, path.join(AVA_DIR, req.user.id + '.png'));
  db.prepare('UPDATE users SET avatar=? WHERE id=?').run(uid(6), req.user.id); refreshPresenceOf(req.user.id);
  res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});
app.delete('/api/me/avatar', auth, (req, res) => {
  fs.rmSync(path.join(AVA_DIR, req.user.id + '.png'), { force: true }); db.prepare('UPDATE users SET avatar=NULL WHERE id=?').run(req.user.id); refreshPresenceOf(req.user.id);
  res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});
app.get('/api/avatars/:file', (req, res) => {
  // visible to anyone signed in (accounts and visitors); embeds show no avatars
  if (!userFromCookie(req.headers.cookie)) return res.status(401).end();
  const id = String(req.params.file).replace(/\.png$/, ''); if (!/^[\w-]{1,40}$/.test(id)) return res.status(404).end();
  const f = path.join(AVA_DIR, id + '.png'); if (!fs.existsSync(f)) return res.status(404).end();
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox" }); fs.createReadStream(f).pipe(res);
});
app.get('/api/invite/:token', (req, res) => {
  const i = db.prepare('SELECT * FROM invites WHERE token=? AND used_by IS NULL AND expires>?').get(req.params.token, now());
  if (!i) return res.status(404).json({ error: 'Invitation invalid or expired.' });
  res.json({ email: i.email, workspace: i.workspace_id ? db.prepare('SELECT name FROM workspaces WHERE id=?').get(i.workspace_id)?.name : null });
});
app.post('/api/auth/register', (req, res) => {
  const { token, name, email, password } = req.body;
  const i = db.prepare('SELECT * FROM invites WHERE token=? AND used_by IS NULL AND expires>?').get(String(token || ''), now());
  if (!i) return res.status(403).json({ error: 'Registration requires a valid invitation.' });
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return res.status(400).json({ error: 'Invalid email.' });
  if (i.email && i.email.toLowerCase() !== em) return res.status(403).json({ error: 'This invitation is for a different email.' });
  if (String(password || '').length < 8) return res.status(400).json({ error: 'Password must have at least 8 characters.' });
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Name required.' });
  if (db.prepare('SELECT 1 FROM users WHERE lower(email)=?').get(em)) return res.status(409).json({ error: 'Email already registered.' });
  const id = uid();
  tx(() => {
    db.prepare('INSERT INTO users(id,email,name,pw,color,created) VALUES(?,?,?,?,?,?)').run(id, em, String(name).trim().slice(0, 60), hashPw(password), PALETTE[crypto.randomInt(PALETTE.length)], now());
    const ws = uid(); db.prepare('INSERT INTO workspaces(id,name,owner,created) VALUES(?,?,?,?)').run(ws, `${String(name).trim().split(' ')[0]}'s workspace`, id, now());
    db.prepare('INSERT INTO ws_members VALUES(?,?,?)').run(ws, id, 'owner');
    db.prepare('INSERT INTO rooms(id,ws_id,name,color,private,created,created_by) VALUES(?,?,?,?,0,?,?)').run(uid(), ws, 'General', '#3E63DD', now(), id);
    if (i.workspace_id) db.prepare('INSERT OR IGNORE INTO ws_members VALUES(?,?,?)').run(i.workspace_id, id, i.role || 'member');
    db.prepare('UPDATE invites SET used_by=? WHERE token=?').run(id, i.token);
  });
  startSession(req, res, id); res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
});

/* ---------- admin & invites ---------- */
const adminOnly = (req, res, next) => (req.user.is_admin ? next() : res.status(403).json({ error: 'forbidden' }));
app.get('/api/admin/users', auth, adminOnly, (req, res) => res.json({ users: db.prepare('SELECT id,email,name,is_admin,disabled,created FROM users WHERE is_guest=0 ORDER BY created').all(), invites: db.prepare('SELECT token,email,workspace_id,created,expires,used_by FROM invites ORDER BY created DESC LIMIT 100').all() }));
app.patch('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot modify yourself.' });
  if (req.body.disabled !== undefined) { db.prepare('UPDATE users SET disabled=? WHERE id=?').run(req.body.disabled ? 1 : 0, req.params.id); if (req.body.disabled) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.params.id); for (const set of rooms.values()) for (const c of set) if (c.user.id === req.params.id) c.close(4001, 'disabled'); } }
  if (req.body.isAdmin !== undefined) db.prepare('UPDATE users SET is_admin=? WHERE id=?').run(req.body.isAdmin ? 1 : 0, req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself.' });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id); if (!u) return res.status(404).json({ error: 'not found' });
  tx(() => {
    for (const w of db.prepare('SELECT id FROM workspaces WHERE owner=?').all(u.id)) {
      for (const m of db.prepare('SELECT id FROM murals WHERE ws_id=?').all(w.id)) { for (const t of ['objects', 'comments', 'vote_sessions', 'activity', 'mural_members', 'stars', 'recents']) db.prepare(`DELETE FROM ${t} WHERE mural_id=?`).run(m.id); db.prepare('DELETE FROM murals WHERE id=?').run(m.id); fs.rmSync(path.join(DATA, 'uploads', m.id), { recursive: true, force: true }); }
      db.prepare('DELETE FROM room_members WHERE room_id IN (SELECT id FROM rooms WHERE ws_id=?)').run(w.id); db.prepare('DELETE FROM rooms WHERE ws_id=?').run(w.id); db.prepare('DELETE FROM ws_members WHERE ws_id=?').run(w.id); db.prepare('DELETE FROM workspaces WHERE id=?').run(w.id);
    }
    db.prepare("DELETE FROM votes WHERE user_id=?").run(u.id); for (const t of ['sessions', 'ws_members', 'mural_members', 'stars', 'recents', 'library', 'room_members', 'ai_usage']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(u.id);
    db.prepare('DELETE FROM invites WHERE used_by=?').run(u.id); db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  });
  fs.rmSync(path.join(AVA_DIR, u.id + '.png'), { force: true });
  purgeStale();
  for (const set of rooms.values()) for (const c of set) if (c.user.id === u.id) c.close(4001, 'deleted'); res.json({ ok: true });
});
app.delete('/api/admin/invites/:token', auth, adminOnly, (req, res) => { db.prepare('DELETE FROM invites WHERE token=?').run(req.params.token); res.json({ ok: true }); });
app.post('/api/invites', auth, (req, res) => {
  const wsId = req.body.workspaceId || null;
  if (!req.user.is_admin) { const r = wsId && wsRole(req.user.id, wsId); if (!(r === 'owner' || r === 'admin')) return res.status(403).json({ error: 'Only admins or workspace owners can invite.' }); }
  const token = crypto.randomBytes(18).toString('base64url');
  db.prepare('INSERT INTO invites VALUES(?,?,?,?,?,?,?,NULL)').run(token, req.body.email ? String(req.body.email).toLowerCase() : null, wsId, 'member', req.user.id, now(), now() + 7 * 864e5);
  res.json({ token, path: '/invite/' + token });
});

/* ---------- workspaces / rooms ---------- */
app.get('/api/workspaces', auth, (req, res) => {
  const rows = req.user.is_admin ? db.prepare('SELECT w.*, (SELECT role FROM ws_members WHERE ws_id=w.id AND user_id=?) role FROM workspaces w ORDER BY created').all(req.user.id)
    : db.prepare('SELECT w.*, m.role FROM workspaces w JOIN ws_members m ON m.ws_id=w.id WHERE m.user_id=? ORDER BY w.created').all(req.user.id);
  res.json({ workspaces: rows.map((w) => ({ id: w.id, name: w.name, role: w.role || 'admin' })) });
});
app.post('/api/workspaces', auth, (req, res) => {
  if (req.user.is_guest) return res.status(403).json({ error: 'forbidden' });
  const id = uid(); tx(() => { db.prepare('INSERT INTO workspaces(id,name,owner,created) VALUES(?,?,?,?)').run(id, String(req.body.name || 'New workspace').slice(0, 60), req.user.id, now()); db.prepare('INSERT INTO ws_members VALUES(?,?,?)').run(id, req.user.id, 'owner'); db.prepare('INSERT INTO rooms(id,ws_id,name,color,private,created,created_by) VALUES(?,?,?,?,0,?,?)').run(uid(), id, 'General', '#3E63DD', now(), req.user.id); });
  res.json({ id });
});
app.get('/api/workspaces/:id/members', auth, (req, res) => {
  if (!wsRole(req.user.id, req.params.id) && !req.user.is_admin) return res.status(403).json({ error: 'forbidden' });
  res.json({ members: db.prepare('SELECT u.id,u.name,u.email,u.avatar av,m.role FROM ws_members m JOIN users u ON u.id=m.user_id WHERE m.ws_id=?').all(req.params.id).map(({ av, ...x }) => ({ ...x, avatar: avatarUrl(x.id, av) })) });
});
app.post('/api/workspaces/:id/members', auth, (req, res) => {
  const r = wsRole(req.user.id, req.params.id); if (!(r === 'owner' || r === 'admin' || req.user.is_admin)) return res.status(403).json({ error: 'forbidden' });
  const u = db.prepare('SELECT id FROM users WHERE lower(email)=? AND is_guest=0').get(String(req.body.email || '').toLowerCase());
  if (!u) return res.status(404).json({ error: 'No account with this email. Create an invitation link instead.' });
  db.prepare('INSERT OR REPLACE INTO ws_members VALUES(?,?,?)').run(req.params.id, u.id, req.body.role === 'admin' ? 'admin' : 'member'); res.json({ ok: true });
});
app.delete('/api/workspaces/:id/members/:uid', auth, (req, res) => {
  const r = wsRole(req.user.id, req.params.id); if (!(r === 'owner' || r === 'admin' || req.user.is_admin)) return res.status(403).json({ error: 'forbidden' });
  if (db.prepare('SELECT owner FROM workspaces WHERE id=?').get(req.params.id)?.owner === req.params.uid) return res.status(400).json({ error: 'Cannot remove the owner.' });
  db.prepare('DELETE FROM ws_members WHERE ws_id=? AND user_id=?').run(req.params.id, req.params.uid); res.json({ ok: true });
});
const visibleRooms = (user, ws) => db.prepare('SELECT * FROM rooms WHERE ws_id=? ORDER BY created').all(ws).filter((r) => !r.private || user.is_admin || ['owner', 'admin'].includes(wsRole(user.id, ws)) || db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(r.id, user.id));
app.get('/api/workspaces/:id/rooms', auth, (req, res) => {
  if (!wsRole(req.user.id, req.params.id) && !req.user.is_admin) return res.status(403).json({ error: 'forbidden' });
  res.json({ rooms: visibleRooms(req.user, req.params.id).map((r) => ({ id: r.id, name: r.name, color: r.color, private: !!r.private, members: db.prepare('SELECT u.id,u.name FROM room_members m JOIN users u ON u.id=m.user_id WHERE room_id=?').all(r.id) })) });
});
app.post('/api/workspaces/:id/rooms', auth, (req, res) => {
  if (!wsRole(req.user.id, req.params.id) && !req.user.is_admin) return res.status(403).json({ error: 'forbidden' });
  const id = uid(); db.prepare('INSERT INTO rooms(id,ws_id,name,color,private,created,created_by) VALUES(?,?,?,?,?,?,?)').run(id, req.params.id, String(req.body.name || 'New room').slice(0, 60), cleanColor(req.body.color, '#3E63DD'), req.body.private ? 1 : 0, now(), req.user.id);
  if (req.body.private) db.prepare('INSERT INTO room_members VALUES(?,?)').run(id, req.user.id);
  res.json({ id });
});
function roomAdmin(req, res, next) {
  const r = db.prepare('SELECT * FROM rooms WHERE id=?').get(req.params.id); if (!r) return res.status(404).json({ error: 'not found' });
  const wr = wsRole(req.user.id, r.ws_id); if (!(req.user.is_admin || wr === 'owner' || wr === 'admin' || r.created_by === req.user.id)) return res.status(403).json({ error: 'forbidden' });
  req.room = r; next();
}
app.patch('/api/rooms/:id', auth, roomAdmin, (req, res) => {
  const { name, color, addMember } = req.body;
  if (name) db.prepare('UPDATE rooms SET name=? WHERE id=?').run(String(name).slice(0, 60), req.room.id);
  if (color) db.prepare('UPDATE rooms SET color=? WHERE id=?').run(cleanColor(color, '#3E63DD'), req.room.id);
  if (addMember) { const u = db.prepare('SELECT id FROM users WHERE lower(email)=? AND is_guest=0').get(String(addMember).toLowerCase()); if (!u) return res.status(404).json({ error: 'No account with this email.' }); if (!wsRole(u.id, req.room.ws_id)) db.prepare('INSERT OR IGNORE INTO ws_members VALUES(?,?,?)').run(req.room.ws_id, u.id, 'member'); db.prepare('INSERT OR IGNORE INTO room_members VALUES(?,?)').run(req.room.id, u.id); }
  res.json({ ok: true });
});
app.delete('/api/rooms/:id', auth, roomAdmin, (req, res) => { db.prepare('UPDATE murals SET room_id=NULL WHERE room_id=?').run(req.room.id); db.prepare('DELETE FROM rooms WHERE id=?').run(req.room.id); res.json({ ok: true }); });

/* ---------- murals ---------- */
app.get('/api/murals', auth, (req, res) => {
  const { ws, room, filter, q } = req.query; let list = accessibleMurals(req.user);
  list = list.filter(([m]) => !m.is_template);
  if (ws) list = list.filter(([m]) => m.ws_id === ws);
  if (room) list = list.filter(([m]) => m.room_id === room);
  if (q) list = list.filter(([m]) => m.title.toLowerCase().includes(String(q).toLowerCase()));
  if (filter === 'trash') list = list.filter(([m, r]) => m.deleted && RANK[r] >= RANK.owner); else list = list.filter(([m]) => !m.deleted);
  if (filter === 'starred') list = list.filter(([m]) => db.prepare('SELECT 1 FROM stars WHERE user_id=? AND mural_id=?').get(req.user.id, m.id));
  const rec = new Map(db.prepare('SELECT mural_id,ts FROM recents WHERE user_id=?').all(req.user.id).map((x) => [x.mural_id, x.ts]));
  if (filter === 'recent') { list = list.filter(([m]) => rec.has(m.id)).sort((a, b) => rec.get(b[0].id) - rec.get(a[0].id)); } else list.sort((a, b) => b[0].updated - a[0].updated);
  res.json({ murals: list.map(([m, r]) => ({ ...muralOut(m, req.user, r), lastOpened: rec.get(m.id) || null, creator: db.prepare('SELECT name FROM users WHERE id=?').get(m.created_by)?.name })) });
});
app.get('/api/search', auth, (req, res) => {
  const q = String(req.query.q || '').toLowerCase(); if (!q) return res.json({ murals: [], rooms: [] });
  const murals = accessibleMurals(req.user).filter(([m]) => !m.deleted && !m.is_template && m.title.toLowerCase().includes(q)).slice(0, 8).map(([m, r]) => muralOut(m, req.user, r));
  const rooms = []; for (const w of db.prepare('SELECT ws_id FROM ws_members WHERE user_id=?').all(req.user.id)) for (const r of visibleRooms(req.user, w.ws_id)) if (r.name.toLowerCase().includes(q)) rooms.push({ id: r.id, name: r.name, wsId: r.ws_id });
  res.json({ murals, rooms });
});
// Uploads belong to one mural (/uploads/<mural>/<file>, access checked per mural, deleted with it). Objects that are
// copied into another mural (paste, import, library, duplicate, publish, template) get their own copy of the file, so
// they keep working for people without access to the source and after the source mural is deleted.
function adoptUpload(mid, user, src) {
  const m = /^\/uploads\/([\w-]+)\/([\w.-]+)$/.exec(typeof src === 'string' ? src : ''); if (!m || m[1] === mid) return src;
  const from = muralRow(m[1]); if (!from || !roleOf(user, from)) return src; // no access to the source: never copy
  const file = path.basename(m[2]); const f = path.join(DATA, 'uploads', from.id, file); if (!fs.existsSync(f)) return src;
  const dir = path.join(DATA, 'uploads', mid); fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, file); if (!fs.existsSync(to)) fs.copyFileSync(f, to);
  return `/uploads/${mid}/${file}`;
}
function createMural(user, { title, wsId, roomId, objects }) {
  const id = uid(8); const sh = crypto.randomBytes(14).toString('base64url');
  tx(() => {
    db.prepare('INSERT INTO murals(id,ws_id,room_id,title,created_by,created,updated,share_token,state) VALUES(?,?,?,?,?,?,?,?,?)').run(id, wsId, roomId || null, String(title || 'Untitled mural').slice(0, 120), user.id, now(), now(), sh, '{"outline":[]}');
    db.prepare('INSERT INTO mural_members VALUES(?,?,?)').run(id, user.id, 'owner');
    const ins = db.prepare('INSERT INTO objects VALUES(?,?,?,?)');
    for (const o of objects || []) { o.by = user.id; if (o.src) o.src = adoptUpload(id, user, o.src); ins.run(id, o.id, JSON.stringify(o), o.z || 0); }
  });
  return id;
}
app.post('/api/murals', auth, (req, res) => {
  const { title, wsId, roomId, template, fromMural } = req.body;
  if (req.user.is_guest) return res.status(403).json({ error: 'forbidden' });
  if (!wsId || !(wsRole(req.user.id, wsId) || req.user.is_admin)) return res.status(403).json({ error: 'forbidden' });
  let objects = [];
  if (template) {
    if (TEMPLATES.some((t) => t.id === template)) objects = buildTemplate(template);
    else { const tm = muralRow(template); if (tm && tm.is_template && wsRole(req.user.id, tm.ws_id)) objects = db.prepare('SELECT data FROM objects WHERE mural_id=?').all(tm.id).map((x) => J(x.data, null)).filter(Boolean); else return res.status(404).json({ error: 'template not found' }); }
  }
  const id = createMural(req.user, { title: title || (template && TEMPLATES.find((t) => t.id === template)?.name) || 'Untitled mural', wsId, roomId, objects });
  res.json({ id });
});
app.get('/api/murals/:id', auth, need('viewer'), (req, res) => {
  db.prepare('INSERT OR REPLACE INTO recents VALUES(?,?,?)').run(req.user.id, req.mural.id, now());
  res.json({ mural: muralOut(req.mural, req.user, req.role) });
});
app.patch('/api/murals/:id', auth, need('member'), (req, res) => {
  const { title, roomId, shareMode, regenerate, starred } = req.body; const m = req.mural; const fac = RANK[req.role] >= RANK.facilitator;
  if (title !== undefined) { if (!fac) return res.status(403).json({ error: 'forbidden' }); db.prepare('UPDATE murals SET title=?,updated=? WHERE id=?').run(String(title).slice(0, 120) || 'Untitled mural', now(), m.id); broadcastRoom(m.id, { t: 'meta', title: String(title).slice(0, 120) }); }
  if (roomId !== undefined) { if (req.role !== 'owner') return res.status(403).json({ error: 'forbidden' }); if (roomId && db.prepare('SELECT ws_id FROM rooms WHERE id=?').get(roomId)?.ws_id !== m.ws_id) return res.status(400).json({ error: 'room not in this workspace' }); db.prepare('UPDATE murals SET room_id=? WHERE id=?').run(roomId || null, m.id); }
  if (shareMode !== undefined) { if (!fac || !['none', 'view', 'edit'].includes(shareMode)) return res.status(403).json({ error: 'forbidden' }); if (shareMode !== m.share_mode) { db.prepare('UPDATE murals SET share_mode=? WHERE id=?').run(shareMode, m.id); kickGuests(m.id); } }
  if (regenerate) { if (!fac) return res.status(403).json({ error: 'forbidden' }); db.prepare('UPDATE murals SET share_token=? WHERE id=?').run(crypto.randomBytes(14).toString('base64url'), m.id); db.prepare("DELETE FROM sessions WHERE visit_mural=?").run(m.id); kickGuests(m.id); }
  if (starred !== undefined) { if (starred) db.prepare('INSERT OR IGNORE INTO stars VALUES(?,?)').run(req.user.id, m.id); else db.prepare('DELETE FROM stars WHERE user_id=? AND mural_id=?').run(req.user.id, m.id); }
  res.json({ mural: muralOut(muralRow(m.id), req.user, req.role) });
});
app.delete('/api/murals/:id', auth, need('owner'), (req, res) => {
  if (req.query.permanent === '1') { tx(() => { for (const t of ['objects', 'comments', 'vote_sessions', 'activity', 'mural_members', 'stars', 'recents']) db.prepare(`DELETE FROM ${t} WHERE mural_id=?`).run(req.mural.id); db.prepare('DELETE FROM murals WHERE id=?').run(req.mural.id); }); fs.rmSync(path.join(DATA, 'uploads', req.mural.id), { recursive: true, force: true }); }
  else db.prepare('UPDATE murals SET deleted=? WHERE id=?').run(now(), req.mural.id);
  db.prepare('DELETE FROM sessions WHERE visit_mural=?').run(req.mural.id); for (const c of rooms.get(req.mural.id) || []) c.close(4404, 'mural deleted');
  res.json({ ok: true });
});
app.post('/api/murals/:id/restore', auth, need('owner'), (req, res) => { db.prepare('UPDATE murals SET deleted=NULL WHERE id=?').run(req.mural.id); res.json({ ok: true }); });
app.post('/api/murals/:id/duplicate', auth, need('viewer'), (req, res) => {
  if (req.user.is_guest) return res.status(403).json({ error: 'forbidden' });
  const objs = db.prepare('SELECT data FROM objects WHERE mural_id=?').all(req.mural.id).map((x) => J(x.data, null)).filter((o) => o && !o.priv);
  const wsId = req.body.wsId && wsRole(req.user.id, req.body.wsId) ? req.body.wsId : (req.mural.ws_id && wsRole(req.user.id, req.mural.ws_id) ? req.mural.ws_id : db.prepare('SELECT ws_id FROM ws_members WHERE user_id=? LIMIT 1').get(req.user.id)?.ws_id);
  const id = createMural(req.user, { title: 'Copy of ' + req.mural.title, wsId, roomId: req.mural.ws_id === wsId ? req.mural.room_id : null, objects: objs });
  const st = J(req.mural.state, {}); db.prepare('UPDATE murals SET state=? WHERE id=?').run(JSON.stringify({ outline: st.outline || [] }), id); res.json({ id });
});
app.post('/api/murals/:id/publish', auth, need('owner'), (req, res) => {
  const objs = db.prepare('SELECT data FROM objects WHERE mural_id=?').all(req.mural.id).map((x) => J(x.data, null)).filter((o) => o && !o.priv);
  const id = createMural(req.user, { title: String(req.body.name || req.mural.title).slice(0, 80), wsId: req.mural.ws_id, objects: objs });
  db.prepare('UPDATE murals SET is_template=1,tpl_desc=? WHERE id=?').run(String(req.body.desc || '').slice(0, 200), id); res.json({ id });
});
app.get('/api/templates', auth, (req, res) => {
  const mine = []; for (const w of db.prepare('SELECT ws_id FROM ws_members WHERE user_id=?').all(req.user.id)) for (const m of db.prepare('SELECT * FROM murals WHERE ws_id=? AND is_template=1 AND deleted IS NULL').all(w.ws_id)) mine.push({ id: m.id, name: m.title, cat: 'My workspace', desc: m.tpl_desc || 'Published template', icon: 'bookmark', custom: true, wsId: m.ws_id });
  res.json({ templates: [...mine, ...TEMPLATES.map(({ build, ...t }) => t)] });
});
app.get('/api/templates/:id/objects', auth, (req, res) => {
  if (TEMPLATES.some((t) => t.id === req.params.id)) return res.json({ objects: buildTemplate(req.params.id) });
  const tm = muralRow(req.params.id); if (!tm || !tm.is_template || !wsRole(req.user.id, tm.ws_id)) return res.status(404).json({ error: 'not found' });
  res.json({ objects: db.prepare('SELECT data FROM objects WHERE mural_id=?').all(tm.id).map((x) => J(x.data, null)).filter(Boolean) });
});
app.delete('/api/templates/:id', auth, (req, res) => { const m = muralRow(req.params.id); if (!m || !m.is_template || roleOf(req.user, m) !== 'owner') return res.status(403).json({ error: 'forbidden' }); db.prepare('UPDATE murals SET deleted=? WHERE id=?').run(now(), m.id); res.json({ ok: true }); });

/* members & share */
app.get('/api/murals/:id/members', auth, need('viewer'), (req, res) => res.json({ members: db.prepare('SELECT u.id,u.name,u.email,u.avatar av,m.role FROM mural_members m JOIN users u ON u.id=m.user_id WHERE m.mural_id=?').all(req.mural.id).map(({ av, ...x }) => ({ ...x, avatar: avatarUrl(x.id, av), email: RANK[req.role] >= RANK.facilitator ? x.email : null })) }));
app.put('/api/murals/:id/members', auth, need('facilitator'), (req, res) => {
  const role = ['viewer', 'member', 'facilitator', 'owner'].includes(req.body.role) ? req.body.role : 'member';
  if (role === 'owner' && req.role !== 'owner') return res.status(403).json({ error: 'Only owners can add owners.' });
  const u = req.body.userId ? db.prepare('SELECT id FROM users WHERE id=? AND is_guest=0').get(req.body.userId) : db.prepare('SELECT id FROM users WHERE lower(email)=? AND is_guest=0').get(String(req.body.email || '').toLowerCase());
  if (!u) return res.status(404).json({ error: 'No account with this email. Ask an admin for an invitation, or share the link.' });
  const cur = db.prepare('SELECT role FROM mural_members WHERE mural_id=? AND user_id=?').get(req.mural.id, u.id);
  if (cur?.role === 'owner' && req.role !== 'owner') return res.status(403).json({ error: 'forbidden' });
  db.prepare('INSERT OR REPLACE INTO mural_members VALUES(?,?,?)').run(req.mural.id, u.id, role); kickRole(req.mural.id, u.id); res.json({ ok: true });
});
app.delete('/api/murals/:id/members/:uid', auth, need('facilitator'), (req, res) => {
  const cur = db.prepare('SELECT role FROM mural_members WHERE mural_id=? AND user_id=?').get(req.mural.id, req.params.uid);
  if (cur?.role === 'owner' && req.role !== 'owner') return res.status(403).json({ error: 'forbidden' });
  if (cur?.role === 'owner' && db.prepare("SELECT COUNT(*) c FROM mural_members WHERE mural_id=? AND role='owner'").get(req.mural.id).c < 2) return res.status(400).json({ error: 'A mural needs at least one owner.' });
  db.prepare('DELETE FROM mural_members WHERE mural_id=? AND user_id=?').run(req.mural.id, req.params.uid); kickRole(req.mural.id, req.params.uid); res.json({ ok: true });
});
app.post('/api/visit/:token', (req, res) => {
  const m = db.prepare("SELECT * FROM murals WHERE share_token=? AND share_mode!='none' AND deleted IS NULL").get(req.params.token);
  if (!m) return res.status(404).json({ error: 'This link is invalid or sharing was turned off.' });
  let u = userFromCookie(req.headers.cookie);
  if (u && !u.is_guest) { if (!roleOf(u, m)) db.prepare('INSERT INTO mural_members VALUES(?,?,?)').run(m.id, u.id, m.share_mode === 'edit' ? 'member' : 'viewer'); return res.json({ muralId: m.id, user: pubUser(u) }); }
  const name = String(req.body.name || '').trim().slice(0, 40); if (!name) return res.status(400).json({ error: 'Name required', needName: true });
  if (throttled('visit|' + req.ip)) return res.status(429).json({ error: 'Too many visitors from this address. Try again later.' }); hit('visit|' + req.ip);
  const id = uid(); db.prepare('INSERT INTO users(id,name,is_guest,color,created) VALUES(?,?,1,?,?)').run(id, name, PALETTE[crypto.randomInt(PALETTE.length)], now());
  startSession(req, res, id, m.id); res.json({ muralId: m.id, user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
});
app.get('/api/visit/:token', (req, res) => { const m = db.prepare("SELECT id,title FROM murals WHERE share_token=? AND share_mode!='none' AND deleted IS NULL").get(req.params.token); m ? res.json({ title: m.title }) : res.status(404).json({ error: 'This link is invalid or sharing was turned off.' }); });

/* activity / comments / votes / library / uploads / thumbs */
app.get('/api/murals/:id/activity', auth, need('viewer'), (req, res) => res.json({ items: db.prepare('SELECT id,user_name,action,summary,ts,(detail IS NOT NULL) restorable FROM activity WHERE mural_id=? ORDER BY id DESC LIMIT 100').all(req.mural.id) }));
app.post('/api/murals/:id/activity/:aid/restore', auth, need('member'), (req, res) => {
  const a = db.prepare('SELECT * FROM activity WHERE id=? AND mural_id=?').get(req.params.aid, req.mural.id); const d = a && J(a.detail, null);
  if (!d || !Array.isArray(d.objects)) return res.status(404).json({ error: 'Nothing to restore.' });
  const ops = d.objects.map((o) => ({ op: 'add', obj: o, restore: true })); applyOps(req.mural.id, req.user, req.role, ops, null); res.json({ restored: ops.length });
});
app.get('/api/murals/:id/votes', auth, need('viewer'), (req, res) => res.json({ sessions: db.prepare("SELECT * FROM vote_sessions WHERE mural_id=? ORDER BY created DESC").all(req.mural.id).map((s) => sessionOut(s, true)) }));
app.get('/api/library', auth, (req, res) => res.json({ items: db.prepare('SELECT id,name,data,created FROM library WHERE user_id=? ORDER BY created DESC').all(req.user.id).map((x) => ({ ...x, data: J(x.data, []) })) }));
app.post('/api/library', auth, (req, res) => { const id = uid(); if (!Array.isArray(req.body.objects) || !req.body.objects.length) return res.status(400).json({ error: 'empty' }); db.prepare('INSERT INTO library VALUES(?,?,?,?,?)').run(id, req.user.id, String(req.body.name || 'Saved content').slice(0, 60), JSON.stringify(req.body.objects.slice(0, 200)), now()); res.json({ id }); });
app.delete('/api/library/:id', auth, (req, res) => { db.prepare('DELETE FROM library WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); });

const SAFE_IMG = /^image\/(png|jpeg|gif|webp)$/;
app.post('/api/murals/:id/upload', auth, need('member'), express.raw({ type: () => true, limit: '30mb' }), (req, res) => {
  if (req.get('x-openmoral') !== '1') return res.status(400).json({ error: 'bad request' });
  const buf = req.body; if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'empty upload' });
  const name = path.basename(decodeURIComponent(req.get('x-filename') || 'file')).replace(/[^\w.\- ]/g, '_').slice(0, 100) || 'file';
  const ext = (path.extname(name).toLowerCase().replace(/[^.\w]/g, '') || '.bin').slice(0, 8);
  const dir = path.join(DATA, 'uploads', req.mural.id); fs.mkdirSync(dir, { recursive: true });
  const used = fs.readdirSync(dir).reduce((a, f) => a + (fs.statSync(path.join(dir, f)).size || 0), 0); if (used + buf.length > 500 * 1024 * 1024) return res.status(413).json({ error: 'Storage limit for this mural (500 MB) reached.' });
  const fn = uid(14) + ext; fs.writeFileSync(path.join(dir, fn), buf);
  res.json({ url: `/uploads/${req.mural.id}/${fn}`, name, size: buf.length, mime: req.get('content-type') || 'application/octet-stream' });
});
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
app.get('/uploads/:mid/:file', (req, res) => {
  const m = muralRow(req.params.mid); if (!m) return res.status(404).end();
  const u = userFromCookie(req.headers.cookie); const em = !u && req.query.et ? embedMural(req.query.et) : null; // read-only embeds pass the share token
  if (!(u ? roleOf(u, m) : em && em.id === m.id)) return res.status(u || req.query.et ? 404 : 401).end();
  const f = path.join(DATA, 'uploads', m.id, path.basename(req.params.file)); if (!fs.existsSync(f)) return res.status(404).end();
  const mime = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
  res.set({ 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" });
  if (!SAFE_IMG.test(mime) && mime !== 'image/svg+xml') res.set('Content-Disposition', 'attachment');
  fs.createReadStream(f).pipe(res);
});
function thumbSvg(mid, viewerId) {
  const objs = db.prepare('SELECT data FROM objects WHERE mural_id=? ORDER BY z').all(mid).map((x) => J(x.data, null)).filter((o) => o && (!o.priv || o.priv === viewerId));
  const box = (o) => (o.type === 'connector' || o.type === 'draw') ? null : o;
  const bs = objs.map(box).filter(Boolean); if (!bs.length) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f6f7fb"/></svg>';
  const x0 = Math.min(...bs.map((o) => o.x)), y0 = Math.min(...bs.map((o) => o.y)), x1 = Math.max(...bs.map((o) => o.x + o.w)), y1 = Math.max(...bs.map((o) => o.y + o.h));
  const W = x1 - x0 || 1, H = y1 - y0 || 1, s = Math.min(280 / W, 160 / H), ox = (320 - W * s) / 2, oy = (200 - H * s) / 2;
  const tx_ = (x) => ((x - x0) * s + ox).toFixed(1), ty_ = (y) => ((y - y0) * s + oy).toFixed(1), e = (v) => String(v || '').replace(/[^#\w]/g, '');
  let out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f6f7fb"/>';
  for (const o of objs) {
    if (o.type === 'area') out += `<rect x="${tx_(o.x)}" y="${ty_(o.y)}" width="${(o.w * s).toFixed(1)}" height="${(o.h * s).toFixed(1)}" fill="${e(o.fill) || '#eee'}" stroke="#c9cbd6" rx="2"/>`;
    else if (o.type === 'sticky') out += `<rect x="${tx_(o.x)}" y="${ty_(o.y)}" width="${(o.w * s).toFixed(1)}" height="${(o.h * s).toFixed(1)}" fill="${e(o.color)}" rx="${o.shape === 'circle' ? o.w * s : 1}"/>`;
    else if (o.type === 'shape' || o.type === 'table') out += `<rect x="${tx_(o.x)}" y="${ty_(o.y)}" width="${(o.w * s).toFixed(1)}" height="${(o.h * s).toFixed(1)}" fill="${e(o.fill) || '#fff'}" stroke="#20233a" stroke-width=".8" rx="${o.shape === 'ellipse' ? o.w * s : 1}"/>`;
    else if (o.type === 'text') out += `<rect x="${tx_(o.x)}" y="${ty_(o.y + o.h / 2 - 2)}" width="${(Math.min(o.w, (o.text || '').length * (o.fs || 18) * 0.55) * s).toFixed(1)}" height="${Math.max(1.5, (o.fs || 18) * s * 0.7).toFixed(1)}" fill="#20233a" opacity=".7"/>`;
    else if (o.type === 'image' || o.type === 'file') out += `<rect x="${tx_(o.x)}" y="${ty_(o.y)}" width="${(o.w * s).toFixed(1)}" height="${(o.h * s).toFixed(1)}" fill="#cdd2e3"/>`;
    else if (o.type === 'icon') out += `<circle cx="${tx_(o.x + o.w / 2)}" cy="${ty_(o.y + o.h / 2)}" r="${Math.max(2, o.w * s / 2).toFixed(1)}" fill="${e(o.color) || '#3E63DD'}"/>`;
    else if (o.type === 'draw' && o.pts?.length) out += `<polyline points="${o.pts.filter((_, i) => i % 3 === 0).map((p) => tx_(o.x + p[0]) + ',' + ty_(o.y + p[1])).join(' ')}" fill="none" stroke="${e(o.color) || '#000'}" stroke-width="1"/>`;
    else if (o.type === 'connector' && o.a?.x !== undefined && o.b?.x !== undefined) out += `<line x1="${tx_(o.a.x)}" y1="${ty_(o.a.y)}" x2="${tx_(o.b.x)}" y2="${ty_(o.b.y)}" stroke="#20233a" stroke-width=".8"/>`;
  }
  return out + '</svg>';
}
app.get('/api/murals/:id/thumb.svg', auth, need('viewer'), (req, res) => { res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=20' }); res.send(thumbSvg(req.mural.id, req.user.id)); });

app.get('/api/embed/:token', (req, res) => { const m = embedMural(req.params.token); m ? res.json({ title: m.title, muralId: m.id }) : res.status(404).json({ error: 'This mural is not shared, or embedding was turned off.' }); });

/* ---------- static ---------- */
app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '30d', fallthrough: false })); // missing chunk -> 404, never index.html
mountAi(app, { auth, adminOnly, need, RANK });
app.use(express.static(DIST, { index: false, maxAge: '5m' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' __WS__; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";
app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end();
  // only the read-only embed route may be framed by other sites
  const embed = /^\/embed\/[\w-]+\/?$/.test(req.path); if (embed) res.removeHeader('X-Frame-Options');
  res.set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy': (embed ? APP_CSP.replace("frame-ancestors 'self'", 'frame-ancestors *') : APP_CSP).replace('__WS__', `wss://${String(req.headers.host || '').replace(/[^\w.:-]/g, '')} ws://${String(req.headers.host || '').replace(/[^\w.:-]/g, '')}`) }); res.sendFile(path.join(DIST, 'index.html'), (e) => e && res.status(503).send('Frontend not built')); });

/* ---------- realtime ---------- */
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
const rooms = new Map(); // muralId -> Set<client>
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
function broadcastRoom(mid, msg, except, filter) { for (const c of rooms.get(mid) || []) if (c !== except && (!filter || filter(c))) send(c, msg); }
function kickGuests(mid) { for (const c of rooms.get(mid) || []) if (c.user.is_guest) c.close(4403, 'link changed'); }
function kickRole(mid, userId) { for (const c of rooms.get(mid) || []) if (c.user.id === userId) c.close(4001, 'permissions changed'); }
const stateOf = (mid) => J(muralRow(mid)?.state, {});
const saveState = (mid, st) => db.prepare('UPDATE murals SET state=? WHERE id=?').run(JSON.stringify(st), mid);
function sessionOut(s, withResults, userId) {
  const o = { id: s.id, name: s.name, perPerson: s.per_person, whoEnd: s.who_end, types: J(s.types, []), area: J(s.area, null), status: s.status, created: s.created, ended: s.ended };
  if (s.status === 'ended' && withResults) { const rows = db.prepare('SELECT obj_id,SUM(n) n FROM votes WHERE session_id=? GROUP BY obj_id ORDER BY n DESC').all(s.id); o.results = rows.map((r) => ({ id: r.obj_id, n: r.n })); o.voters = db.prepare('SELECT COUNT(DISTINCT user_id) c FROM votes WHERE session_id=?').get(s.id).c; }
  if (userId) o.mine = Object.fromEntries(db.prepare('SELECT obj_id,n FROM votes WHERE session_id=? AND user_id=?').all(s.id, userId).map((r) => [r.obj_id, r.n]));
  return o;
}
function votersLeft(mid, s) {
  const online = new Set(); for (const c of rooms.get(mid) || []) if (!c.embed) online.add(c.user.id);
  let left = 0; for (const id of online) { const used = db.prepare('SELECT COALESCE(SUM(n),0) n FROM votes WHERE session_id=? AND user_id=?').get(s.id, id).n; if (used < s.per_person) left++; } return left;
}
function pushVote(mid, s) { const left = votersLeft(mid, s); for (const c of rooms.get(mid) || []) send(c, { t: 'vote', session: { ...sessionOut(s, true, c.user.id), left } }); }
const ALLOWED = new Set(['sticky', 'text', 'shape', 'connector', 'draw', 'image', 'file', 'icon', 'area', 'table']);
// a locked object may only be unlocked, restacked, (un)grouped or reacted to – never moved, edited or deleted
const LOCK_FREE = new Set(['locked', 'z', 'grp', 'reactions']);
const lockBlocks = (e, op) => !!e.locked && (op.op === 'del' || (op.op === 'set' && !Object.keys(op.patch).every((k) => LOCK_FREE.has(k))));
const TYPE_OF_VOTE = { sticky: 'sticky', text: 'text', icon: 'icon', file: 'file', shape: 'shape', image: 'image', area: 'area' };
function applyOps(mid, user, role, ops, from) {
  const fac = RANK[role] >= RANK.facilitator; const st = stateOf(mid); const applied = [];
  const sel = db.prepare('SELECT data FROM objects WHERE mural_id=? AND id=?'), put = db.prepare('INSERT OR REPLACE INTO objects VALUES(?,?,?,?)'), del = db.prepare('DELETE FROM objects WHERE mural_id=? AND id=?');
  const deleted = []; let added = 0; const kinds = {}; const rejected = new Set(); const echo = [];
  tx(() => {
    for (const op of ops.slice(0, 500)) {
      if (op.op === 'add' && op.obj && typeof op.obj.id === 'string' && ALLOWED.has(op.obj.type)) {
        const o = cleanFields({ ...op.obj }); if (JSON.stringify(o).length > 400000 || o.id.length > 64) continue;
        const ex = sel.get(mid, o.id); let prevBy = null; if (ex) { const e = J(ex.data, {}); if (e.flock && !fac) { rejected.add(o.id); continue; } if (e.priv && e.priv !== user.id) continue; prevBy = e.by; }
        o.by = prevBy || (op.restore && o.by) || user.id; if (st.private) o.priv = user.id; else delete o.priv; if (!fac) delete o.flock; if (o.src) o.src = adoptUpload(mid, user, o.src);
        for (const k of ['x', 'y', 'w', 'h']) if (typeof o[k] !== 'number' || !isFinite(o[k])) o[k] = 0;
        put.run(mid, o.id, JSON.stringify(o), +o.z || 0); applied.push({ op: 'add', obj: o }); added++; kinds[o.type] = (kinds[o.type] || 0) + 1;
        echo.push({ op: 'add', obj: o }); // the stored object carries server fields (by, priv, sanitising) the sender does not have yet
      } else if (op.op === 'set' && typeof op.id === 'string' && op.patch && typeof op.patch === 'object') {
        const ex = sel.get(mid, op.id); if (!ex) continue; const e = J(ex.data, {});
        if ((e.flock && !fac) || lockBlocks(e, op)) { rejected.add(op.id); continue; } if (e.priv && e.priv !== user.id) continue;
        const p = cleanFields({ ...op.patch }); delete p.id; delete p.type; delete p.priv; delete p.by; if (!fac) delete p.flock; if (p.src) p.src = adoptUpload(mid, user, p.src);
        if (JSON.stringify(p).length > 400000) continue;
        const o = { ...e, ...p }; for (const k of Object.keys(o)) if (o[k] === null && k !== 'priv') delete o[k];
        put.run(mid, op.id, JSON.stringify(o), +o.z || 0); applied.push({ op: 'set', id: op.id, patch: p });
        if (JSON.stringify(p) !== JSON.stringify(op.patch)) echo.push({ op: 'add', obj: o }); // sanitiser changed the patch
      } else if (op.op === 'del' && typeof op.id === 'string') {
        const ex = sel.get(mid, op.id); if (!ex) continue; const e = J(ex.data, {});
        if ((e.flock && !fac) || lockBlocks(e, op)) { rejected.add(op.id); continue; } if (e.priv && e.priv !== user.id) continue;
        del.run(mid, op.id); applied.push({ op: 'del', id: op.id }); deleted.push(e);
      }
    }
    if (applied.length) db.prepare('UPDATE murals SET updated=? WHERE id=?').run(now(), mid);
  });
  applied.rejected = rejected; applied.echo = echo;
  if (!applied.length) return applied;
  if (deleted.length) logAct(mid, user, 'delete', `deleted ${deleted.length} object${deleted.length > 1 ? 's' : ''}`, { objects: deleted.slice(0, 60) });
  else if (added) logAct(mid, user, 'add', 'added ' + Object.entries(kinds).map(([k, v]) => `${v} ${k}${v > 1 ? 's' : ''}`).join(', '));
  const privIds = new Set(); if (st.private) for (const a of applied) { if (a.op === 'add' && a.obj.priv) privIds.add(a.obj.id); }
  const pub = applied.filter((a) => !(a.op === 'add' && a.obj.priv));
  const pubSet = applied.filter((a) => a.op !== 'add' || !a.obj.priv);
  for (const c of rooms.get(mid) || []) {
    if (c === from) continue;
    const mine = applied.filter((a) => (a.op === 'add' ? !a.obj.priv || a.obj.priv === c.user.id : !privSet(mid, a.id, c.user.id)));
    if (mine.length) send(c, { t: 'ops', ops: mine, from: user.id });
  }
  void pub; void pubSet; void privIds;
  return applied;
}
// is object (by id) private to someone else than uid?  (only checked for set/del broadcasts)
function privSet(mid, id, uidv) { const r = db.prepare('SELECT data FROM objects WHERE mural_id=? AND id=?').get(mid, id); if (!r) return false; const o = J(r.data, {}); return !!o.priv && o.priv !== uidv; }

/* ---------- per-connection / per-user WebSocket rate limits (token buckets) ----------
   Cursor/viewport/fx traffic is dropped when over budget (the next update supersedes it anyway); edits are queued
   and replayed at the allowed rate, and only dropped (with a warning) when the queue overflows. Nobody is disconnected. */
const RL = { cursor: [40, 80], view: [20, 40], fx: [30, 60], misc: [15, 40], ops: [40, 100], opsN: [2000, 5000] };
const USER_OPS = [3000, 8000]; const OPQ_MAX = 200;
const KIND = { cursor: 'cursor', view: 'view', fx: 'fx', ops: 'ops' };
const bucket = ([rate, burst]) => ({ rate, burst, tokens: burst, t: Date.now() });
const fill = (b) => { const t = Date.now(); b.tokens = Math.min(b.burst, b.tokens + ((t - b.t) / 1000) * b.rate); b.t = t; return b.tokens; };
const newBuckets = () => { const o = { dropped: 0, warned: {} }; for (const k of Object.keys(RL)) o[k] = bucket(RL[k]); return o; };
const userBuckets = new Map(); // userId -> bucket for op entries across all of the user's connections
const rlStats = { dropped: 0, queued: 0 };
function warn(ws, kind, dropped) { const t = Date.now(); if (t - (ws.rl.warned[kind] || 0) < 3000) return; ws.rl.warned[kind] = t; send(ws, { t: 'throttled', kind, dropped: !!dropped }); }
function takeOps(ws, msg) {
  const n = Math.max(1, Math.min(500, Array.isArray(msg.ops) ? msg.ops.length : 1)); const ub = userBuckets.get(ws.user.id) || userBuckets.set(ws.user.id, bucket(USER_OPS)).get(ws.user.id);
  if (fill(ws.rl.ops) < 1 || fill(ws.rl.opsN) < Math.min(n, ws.rl.opsN.burst) || fill(ub) < Math.min(n, ub.burst)) return false;
  ws.rl.ops.tokens -= 1; ws.rl.opsN.tokens -= n; ub.tokens -= n; return true;
}
function drain(ws) {
  ws.drainT = null; if (!ws.opq || ws.readyState !== 1) return;
  while (ws.opq.length && takeOps(ws, ws.opq[0])) { const m = ws.opq.shift(); try { handle(ws, m); } catch (e) { console.error('ws error', e); } }
  if (ws.opq.length) ws.drainT = setTimeout(() => drain(ws), 40);
}
function admit(ws, msg) {
  const k = KIND[msg.t] || 'misc';
  if (k === 'ops') {
    ws.opq ||= [];
    if (!ws.opq.length && takeOps(ws, msg)) return true;
    if (ws.opq.length >= OPQ_MAX) { rlStats.dropped++; ws.rl.dropped++; warn(ws, 'ops', true); return false; }
    ws.opq.push(msg); rlStats.queued++; if (!ws.drainT) ws.drainT = setTimeout(() => drain(ws), 40); warn(ws, 'ops'); return false;
  }
  if (fill(ws.rl[k]) >= 1) { ws.rl[k].tokens -= 1; return true; }
  rlStats.dropped++; ws.rl.dropped++; warn(ws, k, true); return false;
}
// cached per-room flags that are read on hot paths (cursor relay)
const roomMeta = new Map();
const metaOf = (mid) => roomMeta.get(mid) || roomMeta.set(mid, { hideCursors: !!stateOf(mid).hideCursors }).get(mid);
const embedMural = (token) => (token ? db.prepare("SELECT * FROM murals WHERE share_token=? AND share_mode!='none' AND deleted IS NULL AND is_template=0").get(String(token)) : null);

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') return socket.destroy();
  const origin = req.headers.origin; if (origin && new URL(origin).host !== req.headers.host) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); }
  // read-only embeds authenticate with the share-link token instead of a session (third-party iframes have no cookies)
  const et = url.searchParams.get('embed');
  if (et) {
    const em = embedMural(et); if (!em) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); }
    return wss.handleUpgrade(req, socket, head, (ws) => { ws.user = { id: 'embed:' + uid(6), name: 'Embed', is_guest: 1, color: '#6e6e6e' }; ws.role = 'viewer'; ws.mid = em.id; ws.embed = true; wss.emit('connection', ws); });
  }
  const user = userFromCookie(req.headers.cookie); const m = muralRow(url.searchParams.get('mural') || '');
  const role = user && m && !m.deleted ? roleOf(user, m) : null;
  if (!role) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; ws.role = role; ws.mid = m.id; wss.emit('connection', ws); });
});
const tick = setInterval(() => { for (const ws of wss.clients) { if (ws.dead) { ws.terminate(); continue; } ws.dead = true; ws.ping(); } }, 30000); tick.unref();
function presence(mid) { return [...(rooms.get(mid) || [])].filter((c) => !c.embed).map((c) => ({ id: c.user.id, name: c.user.name, color: c.user.color, avatar: avatarUrl(c.user.id, c.user.avatar), role: c.role, guest: !!c.user.is_guest, cid: c.cid })); }
const timerNow = (t) => (t.running ? Math.max(0, Math.ceil((t.endsAt - now()) / 1000)) : t.remaining || 0);
wss.on('connection', (ws) => {
  const { user, mid } = ws; ws.cid = uid(6); ws.dead = false; ws.on('pong', () => { ws.dead = false; });
  if (!rooms.has(mid)) rooms.set(mid, new Set()); rooms.get(mid).add(ws);
  const m = muralRow(mid); const st = stateOf(mid);
  const objects = db.prepare('SELECT data FROM objects WHERE mural_id=? ORDER BY z').all(mid).map((x) => J(x.data, null)).filter((o) => o && (!o.priv || o.priv === user.id));
  ws.rl = newBuckets();
  const comments = ws.embed ? [] : db.prepare('SELECT * FROM comments WHERE mural_id=? ORDER BY created').all(mid).map(cOut);
  const sessions = db.prepare('SELECT * FROM vote_sessions WHERE mural_id=? ORDER BY created').all(mid).map((s) => ({ ...sessionOut(s, true, user.id), left: s.status === 'active' ? votersLeft(mid, s) : undefined }));
  send(ws, { t: 'hello', you: { ...pubUser(user), cid: ws.cid }, role: ws.role, title: m.title, objects, comments, sessions, state: st, timer: st.timer ? { ...st.timer, left: timerNow(st.timer) } : null, users: presence(mid), now: now() });
  if (!ws.embed) { broadcastRoom(mid, { t: 'presence', users: presence(mid) }, ws); for (const s of sessions) if (s.status === 'active') pushVote(mid, db.prepare('SELECT * FROM vote_sessions WHERE id=?').get(s.id)); }
  ws.on('message', (raw) => { if (ws.embed) return; let msg; try { msg = JSON.parse(raw); } catch { return; } if (!msg || typeof msg !== 'object') return; if (!admit(ws, msg)) return; try { handle(ws, msg); } catch (e) { console.error('ws error', e); send(ws, { t: 'error', error: 'server error' }); } });
  ws.on('close', () => { clearTimeout(ws.drainT); ws.opq = null; const set = rooms.get(mid); set?.delete(ws); if (![...wss.clients].some((c) => c.user?.id === user.id)) userBuckets.delete(user.id); if (set && !set.size) { rooms.delete(mid); roomMeta.delete(mid); } else if (!ws.embed) { broadcastRoom(mid, { t: 'presence', users: presence(mid) }); broadcastRoom(mid, { t: 'gone', cid: ws.cid }); for (const s of db.prepare("SELECT * FROM vote_sessions WHERE mural_id=? AND status='active'").all(mid)) pushVote(mid, s); } });
});
const viewOf = (v) => (v && [v.x, v.y, v.z].every((n) => typeof n === 'number' && isFinite(n)) ? { x: v.x, y: v.y, z: Math.min(8, Math.max(0.01, v.z)) } : null);
const cOut = (c) => ({ id: c.id, x: c.x, y: c.y, objId: c.obj_id, userId: c.user_id, userName: c.user_name, userAvatar: avatarOf(c.user_id), text: c.text, resolved: !!c.resolved, parent: c.parent, created: c.created });
function handle(ws, msg) {
  const { user, mid, role } = ws; const fac = RANK[role] >= RANK.facilitator; const canEdit = RANK[role] >= RANK.member;
  switch (msg.t) {
    case 'ops': {
      if (!canEdit) { send(ws, { t: 'denied', reason: 'view-only' }); return send(ws, { t: 'ack', n: msg.n, refused: true }); }
      const a = applyOps(mid, user, role, Array.isArray(msg.ops) ? msg.ops : [], ws); send(ws, { t: 'ack', n: msg.n });
      if (a.echo?.length) send(ws, { t: 'ops', ops: a.echo, from: 'server', echo: true });
      // optimistic changes the server refused (facilitator lock): send the authoritative copies so the sender converges
      if (a.rejected?.size) { send(ws, { t: 'denied', reason: 'locked' }); const fix = []; for (const id of a.rejected) { const r = db.prepare('SELECT data FROM objects WHERE mural_id=? AND id=?').get(mid, id); if (r) fix.push({ op: 'add', obj: J(r.data, {}) }); } if (fix.length) send(ws, { t: 'ops', ops: fix, from: 'server' }); }
      break; }
    case 'cursor': { const hide = metaOf(mid).hideCursors; broadcastRoom(mid, { t: 'cursor', cid: ws.cid, x: +msg.x || 0, y: +msg.y || 0, tool: typeof msg.tool === 'string' ? msg.tool.slice(0, 20) : undefined }, ws, (c) => !c.embed && (!hide || RANK[c.role] >= RANK.facilitator)); break; }
    case 'view': { const v = viewOf(msg.v); if (v) broadcastRoom(mid, { t: 'view', cid: ws.cid, v }, ws); break; }
    case 'fx': {
      const k = msg.kind;
      if (['laser', 'summon', 'control', 'celebrate'].includes(k) && !fac) return send(ws, { t: 'denied', reason: 'facilitator only' });
      if (!['laser', 'summon', 'control', 'celebrate', 'react', 'laser-end'].includes(k)) return;
      if (k === 'react' && !canEdit && role !== 'viewer') return;
      broadcastRoom(mid, { t: 'fx', kind: k, cid: ws.cid, from: user.name, color: user.color, x: +msg.x || 0, y: +msg.y || 0, emoji: String(msg.emoji || '').slice(0, 8), on: !!msg.on, v: viewOf(msg.v) }, ws); break;
    }
    case 'timer': {
      if (!fac) return send(ws, { t: 'denied', reason: 'facilitator only' }); const st = stateOf(mid); const t = st.timer || { running: false, remaining: 0, total: 0 };
      if (msg.action === 'start') { const s = Math.max(1, Math.min(86400, +msg.seconds | 0)); st.timer = { running: true, endsAt: now() + s * 1000, remaining: s, total: s }; }
      else if (msg.action === 'pause' && t.running) st.timer = { ...t, running: false, remaining: timerNow(t) };
      else if (msg.action === 'resume' && !t.running && t.remaining > 0) st.timer = { ...t, running: true, endsAt: now() + t.remaining * 1000 };
      else if (msg.action === 'add') { const d = (+msg.seconds | 0) || 60; const left = timerNow(t) + d; st.timer = { running: t.running, endsAt: now() + left * 1000, remaining: left, total: (t.total || 0) + d }; }
      else if (msg.action === 'reset') st.timer = null;
      saveState(mid, st); const out = st.timer ? { ...st.timer, left: timerNow(st.timer) } : null; broadcastRoom(mid, { t: 'timer', timer: out, now: now() }); logAct(mid, user, 'timer', 'timer ' + msg.action); break;
    }
    case 'private': { if (!fac) return send(ws, { t: 'denied', reason: 'facilitator only' }); const st = stateOf(mid); const on = !!msg.on; if (!!st.private === on) break; st.private = on; saveState(mid, st);
      if (!on) { const rel = []; tx(() => { for (const r of db.prepare('SELECT id,data FROM objects WHERE mural_id=?').all(mid)) { const o = J(r.data, {}); if (o.priv) { delete o.priv; db.prepare('UPDATE objects SET data=? WHERE mural_id=? AND id=?').run(JSON.stringify(o), mid, r.id); rel.push(o); } } });
        for (const c of rooms.get(mid) || []) send(c, { t: 'ops', ops: rel.filter((o) => true).map((o) => ({ op: 'add', obj: o })), from: 'server' }); }
      broadcastRoom(mid, { t: 'state', state: st }); logAct(mid, user, 'private', 'private mode ' + (on ? 'started' : 'ended')); break; }
    case 'state': { if (!fac) return send(ws, { t: 'denied', reason: 'facilitator only' }); const st = stateOf(mid); if (Array.isArray(msg.outline)) st.outline = msg.outline.slice(0, 200).map((s) => ({ id: String(s.id).slice(0, 20), title: String(s.title || '').slice(0, 80), objId: s.objId || null, rect: s.rect || null, hidden: !!s.hidden })); if (Array.isArray(msg.toolbarHidden)) st.toolbarHidden = msg.toolbarHidden.slice(0, 20).map((x) => String(x).slice(0, 20)); if (typeof msg.hideCursors === 'boolean') { st.hideCursors = msg.hideCursors; metaOf(mid).hideCursors = msg.hideCursors; } saveState(mid, st); broadcastRoom(mid, { t: 'state', state: st }); send(ws, { t: 'state', state: st }); break; }
    case 'comment': {
      const a = msg.action;
      if (a === 'add') { if (!canEdit && role !== 'viewer') return; if (user.is_guest && role === 'viewer') return; const c = { id: uid(), mural_id: mid, x: +msg.x || 0, y: +msg.y || 0, obj_id: msg.objId || null, user_id: user.id, user_name: user.name, text: String(msg.text || '').slice(0, 2000), resolved: 0, parent: msg.parent || null, created: now() };
        db.prepare('INSERT INTO comments VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(c.id, mid, c.x, c.y, c.obj_id, c.user_id, c.user_name, c.text, 0, c.parent, c.created); logAct(mid, user, 'comment', 'commented'); for (const x of rooms.get(mid) || []) send(x, { t: 'comment', action: 'add', comment: cOut(c) }); }
      else { const c = db.prepare('SELECT * FROM comments WHERE id=? AND mural_id=?').get(msg.id, mid); if (!c) return;
        const own = c.user_id === user.id; if (a === 'resolve') { if (!(own || canEdit)) return; db.prepare('UPDATE comments SET resolved=? WHERE id=? OR parent=?').run(msg.resolved ? 1 : 0, c.id, c.id); }
        else if (a === 'edit' && own) db.prepare('UPDATE comments SET text=? WHERE id=?').run(String(msg.text || '').slice(0, 2000), c.id);
        else if (a === 'delete' && (own || fac)) db.prepare('DELETE FROM comments WHERE id=? OR parent=?').run(c.id, c.id); else return;
        for (const x of rooms.get(mid) || []) send(x, { t: 'comment', action: a, id: c.id, resolved: !!msg.resolved, text: msg.text }); }
      break; }
    case 'vote': {
      if (msg.action === 'start') { if (!fac) return send(ws, { t: 'denied', reason: 'facilitator only' }); if (db.prepare("SELECT 1 FROM vote_sessions WHERE mural_id=? AND status='active'").get(mid)) return send(ws, { t: 'error', error: 'A voting session is already running.' });
        const id = uid(); db.prepare('INSERT INTO vote_sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id, mid, String(msg.name || 'Voting session').slice(0, 80), Math.max(1, Math.min(100, +msg.perPerson | 0 || 3)), msg.whoEnd === 'any' ? 'any' : 'facilitators', JSON.stringify(msg.types || []), msg.area ? JSON.stringify(msg.area) : null, 'active', now(), null, user.id);
        logAct(mid, user, 'vote', 'started voting session'); pushVote(mid, db.prepare('SELECT * FROM vote_sessions WHERE id=?').get(id)); }
      else if (msg.action === 'cast') {
        const s = db.prepare("SELECT * FROM vote_sessions WHERE id=? AND mural_id=? AND status='active'").get(msg.session, mid); if (!s) return;
        const r = db.prepare('SELECT data FROM objects WHERE mural_id=? AND id=?').get(mid, msg.objId); if (!r) return; const o = J(r.data, {}); if (o.priv) return;
        const types = J(s.types, []); if (!types.includes(TYPE_OF_VOTE[o.type])) return; if (o.type === 'shape' && !o.text) return; if (o.type === 'area' && !o.title) return;
        const area = J(s.area, null); if (area && !(o.x >= area.x - 1 && o.y >= area.y - 1 && o.x + o.w <= area.x + area.w + 1 && o.y + o.h <= area.y + area.h + 1)) return;
        const used = db.prepare('SELECT COALESCE(SUM(n),0) n FROM votes WHERE session_id=? AND user_id=?').get(s.id, user.id).n; const cur = db.prepare('SELECT n FROM votes WHERE session_id=? AND user_id=? AND obj_id=?').get(s.id, user.id, o.id)?.n || 0;
        if (msg.delta > 0) { if (used >= s.per_person) return; db.prepare('INSERT OR REPLACE INTO votes VALUES(?,?,?,?)').run(s.id, user.id, o.id, cur + 1); }
        else if (cur > 0) { if (cur === 1) db.prepare('DELETE FROM votes WHERE session_id=? AND user_id=? AND obj_id=?').run(s.id, user.id, o.id); else db.prepare('UPDATE votes SET n=? WHERE session_id=? AND user_id=? AND obj_id=?').run(cur - 1, s.id, user.id, o.id); }
        pushVote(mid, s); }
      else if (msg.action === 'end') { const s = db.prepare("SELECT * FROM vote_sessions WHERE id=? AND mural_id=? AND status='active'").get(msg.session, mid); if (!s) return; if (s.who_end === 'facilitators' && !fac) return send(ws, { t: 'denied', reason: 'Only facilitators can end this session.' });
        db.prepare("UPDATE vote_sessions SET status='ended',ended=? WHERE id=?").run(now(), s.id); logAct(mid, user, 'vote', 'ended voting session'); pushVote(mid, db.prepare('SELECT * FROM vote_sessions WHERE id=?').get(s.id)); }
      else if (msg.action === 'delete') { if (!fac) return; for (const id of msg.ids || []) { db.prepare("DELETE FROM votes WHERE session_id=? AND session_id IN (SELECT id FROM vote_sessions WHERE mural_id=?)").run(id, mid); db.prepare('DELETE FROM vote_sessions WHERE id=? AND mural_id=?').run(id, mid); } broadcastRoom(mid, { t: 'voteDeleted', ids: msg.ids || [] }); send(ws, { t: 'voteDeleted', ids: msg.ids || [] }); }
      break; }
    case 'react': { // emoji reaction on sticky (persistent in object)
      if (!canEdit) return; const r = db.prepare('SELECT data FROM objects WHERE mural_id=? AND id=?').get(mid, msg.id); if (!r) return; const o = J(r.data, {}); const em = String(msg.emoji || '').slice(0, 8); if (!em) return;
      const reactions = { ...(o.reactions || {}) }; const arr = new Set(reactions[em] || []); arr.has(user.id) ? arr.delete(user.id) : arr.add(user.id); if (arr.size) reactions[em] = [...arr]; else delete reactions[em];
      applyOps(mid, user, role, [{ op: 'set', id: o.id, patch: { reactions } }], null); break; }
    default: break;
  }
}
const HOST = process.env.HOST || '127.0.0.1';
server.listen(PORT, HOST, () => console.log('openmoral listening on ' + HOST + ':' + PORT));
process.on('SIGTERM', () => { try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {} process.exit(0); });
