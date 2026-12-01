import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, go } from '../api';
import { Icon, Avatar, Modal, Menu, ago, useToast, squareAvatar } from '../ui';
import { Brand } from './Auth';

export function Thumb({ id, updated }: any) { return <img className="thumb-img" loading="lazy" src={`/api/murals/${id}/thumb.svg?v=${updated}`} alt="" />; }

export function TemplatePicker({ onPick, onClose, title = 'Choose a template' }: any) {
  const [tpls, setTpls] = useState<any[]>([]); const [cat, setCat] = useState('All'); const [q, setQ] = useState('');
  useEffect(() => { api('/templates').then((d) => setTpls(d.templates)); }, []);
  const cats = ['All', ...Array.from(new Set(tpls.map((t) => t.cat)))];
  const list = tpls.filter((t) => (cat === 'All' || t.cat === cat) && (!q || (t.name + t.desc).toLowerCase().includes(q.toLowerCase())));
  return <Modal title={title} onClose={onClose} wide cls="tpl-modal"><div className="tpl-layout"><aside>{cats.map((c) => <button key={c} className={'side-link' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}</aside>
    <div className="tpl-main"><div className="search-box"><Icon name="Search" size={16} /><input placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="tpl-grid">{list.map((t) => <button key={t.id} className="tpl-card" onClick={() => onPick(t)}><div className="tpl-art"><Icon name={t.icon || 'layout'} size={40} stroke={1.4} /></div><b>{t.name}</b><span className="muted small">{t.desc}</span></button>)}{!list.length && <p className="muted">No templates found.</p>}</div></div></div></Modal>;
}

export default function Dashboard({ me, path, onLogout, setMe }: any) {
  const [workspaces, setWs] = useState<any[]>([]); const [wsId, setWsId] = useState(localStorage.getItem('nm_ws') || '');
  const [rooms, setRooms] = useState<any[]>([]); const [murals, setMurals] = useState<any[]>([]); const [recent, setRecent] = useState<any[]>([]);
  const [modal, setModal] = useState<any>(null); const [menu, setMenu] = useState<any>(null); const [toast, show] = useToast();
  const [q, setQ] = useState(''); const [sres, setSres] = useState<any>(null); const searchRef = useRef<HTMLInputElement>(null); const [drawer, setDrawer] = useState(false);
  const p = path.split('?')[0]; const view = p === '/' ? 'home' : p.split('/')[1]; const roomId = p.startsWith('/rooms/') ? p.split('/')[2] : null;
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const loadWs = () => api('/workspaces').then((d) => { setWs(d.workspaces); if (!d.workspaces.find((w: any) => w.id === wsId) && d.workspaces[0]) setWsId(d.workspaces[0].id); });
  useEffect(() => { loadWs(); }, []);
  useEffect(() => { if (ws) { localStorage.setItem('nm_ws', ws.id); api(`/workspaces/${ws.id}/rooms`).then((d) => setRooms(d.rooms)); } }, [ws?.id]);
  const load = () => { if (!ws) return; const f = view === 'recent' ? 'recent' : view === 'starred' ? 'starred' : view === 'trash' ? 'trash' : ''; api(`/murals?ws=${ws.id}${roomId ? '&room=' + roomId : ''}${f ? '&filter=' + f : ''}`).then((d) => setMurals(d.murals)); if (view === 'home') api('/murals?filter=recent').then((d) => setRecent(d.murals.slice(0, 6))); };
  useEffect(load, [ws?.id, p]); useEffect(() => setDrawer(false), [p]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  useEffect(() => { if (!q) return setSres(null); const t = setTimeout(() => api('/search?q=' + encodeURIComponent(q)).then(setSres), 180); return () => clearTimeout(t); }, [q]);
  const create = async (tpl?: any, title?: string) => { const d = await api('/murals', { body: { wsId: ws.id, roomId, template: tpl?.id, title: title || tpl?.name } }); go('/m/' + d.id); };
  const rename = async (m: any) => { const t = prompt('Rename mural', m.title); if (t) { try { await api('/murals/' + m.id, { method: 'PATCH', body: { title: t } }); load(); } catch (e: any) { show(e.message, 'err'); } } };
  const act = async (m: any, a: string, extra?: any) => {
    try {
      if (a === 'star') await api('/murals/' + m.id, { method: 'PATCH', body: { starred: !m.starred } });
      if (a === 'dup') { const d = await api(`/murals/${m.id}/duplicate`, { body: {} }); show('Mural duplicated'); }
      if (a === 'del') { if (!confirm(`Move “${m.title}” to trash?`)) return; await api('/murals/' + m.id, { method: 'DELETE' }); show('Moved to trash'); }
      if (a === 'restore') await api(`/murals/${m.id}/restore`, { body: {} });
      if (a === 'purge') { if (!confirm('Delete permanently? This cannot be undone.')) return; await api(`/murals/${m.id}?permanent=1`, { method: 'DELETE' }); }
      if (a === 'move') await api('/murals/' + m.id, { method: 'PATCH', body: { roomId: extra } });
      if (a === 'copylink') { await navigator.clipboard?.writeText(location.origin + '/m/' + m.id); show('Link copied'); }
      load();
    } catch (e: any) { show(e.message, 'err'); }
  };
  const cardMenu = (e: any, m: any) => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: Math.min(r.left, innerWidth - 230), y: r.bottom + 4, m }); };
  const Card = ({ m }: any) => <div className="card" tabIndex={0} onClick={() => !m.deleted && go('/m/' + m.id)} onContextMenu={(e) => cardMenu(e, m)} onKeyDown={(e) => e.key === 'Enter' && go('/m/' + m.id)}>
    <div className="card-thumb"><Thumb id={m.id} updated={m.updated} /><button className={'star' + (m.starred ? ' on' : '')} title={m.starred ? 'Remove from starred' : 'Add to starred'} onClick={(e) => { e.stopPropagation(); act(m, 'star'); }}><Icon name="Star" size={16} /></button></div>
    <div className="card-info"><div><b className="ellip">{m.title}</b><span className="muted small">{m.deleted ? 'In trash' : 'Edited ' + ago(m.updated)}{m.creator ? ' · ' + m.creator : ''}</span></div><button className="icon-btn" title="More actions" aria-label="More actions" onClick={(e) => cardMenu(e, m)}><Icon name="MoreHorizontal" /></button></div></div>;
  const heading = { home: 'Home', recent: 'Recent', starred: 'Starred', murals: 'All murals', rooms: rooms.find((r) => r.id === roomId)?.name || 'Rooms', templates: 'Templates', trash: 'Trash' }[view as string] || 'Home';
  const [tplList, setTplList] = useState<any[]>([]); useEffect(() => { if (view === 'home' || view === 'templates') api('/templates').then((d) => setTplList(d.templates)); }, [view]);
  const NavLink = ({ to, icon, label, on }: any) => <a className={'side-link' + (on ? ' on' : '')} href={to} onClick={(e) => { e.preventDefault(); go(to); }}><Icon name={icon} size={17} /><span>{label}</span></a>;
  return <div className="dash">
    {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
    <aside className={'side' + (drawer ? ' open' : '')} aria-label="Navigation">
      <div className="side-top"><a href="/" onClick={(e) => { e.preventDefault(); go('/'); }}><Brand /></a></div>
      <button className="ws-switch" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, ws: true }); }} title="Switch workspace"><span className="ws-dot">{ws?.name?.[0]}</span><span className="ellip">{ws?.name}</span><Icon name="ChevronsUpDown" size={14} /></button>
      <button className="btn primary wide" onClick={() => setModal('new')}><Icon name="Plus" size={16} />Create new mural</button>
      <nav>
        <NavLink to="/" icon="House" label="Home" on={view === 'home'} /><NavLink to="/recent" icon="Clock" label="Recent" on={view === 'recent'} /><NavLink to="/starred" icon="Star" label="Starred" on={view === 'starred'} />
        <div className="side-sec"><span>Rooms</span><button className="icon-btn sm" title="New room" aria-label="New room" onClick={() => setModal('room')}><Icon name="Plus" size={14} /></button></div>
        {rooms.map((r) => <NavLink key={r.id} to={'/rooms/' + r.id} icon={r.private ? 'Lock' : 'Hash'} label={r.name} on={roomId === r.id} />)}
        <div className="side-sec"><span>Library</span></div>
        <NavLink to="/murals" icon="LayoutGrid" label="All murals" on={view === 'murals'} /><NavLink to="/templates" icon="LayoutTemplate" label="Templates" on={view === 'templates'} /><NavLink to="/trash" icon="Trash2" label="Trash" on={view === 'trash'} />
      </nav>
      <div className="side-bottom">
        <button className="side-link" onClick={() => setModal('members')}><Icon name="UserPlus" size={17} /><span>Invite people</span></button>
        {me.isAdmin && <NavLink to="/admin" icon="Shield" label="Admin" />}
        <button className="user-chip" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.top - 150, user: true }); }}><Avatar u={me} /><span className="ellip">{me.name}</span><Icon name="ChevronUp" size={14} /></button>
      </div>
    </aside>
    <main className="dash-main">
      <header className="dash-head"><button className="icon-btn burger" aria-label="Open navigation" aria-expanded={drawer} onClick={() => setDrawer(true)}><Icon name="Menu" size={22} /></button><h1>{heading}</h1>
        <div className="search-wrap"><div className="search-box"><Icon name="Search" size={16} /><input ref={searchRef} placeholder="Search murals and rooms (Ctrl+K)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {sres && <div className="search-res">{sres.murals.map((m: any) => <a key={m.id} href={'/m/' + m.id} onClick={(e) => { e.preventDefault(); go('/m/' + m.id); }}><Icon name="LayoutDashboard" size={15} />{m.title}</a>)}{sres.rooms.map((r: any) => <a key={r.id} href={'/rooms/' + r.id} onClick={(e) => { e.preventDefault(); setQ(''); go('/rooms/' + r.id); }}><Icon name="Hash" size={15} />{r.name}</a>)}{!sres.murals.length && !sres.rooms.length && <span className="muted pad">No results</span>}</div>}</div>
      </header>
      {view === 'home' && <>
        {recent.length > 0 && <section><h2>Recently opened murals</h2><div className="grid">{recent.map((m) => <Card key={m.id} m={m} />)}</div></section>}
        <section><h2>Start from a template</h2><div className="tpl-row">{tplList.slice(0, 8).map((t) => <button key={t.id} className="tpl-chip" onClick={() => create(t)}><Icon name={t.icon} size={22} /><b>{t.name}</b><span className="muted small">{t.cat}</span></button>)}<button className="tpl-chip more" onClick={() => go('/templates')}>Browse all templates<Icon name="ArrowRight" size={16} /></button></div></section>
        <section><h2>Murals in {ws?.name}</h2>{murals.length ? <div className="grid">{murals.map((m) => <Card key={m.id} m={m} />)}</div> : <Empty onNew={() => setModal('new')} />}</section></>}
      {view === 'templates' && <section><div className="tpl-grid page">{tplList.map((t) => <div key={t.id} className="tpl-wrap"><button className="tpl-card" onClick={() => create(t)}><div className="tpl-art"><Icon name={t.icon} size={40} stroke={1.4} /></div><b>{t.name}</b><span className="muted small">{t.cat} · {t.desc}</span></button>
        {t.custom && <button className="icon-btn sm tpl-del" title="Delete template" aria-label={'Delete template ' + t.name} onClick={async () => { if (!confirm(`Delete the template “${t.name}”?`)) return; try { await api('/templates/' + t.id, { method: 'DELETE' }); show('Template deleted'); api('/templates').then((d) => setTplList(d.templates)); } catch (e: any) { show(e.message, 'err'); } }}><Icon name="Trash2" size={14} /></button>}</div>)}</div></section>}
      {['recent', 'starred', 'murals', 'rooms', 'trash'].includes(view) && <section>{view === 'rooms' && roomId && <div className="room-bar"><button className="btn" onClick={() => setModal({ room: rooms.find((r) => r.id === roomId) })}><Icon name="Settings" size={15} />Room settings</button></div>}
        {murals.length ? <div className="grid">{murals.map((m) => <Card key={m.id} m={m} />)}</div> : view === 'trash' ? <p className="muted">Trash is empty.</p> : <Empty onNew={() => setModal('new')} />}</section>}
    </main>
    {menu && <Menu onClose={() => setMenu(null)} style={{ left: menu.x, top: menu.y }} items={
      menu.m ? (menu.m.deleted ? [{ label: 'Restore', icon: 'Undo2', onClick: () => act(menu.m, 'restore') }, { label: 'Delete permanently', icon: 'Trash2', danger: true, onClick: () => act(menu.m, 'purge') }] :
        [{ label: 'Open', icon: 'ExternalLink', onClick: () => go('/m/' + menu.m.id) }, { label: 'Open in new tab', icon: 'SquareArrowOutUpRight', onClick: () => window.open('/m/' + menu.m.id) }, { divider: true }, { label: 'Rename', icon: 'Pencil', onClick: () => rename(menu.m), disabled: !['owner', 'facilitator'].includes(menu.m.role) }, { label: menu.m.starred ? 'Remove from starred' : 'Add to starred', icon: 'Star', onClick: () => act(menu.m, 'star') }, { label: 'Copy link', icon: 'Link', onClick: () => act(menu.m, 'copylink') }, { label: 'Make a copy', icon: 'Copy', onClick: () => act(menu.m, 'dup') },
          { label: 'Move to room', icon: 'FolderInput', disabled: menu.m.role !== 'owner', sub: [{ label: '— No room —', onClick: () => act(menu.m, 'move', null), checked: !menu.m.roomId }, ...rooms.map((r) => ({ label: r.name, checked: menu.m.roomId === r.id, onClick: () => act(menu.m, 'move', r.id) }))] },
          { divider: true }, { label: 'Move to trash', icon: 'Trash2', danger: true, disabled: menu.m.role !== 'owner', onClick: () => act(menu.m, 'del') }]) :
      menu.ws ? [...workspaces.map((w) => ({ label: w.name, checked: w.id === ws?.id, onClick: () => { setWsId(w.id); go('/'); } })), { divider: true }, { label: 'Create workspace…', icon: 'Plus', onClick: async () => { const n = prompt('Workspace name'); if (n) { const d = await api('/workspaces', { body: { name: n } }); await loadWs(); setWsId(d.id); } } }] :
      [{ label: 'Profile & password', icon: 'UserCog', onClick: () => setModal('profile') }, { label: 'Keyboard shortcuts', icon: 'Keyboard', onClick: () => setModal('keys') }, { divider: true }, { label: 'Log out', icon: 'LogOut', onClick: async () => { await api('/auth/logout', { body: {} }); onLogout(); go('/login'); } }]} />}
    {modal === 'new' && <Modal title="Create new mural" onClose={() => setModal(null)} wide><div className="new-opts"><button className="tpl-card" onClick={() => create()}><div className="tpl-art"><Icon name="Plus" size={40} stroke={1.4} /></div><b>Blank mural</b><span className="muted small">Start with an empty canvas</span></button><button className="tpl-card" onClick={() => setModal('tpl')}><div className="tpl-art"><Icon name="LayoutTemplate" size={40} stroke={1.4} /></div><b>From a template</b><span className="muted small">Brainstorm, retro, kanban and more</span></button></div></Modal>}
    {modal === 'tpl' && <TemplatePicker onClose={() => setModal(null)} onPick={(t: any) => create(t)} />}
    {modal === 'room' && <RoomModal ws={ws} onClose={() => setModal(null)} onDone={(id: string) => { setModal(null); api(`/workspaces/${ws.id}/rooms`).then((d) => { setRooms(d.rooms); go('/rooms/' + id); }); }} />}
    {modal?.room && <RoomSettings room={modal.room} onClose={() => setModal(null)} onDone={() => { setModal(null); api(`/workspaces/${ws.id}/rooms`).then((d) => setRooms(d.rooms)); }} />}
    {modal === 'members' && <MembersModal ws={ws} me={me} onClose={() => setModal(null)} />}
    {modal === 'profile' && <ProfileModal me={me} setMe={setMe} onClose={() => setModal(null)} />}
    {modal === 'keys' && <Modal title="Keyboard shortcuts" onClose={() => setModal(null)}><p>Dashboard: <kbd>Ctrl</kbd>+<kbd>K</kbd> search murals and rooms. Open a mural and press <kbd>?</kbd> for the full editor list.</p></Modal>}
    {toast}
  </div>;
}
function Empty({ onNew }: any) { return <div className="empty"><Icon name="LayoutDashboard" size={44} stroke={1.2} /><h3>No murals here yet</h3><p className="muted">Create your first mural to get started.</p><button className="btn primary" onClick={onNew}>Create new mural</button></div>; }
function RoomModal({ ws, onClose, onDone }: any) {
  const [name, setName] = useState(''); const [priv, setPriv] = useState(false);
  return <Modal title="Create a room" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name} onClick={async () => { const d = await api(`/workspaces/${ws.id}/rooms`, { body: { name, private: priv } }); onDone(d.id); }}>Create room</button></>}>
    <label>Room name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Product team" /></label>
    <label className="check"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />Private room – only invited members can see it</label></Modal>;
}
function RoomSettings({ room, onClose, onDone }: any) {
  const [name, setName] = useState(room.name); const [email, setEmail] = useState(''); const [err, setErr] = useState('');
  return <Modal title="Room settings" onClose={onClose} footer={<><button className="btn danger" onClick={async () => { if (confirm('Delete room? Murals stay in the workspace.')) { await api('/rooms/' + room.id, { method: 'DELETE' }); onDone(); go('/murals'); } }}>Delete room</button><button className="btn primary" onClick={async () => { await api('/rooms/' + room.id, { method: 'PATCH', body: { name } }); onDone(); }}>Save</button></>}>
    <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
    {room.private && <><h4>Members</h4><ul className="list">{room.members.map((m: any) => <li key={m.id}>{m.name}</li>)}</ul><div className="row"><input placeholder="Add member by email" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn" onClick={async () => { try { await api('/rooms/' + room.id, { method: 'PATCH', body: { addMember: email } }); onDone(); } catch (e: any) { setErr(e.message); } }}>Add</button></div>{err && <div className="err">{err}</div>}</>}</Modal>;
}
function MembersModal({ ws, me, onClose }: any) {
  const [members, setMembers] = useState<any[]>([]); const [email, setEmail] = useState(''); const [link, setLink] = useState(''); const [err, setErr] = useState('');
  const load = () => api(`/workspaces/${ws.id}/members`).then((d) => setMembers(d.members)); useEffect(() => { load(); }, []);
  const canManage = ['owner', 'admin'].includes(ws.role) || me.isAdmin;
  return <Modal title={`Members of ${ws.name}`} onClose={onClose}>
    <ul className="list">{members.map((m) => <li key={m.id}><Avatar u={m} size={26} /><span className="grow"><b>{m.name}</b><span className="muted small"> {m.email}</span></span><span className="pill">{m.role}</span>{canManage && m.role !== 'owner' && <button className="icon-btn" title="Remove" onClick={async () => { await api(`/workspaces/${ws.id}/members/${m.id}`, { method: 'DELETE' }); load(); }}><Icon name="X" size={15} /></button>}</li>)}</ul>
    {canManage ? <><h4>Add existing user</h4><div className="row"><input placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn" onClick={async () => { setErr(''); try { await api(`/workspaces/${ws.id}/members`, { body: { email } }); setEmail(''); load(); } catch (e: any) { setErr(e.message); } }}>Add</button></div>
      <h4>Invite a new person</h4><p className="muted small">Registration is invitation-only. The link is valid for 7 days and works once.</p><button className="btn" onClick={async () => { const d = await api('/invites', { body: { workspaceId: ws.id } }); setLink(location.origin + d.path); }}><Icon name="Link" size={15} />Create invitation link</button>
      {link && <div className="row mt"><input readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></div>}</> : <p className="muted">Only workspace owners and admins can add people.</p>}
    {err && <div className="err">{err}</div>}</Modal>;
}
function ProfileModal({ me, setMe, onClose }: any) {
  const [name, setName] = useState(me.name); const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [msg, setMsg] = useState('');
  return <Modal title="Profile" onClose={onClose} footer={<button className="btn primary" onClick={async () => { try { const d = await api('/me', { method: 'PATCH', body: { name, password: pw || undefined, currentPassword: cur } }); setMe(d.user); setMsg('Saved'); setCur(''); setPw(''); } catch (e: any) { setMsg(e.message); } }}>Save</button>}>
    <div className="ava-edit"><Avatar u={me} size={72} /><div className="ava-actions"><b>Profile picture</b><span className="muted small">Shown on your cursor, in user lists, comments and the dashboard. Cropped to a square.</span>
      <div className="row"><label className="btn"><Icon name="Upload" size={15} />Upload picture<input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" hidden aria-label="Upload profile picture" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setMsg(''); try { const blob = await squareAvatar(f); const r = await fetch('/api/me/avatar', { method: 'POST', headers: { 'x-openmoral': '1', 'content-type': 'image/png' }, body: blob, credentials: 'same-origin' }); const d = await r.json(); if (!r.ok) throw new Error(d.error); setMe(d.user); setMsg('Profile picture updated'); } catch (err: any) { setMsg(err.message); } }} /></label>
        {me.avatar && <button className="btn" onClick={async () => { const d = await api('/me/avatar', { method: 'DELETE' }); setMe(d.user); setMsg('Profile picture removed'); }}>Remove</button>}</div></div></div>
    <label>Display name<input value={name} onChange={(e) => setName(e.target.value)} /></label><label>Current password<input type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></label><label>New password (optional)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} /></label>{msg && <div className="muted">{msg}</div>}</Modal>;
}
