import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useE, useQuiet } from './store';
import { api, rid } from '../api';
import { Icon, Avatar, Modal, Menu, ago, loadAllIcons } from '../ui';
import { SHAPES, STICKY, PALETTE, objBounds, unionBounds } from './geometry';
import { defaults } from './Canvas';

export const ROLE_LABEL: any = { owner: 'Owner', facilitator: 'Facilitator', member: 'Member', viewer: 'Viewer' };

/* ---------------- Share ---------------- */
export function ShareModal({ id, onClose, initialTab }: any) {
  const S = useQuiet(); const [mural, setMural] = useState<any>(null); const [members, setMembers] = useState<any[]>([]); const [email, setEmail] = useState(''); const [role, setRole] = useState('member'); const [err, setErr] = useState(''); const [copied, setCopied] = useState(false);
  const load = () => { api('/murals/' + id).then((d) => setMural(d.mural)); api(`/murals/${id}/members`).then((d) => setMembers(d.members)); };
  useEffect(load, []);
  const [tab, setTab] = useState(initialTab || 'share');
  if (!mural) return null; const fac = ['facilitator', 'owner'].includes(mural.role);
  const link = mural.shareToken ? `${location.origin}/s/${mural.shareToken}` : '';
  const embedUrl = mural.shareToken ? `${location.origin}/embed/${mural.shareToken}` : '';
  const code = `<iframe src="${embedUrl}" width="800" height="500" style="border:0;border-radius:8px" title="${mural.title.replace(/[<>&"]/g, '')} – OpenMoral" loading="lazy" allowfullscreen></iframe>`;
  if (fac && tab === 'embed') return <Modal title={`Share “${mural.title}”`} onClose={onClose} wide>
    <div className="share-tabs" role="tablist"><button role="tab" onClick={() => setTab('share')}>Invite & link</button><button role="tab" className="on" aria-selected="true">Embed</button></div>
    {mural.shareMode === 'none' ? <><p>Embedding uses the share link. Turn on link access first – the embed is always <b>view only</b>, even for an edit link.</p><button className="btn primary" onClick={async () => { const d = await api('/murals/' + id, { method: 'PATCH', body: { shareMode: 'view' } }); setMural(d.mural); }}>Turn on “Anyone with the link can view”</button></>
      : <><p className="muted small">Paste this code into a web page or wiki. Viewers see the mural read-only and live, without an account. Turning link access off or resetting the link stops the embed.</p>
        <textarea className="embed-code" readOnly value={code} aria-label="Embed code" onFocus={(e) => e.target.select()} />
        <div className="row mt"><button className="btn primary" onClick={() => { navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Icon name={copied ? 'Check' : 'Code'} size={15} />{copied ? 'Copied' : 'Copy embed code'}</button><a className="btn" href={embedUrl} target="_blank" rel="noopener">Open embed</a></div>
        <div className="embed-preview"><iframe src={embedUrl} title="Embed preview" /></div></>}
  </Modal>;
  return <Modal title={`Share “${mural.title}”`} onClose={onClose} wide>
    {fac && <div className="share-tabs" role="tablist"><button role="tab" className="on" aria-selected="true">Invite & link</button><button role="tab" onClick={() => setTab('embed')}>Embed</button></div>}
    {fac && <><h4>Invite people</h4><div className="row"><input type="email" placeholder="Email of an existing OpenMoral account" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (document.getElementById('inv-btn') as HTMLElement)?.click()} />
      <select value={role} onChange={(e) => setRole(e.target.value)}><option value="viewer">Viewer</option><option value="member">Member</option><option value="facilitator">Facilitator</option></select>
      <button id="inv-btn" className="btn primary" onClick={async () => { setErr(''); try { await api(`/murals/${id}/members`, { method: 'PUT', body: { email, role } }); setEmail(''); load(); } catch (e: any) { setErr(e.message); } }}>Invite</button></div>{err && <div className="err">{err}</div>}</>}
    <h4>People with access</h4><ul className="list">{members.map((m) => <li key={m.id}><Avatar u={m} size={26} /><span className="grow"><b>{m.name}</b><span className="muted small"> {m.email || ''}</span></span>
      {fac && m.id !== S.you?.id ? <><select value={m.role} onChange={async (e) => { await api(`/murals/${id}/members`, { method: 'PUT', body: { userId: m.id, role: e.target.value } }); load(); }}>{['viewer', 'member', 'facilitator', 'owner'].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select><button className="icon-btn" title="Remove access" onClick={async () => { try { await api(`/murals/${id}/members/${m.id}`, { method: 'DELETE' }); load(); } catch (e: any) { setErr(e.message); } }}><Icon name="X" size={15} /></button></> : <span className="pill">{ROLE_LABEL[m.role]}</span>}</li>)}</ul>
    {fac && <><h4>Link access</h4>
      <div className="seg">{[['none', 'Only invited people'], ['view', 'Anyone with the link can view'], ['edit', 'Anyone with the link can edit']].map(([v, l]) => <label key={v} className={'seg-opt' + (mural.shareMode === v ? ' on' : '')}><input type="radio" name="sm" checked={mural.shareMode === v} onChange={async () => { const d = await api('/murals/' + id, { method: 'PATCH', body: { shareMode: v } }); setMural(d.mural); }} />{l}</label>)}</div>
      {mural.shareMode !== 'none' && <div className="row mt"><input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Share link" /><button className="btn" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Icon name={copied ? 'Check' : 'Link'} size={15} />{copied ? 'Copied' : 'Copy link'}</button><button className="btn" title="Invalidate the old link" onClick={async () => { if (confirm('Create a new link? The old link stops working and visitors are removed.')) { const d = await api('/murals/' + id, { method: 'PATCH', body: { regenerate: true } }); setMural(d.mural); } }}>Reset</button></div>}
      <p className="muted small">Visitors join without an account and choose a display name.</p></>}
  </Modal>;
}

/* ---------------- Voting ---------------- */
const VOTE_TYPES = [['sticky', 'Sticky notes'], ['text', 'Headings and paragraphs'], ['icon', 'Icons'], ['file', 'Files'], ['shape', 'Shapes with text'], ['image', 'Images'], ['area', 'Titled areas']];
export function VoteStartModal({ onClose }: any) {
  const E = useE.getState(); const [name, setName] = useState('Voting session'); const [n, setN] = useState(3); const [who, setWho] = useState('facilitators'); const [types, setTypes] = useState<string[]>(['sticky']); const [msg, setMsg] = useState('');
  const areas = (Object.values(E.objects) as any[]).filter((o) => o.type === 'area').sort((a, b) => a.y - b.y || a.x - b.x); const preSel = E.sel.map((i: string) => E.objects[i]).find((o: any) => o?.type === 'area');
  const [where, setWhere] = useState(preSel ? 'area' : 'canvas'); const [areaId, setAreaId] = useState<string>(preSel?.id || areas[0]?.id || '');
  const start = () => { let area = null; if (where === 'area') { const a = E.objects[areaId]; if (!a || a.type !== 'area') { setMsg('Choose an area to vote in.'); return; } area = { x: a.x, y: a.y, w: a.w, h: a.h }; } E.send({ t: 'vote', action: 'start', name, perPerson: n, whoEnd: who, types, area }); onClose(); };
  return <Modal title="Start voting session" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!types.length || !name} onClick={start}>Start</button></>}>
    <label>Name of session<input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
    <label>Votes per person<input type="number" min={1} max={100} value={n} onChange={(e) => setN(Math.max(1, +e.target.value || 1))} /></label>
    <fieldset><legend>Who can end voting</legend>{[['facilitators', 'Just me and facilitators'], ['any', 'Any member']].map(([v, l]) => <label key={v} className="check"><input type="radio" checked={who === v} onChange={() => setWho(v)} />{l}</label>)}</fieldset>
    <fieldset><legend>What to vote on</legend>{VOTE_TYPES.map(([v, l]) => <label key={v} className="check"><input type="checkbox" checked={types.includes(v)} onChange={(e) => setTypes(e.target.checked ? [...types, v] : types.filter((x) => x !== v))} />{l}</label>)}</fieldset>
    <fieldset><legend>Where to vote</legend>{[['canvas', 'Entire canvas'], ['area', 'Selected area']].map(([v, l]) => <label key={v} className="check"><input type="radio" checked={where === v} disabled={v === 'area' && !areas.length} onChange={() => setWhere(v)} />{l}{v === 'area' && !areas.length && <span className="muted small"> (no areas on this mural)</span>}</label>)}
      {where === 'area' && areas.length > 0 && <label>Area<select value={areaId} onChange={(e) => setAreaId(e.target.value)} aria-label="Area to vote in">{areas.map((a, i) => <option key={a.id} value={a.id}>{a.title || `Untitled area ${i + 1}`}</option>)}</select></label>}</fieldset>{msg && <div className="err">{msg}</div>}</Modal>;
}
export function VoteBegin({ session, onClose }: any) {
  return <Modal title="A voting session has started" onClose={onClose} footer={<button className="btn primary" onClick={() => { useE.setState({ votingUi: { begun: session.id } }); }}>Begin voting</button>}><p><b>{session.name}</b></p><p>You have <b>{session.perPerson}</b> votes. Click an object to vote for it; Shift+click or click the red bubble to remove a vote.</p></Modal>;
}
export function VoteBar({ session }: any) {
  const S = useQuiet(); const used = Object.values(session.mine || {}).reduce((a: number, b: any) => a + b, 0) as number; const canEnd = session.whoEnd === 'any' || S.fac();
  return <div className="vote-bar" role="status"><Icon name="Vote" size={18} /><b>{session.name}</b><span>Votes left: <b>{session.perPerson - used}</b></span><span className="muted">{session.left ?? 0} still voting</span>
    {S.votingUi?.begun !== session.id && <button className="btn sm primary" onClick={() => useE.setState({ votingUi: { begun: session.id } })}>Begin voting</button>}
    {canEnd && <button className="btn sm danger" onClick={() => S.send({ t: 'vote', action: 'end', session: session.id })}>End voting session</button>}</div>;
}
export function VoteResults({ onClose }: any) {
  const S = useQuiet(); const ended = S.sessions.filter((s: any) => s.status === 'ended').slice().reverse(); const [id, setId] = useState(S.votingUi?.results || ended[0]?.id); const s = ended.find((x: any) => x.id === id);
  const label = (oid: string) => { const o = S.objects[oid]; return o ? (o.text || o.title || o.name || o.type) : '(deleted object)'; };
  const max = Math.max(1, ...(s?.results || []).map((r: any) => r.n));
  return <Modal title="Voting results" onClose={onClose} wide><div className="tpl-layout"><aside>{ended.map((x: any) => <button key={x.id} className={'side-link' + (x.id === id ? ' on' : '')} onClick={() => setId(x.id)}>{x.name}</button>)}{!ended.length && <span className="muted pad">No finished sessions yet.</span>}</aside>
    <div className="tpl-main">{s ? <><h3>{s.name}</h3><p className="muted small">{s.voters} voter(s) · {s.perPerson} votes each · ended {ago(s.ended)}</p>
      <table className="res-table"><tbody>{s.results.map((r: any, i: number) => <tr key={r.id}><td className="rank">{i + 1}</td><td className="rl" onClick={() => { const o = S.objects[r.id]; if (o) { S.zoomTo(objBounds(o, S.objects), 200); onClose(); } }}>{String(label(r.id)).slice(0, 80)}</td><td className="bar"><i style={{ width: (r.n / max) * 100 + '%' }} /></td><td className="rn">{r.n}</td></tr>)}{!s.results.length && <tr><td className="muted">Nobody voted.</td></tr>}</tbody></table>
      <button className="btn" onClick={() => { onClose(); useE.setState({ votingUi: { show: s.id } }); }}><Icon name="Eye" size={15} />Show votes on mural</button></> : <p className="muted">Select a session.</p>}</div></div></Modal>;
}
export function VoteDelete({ onClose }: any) {
  const S = useQuiet(); const [ids, setIds] = useState<string[]>([]); const ended = S.sessions.filter((s: any) => s.status === 'ended');
  return <Modal title="Delete voting session" onClose={onClose} footer={<button className="btn danger" disabled={!ids.length} onClick={() => { if (confirm('Delete session permanently? This cannot be undone.')) { S.send({ t: 'vote', action: 'delete', ids }); onClose(); } }}>Delete session permanently</button>}>
    {ended.map((s: any) => <label key={s.id} className="check"><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))} />{s.name}</label>)}{!ended.length && <p className="muted">No finished sessions.</p>}</Modal>;
}

