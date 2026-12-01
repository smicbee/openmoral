import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { rid } from '../api';
import { STICKY, objBounds, unionBounds } from './geometry';
import { mmSubtree } from './mindmap';

export type Obj = any;
const clone = (o: any) => JSON.parse(JSON.stringify(o));
let ws: WebSocket | null = null, reconnectT: any = null, outQ: any[] = [], liveBuf: Record<string, any> = {}, liveT: any = null, muralId = '', opN = 0, retries = 0;
let laserSent = 0, laserFlush: any = null, laserPending: { x: number; y: number } | null = null;
const LASER_MS = 1100;
// Local and remote laser points share one trail. laser-end must not delete it: the stroke fades by age.
function addLaser(set: any, get: any, cid: string, x: number, y: number, color?: string) {
  if (!cid) return;
  const now = Date.now(); const l = get().lasers; const cur = l[cid] || { pts: [], color };
  const last = cur.pts[cur.pts.length - 1];
  if (last && now - last.t < 12 && Math.hypot(last.x - x, last.y - y) < 1) return;
  const pts = [...cur.pts, { x, y, t: now }].filter((p) => now - p.t < LASER_MS).slice(-80);
  set({ lasers: { ...l, [cid]: { color: color || cur.color, pts } } });
}
// ops sent but not yet acknowledged by the server; re-sent after a reconnect so nothing is lost on a flaky network
let pending: { n: number; ops: any[] }[] = [];
// fields of our own not-yet-acknowledged (or still buffered) changes, per object id; '*' = whole object (add/del)
function pendingFields() {
  const f: Record<string, Set<string>> = {}; const mark = (id: string, k: string) => (f[id] ||= new Set()).add(k);
  for (const p of pending) for (const op of p.ops) { if (op.op === 'set') Object.keys(op.patch || {}).forEach((k) => mark(op.id, k)); else if (op.op === 'add') mark(op.obj.id, '*add'); else if (op.op === 'del') mark(op.id, '*del'); }
  for (const [id, patch] of Object.entries(liveBuf)) Object.keys(patch as any).forEach((k) => mark(id, k));
  return f;
}
function shadow(ops: any[]) {
  if (!pending.length && !Object.keys(liveBuf).length) return ops; const f = pendingFields(); const cur = useE.getState().objects; const out: any[] = [];
  for (const op of ops) {
    const id = op.op === 'add' ? op.obj?.id : op.id; const mine = f[id]; if (!mine) { out.push(op); continue; }
    if (op.op === 'set') { if (mine.has('*add')) continue; const patch: any = {}; for (const k of Object.keys(op.patch || {})) if (!mine.has(k)) patch[k] = op.patch[k]; if (Object.keys(patch).length) out.push({ ...op, patch }); }
    else if (op.op === 'add') { if (mine.has('*del')) continue; const o = { ...op.obj }; const c = cur[id]; if (c) for (const k of mine) if (!k.startsWith('*')) { if (c[k] === undefined) delete o[k]; else o[k] = c[k]; } out.push({ ...op, obj: o }); }
    else if (op.op === 'del') { if (mine.has('*add')) continue; out.push(op); }
    else out.push(op);
  }
  return out;
}
// read-only embeds have no session cookie: uploads are fetched with the share token instead
let embedToken = '';
export const safeSrc = (u: any) => (typeof u === 'string' && /^(\/uploads\/[\w-]+\/[\w.-]+|data:image\/(png|jpeg|gif|webp);base64,)/.test(u) ? (embedToken && u.startsWith('/uploads/') ? u + '?et=' + encodeURIComponent(embedToken) : u) : '');

