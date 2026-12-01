import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
export const db = new DatabaseSync(path.join(DATA, 'openmoral.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT NOT NULL,pw TEXT,is_admin INTEGER DEFAULT 0,is_guest INTEGER DEFAULT 0,color TEXT,disabled INTEGER DEFAULT 0,created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER,visit_mural TEXT);
CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY,email TEXT,workspace_id TEXT,role TEXT,created_by TEXT,created INTEGER,expires INTEGER,used_by TEXT);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,name TEXT,owner TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS ws_members(ws_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(ws_id,user_id));
CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,ws_id TEXT,name TEXT,color TEXT,private INTEGER DEFAULT 0,created INTEGER,created_by TEXT);
CREATE TABLE IF NOT EXISTS room_members(room_id TEXT,user_id TEXT,PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS murals(id TEXT PRIMARY KEY,ws_id TEXT,room_id TEXT,title TEXT,created_by TEXT,created INTEGER,updated INTEGER,share_mode TEXT DEFAULT 'none',share_token TEXT,state TEXT DEFAULT '{}',deleted INTEGER,is_template INTEGER DEFAULT 0,tpl_desc TEXT);
CREATE TABLE IF NOT EXISTS mural_members(mural_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(mural_id,user_id));
CREATE TABLE IF NOT EXISTS stars(user_id TEXT,mural_id TEXT,PRIMARY KEY(user_id,mural_id));
CREATE TABLE IF NOT EXISTS recents(user_id TEXT,mural_id TEXT,ts INTEGER,PRIMARY KEY(user_id,mural_id));
CREATE TABLE IF NOT EXISTS objects(mural_id TEXT,id TEXT,data TEXT,z REAL,PRIMARY KEY(mural_id,id));
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,mural_id TEXT,x REAL,y REAL,obj_id TEXT,user_id TEXT,user_name TEXT,text TEXT,resolved INTEGER DEFAULT 0,parent TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS vote_sessions(id TEXT PRIMARY KEY,mural_id TEXT,name TEXT,per_person INTEGER,who_end TEXT,types TEXT,area TEXT,status TEXT,created INTEGER,ended INTEGER,created_by TEXT);
CREATE TABLE IF NOT EXISTS votes(session_id TEXT,user_id TEXT,obj_id TEXT,n INTEGER,PRIMARY KEY(session_id,user_id,obj_id));
CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT,mural_id TEXT,user_id TEXT,user_name TEXT,action TEXT,summary TEXT,detail TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,user_id TEXT,name TEXT,data TEXT,created INTEGER);
CREATE INDEX IF NOT EXISTS idx_obj ON objects(mural_id);
CREATE INDEX IF NOT EXISTS idx_act ON activity(mural_id,id);
CREATE INDEX IF NOT EXISTS idx_com ON comments(mural_id);
`);
// additive migrations (idempotent)
for (const sql of ['ALTER TABLE users ADD COLUMN avatar TEXT']) { try { db.exec(sql); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; } }
fs.mkdirSync(path.join(DATA, 'avatars'), { recursive: true });
export const uid = (n = 10) => crypto.randomBytes(n).toString('base64url').slice(0, n);
export const now = () => Date.now();
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const hashPw = (pw) => { const s = crypto.randomBytes(16); return 's1$' + s.toString('base64') + '$' + crypto.scryptSync(pw, s, 64).toString('base64'); };
export const checkPw = (pw, h) => {
  if (!h) return false; const [v, s, k] = h.split('$'); if (v !== 's1') return false;
  const t = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64); const kb = Buffer.from(k, 'base64');
  return t.length === kb.length && crypto.timingSafeEqual(t, kb);
};
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const PALETTE = ['#E5484D', '#F76B15', '#E5A00D', '#30A46C', '#12A594', '#0091FF', '#3E63DD', '#8E4EC6', '#D6409F', '#6E6E6E'];