/* ---------------- Timer ---------------- */
export function useTimerLeft() {
  const t = useE((s: any) => s.timer); const skew = useE((s: any) => s.timerSkew); const [, f] = useState(0);
  useEffect(() => { const i = setInterval(() => f((n) => n + 1), 250); return () => clearInterval(i); }, []);
  if (!t) return null; const left = t.running ? Math.max(0, Math.ceil((t.endsAt + skew - Date.now()) / 1000)) : t.remaining;
  return { left, running: t.running, total: t.total };
}
export function TimerModal({ onClose }: any) {
  const [m, setM] = useState(5); const [s, setS] = useState(0); const E = useE.getState();
  return <Modal title="Timer" onClose={onClose} footer={<button className="btn primary" onClick={() => { E.send({ t: 'timer', action: 'start', seconds: m * 60 + s }); onClose(); }}>Start timer</button>}>
    <div className="timer-set"><label>Minutes<input type="number" min={0} max={999} value={m} onChange={(e) => setM(Math.max(0, +e.target.value | 0))} /></label><b>:</b><label>Seconds<input type="number" min={0} max={59} value={s} onChange={(e) => setS(Math.min(59, Math.max(0, +e.target.value | 0)))} /></label></div>
    <div className="row wrap">{[1, 3, 5, 10, 15, 30].map((x) => <button key={x} className="btn sm" onClick={() => { setM(x); setS(0); }}>{x} min</button>)}</div></Modal>;
}
export function TimerBadge() {
  const T = useTimerLeft(); const S = useQuiet(); const fired = useRef(false);
  useEffect(() => { if (T && T.running && T.left === 0 && !fired.current) { fired.current = true; beep(); useE.setState({ toast: { msg: '⏰ Time is up!' } }); } if (T && T.left > 0) fired.current = false; });
  if (!T) return null; const mm = String(Math.floor(T.left / 60)).padStart(2, '0'), ss = String(T.left % 60).padStart(2, '0'); const fac = S.fac();
  return <div className={'timer-badge' + (T.left === 0 ? ' done' : T.left < 30 && T.running ? ' low' : '')} title="Timer"><Icon name="Timer" size={16} /><b>{mm}:{ss}</b>
    {fac && <>{T.running ? <button className="icon-btn sm" title="Pause timer" onClick={() => S.send({ t: 'timer', action: 'pause' })}><Icon name="Pause" size={14} /></button> : <button className="icon-btn sm" title="Resume timer" onClick={() => S.send({ t: 'timer', action: 'resume' })}><Icon name="Play" size={14} /></button>}<button className="icon-btn sm" title="Add 1 minute" onClick={() => S.send({ t: 'timer', action: 'add', seconds: 60 })}><Icon name="Plus" size={14} /></button><button className="icon-btn sm" title="Stop and clear timer" onClick={() => S.send({ t: 'timer', action: 'reset' })}><Icon name="X" size={14} /></button></>}</div>;
}
export function beep() { try { const c = new (window.AudioContext || (window as any).webkitAudioContext)(); [0, 0.25, 0.5].forEach((d, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 660 + i * 220; g.gain.setValueAtTime(0.15, c.currentTime + d); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + d + 0.22); o.connect(g); g.connect(c.destination); o.start(c.currentTime + d); o.stop(c.currentTime + d + 0.25); }); } catch {} }

