import React, { useEffect, useState } from 'react';
import { api } from '../api';

export function Brand({ big }: { big?: boolean }) {
  return <div className={'brand' + (big ? ' big' : '')}><img src="/logo.svg" alt="" /><span><b>Open</b>Moral</span></div>;
}
function Shell({ children, title, sub }: any) {
  return <div className="auth-wrap"><div className="auth-art"><Brand big /><h1>Think together,<br />on one canvas.</h1><p>A self-hosted visual collaboration board with sticky notes, voting, timers and templates.</p>
    <div className="art-notes"><i style={{ background: '#FFF2A0', transform: 'rotate(-6deg)' }}>Ideas</i><i style={{ background: '#A5D2FF', transform: 'rotate(4deg)' }}>Plan</i><i style={{ background: '#FFB6DC', transform: 'rotate(-2deg)' }}>Vote</i><i style={{ background: '#B8EAA6', transform: 'rotate(7deg)' }}>Ship</i></div></div>
    <div className="auth-card"><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}{children}</div></div>;
}
export function Login({ onAuth }: any) {
  const [email, setEmail] = useState(''); const [password, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: any) => { e.preventDefault(); setBusy(true); setErr(''); try { const d = await api('/auth/login', { body: { email, password } }); onAuth(d.user); } catch (x: any) { setErr(x.message); } setBusy(false); };
  return <Shell title="Log in to OpenMoral" sub="Sign in with your email and password.">
    <form onSubmit={submit}><label>Email<input autoFocus type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
      <label>Password<input type="password" name="password" value={password} onChange={(e) => setPw(e.target.value)} required autoComplete="current-password" /></label>
      {err && <div className="err" role="alert">{err}</div>}<button className="btn primary wide" disabled={busy}>Log in</button></form>
    <p className="muted small">Accounts are created by invitation only. Ask a workspace owner for an invitation link.</p></Shell>;
}
export function Invite({ token, onAuth }: any) {
  const [info, setInfo] = useState<any>(null); const [err, setErr] = useState(''); const [f, setF] = useState({ name: '', email: '', password: '' });
  useEffect(() => { api('/invite/' + token).then((d) => { setInfo(d); if (d.email) setF((x) => ({ ...x, email: d.email })); }).catch((e) => setInfo({ bad: e.message })); }, [token]);
  if (!info) return <Shell title="Loading…" />;
  if (info.bad) return <Shell title="Invitation not valid" sub={info.bad}><a className="btn" href="/">Go to log in</a></Shell>;
  const submit = async (e: any) => { e.preventDefault(); setErr(''); try { const d = await api('/auth/register', { body: { token, ...f } }); onAuth(d.user); } catch (x: any) { setErr(x.message); } };
  return <Shell title="Create your account" sub={info.workspace ? `You were invited to join “${info.workspace}”.` : 'You were invited to OpenMoral.'}>
    <form onSubmit={submit}><label>Full name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus /></label>
      <label>Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
      <label>Password (min. 8 characters)<input type="password" value={f.password} minLength={8} onChange={(e) => setF({ ...f, password: e.target.value })} required /></label>
      {err && <div className="err">{err}</div>}<button className="btn primary wide">Create account</button></form></Shell>;
}
export function Visit({ token, me, onAuth }: any) {
  const [info, setInfo] = useState<any>(null); const [name, setName] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { api('/visit/' + token).then(setInfo).catch((e) => setInfo({ bad: e.message })); }, [token]);
  useEffect(() => { if (me && !me.isGuest && info && !info.bad) api('/visit/' + token, { body: {} }).then((d) => onAuth(me, d.muralId)).catch((e) => setErr(e.message)); }, [me, info]);
  if (!info) return <Shell title="Loading…" />;
  if (info.bad) return <Shell title="Link not available" sub={info.bad}><a className="btn" href="/">Go to OpenMoral</a></Shell>;
  if (me && !me.isGuest) return <Shell title="Opening mural…" sub={err} />;
  const join = async (e: any) => { e.preventDefault(); setErr(''); try { const d = await api('/visit/' + token, { body: { name } }); onAuth(d.user, d.muralId); } catch (x: any) { setErr(x.message); } };
  return <Shell title={info.title} sub="You were invited to this mural as a visitor.">
    <form onSubmit={join}><label>Your name<input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="How others will see you" /></label>{err && <div className="err">{err}</div>}<button className="btn primary wide">Join mural</button></form>
    <p className="muted small">Have an account? <a href="/login" onClick={(e) => { e.preventDefault(); location.href = '/login'; }}>Log in</a> first, then open the link again.</p></Shell>;
}