export const useE = create<any>((set, get) => ({
  status: 'connecting', you: null, role: 'viewer', title: '', objects: {} as Record<string, Obj>, comments: [], sessions: [], state: { outline: [] }, timer: null, timerSkew: 0, users: [], cursors: {} as any, views: {} as any,
  sel: [] as string[], tool: 'select', toolOpts: { stickyColor: 'yellow', stickyShape: 'square', textKind: 'textbox', shape: 'rect', draw: { mode: 'pen', color: '#20233a', width: 4 }, connector: 'straight', icon: 'star' }, editing: null as string | null,
  view: { x: 0, y: 0, z: 1 }, undoS: [] as any[], redoS: [], following: null as string | null, control: false, hideCursors: false, scrollMode: localStorage.getItem('nm_scroll') || 'zoom',
  fxCelebrate: 0, laser: false, lasers: {} as any, reactions: [] as any[], banner: null as any, toast: null as any, votingUi: null as any, commentDraft: null as any, openComment: null as string | null, panel: null as string | null, flash: [] as string[], findQ: '', clipboard: [] as any[], snap: true, gridSnap: localStorage.getItem('nm_grid') === '1', presenting: false, presentIdx: 0, denied: null as any,
  fac: () => ['facilitator', 'owner'].includes(get().role),
  canEdit: () => get().role !== 'viewer',
  // locked objects (and facilitator-locked ones for participants) cannot be moved, edited or deleted
  frozen: (o: any) => !!o && (!!o.locked || (!!o.flock && !get().fac())),
  // a facilitator hid this tool from participants (Customize toolbar): its shortcuts and gestures are off too
  toolHidden: (id: string) => !get().fac() && (get().state.toolbarHidden || []).includes(id),
  setLaser(on: boolean) {
    const next = !!on; if (next && !get().fac()) return;
    document.body.classList.toggle('laser-on', next);
    if (next === !!get().laser) return;
    if (!next) { clearTimeout(laserFlush); laserFlush = null; laserPending = null; }
    set({ laser: next, ...(next ? { sel: [] } : {}) });
    if (!next) get().send({ t: 'fx', kind: 'laser-end' });
  },
  laserAt(x: number, y: number) {
    const g = get(); if (!g.laser || !g.you) return;
    addLaser(set, get, g.you.cid, x, y, g.you.color);
    const emit = (px: number, py: number) => { laserSent = Date.now(); laserPending = null; get().send({ t: 'fx', kind: 'laser', x: Math.round(px), y: Math.round(py) }); };
    if (Date.now() - laserSent >= 50) emit(x, y);
    else { laserPending = { x, y }; if (!laserFlush) laserFlush = setTimeout(() => { laserFlush = null; const p = laserPending; if (!get().laser || !p) return; emit(p.x, p.y); }, 55); }
  },

  /* ---- connection ---- */
  connect(id: string, embed = '') {
    muralId = id; embedToken = embed; const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'; const s = new WebSocket(embed ? `${proto}://${location.host}/ws?embed=${encodeURIComponent(embed)}` : `${proto}://${location.host}/ws?mural=${id}`); ws = s;
      s.onopen = () => { retries = 0; set({ status: 'live' }); };
      s.onmessage = (ev) => get().onMsg(JSON.parse(ev.data));
      s.onclose = async (e) => {
        if (ws !== s) return;
        if (!embed && e.code === 1006 && !get().you) return set({ status: 'denied' }); // never got in
        set({ status: 'reconnecting' });
        // kicked or lost connection: check whether we still have access before retrying
        try { const r = await fetch(embed ? '/api/embed/' + encodeURIComponent(embed) : '/api/murals/' + id, { credentials: 'same-origin' }); if (ws !== s) return; if ([401, 403, 404].includes(r.status)) return set({ status: 'denied' }); } catch {}
        retries++; reconnectT = setTimeout(open, Math.min(10000, 600 * 2 ** Math.min(retries, 4)) + Math.random() * 400);
      };
      s.onerror = () => {};
    }; open();
  },
  _drop() { ws?.close(4000, 'test drop'); }, // test hook: simulate a dropped connection
  disconnect() { clearTimeout(reconnectT); const s = ws; ws = null; pending = []; outQ = []; embedToken = ''; s?.close(); },
  send(m: any) {
    if (m.t === 'ops' && m.ops.length > 400) { for (let i = 0; i < m.ops.length; i += 400) get().send({ ...m, ops: m.ops.slice(i, i + 400) }); return; } // the server applies ≤ 500 ops per message
    if (m.t === 'ops') { m = { ...m, n: ++opN }; pending.push({ n: m.n, ops: m.ops }); if (pending.length > 2000) pending = pending.slice(-2000); } if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
  onMsg(m: any) {
    const g = get();
    switch (m.t) {
      case 'hello': {
        const objects: any = {}; for (const o of m.objects) objects[o.id] = o;
        set({ you: m.you, role: m.role, title: m.title, objects, comments: m.comments, sessions: m.sessions, state: m.state || { outline: [] }, timer: m.timer, timerSkew: Date.now() - m.now, users: m.users, status: 'live' });
        // re-apply and re-send everything the server has not acknowledged (ops are idempotent: add/set/del by id)
        const q = pending; pending = []; if (m.role !== 'viewer') for (const x of q) { g.applyLocal(x.ops); g.send({ t: 'ops', ops: x.ops }); } // rights revoked: drop local edits
        break; }
      case 'ack': pending = pending.filter((x) => x.n > (m.n || 0)); break;
      case 'ops': g.applyLocal(m.ops, true); break;
      case 'presence': set({ users: m.users }); break;
      case 'gone': { const c = { ...get().cursors }; delete c[m.cid]; set({ cursors: c }); if (get().following === m.cid) set({ following: null }); break; }
      case 'cursor': set({ cursors: { ...get().cursors, [m.cid]: { x: m.x, y: m.y, t: Date.now(), tool: m.tool } } }); break;
      case 'view': { if (get().following === m.cid) set({ view: m.v }); set({ views: { ...get().views, [m.cid]: m.v } }); break; }
      case 'meta': set({ title: m.title }); break;
      case 'state': set({ state: m.state }); break;
      case 'timer': set({ timer: m.timer, timerSkew: Date.now() - m.now }); break;
      case 'comment': {
        if (m.action === 'add') set({ comments: [...get().comments, m.comment] });
        else if (m.action === 'resolve') set({ comments: get().comments.map((c: any) => (c.id === m.id || c.parent === m.id ? { ...c, resolved: m.resolved } : c)) });
        else if (m.action === 'edit') set({ comments: get().comments.map((c: any) => (c.id === m.id ? { ...c, text: m.text } : c)) });
        else if (m.action === 'delete') set({ comments: get().comments.filter((c: any) => c.id !== m.id && c.parent !== m.id) });
        break; }
      case 'vote': {
        const ss = get().sessions.slice(); const i = ss.findIndex((s: any) => s.id === m.session.id); const prev = i >= 0 ? ss[i] : null;
        if (i >= 0) ss[i] = m.session; else ss.push(m.session); set({ sessions: ss });
        if (!prev && m.session.status === 'active') set({ votingUi: { modal: true, id: m.session.id } });
        if (prev?.status === 'active' && m.session.status === 'ended') set({ toast: { msg: `Voting session “${m.session.name}” ended`, kind: 'info' }, panel: get().panel, votingUi: { results: m.session.id } });
        break; }
      case 'voteDeleted': set({ sessions: get().sessions.filter((s: any) => !m.ids.includes(s.id)) }); break;
      case 'fx': {
        if (m.kind === 'celebrate') set({ fxCelebrate: get().fxCelebrate + 1, toast: { msg: `${m.from} is celebrating! 🎉` } });
        else if (m.kind === 'react') set({ reactions: [...get().reactions, { id: rid(), emoji: m.emoji, x: m.x, y: m.y, from: m.from, t: Date.now() }].slice(-40) });
        else if (m.kind === 'laser') addLaser(set, get, m.cid, +m.x || 0, +m.y || 0, m.color);
        else if (m.kind === 'laser-end') { /* points fade out by age; deleting here made the trail vanish */ }
        else if (m.kind === 'summon') { set({ view: m.v, banner: { msg: `${m.from} summoned you`, t: Date.now() }, following: null }); setTimeout(() => get().banner && set({ banner: null }), 4000); }
        else if (m.kind === 'control') { if (m.on) set({ following: m.cid, banner: { msg: `${m.from} is guiding the group (taking control)`, keep: true, cid: m.cid }, control: false }); else { if (get().banner?.keep) set({ banner: null }); if (get().following === m.cid) set({ following: null }); } }
        break; }
      case 'denied': set({ toast: { msg: m.reason === 'view-only' ? 'You have view-only access.' : m.reason === 'locked' ? 'Some objects are locked.' : m.reason, kind: 'err' } }); break;
      case 'error': set({ toast: { msg: m.error, kind: 'err' } }); break;
      case 'throttled': // server-side rate limit: slow down; dropped edits are re-sent later (ops are idempotent)
        if (m.kind === 'ops') { set({ toast: { msg: 'You are making changes very fast – syncing them a little slower.', kind: 'info', t: Date.now() } }); if (m.dropped) setTimeout(() => { const q = pending; pending = []; for (const x of q) get().send({ t: 'ops', ops: x.ops }); }, 2000); }
        break;
    }
  },

  /* ---- ops ---- */
  applyLocal(ops: any[], remote = false) {
    const objects = { ...get().objects }; let sel = get().sel;
    // Convergence: the server applies ops in arrival order and acks ours on the same socket. A remote op that arrives
    // while one of our ops on the same field is still unacknowledged (or still buffered) was applied by the server
    // *before* ours, so ours wins on the server – keep our value instead of the remote one.
    if (remote) ops = shadow(ops);
    for (const op of ops) {
      if (op.op === 'add') objects[op.obj.id] = op.obj;
      else if (op.op === 'set') { if (objects[op.id]) { const o = { ...objects[op.id], ...op.patch }; for (const k of Object.keys(o)) if (o[k] === null) delete o[k]; objects[op.id] = o; } }
      else if (op.op === 'del') { delete objects[op.id]; if (sel.includes(op.id)) sel = sel.filter((x) => x !== op.id); }
    }
    set({ objects, sel });
  },
  commit(ops: any[], opts: any = {}) {
    if (!get().canEdit() || !ops.length) return;
    const objs = get().objects; const inv: any[] = [];
    for (const op of ops) {
      if (op.op === 'add') inv.unshift({ op: 'del', id: op.obj.id });
      else if (op.op === 'del' && objs[op.id]) inv.unshift({ op: 'add', obj: clone(objs[op.id]) });
      else if (op.op === 'set' && objs[op.id]) { const p: any = {}; for (const k of Object.keys(op.patch)) p[k] = objs[op.id][k] === undefined ? null : clone(objs[op.id][k]); inv.unshift({ op: 'set', id: op.id, patch: p }); }
    }
    get().applyLocal(ops); get().send({ t: 'ops', ops });
    if (opts.undo !== false) set({ undoS: [...get().undoS.slice(-100), { undo: inv, redo: clone(ops) }], redoS: [] });
  },
  // live (non-undoable) set during drags, throttled
  live(id: string, patch: any) { get().applyLocal([{ op: 'set', id, patch }]); liveBuf[id] = { ...(liveBuf[id] || {}), ...patch }; if (!liveT) liveT = setTimeout(() => { const ops = Object.entries(liveBuf).map(([id, patch]) => ({ op: 'set', id, patch })); liveBuf = {}; liveT = null; get().send({ t: 'ops', ops }); }, 45); },
  flushLive() { if (liveT) { clearTimeout(liveT); const ops = Object.entries(liveBuf).map(([id, patch]) => ({ op: 'set', id, patch })); liveBuf = {}; liveT = null; if (ops.length) get().send({ t: 'ops', ops }); } },
  snapshot(ids: string[]) { const o = get().objects; const s: any = {}; for (const id of ids) if (o[id]) s[id] = clone(o[id]); return s; },
  finish(before: any) { // push undo entry for changes since snapshot
    get().flushLive(); const o = get().objects; const undo: any[] = [], redo: any[] = [];
    for (const id of Object.keys(before)) { const a = o[id]; if (!a) continue; const pb: any = {}, pa: any = {}; for (const k of new Set([...Object.keys(before[id]), ...Object.keys(a)])) if (JSON.stringify(before[id][k]) !== JSON.stringify(a[k])) { pb[k] = before[id][k] === undefined ? null : before[id][k]; pa[k] = a[k] === undefined ? null : a[k]; } if (Object.keys(pa).length) { undo.push({ op: 'set', id, patch: pb }); redo.push({ op: 'set', id, patch: pa }); } }
    if (undo.length) set({ undoS: [...get().undoS.slice(-100), { undo, redo }], redoS: [] });
  },
  undo() { const s = get().undoS; const e = s[s.length - 1]; if (!e) return; set({ undoS: s.slice(0, -1), redoS: [...get().redoS, e] }); const ops = e.undo.map(clone); get().applyLocal(ops); get().send({ t: 'ops', ops }); },
  redo() { const s = get().redoS; const e = s[s.length - 1]; if (!e) return; set({ redoS: s.slice(0, -1), undoS: [...get().undoS, e] }); const ops = e.redo.map(clone); get().applyLocal(ops); get().send({ t: 'ops', ops }); },

  /* ---- helpers ---- */
  nextZ() { const z = Object.values(get().objects).map((o: any) => o.z || 0); return (z.length ? Math.max(...z) : 0) + 1; },
  minZ() { const z = Object.values(get().objects).map((o: any) => o.z || 0); return (z.length ? Math.min(...z) : 0) - 1; },
  mk(type: string, props: any) { return { id: rid(), type, x: 0, y: 0, w: 100, h: 100, rot: 0, z: get().nextZ(), ...props }; },
  viewCenter() { const { x, y, z } = get().view; const el = document.getElementById('viewport'); const r = el?.getBoundingClientRect(); return { x: ((r?.width || 800) / 2 - x) / z, y: ((r?.height || 600) / 2 - y) / z }; },
  toWorld(cx: number, cy: number) { const { x, y, z } = get().view; const r = document.getElementById('viewport')!.getBoundingClientRect(); return { x: (cx - r.left - x) / z, y: (cy - r.top - y) / z }; },
  zoomTo(rect: any, pad = 80) {
    const el = document.getElementById('viewport'); if (!el || !rect) return; let W = el.clientWidth; const H = el.clientHeight;
    // a side panel (outline, comments, …) floats over the right edge of the canvas: fit the target into the part left of it
    const vr = el.getBoundingClientRect(), pr = document.querySelector('aside.panel')?.getBoundingClientRect();
    if (pr && pr.width && pr.left > vr.left + vr.width * 0.4 && pr.left < vr.right) W = pr.left - vr.left;
    const z = Math.max(0.05, Math.min(2, Math.min((W - pad * 2) / Math.max(rect.w, 1), (H - pad * 2) / Math.max(rect.h, 1)))); set({ view: { z, x: W / 2 - (rect.x + rect.w / 2) * z, y: H / 2 - (rect.y + rect.h / 2) * z } });
  },
  fitAll() { const o = Object.values(get().objects); if (!o.length) return set({ view: { x: 0, y: 0, z: 1 } }); get().zoomTo(unionBounds(o, get().objects)); },
  fitSel() { const { sel, objects } = get(); const l = sel.map((i: string) => objects[i]).filter(Boolean); if (l.length) get().zoomTo(unionBounds(l, objects)); },
  zoomBy(f: number, cx?: number, cy?: number) { const el = document.getElementById('viewport')!; const { x, y, z } = get().view; const nz = Math.min(4, Math.max(0.03, z * f)); const px = cx ?? el.clientWidth / 2, py = cy ?? el.clientHeight / 2; set({ view: { z: nz, x: px - ((px - x) / z) * nz, y: py - ((py - y) / z) * nz } }); },
  toastMsg(msg: string, kind = 'info') { set({ toast: { msg, kind, t: Date.now() } }); },
  select(ids: string[]) { set({ sel: ids }); },
  groupOf(id: string) { const o = get().objects[id]; if (!o?.grp) return [id]; return Object.values(get().objects).filter((x: any) => x.grp === o.grp).map((x: any) => x.id); },
  // copy/paste
  copy(cut = false) { const { sel, objects } = get(); if (!sel.length) return; const ids = new Set<string>(); sel.forEach((i: string) => get().groupOf(i).forEach((g) => ids.add(g))); const list = [...ids].map((i) => clone(objects[i])).filter(Boolean); set({ clipboard: list }); try { navigator.clipboard?.writeText('openmoral:' + JSON.stringify(list).slice(0, 200000)); } catch {} if (cut) get().deleteSel(); },
  pasteObjs(list: any[], at?: { x: number; y: number }, offset = 30) {
    if (!list.length) return; const map: Record<string, string> = {}, gmap: Record<string, string> = {}; list.forEach((o) => (map[o.id] = rid()));
    const b = unionBounds(list.filter((o: any) => o.type !== 'connector'), Object.fromEntries(list.map((o: any) => [o.id, o]))) || { x: 0, y: 0, w: 0, h: 0 };
    const dx = at ? at.x - (b.x + b.w / 2) : offset, dy = at ? at.y - (b.y + b.h / 2) : offset; let z = get().nextZ();
    const cur = get().objects; const src = (id: string) => list.find((x) => x.id === id) || cur[id];
    // mind-map edges need both ends; other connectors whose end was not copied keep a free end where that object was
    const keep = list.filter((o) => !(o.type === 'connector' && o.mm === 'edge' && !(map[o.a?.id] && map[o.b?.id])));
    const out = keep.map((o) => { const n = clone(o); n.id = map[o.id]; n.z = z++; delete n.priv; delete n.flock;
      if (n.type === 'connector') { for (const k of ['a', 'b']) { if (n[k].id && map[n[k].id]) n[k].id = map[n[k].id]; else if (n[k].id) { const s = src(n[k].id); n[k] = s ? { x: s.x + s.w / 2 + dx, y: s.y + s.h / 2 + dy } : { x: b.x + b.w / 2 + dx, y: b.y + b.h / 2 + dy }; } else { n[k].x += dx; n[k].y += dy; } } }
      else { n.x += dx; n.y += dy; }
      if (n.mm === 'root' || n.mm === 'node') { if (n.mmParent && map[n.mmParent]) n.mmParent = map[n.mmParent]; else { delete n.mmParent; n.mm = 'root'; n.mmDepth = 0; } } // a copy never points into the original map
      if (n.grp) n.grp = gmap[n.grp] || (gmap[n.grp] = rid()); return n; });
    const byId: any = Object.fromEntries(out.map((n) => [n.id, n])); for (const n of out) if (n.mm === 'root' || n.mm === 'node') { let r = n, g = 0; while (r.mmParent && byId[r.mmParent] && g++ < 50) r = byId[r.mmParent]; n.mmRoot = r.id; }
    get().commit(out.map((obj) => ({ op: 'add', obj }))); set({ sel: out.map((o) => o.id) }); return out;
  },
  deleteSel() {
    const { sel, objects } = get(); const ids = new Set<string>(); sel.forEach((i: string) => get().groupOf(i).forEach((g) => ids.add(g))); mmSubtree([...ids], objects).forEach((i) => ids.add(i));
    for (const c of Object.values(objects) as any[]) if (c.mm === 'edge' && ((c.a.id && ids.has(c.a.id)) || (c.b.id && ids.has(c.b.id)))) ids.add(c.id);
    const kept = [...ids].filter((id) => get().frozen(objects[id])); kept.forEach((id) => ids.delete(id)); // locked objects stay
    const ops: any[] = []; for (const id of ids) if (objects[id]) ops.push({ op: 'del', id });
    for (const c of Object.values(objects) as any[]) if (c.type === 'connector' && !ids.has(c.id) && !get().frozen(c) && ((c.a.id && ids.has(c.a.id)) || (c.b.id && ids.has(c.b.id)))) { const patch: any = {}; if (c.a.id && ids.has(c.a.id)) patch.a = await_geom(c.a.id, objects); if (c.b.id && ids.has(c.b.id)) patch.b = await_geom(c.b.id, objects); ops.unshift({ op: 'set', id: c.id, patch }); }
    get().commit(ops); set({ sel: kept }); if (kept.length) get().toastMsg('Locked objects cannot be deleted. Unlock them first.', 'err');
  },
}));
// Subscribe to the store without the high-frequency presence fields (remote cursors, lasers, reactions,
// remote viewports). Components using this hook do not re-render when someone else moves the mouse.
const NOISY = new Set(['cursors', 'lasers', 'reactions', 'views']);
const quiet = (s: any) => { const o: any = {}; for (const k in s) if (!NOISY.has(k)) o[k] = s[k]; return o; };
export const useQuiet = (): any => useE(useShallow(quiet));
// additionally ignores the viewport (pan/zoom): for chrome that does not depend on the camera
const STILL = new Set([...NOISY, 'view']);
const still = (s: any) => { const o: any = {}; for (const k in s) if (!STILL.has(k)) o[k] = s[k]; return o; };
export const useStill = (): any => useE(useShallow(still));
function await_geom(id: string, objects: any) { const o = objects[id]; return { x: o.x + o.w / 2, y: o.y + o.h / 2 }; }
export { objBounds, STICKY };