/* ---------------- Comments ---------------- */
export function CommentsPanel({ onClose }: any) {
  const S = useQuiet(); const [filter, setFilter] = useState('open'); const threads = S.comments.filter((c: any) => !c.parent);
  const list = threads.filter((c: any) => (filter === 'open' ? !c.resolved : filter === 'resolved' ? c.resolved : true));
  return <aside className="panel"><div className="panel-head"><h3>Comments</h3><button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="X" /></button></div>
    <div className="tabs">{['open', 'resolved', 'all'].map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>)}</div>
    <div className="panel-body">{list.map((c: any) => <div key={c.id} className={'thread-card' + (c.resolved ? ' resolved' : '')} onClick={() => { useE.setState({ openComment: c.id }); const o = c.objId && S.objects[c.objId]; const r = o ? objBounds(o, S.objects) : { x: c.x - 200, y: c.y - 150, w: 400, h: 300 }; S.zoomTo(r, 200); }}>
      <div className="row"><span className="num">{threads.indexOf(c) + 1}</span><Avatar u={{ name: c.userName, color: (S.users.find((u: any) => u.id === c.userId) || {}).color || '#888', avatar: c.userAvatar }} size={22} /><b>{c.userName}</b><span className="muted small">{ago(c.created)}</span></div><p>{c.text}</p><span className="muted small">{S.comments.filter((x: any) => x.parent === c.id).length} replies</span></div>)}
      {!list.length && <p className="muted pad">No comments here. Use the comment tool or right-click → Add comment.</p>}</div></aside>;
}
export function CommentThread() {
  const S = useQuiet(); const id = S.openComment; const c = S.comments.find((x: any) => x.id === id); const [t, setT] = useState(''); const [ed, setEd] = useState<{ id: string; text: string } | null>(null);
  if (!c) return null; const replies = S.comments.filter((x: any) => x.parent === c.id); const z = S.view.z;
  let pos = { x: c.x, y: c.y }; if (c.objId && S.objects[c.objId]) pos = { x: S.objects[c.objId].x + S.objects[c.objId].w, y: S.objects[c.objId].y };
  const left = Math.min(pos.x * z + S.view.x + 20, innerWidth - 340), top = Math.max(60, pos.y * z + S.view.y);
  const post = () => { if (!t.trim()) return; S.send({ t: 'comment', action: 'add', parent: c.id, text: t, x: c.x, y: c.y }); setT(''); };
  return <div className="thread" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}><div className="thread-head"><b>Comment</b><span className="grow" /><button className="icon-btn sm" title={c.resolved ? 'Reopen' : 'Resolve'} onClick={() => S.send({ t: 'comment', action: 'resolve', id: c.id, resolved: !c.resolved })}><Icon name={c.resolved ? 'RotateCcw' : 'CheckCircle2'} size={16} /></button>{(c.userId === S.you?.id || S.fac()) && <button className="icon-btn sm" title="Delete thread" onClick={() => { S.send({ t: 'comment', action: 'delete', id: c.id }); useE.setState({ openComment: null }); }}><Icon name="Trash2" size={16} /></button>}<button className="icon-btn sm" title="Close" onClick={() => useE.setState({ openComment: null })}><Icon name="X" size={16} /></button></div>
    <div className="thread-body">{[c, ...replies].map((m) => <div key={m.id} className="msg"><Avatar u={{ ...(S.users.find((u: any) => u.id === m.userId) || { name: m.userName, color: '#888' }), avatar: m.userAvatar }} size={24} /><div className="grow"><b>{m.userName}</b> <span className="muted small">{ago(m.created)}</span>
      {m.userId === S.you?.id && ed?.id !== m.id && <button className="icon-btn sm msg-edit" title="Edit comment" aria-label="Edit comment" onClick={() => setEd({ id: m.id, text: m.text })}><Icon name="Pencil" size={13} /></button>}
      {ed?.id === m.id ? <input className="msg-edit-in" autoFocus aria-label="Edit comment text" value={ed.text} onChange={(e) => setEd({ id: m.id, text: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && ed.text.trim()) { S.send({ t: 'comment', action: 'edit', id: m.id, text: ed.text.trim() }); setEd(null); } if (e.key === 'Escape') setEd(null); }} />
        : <p>{m.text.split(/(@\w[\w ]*?)(?=\s|$)/g).map((p: string, i: number) => p.startsWith('@') ? <span key={i} className="mention">{p}</span> : p)}</p>}</div></div>)}</div>
    <div className="thread-reply"><input autoFocus placeholder="Reply… (use @ to tag)" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') post(); }} /><button className="btn sm primary" onClick={post}>Send</button></div></div>;
}
export function CommentComposer() {
  const S = useQuiet(); const d = S.commentDraft; const [t, setT] = useState(''); if (!d) return null; const z = S.view.z;
  const left = Math.min(d.x * z + S.view.x + 12, innerWidth - 320), top = d.y * z + S.view.y; const cand = t.match(/@(\w*)$/) ? S.users.filter((u: any) => u.name.toLowerCase().startsWith(t.match(/@(\w*)$/)![1].toLowerCase())) : [];
  const post = () => { if (!t.trim()) return; S.send({ t: 'comment', action: 'add', text: t, x: Math.round(d.x), y: Math.round(d.y), objId: d.objId || null }); useE.setState({ commentDraft: null }); useE.setState({ panel: S.panel || 'comments' }); };
  return <div className="thread composer" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}><div className="thread-head"><b>New comment</b><span className="grow" /><button className="icon-btn sm" onClick={() => useE.setState({ commentDraft: null })}><Icon name="X" size={16} /></button></div>
    <textarea autoFocus placeholder="Write a comment… use @ to tag a collaborator" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) post(); if (e.key === 'Escape') useE.setState({ commentDraft: null }); }} />
    {cand.length > 0 && <div className="mention-list">{cand.map((u: any) => <button key={u.cid} onMouseDown={(e) => e.preventDefault()} onClick={() => setT(t.replace(/@\w*$/, '@' + u.name.split(' ')[0] + ' '))}>{u.name}</button>)}</div>}
    <div className="row end"><span className="muted small">Ctrl+Enter to post</span><button className="btn sm primary" disabled={!t.trim()} onClick={post}>Post</button></div></div>;
}

