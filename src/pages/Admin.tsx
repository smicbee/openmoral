import React, { useEffect, useState } from 'react';
import { api, go } from '../api';
import { Icon } from '../ui';
import { Brand } from './Auth';
import { AiAdmin } from './AdminAi';
export default function Admin({ me }: any) {
  const [d, setD] = useState<any>(null); const [email, setEmail] = useState(''); const [link, setLink] = useState(''); const [err, setErr] = useState('');
  const load = () => api('/admin/users').then(setD).catch((e) => setErr(e.message)); useEffect(() => { load(); }, []);
  if (err) return <div className="auth-card" style={{ margin: 40 }}><h2>Admin</h2><div className="err">{err}</div><a className="btn" href="/" onClick={(e) => { e.preventDefault(); go('/'); }}>Back</a></div>;
  if (!d) return null;
  return <div className="admin"><header><a href="/" onClick={(e) => { e.preventDefault(); go('/'); }}><Brand /></a><h1>Administration</h1></header>
    <section><h2>Invite a new user</h2><p className="muted">Registration is closed. Create a one-time invitation link (valid for 7 days).</p>
      <div className="row"><input placeholder="Optional: restrict to email" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn primary" onClick={async () => { const r = await api('/invites', { body: { email: email || undefined } }); setLink(location.origin + r.path); load(); }}>Create invitation</button></div>
      {link && <div className="row mt"><input readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></div>}</section>
    <section><h2>Users</h2><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead><tbody>{d.users.map((u: any) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.is_admin ? 'Admin' : 'User'}</td><td>{u.disabled ? 'Disabled' : 'Active'}</td><td>{u.id !== me.id && <><button className="btn sm" onClick={async () => { await api('/admin/users/' + u.id, { method: 'PATCH', body: { disabled: !u.disabled } }); load(); }}>{u.disabled ? 'Enable' : 'Disable'}</button> <button className="btn sm" onClick={async () => { await api('/admin/users/' + u.id, { method: 'PATCH', body: { isAdmin: !u.is_admin } }); load(); }}>{u.is_admin ? 'Remove admin' : 'Make admin'}</button> <button className="btn sm danger" onClick={async () => { if (confirm(`Delete user ${u.email} and everything they own?`)) { await api('/admin/users/' + u.id, { method: 'DELETE' }); load(); } }}>Delete</button></>}</td></tr>)}</tbody></table></section>
    <AiAdmin />
    <section><h2>Invitations</h2><table><thead><tr><th>Created</th><th>Email</th><th>Status</th><th /></tr></thead><tbody>{d.invites.map((i: any) => <tr key={i.token}><td>{new Date(i.created).toLocaleString()}</td><td>{i.email || '—'}</td><td>{i.used_by ? 'Used' : i.expires < Date.now() ? 'Expired' : 'Open'}</td><td><button className="btn sm" onClick={async () => { await api('/admin/invites/' + i.token, { method: 'DELETE' }); load(); }}><Icon name="Trash2" size={14} /></button></td></tr>)}</tbody></table></section></div>;
}