/* ---------------- Outline / Present ---------------- */
export function OutlinePanel({ onClose }: any) {
  const S = useQuiet(); const steps = S.state.outline || []; const fac = S.fac(); const save = (o: any[]) => S.send({ t: 'state', outline: o });
  const rectOf = (st: any) => (st.objId && S.objects[st.objId] ? objBounds(S.objects[st.objId], S.objects) : st.rect);
  const go = (st: any) => { const r = rectOf(st); if (r) S.zoomTo(r, 60); };
  const addFromSel = () => { const o = S.sel.map((i: string) => S.objects[i]).filter(Boolean); if (!o.length) { S.toastMsg('Select an area or objects first.', 'err'); return; } const single = o.length === 1 ? o[0] : null; const title = single ? (single.title || single.text || `Step ${steps.length + 1}`).split('\n')[0].slice(0, 40) : `Step ${steps.length + 1}`; save([...steps, { id: rid(), title, objId: single && single.type === 'area' ? single.id : null, rect: unionBounds(o, S.objects), hidden: false }]); };
  const visible = steps.filter((s: any) => fac || !s.hidden);
  return <aside className="panel"><div className="panel-head"><h3>Outline</h3><button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="X" /></button></div>
    <div className="panel-body">{visible.map((st: any, i: number) => <div key={st.id} className={'step' + (st.hidden ? ' hidden' : '')}><button className="step-main" onClick={() => go(st)} title="Go to this step"><span className="num">{i + 1}</span>{fac ? <input value={st.title} onClick={(e) => e.stopPropagation()} onChange={(e) => save(steps.map((x: any) => (x.id === st.id ? { ...x, title: e.target.value } : x)))} /> : <span>{st.title}</span>}</button>
      {fac && <div className="step-act"><button className="icon-btn sm" title={st.hidden ? 'Reveal step to everyone' : 'Hide step from participants'} onClick={() => save(steps.map((x: any) => (x.id === st.id ? { ...x, hidden: !x.hidden } : x)))}><Icon name={st.hidden ? 'EyeOff' : 'Eye'} size={15} /></button><button className="icon-btn sm" title="Move up" disabled={i === 0} onClick={() => { const a = steps.slice(); const j = a.findIndex((x: any) => x.id === st.id); if (j > 0) { [a[j - 1], a[j]] = [a[j], a[j - 1]]; save(a); } }}><Icon name="ChevronUp" size={15} /></button><button className="icon-btn sm" title="Move down" onClick={() => { const a = steps.slice(); const j = a.findIndex((x: any) => x.id === st.id); if (j < a.length - 1) { [a[j + 1], a[j]] = [a[j], a[j + 1]]; save(a); } }}><Icon name="ChevronDown" size={15} /></button><button className="icon-btn sm" title="Remove step" onClick={() => save(steps.filter((x: any) => x.id !== st.id))}><Icon name="Trash2" size={15} /></button></div>}</div>)}
      {!visible.length && <p className="muted pad">The outline is empty. {fac ? 'Select an area or objects and add them as a step.' : ''}</p>}</div>
    <div className="panel-foot">{fac && <button className="btn" onClick={addFromSel}><Icon name="Plus" size={15} />Add selection to outline</button>}<button className="btn primary" disabled={!visible.length} onClick={() => { useE.setState({ presenting: true, presentIdx: 0, panel: null }); go(visible[0]); }}><Icon name="Presentation" size={15} />Present</button></div></aside>;
}
export function PresentBar() {
  const S = useQuiet(); const steps = (S.state.outline || []).filter((s: any) => S.fac() || !s.hidden); const i = S.presentIdx;
  const go = (n: number) => { n = Math.max(0, Math.min(steps.length - 1, n)); useE.setState({ presentIdx: n }); const st = steps[n]; const r = st.objId && S.objects[st.objId] ? objBounds(S.objects[st.objId], S.objects) : st.rect; if (r) S.zoomTo(r, 60); };
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.target as HTMLElement).matches?.('input,textarea')) return; if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(i - 1); else if (e.key === 'Escape') useE.setState({ presenting: false }); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); });
  return <div className="present-bar"><button className="icon-btn" title="Previous frame (←)" onClick={() => go(i - 1)} disabled={i === 0}><Icon name="ChevronLeft" /></button><span><b>{steps[i]?.title}</b> <span className="muted">{i + 1} / {steps.length}</span></span><button className="icon-btn" title="Next frame (→)" onClick={() => go(i + 1)} disabled={i >= steps.length - 1}><Icon name="ChevronRight" /></button><button className="btn sm" onClick={() => useE.setState({ presenting: false })}>Exit presentation</button></div>;
}

/* ---------------- Activity / Users / Find / Shortcuts ---------------- */
export function ActivityPanel({ id, onClose }: any) {
  const [items, setItems] = useState<any[]>([]); const S = useQuiet(); const load = () => api(`/murals/${id}/activity`).then((d) => setItems(d.items)); useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  return <aside className="panel"><div className="panel-head"><h3>Activity log</h3><button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="X" /></button></div><div className="panel-body">{items.map((a) => <div key={a.id} className="act"><div><b>{a.user_name}</b> {a.summary}</div><div className="muted small">{ago(a.ts)}</div>{a.restorable ? <button className="btn sm" disabled={!S.canEdit()} onClick={async () => { await api(`/murals/${id}/activity/${a.id}/restore`, { body: {} }); S.toastMsg('Restored'); load(); }}>Restore</button> : null}</div>)}{!items.length && <p className="muted pad">No activity yet.</p>}</div></aside>;
}
export function UsersPanel({ id, onClose }: any) {
  const S = useQuiet(); const [members, setMembers] = useState<any[]>([]); useEffect(() => { api(`/murals/${id}/members`).then((d) => setMembers(d.members)); }, []);
  const online = S.users; const off = members.filter((m) => !online.find((u: any) => u.id === m.id));
  return <aside className="panel"><div className="panel-head"><h3>Users</h3><button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="X" /></button></div><div className="panel-body">
    <div className="sec-label">Online ({online.length})</div>{online.map((u: any) => <div key={u.cid} className="user-row"><Avatar u={u} ring /><div className="grow"><b>{u.name}{u.cid === S.you?.cid ? ' (you)' : ''}</b><span className="muted small">{u.guest ? 'Visitor' : ROLE_LABEL[u.role]}</span></div>
      {u.cid !== S.you?.cid && <button className="btn sm" onClick={() => useE.setState({ following: S.following === u.cid ? null : u.cid })}>{S.following === u.cid ? 'Stop following' : 'Follow'}</button>}</div>)}
    {off.length > 0 && <div className="sec-label">Offline</div>}{off.map((m) => <div key={m.id} className="user-row"><Avatar u={{ name: m.name, color: '#9a9db0', avatar: m.avatar }} /><div className="grow"><b>{m.name}</b><span className="muted small">{ROLE_LABEL[m.role]}</span></div></div>)}
    <label className="check mt"><input type="checkbox" checked={S.hideCursors} onChange={(e) => useE.setState({ hideCursors: e.target.checked })} />Hide other people’s cursors</label>
    {S.fac() && <label className="check"><input type="checkbox" checked={!!S.state.hideCursors} onChange={(e) => S.send({ t: 'state', hideCursors: e.target.checked })} />Hide cursors for everyone (participants)</label>}
    {!S.fac() && S.state.hideCursors && <p className="muted small">A facilitator has hidden cursors for participants.</p>}</div></aside>;
}
export function FindBar({ onClose }: any) {
  const S = useQuiet(); const [i, setI] = useState(0); const q = S.findQ.trim().toLowerCase();
  const hits = useMemo(() => (Object.values(S.objects) as any[]).filter((o) => q && ((o.text || '') + ' ' + (o.title || '') + ' ' + (o.name || '') + ' ' + (o.cells ? o.cells.flat().join(' ') : '') + ' ' + (o.color || '')).toLowerCase().includes(q)), [q, S.objects]);
  const go = (n: number) => { if (!hits.length) return; const k = (n + hits.length) % hits.length; setI(k); S.select([hits[k].id]); S.zoomTo(objBounds(hits[k], S.objects), 220); };
  useEffect(() => { setI(0); }, [q]);
  return <div className="find-bar" onPointerDown={(e) => e.stopPropagation()}><Icon name="Search" size={16} /><input autoFocus placeholder="Find text in this mural" value={S.findQ} onChange={(e) => useE.setState({ findQ: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') go(i + (e.shiftKey ? -1 : 1)); if (e.key === 'Escape') onClose(); }} />
    <span className="muted small">{q ? (hits.length ? `${Math.min(i + 1, hits.length)} / ${hits.length}` : 'No results') : ''}</span>
    <span className="swatches">{Object.entries(STICKY).slice(0, 8).map(([k, v]) => <button key={k} title={'Find ' + k + ' sticky notes'} style={{ background: v }} className={S.findQ === v ? 'on' : ''} onClick={() => useE.setState({ findQ: S.findQ === v ? '' : v })} />)}</span>
    <button className="icon-btn sm" title="Previous result (Shift+Enter)" onClick={() => go(i - 1)}><Icon name="ChevronUp" size={16} /></button><button className="icon-btn sm" title="Next result (Enter)" onClick={() => go(i + 1)}><Icon name="ChevronDown" size={16} /></button><button className="icon-btn sm" title="Close" onClick={onClose}><Icon name="X" size={16} /></button></div>;
}
const MAC = /Mac/i.test(navigator.platform); const C = MAC ? '⌘' : 'Ctrl';
export const SHORTCUT_GROUPS: [string, [string, string][]][] = [
  ['General', [['Undo', C + '+Z'], ['Redo', C + '+Shift+Z'], ['Copy / Cut / Paste', C + '+C / X / V'], ['Duplicate', C + '+D'], ['Select all', C + '+A'], ['Select all incl. locked', C + '+Shift+A'], ['Group', C + '+G'], ['Ungroup', C + '+Shift+G'], ['Bring forward / Send backward', C + '+] / ['], ['Lock / Unlock', C + '+Shift+L'], ['Delete', 'Delete / Backspace'], ['Deselect', 'Esc'], ['Move selection', 'Arrow keys (Shift = faster)'], ['Duplicate while dragging', 'Alt+drag'], ['Override auto-align', C + ' (hold while dragging)'], ['Soft line break', 'Shift+Enter']]],
  ['Navigation', [['Pan', 'Space+drag / middle mouse'], ['Zoom in / out', 'Z / Alt+Z (hold) or scroll'], ['Zoom to selection', 'Alt+2'], ['Fit all content', 'Alt+1 or ' + C + '+0'], ['Actual size (100%)', C + '+Alt+0'], ['Find in mural', C + '+F'], ['Next / previous result', 'Enter / Shift+Enter']]],
  ['Adding objects', [['Sticky note 3×3', C + '+Alt+N'], ['Sticky note 5×3', C + '+Alt+M'], ['Circle sticky note', C + '+Alt+X'], ['Next sticky (while editing)', 'Tab'], ['Title', C + '+Alt+H'], ['Text box', C + '+Alt+T'], ['Rectangle', C + '+Alt+R'], ['Oval', C + '+Alt+O'], ['Line', C + '+Alt+L'], ['Connector', C + '+Alt+C'], ['Upload image', C + '+Alt+U'], ['Draw mode', 'D'], ['Comment', 'C']]],
  ['Presentation & facilitation', [['Next / previous frame', 'Arrow keys'], ['Laser pointer (facilitator)', 'Hold H, or Facilitate menu (Esc ends)'], ['Show this list', '? (Shift+/)']]],
];
export function ShortcutsModal({ onClose }: any) {
  return <Modal title="Keyboard shortcuts" onClose={onClose} wide><div className="keys-grid">{SHORTCUT_GROUPS.map(([g, rows]) => <section key={g}><h4>{g}</h4><table><tbody>{rows.map(([a, k]) => <tr key={a}><td>{a}</td><td><kbd>{k}</kbd></td></tr>)}</tbody></table></section>)}</div></Modal>;
}

/* ---------------- Left toolbar flyouts ---------------- */
export function IconsPanel({ onPick, onClose }: any) {
  const [q, setQ] = useState(''); const [names, setNames] = useState<string[]>([]); useEffect(() => { loadAllIcons().then((ic) => setNames(Object.keys(ic))); }, []);
  const list = useMemo(() => { const s = q.toLowerCase().replace(/\s+/g, ''); return (s ? names.filter((n) => n.toLowerCase().includes(s)) : names.slice(0, 300)).slice(0, 240); }, [q, names]);
  return <div className="flyout wide"><div className="flyout-head"><b>Icons</b><button className="icon-btn sm" onClick={onClose}><Icon name="X" size={15} /></button></div><div className="search-box"><Icon name="Search" size={15} /><input autoFocus placeholder="Search icons" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="icon-grid">{list.map((n) => <button key={n} title={n.replace(/([A-Z])/g, ' $1').trim()} onClick={() => onPick(n)}><Icon name={n} size={22} /></button>)}{!list.length && <span className="muted pad">{names.length ? 'No icons found' : 'Loading icons…'}</span>}</div></div>;
}
export function ShapesPanel({ onClose }: any) {
  const S = useQuiet(); const [q, setQ] = useState(''); const pick = (shape: string) => { useE.setState({ tool: 'shape', toolOpts: { ...S.toolOpts, shape } }); onClose(); };
  const conns = [['straight', 'Straight connector', 'Slash'], ['elbow', 'Elbow connector', 'CornerDownRight'], ['curved', 'Curved connector', 'Spline']]; const f = (l: string) => l.toLowerCase().includes(q.toLowerCase());
  return <div className="flyout wide"><div className="flyout-head"><b>Shapes & diagramming</b><button className="icon-btn sm" onClick={onClose}><Icon name="X" size={15} /></button></div><div className="search-box"><Icon name="Search" size={15} /><input autoFocus placeholder="Search shapes and connectors" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="sec-label">Connectors</div><div className="shape-grid">{conns.filter(([, l]) => f(l)).map(([k, l, ic]) => <button key={k} title={l} onClick={() => { useE.setState({ tool: 'connector', toolOpts: { ...S.toolOpts, connector: k } }); onClose(); }}><Icon name={ic} size={22} /></button>)}{f('Line') && <button title="Line (Ctrl+Alt+L)" onClick={() => { useE.setState({ tool: 'line' }); onClose(); }}><Icon name="Minus" size={22} /></button>}</div>
    <div className="sec-label">Shapes</div><div className="shape-grid">{Object.entries(SHAPES).filter(([, s]) => f(s.label)).map(([k, s]) => <button key={k} title={s.label} onClick={() => pick(k)}><svg viewBox="0 0 100 100" width="26" height="26"><path d={s.d} fill="#fff" stroke="#20233a" strokeWidth="6" strokeLinejoin="round" /></svg></button>)}</div></div>;
}
export function AreasPanel({ onClose }: any) {
  const S = useQuiet(); const place = (kind: string) => { useE.setState({ tool: 'area', toolOpts: { ...S.toolOpts, areaKind: kind } }); onClose(); };
  const frame = (name: string) => { const c = S.viewCenter(); const objs: any[] = []; const area = (x: number, y: number, w: number, h: number, title: string) => objs.push(S.mk('area', { ...defaults('area'), x, y, w, h, title, z: S.minZ() - objs.length })); const x0 = Math.round(c.x - 500), y0 = Math.round(c.y - 300);
    if (name === 'matrix') { ['', '', '', ''].forEach((_, i) => area(x0 + (i % 2) * 520, y0 + Math.floor(i / 2) * 400, 500, 380, ['High / High', 'Low / High', 'High / Low', 'Low / Low'][i])); }
    if (name === 'columns') ['To do', 'Doing', 'Done'].forEach((t, i) => area(x0 + i * 420, y0, 400, 700, t));
    if (name === 'timeline') ['Past', 'Present', 'Future'].forEach((t, i) => area(x0 + i * 620, y0, 600, 360, t));
    if (name === 'venn') { const a = S.mk('shape', { ...defaults('shape', { shape: 'ellipse' }), x: x0, y: y0, w: 420, h: 420, fill: 'rgba(62,99,221,.25)', text: 'A', z: S.nextZ() }), b = S.mk('shape', { ...defaults('shape', { shape: 'ellipse' }), x: x0 + 300, y: y0, w: 420, h: 420, fill: 'rgba(229,72,77,.25)', text: 'B', z: S.nextZ() + 1 }); objs.push(a, b); }
    S.commit(objs.map((obj) => ({ op: 'add', obj }))); S.select(objs.map((o) => o.id)); onClose(); };
  const items: any[] = [['Freeform area', 'Group content freely', () => place('freeform'), 'Square'], ['Grid area', 'Content snaps into a grid', () => place('grid'), 'Grid3x3'], ['2×2 matrix', 'Four quadrants', () => frame('matrix'), 'LayoutGrid'], ['Columns', 'Three columns', () => frame('columns'), 'Columns3'], ['Timeline', 'Past, present, future', () => frame('timeline'), 'GanttChart'], ['Venn diagram', 'Two overlapping circles', () => frame('venn'), 'Circle']];
  return <div className="flyout"><div className="flyout-head"><b>Frameworks & areas</b><button className="icon-btn sm" onClick={onClose}><Icon name="X" size={15} /></button></div>{items.map(([l, d, f, ic]) => <button key={l} className="fly-item" onClick={f}><Icon name={ic} size={20} /><span><b>{l}</b><small>{d}</small></span></button>)}</div>;
}
export function LibraryPanel({ onClose }: any) {
  const S = useQuiet(); const [items, setItems] = useState<any[]>([]); const load = () => api('/library').then((d) => setItems(d.items)); useEffect(() => { load(); }, []);
  return <div className="flyout"><div className="flyout-head"><b>Content library</b><button className="icon-btn sm" onClick={onClose}><Icon name="X" size={15} /></button></div>
    <button className="fly-item" disabled={!S.sel.length} onClick={async () => { const objs = S.sel.map((i: string) => S.objects[i]).filter(Boolean); const name = prompt('Name for the saved content', (objs[0]?.text || objs[0]?.title || 'Saved content').slice(0, 30)); if (name) { await api('/library', { body: { name, objects: objs } }); load(); S.toastMsg('Saved to content library'); } }}><Icon name="BookmarkPlus" size={20} /><span><b>Save selection</b><small>{S.sel.length ? `${S.sel.length} object(s) selected` : 'Select objects first'}</small></span></button>
    {items.map((it) => <div key={it.id} className="fly-item"><button className="grow lib" onClick={() => { S.pasteObjs(it.data, S.viewCenter()); onClose(); }}><Icon name="Bookmark" size={18} /><span><b>{it.name}</b><small>{it.data.length} object(s) · click to insert</small></span></button><button className="icon-btn sm" title="Remove from library" onClick={async () => { await api('/library/' + it.id, { method: 'DELETE' }); load(); }}><Icon name="Trash2" size={14} /></button></div>)}
    {!items.length && <p className="muted pad small">Your saved content appears here and is available in every mural.</p>}</div>;
}

/* ---------------- minimap + confetti ---------------- */
export function Minimap() {
  // content layer depends on objects only; just the viewport rectangle follows the camera
  const objects = useE((s: any) => s.objects); const v = useE((s: any) => s.view);
  const el = document.getElementById('viewport'); const W = el?.clientWidth || 800, H = el?.clientHeight || 600;
  const vr = { x: -v.x / v.z, y: -v.y / v.z, w: W / v.z, h: H / v.z };
  const geo = useMemo(() => { const objs = Object.values(objects) as any[]; const b = objs.length ? unionBounds(objs, objects) : null; return b; }, [objects]);
  const b = geo || vr; const pad = Math.max(b.w, b.h) * 0.08; const bx = b.x - pad, by = b.y - pad, bw = b.w + 2 * pad, bh = b.h + 2 * pad;
  const sc = Math.min(168 / bw, 104 / bh); const ox = (168 - bw * sc) / 2, oy = (104 - bh * sc) / 2; const T = (x: number, y: number) => [(x - bx) * sc + ox, (y - by) * sc + oy];
  const layer = useMemo(() => (Object.values(objects) as any[]).filter((o) => !['connector', 'draw'].includes(o.type)).map((o) => { const [x, y] = T(o.x, o.y); return <rect key={o.id} x={x} y={y} width={Math.max(1.5, o.w * sc)} height={Math.max(1.5, o.h * sc)} fill={o.type === 'sticky' ? o.color : o.type === 'area' ? 'none' : '#9aa0b8'} stroke={o.type === 'area' ? '#b8bccc' : 'none'} strokeWidth=".6" />; }), [objects, sc, bx, by]);
  const nav = (e: React.PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(); const wx = (e.clientX - r.left - ox) / sc + bx, wy = (e.clientY - r.top - oy) / sc + by; const z = useE.getState().view.z; useE.setState({ view: { z, x: W / 2 - wx * z, y: H / 2 - wy * z } }); };
  const [vx, vy] = T(vr.x, vr.y);
  return <svg className="minimap" width="168" height="104" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); nav(e); }} onPointerMove={(e) => e.buttons === 1 && nav(e)}><rect width="168" height="104" fill="#f6f7fb" />
    <g>{layer}</g>
    <svg x={0} y={0} width={168} height={104} overflow="hidden"><rect x={vx} y={vy} width={vr.w * sc} height={vr.h * sc} fill="rgba(47,107,255,.08)" stroke="#2f6bff" strokeWidth="1.5" /></svg></svg>;
}
export function Confetti() {
  const n = useE((s: any) => s.fxCelebrate); const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (!n) return; const c = ref.current!; c.width = innerWidth; c.height = innerHeight; const g = c.getContext('2d')!; const cols = ['#ff6b6b', '#ffd54a', '#4dd0e1', '#7c4dff', '#66bb6a', '#ff8a65']; const ps = Array.from({ length: 180 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 5, r: Math.random() * 6, s: 6 + Math.random() * 8, col: cols[(Math.random() * cols.length) | 0] })); let t = 0, raf = 0;
    const loop = () => { g.clearRect(0, 0, c.width, c.height); for (const p of ps) { p.x += p.vx; p.y += p.vy; p.r += 0.15; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.col; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); } if (++t < 200) raf = requestAnimationFrame(loop); else g.clearRect(0, 0, c.width, c.height); }; loop(); return () => cancelAnimationFrame(raf); }, [n]);
  return <canvas ref={ref} className="confetti" />;
}
