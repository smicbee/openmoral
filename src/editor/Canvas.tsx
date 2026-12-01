import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useE, useQuiet, safeSrc } from './store';
import { SHAPES, STICKY, center, connGeom, headPath, objBounds, unionBounds, rectsHit, inside, fitFont, anchorPt } from './geometry';
import { Icon } from '../ui';
import { rid } from '../api';
import { RichEdit, RichText } from './rich';
import { addMindMapRoot, addMMChild } from './mindmap';

export const TEXT_DEF: any = { title: { fs: 48, w: 520, b: true }, heading: { fs: 32, w: 360, b: true }, paragraph: { fs: 20, w: 360, b: false }, textbox: { fs: 18, w: 240, b: false } };
export function defaults(type: string, o: any = {}) {
  const S = useE.getState(); const z = S.nextZ();
  switch (type) {
    case 'sticky': { const sh = o.shape || 'square'; return { type, w: sh === 'rect' ? 230 : 138, h: 138, color: STICKY[o.color] || o.color || STICKY.yellow, shape: sh, text: '', fs: 18, al: 'center', tc: '#20233a', z }; }
    case 'text': { const d = TEXT_DEF[o.kind || 'textbox']; return { type, kind: o.kind || 'textbox', w: d.w, h: Math.round(d.fs * 1.5), text: '', fs: d.fs, b: d.b, al: 'left', tc: '#20233a', z }; }
    case 'shape': return { type, shape: o.shape || 'rect', w: 160, h: 120, fill: '#ffffff', stroke: '#20233a', sw: 2, text: '', fs: 16, al: 'center', tc: '#20233a', z };
    case 'icon': return { type, name: o.name || 'Star', w: 64, h: 64, color: '#3E63DD', z };
    case 'area': return { type, kind: o.kind || 'freeform', w: 520, h: 360, title: 'Area', fill: '#F7F7FA', stroke: '#C9CBD6', sw: 2, tc: '#3b3d4f', cols: 3, rows: 3, z: S.minZ() };
    case 'table': return { type, rows: o.rows || 3, cols: o.cols || 3, w: (o.cols || 3) * 160, h: (o.rows || 3) * 52, cells: Array.from({ length: o.rows || 3 }, () => Array(o.cols || 3).fill('')), hdr: true, fill: '#ffffff', stroke: '#C9CBD6', fs: 16, z };
    case 'image': return { type, z, w: 300, h: 200 };
    case 'file': return { type, z, w: 240, h: 72 };
  }
  return { type, w: 100, h: 100, z };
}
export const TEXTY = new Set(['sticky', 'text', 'shape', 'area', 'table', 'connector']);
const ptDist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
export const GRID = 24;
const NOSNAP = new Set(['area', 'connector', 'draw']);
// Grid areas arrange objects dropped into them: the object takes the first free slot of the cell under its centre.
export function snapIntoGrids(ids: string[]) {
  const E = useE.getState(); const areas = (Object.values(E.objects) as any[]).filter((a) => a.type === 'area' && a.kind === 'grid' && a.snap !== false);
  if (!areas.length) return;
  for (const id of ids) { const o = useE.getState().objects[id]; const pos = gridSlot(o, ids); if (pos) E.live(id, pos); }
}
// first free slot of the grid-area cell under the object's centre (null if not over a snapping grid area)
export function gridSlot(o: any, ignore: string[] = []) {
  const E = useE.getState(); const areas = (Object.values(E.objects) as any[]).filter((a) => a.type === 'area' && a.kind === 'grid' && a.snap !== false); const ids = ignore; const id = o?.id;
  { if (!o || NOSNAP.has(o.type) || o.locked) return null;
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const a = areas.filter((g) => !ids.includes(g.id) && cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h).sort((p, q) => (q.z || 0) - (p.z || 0))[0]; if (!a) return null;
    const cols = a.cols || 3, rows = a.rows || 3, cw = a.w / cols, ch = a.h / rows; const c = Math.min(cols - 1, Math.floor((cx - a.x) / cw)), r = Math.min(rows - 1, Math.floor((cy - a.y) / ch));
    const cell = { x: a.x + c * cw, y: a.y + r * ch, w: cw, h: ch }; const pad = 10, gap = 8;
    const others = (Object.values(useE.getState().objects) as any[]).filter((x) => x.id !== id && !NOSNAP.has(x.type) && x.x + x.w / 2 >= cell.x && x.x + x.w / 2 <= cell.x + cell.w && x.y + x.h / 2 >= cell.y && x.y + x.h / 2 <= cell.y + cell.h);
    const free = (x: number, y: number) => others.every((q) => x + o.w <= q.x || q.x + q.w <= x || y + o.h <= q.y || q.y + q.h <= y);
    let pos: any = null;
    for (let y = cell.y + pad; y + o.h <= cell.y + cell.h - pad + 0.5 && !pos; y += o.h + gap) for (let x = cell.x + pad; x + o.w <= cell.x + cell.w - pad + 0.5; x += o.w + gap) if (free(x, y)) { pos = { x, y }; break; }
    if (!pos) pos = { x: cell.x + (cell.w - o.w) / 2, y: cell.y + (cell.h - o.h) / 2 };
    return { x: Math.round(pos.x), y: Math.round(pos.y) };
  }
}

function textStyle(o: any, extra: any = {}) { return { fontSize: o.fs, fontWeight: o.b ? 700 : 400, fontStyle: o.i ? 'italic' : 'normal', textDecoration: o.u ? 'underline' : 'none', textAlign: o.al || 'left', color: o.tc || '#20233a', ...extra } as React.CSSProperties; }

export function EditArea({ o, field = 'text', style, onDone, placeholder }: any) {
  const ref = useRef<HTMLTextAreaElement>(null); const E = useE.getState();
  // titles (e.g. the default “Area”) open fully selected, so typing replaces them; other fields keep the caret at the end
  useEffect(() => { const t = ref.current!; t.focus(); if (field === 'title') t.select(); else t.setSelectionRange(t.value.length, t.value.length); }, []);
  const [v, setV] = useState(o[field] || ''); const done = useRef(false);
  const finish = (val: string, next?: string) => { if (done.current) return; done.current = true; if (val !== (o[field] || '')) E.commit([{ op: 'set', id: o.id, patch: { [field]: val } }]); useE.setState({ editing: null }); onDone?.(val, next); };
  return <textarea ref={ref} className="edit-ta" value={v} placeholder={placeholder} style={style} spellCheck={false}
    onChange={(e) => { setV(e.target.value); if (o.type === 'text') { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; } }}
    onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onBlur={() => finish(v)}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') finish(v); else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && (o.type === 'sticky' || o.type === 'shape' || o.type === 'connector' || field === 'title' || field === 'label')) { e.preventDefault(); finish(v); }
      else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); finish(v); } else if (e.key === 'Tab' && o.type === 'sticky') { e.preventDefault(); finish(v, 'tab'); } }} />;
}

function ObjViewRaw({ o, editing, voteInfo, hl }: any) {
  const E = useE.getState();
  const base: React.CSSProperties = { left: o.x, top: o.y, width: o.w, height: o.h, transform: o.rot ? `rotate(${o.rot}deg)` : undefined, zIndex: Math.round(o.z || 0) + 1000 };
  let inner: any = null; let cls = 'obj t-' + o.type; if (o.locked || o.flock) cls += ' locked'; if (hl) cls += ' hl'; if (o._pv) cls += ' ai-pv';
  const bubble = voteInfo?.mine ? <div className="vote-bubble" data-vb={o.id} title="Click to remove your vote">{voteInfo.mine}</div> : voteInfo?.total != null ? <div className="vote-total" title="Total votes">{voteInfo.total}</div> : null;
  if (o.type === 'sticky') {
    const fs = fitFont(o.text, o.w, o.h, o.fs || 18);
    const react = o.reactions && Object.entries(o.reactions).filter(([, v]: any) => v.length);
    inner = <div className="sticky-in" style={{ background: o.color, borderRadius: o.shape === 'circle' ? '50%' : 3, border: o.border ? '2px solid rgba(0,0,0,.35)' : undefined }}>
      {editing ? <RichEdit o={o} style={textStyle({ ...o, fs }, { alignSelf: 'center' })} onDone={(v: string, next: string) => { if (next === 'tab') { const n = E.mk('sticky', { ...defaults('sticky', { color: Object.keys(STICKY).find((k) => STICKY[k] === o.color) || 'yellow', shape: o.shape }), x: o.x + o.w + 30, y: o.y, color: o.color }); E.commit([{ op: 'add', obj: n }]); E.select([n.id]); useE.setState({ editing: n.id }); } }} />
        : <RichText o={o} style={textStyle({ ...o, fs })} />}
      {o.tag && <span className="sticky-tag" title={'Tag: ' + o.tag}>{o.tag}</span>}
      {react && react.length > 0 && <div className="reacts">{react.map(([em, u]: any) => <button key={em} className={'react-chip' + (u.includes(E.you?.id) ? ' me' : '')} onPointerDown={(e) => e.stopPropagation()} onClick={() => E.send({ t: 'react', id: o.id, emoji: em })}>{em} {u.length}</button>)}</div>}</div>;
  } else if (o.type === 'text') {
    const lh = o.kind === 'emoji' ? 1.1 : 1.25;
    inner = editing ? <RichEdit o={o} style={textStyle(o, { lineHeight: lh })} /> : (o.text || o.html) ? <RichText o={o} style={textStyle(o, { lineHeight: lh, background: o.fill })} /> : <div className="txt" style={textStyle(o, { lineHeight: 1.25, background: o.fill })}><span className="ph">Type something…</span></div>;
  } else if (o.type === 'shape') {
    const sh = SHAPES[o.shape] || SHAPES.rect;
    inner = <><svg className="shape-svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d={sh.d} fill={o.fill === 'none' ? 'none' : o.fill} stroke={o.stroke} strokeWidth={o.sw} strokeDasharray={o.dash ? '8 6' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>
      <div className="shape-txt">{editing ? <RichEdit o={o} style={textStyle(o)} onDone={(v: string, next: string) => { if (o.mm && next === 'tab') addMMChild(o.id); else if (o.mm && next === 'enter' && v.trim()) addMMChild(o.id, true); }} /> : <RichText o={o} style={textStyle(o)} />}</div></>;
  } else if (o.type === 'icon') inner = <Icon name={o.name} size={Math.min(o.w, o.h)} color={o.color} stroke={1.6} />;
  else if (o.type === 'image') inner = <img src={safeSrc(o.src)} alt={o.alt || o.name || ''} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block', pointerEvents: 'none' }} />;
  else if (o.type === 'file') inner = <div className="file-card"><Icon name="FileText" size={28} /><div><b className="ellip">{o.name}</b><span className="muted small">{o.size ? Math.round(o.size / 1024) + ' KB' : ''} · double-click to open</span></div></div>;
  else if (o.type === 'draw') {
    const pts = o.pts || []; let d = ''; if (pts.length) { d = `M${pts[0][0]} ${pts[0][1]}`; for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; d += ` Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`; } if (pts.length > 1) d += ` L${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`; else d += ` l0.1 0.1`; }
    inner = <svg width={o.w} height={o.h} style={{ overflow: 'visible', position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}><path d={d} data-id={o.id} fill="none" stroke={o.color} strokeWidth={o.sw} strokeLinecap="round" strokeLinejoin="round" opacity={o.hl ? 0.45 : 1} style={{ pointerEvents: 'stroke' }} /></svg>;
  } else if (o.type === 'area') {
    inner = <>
      <div className="area-body" style={{ background: o.fill, border: `${o.sw}px solid ${o.stroke}` }}>
        {o.kind === 'grid' && <svg className="grid-lines" viewBox={`0 0 ${o.w} ${o.h}`} preserveAspectRatio="none">{Array.from({ length: (o.cols || 3) - 1 }, (_, i) => <line key={'c' + i} x1={((i + 1) * o.w) / o.cols} x2={((i + 1) * o.w) / o.cols} y1={0} y2={o.h} />)}{Array.from({ length: (o.rows || 3) - 1 }, (_, i) => <line key={'r' + i} y1={((i + 1) * o.h) / o.rows} y2={((i + 1) * o.h) / o.rows} x1={0} x2={o.w} />)}</svg>}</div>
      <div className="area-title" data-id={o.id} style={{ color: o.tc }}>{editing ? <EditArea o={o} field="title" style={{ fontSize: 20, fontWeight: 600, color: o.tc, height: 30, minWidth: 120 }} /> : (o.title || <span className="ph">Add title</span>)}</div>
      {['t', 'b', 'l', 'r'].map((s) => <div key={s} className={'area-edge ' + s} data-id={o.id} />)}</>;
  } else if (o.type === 'table') {
    inner = <TableView o={o} editing={editing} />;
  }
  // connector rendered separately
  return <div className={cls} data-id={o.type === 'area' || o.type === 'draw' ? undefined : o.id} data-type={o.type} style={base}>{inner}{bubble}{o.flock && <span className="lock-badge" title="Locked by facilitator"><Icon name="Lock" size={12} /></span>}{o.locked && !o.flock && <span className="lock-badge" title="Locked"><Icon name="Lock" size={12} /></span>}</div>;
}
const sameVote = (a: any, b: any) => a === b || (!!a && !!b && a.mine === b.mine && a.total === b.total);
// Objects only re-render when their own data, edit state, vote badge or highlight changes (not on pan/zoom/cursor moves).
const ObjView = React.memo(ObjViewRaw, (a: any, b: any) => a.o === b.o && a.editing === b.editing && a.hl === b.hl && sameVote(a.voteInfo, b.voteInfo));
function TableView({ o, editing }: any) {
  const E = useE.getState(); const [cells, setCells] = useState<string[][]>(o.cells);
  useEffect(() => setCells(o.cells), [o.cells]);
  const save = () => { if (JSON.stringify(cells) !== JSON.stringify(o.cells)) E.commit([{ op: 'set', id: o.id, patch: { cells } }]); };
  return <table className="tbl" style={{ borderColor: o.stroke, background: o.fill, fontSize: o.fs }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { save(); useE.setState({ editing: null }); } }}><tbody>{cells.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={o.hdr && i === 0 ? 'hdr' : ''} style={{ borderColor: o.stroke }}>{editing ? <input autoFocus={i === 0 && j === 0} value={c} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => { const n = cells.map((x) => x.slice()); n[i][j] = e.target.value; setCells(n); }} /> : c}</td>)}</tr>)}</tbody></table>;
}
function ConnViewRaw({ o, objs, editing }: any) {
  const g = useMemo(() => connGeom(o, objs), [o, o.a?.id && objs[o.a.id], o.b?.id && objs[o.b.id]]); const sw = o.sw || 3; const hs = 10 + sw * 2.5;
  const th = headPath(o.head, g.B, g.ub, hs), tt = headPath(o.tail, g.A, g.ua, hs);
  return <div className={'obj t-connector' + (o.locked || o.flock ? ' locked' : '')} style={{ left: 0, top: 0, width: 1, height: 1, zIndex: Math.round(o.z || 0) + 1000 }}>
    <svg style={{ overflow: 'visible', position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} width="1" height="1">
      <path d={g.d} data-id={o.id} fill="none" stroke="transparent" strokeWidth={Math.max(16, sw + 12)} style={{ pointerEvents: 'stroke' }} />
      <path d={g.d} fill="none" stroke={o.color || '#20233a'} strokeWidth={sw} strokeDasharray={o.dash ? `${sw * 3} ${sw * 2}` : undefined} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />
      {th && <path d={th.d} fill={th.fill ? o.color || '#20233a' : 'none'} stroke={o.color || '#20233a'} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />}
      {tt && <path d={tt.d} fill={tt.fill ? o.color || '#20233a' : 'none'} stroke={o.color || '#20233a'} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
    {(o.text || editing) && <div className="conn-label" data-id={o.id} style={{ left: g.mid.x, top: g.mid.y }}>{editing ? <EditArea o={o} field="text" style={{ fontSize: 14, textAlign: 'center', width: 140, height: 28, background: '#fff' }} /> : o.text}</div>}
  </div>;
}
// a connector depends on itself and on the two objects it is attached to
const ConnView = React.memo(ConnViewRaw, (a: any, b: any) => a.o === b.o && a.editing === b.editing && (!a.o.a?.id || a.objs[a.o.a.id] === b.objs[b.o.a.id]) && (!a.o.b?.id || a.objs[a.o.b.id] === b.objs[b.o.b.id]));

/* screen-space overlays: remote cursors, lasers, floating reactions, comment pins. Isolated so that
   high-frequency presence updates do not re-render the objects. */
const AVA = /^\/api\/avatars\/[\w-]+\.png\?v=[\w-]+$/;
const LASER_MS = 1100;
function LaserTrail({ cid, l, toScreen }: any) {
  const now = Date.now(); const pts = (l.pts || []).filter((p: any) => now - p.t < LASER_MS); if (!pts.length) return null;
  const color = l.color || '#ff2d55'; const segs: any[] = [];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t - pts[i - 1].t > 180) continue; // a pause or a new stroke must not draw a jump line
    const a = toScreen(pts[i - 1]), b = toScreen(pts[i]); const op = Math.max(0.05, 1 - (now - pts[i].t) / LASER_MS);
    segs.push(<line key={'g' + i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={11} strokeLinecap="round" opacity={op * 0.28} />);
    segs.push(<line key={'s' + i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={4.5} strokeLinecap="round" opacity={op * 0.92} />);
  }
  const head = toScreen(pts[pts.length - 1]); const hop = Math.max(0.05, 1 - (now - pts[pts.length - 1].t) / LASER_MS);
  return <svg className="laser" data-cid={cid}>{segs}<circle cx={head.x} cy={head.y} r={8} fill={color} opacity={hop} /></svg>;
}
function Overlay() {
  const S = useE(); const { users, cursors, you, lasers, comments, objects, view } = S; const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 80); return () => clearInterval(t); }, []);
  const z = view.z; const toScreen = (p: any) => ({ x: p.x * z + view.x, y: p.y * z + view.y });
  const threads = comments.filter((x: any) => !x.parent);
  return <div className="overlay">
      {!(S.hideCursors || (S.state.hideCursors && !S.fac())) && Object.entries(cursors).map(([cid, c]: any) => { const u = users.find((x: any) => x.cid === cid); if (!u || cid === you?.cid || Date.now() - c.t > 20000) return null; const p = toScreen(c); return <div key={cid} className="cursor" data-cid={cid} style={{ transform: `translate(${p.x}px,${p.y}px)` }}><svg width="18" height="22" viewBox="0 0 18 22"><path d="M1 1 L1 17 L5.5 13 L9 21 L12 19.5 L8.5 12 L14 12Z" fill={u.color} stroke="#fff" strokeWidth="1.3" /></svg>{AVA.test(u.avatar || '') && <img className="cur-ava" src={u.avatar} alt="" />}<span style={{ background: u.color }}>{u.name}</span></div>; })}
      {Object.entries(lasers).map(([cid, l]: any) => <LaserTrail key={cid} cid={cid} l={l} toScreen={toScreen} />)}
      {S.reactions.filter((r: any) => Date.now() - r.t < 3500).map((r: any) => { const p = toScreen(r); return <div key={r.id} className="float-react" style={{ left: p.x, top: p.y }}>{r.emoji}<small>{r.from}</small></div>; })}
      {threads.filter((c: any) => !c.resolved || S.panel === 'comments').map((c: any) => { let pos = { x: c.x, y: c.y }; if (c.objId && objects[c.objId]) pos = { x: objects[c.objId].x + objects[c.objId].w, y: objects[c.objId].y }; const p = toScreen(pos); return <button key={c.id} className={'pin' + (c.resolved ? ' resolved' : '')} style={{ left: p.x, top: p.y }} title={c.userName + ': ' + c.text} onPointerDown={(e) => e.stopPropagation()} onClick={() => useE.setState({ openComment: c.id })}>{threads.indexOf(c) + 1}</button>; })}
    </div>;
}

// the object layer only re-renders when objects, edit state, votes or highlights change, never on pan/zoom
const WorldObjects = React.memo(function WorldObjects({ list, objects, editing, votes, hlSet }: any) {
  return <>{list.map((o: any) => o.type === 'connector' ? <ConnView key={o.id} o={o} objs={objects} editing={editing === o.id} /> : <ObjView key={o.id} o={o} editing={editing === o.id} voteInfo={votes[o.id] || null} hl={hlSet.has(o.id)} />)}</>;
});
function Canvas({ openCtx }: { openCtx: (x: number, y: number) => void }) {
  const S = useQuiet();
  const { objects, sel, tool, view, editing, you, sessions } = S;
  const vp = useRef<HTMLDivElement>(null); const drag = useRef<any>(null); const ptrs = useRef<Map<number, any>>(new Map()); const space = useRef(false);
  const [marquee, setMarquee] = useState<any>(null); const [guides, setGuides] = useState<any[]>([]); const [preview, setPreview] = useState<any>(null); const [, force] = useState(0); const [hoverId, setHoverId] = useState<string | null>(null);
  const list = useMemo(() => (Object.values(objects) as any[]).sort((a, b) => (a.z || 0) - (b.z || 0)), [objects]);
  const active = sessions.find((s: any) => s.status === 'active');
  const shown = S.votingUi?.show ? sessions.find((s: any) => s.id === S.votingUi.show) : null;
  const voting = active && S.votingUi?.begun === active.id;
  const eligible = (o: any) => { if (!active) return false; const map: any = { sticky: 'sticky', text: 'text', icon: 'icon', file: 'file', shape: 'shape', image: 'image', area: 'area' }; if (!active.types.includes(map[o.type])) return false; if (o.type === 'shape' && !o.text) return false; if (o.type === 'area' && !o.title) return false; if (active.area) { const a = active.area; if (!(o.x >= a.x - 1 && o.y >= a.y - 1 && o.x + o.w <= a.x + a.w + 1 && o.y + o.h <= a.y + a.h + 1)) return false; } return true; };
  // vote badges per object id (memoised so the object layer does not depend on the camera)
  const votes = useMemo(() => { const m: any = {}; if (shown?.results) for (const r of shown.results) m[r.id] = { total: r.n }; if (voting && active.mine) for (const [id, n] of Object.entries(active.mine)) if (n) m[id] = { mine: n }; return m; }, [voting, active, shown]);
  const find = S.findQ.trim().toLowerCase();
  const hlSet = useMemo(() => { if (!find) return new Set<string>(); const s = new Set<string>(); for (const o of list) { const t = ((o.text || '') + ' ' + (o.title || '') + ' ' + (o.name || '') + ' ' + (o.cells ? o.cells.flat().join(' ') : '') + ' ' + (o.color || '')).toLowerCase(); if (t.includes(find)) s.add(o.id); } return s; }, [find, list]);

  const hitObj = (x: number, y: number, ex?: string): string | null => {
    const els = document.elementsFromPoint(x, y); for (const el of els) { const d = (el as HTMLElement).closest?.('[data-id]') as HTMLElement | null; if (d && d.dataset.id !== ex) { const o = useE.getState().objects[d.dataset.id!]; if (o) return o.id; } } return null;
  };
  const hitAttachable = (x: number, y: number, ex?: string) => { const els = document.elementsFromPoint(x, y); for (const el of els) { const d = (el as HTMLElement).closest?.('[data-id]') as HTMLElement | null; const o = d && useE.getState().objects[d.dataset.id!]; if (o && o.id !== ex && !['connector', 'draw', 'area'].includes(o.type)) return o.id; } return null; };

  /* wheel + keyboard space */
  useEffect(() => {
    const el = vp.current!; const wheel = (e: WheelEvent) => { e.preventDefault(); const E = useE.getState(); if (e.ctrlKey || e.metaKey || E.scrollMode === 'zoom') { const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)); const r = el.getBoundingClientRect(); E.zoomBy(f, e.clientX - r.left, e.clientY - r.top); } else { const v = E.view; useE.setState({ view: { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY } }); } };
    el.addEventListener('wheel', wheel, { passive: false });
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !(e.target as HTMLElement).matches?.('input,textarea,[contenteditable]')) { space.current = true; el.classList.add('panning'); if (e.target === document.body) e.preventDefault(); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') { space.current = false; el.classList.remove('panning'); } };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { el.removeEventListener('wheel', wheel); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, []);
  const selectWithGroups = (ids: string[]) => { const E = useE.getState(); const s = new Set<string>(); ids.forEach((i) => E.groupOf(i).forEach((g) => s.add(g))); E.select([...s]); };
  const canMove = (o: any) => !o.locked && !(o.flock && !useE.getState().fac());

  const onDown = (e: React.PointerEvent) => {
    const E = useE.getState(); const el = vp.current!; if (e.button === 2) return;
    (e.target as HTMLElement).closest('.edit-ta,.tbl input') ? null : null;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; drag.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), v0: { ...E.view }, c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; return; }
    if (E.editing && !(e.target as HTMLElement).closest('.edit-ta')) { (document.activeElement as HTMLElement)?.blur?.(); }
    const w = E.toWorld(e.clientX, e.clientY); const tgt = e.target as HTMLElement;
    el.setPointerCapture(e.pointerId);
    if (e.button === 1 || space.current || E.tool === 'hand') { drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v0: { ...E.view } }; return; }
    if (E.laser) { E.laserAt(w.x, w.y); drag.current = { kind: 'laser' }; return; }
    if (E.presenting) return;
    const handle = tgt.closest('[data-handle]') as HTMLElement | null;
    if (handle && E.canEdit()) {
      const h = handle.dataset.handle!; const ids = E.sel;
      if (h === 'rot') { const o = E.objects[ids[0]]; drag.current = { kind: 'rotate', id: o.id, c: center(o), snap: E.snapshot([o.id]) }; return; }
      if (h === 'ca' || h === 'cb') { const c = E.objects[ids[0]]; drag.current = { kind: 'cend', id: c.id, end: h === 'ca' ? 'a' : 'b', snap: E.snapshot([c.id]) }; return; }
      if (h.startsWith('anchor-')) { const o = E.objects[ids[0]]; const side = h.slice(7); const c = E.mk('connector', { x: 0, y: 0, w: 0, h: 0, a: { id: o.id, anchor: side }, b: { x: w.x, y: w.y }, style: E.toolOpts.connector === 'line' ? 'straight' : E.toolOpts.connector, head: 'arrow', tail: 'none', color: '#20233a', sw: 3, dash: false }); E.commit([{ op: 'add', obj: c }]); E.select([c.id]); drag.current = { kind: 'cend', id: c.id, end: 'b', snap: E.snapshot([c.id]), fresh: true, from: o.id }; return; }
      const objs = ids.map((i: string) => E.objects[i]).filter(Boolean); drag.current = { kind: 'resize', h, snap: E.snapshot(ids), b0: unionBounds(objs, E.objects), w0: w, ids }; return;
    }
    if (tgt.closest('[data-vb]') && voting) { const id = (tgt.closest('[data-vb]') as HTMLElement).dataset.vb; E.send({ t: 'vote', action: 'cast', session: active.id, objId: id, delta: -1 }); return; }
    // tools
    if (['sticky', 'text', 'shape', 'icon', 'area', 'table', 'frame', 'mindmap'].includes(E.tool) && E.canEdit()) { drag.current = { kind: 'place', tool: E.tool, w0: w, sx: e.clientX, sy: e.clientY, moved: false }; return; }
    if (E.tool === 'connector' || E.tool === 'line') {
      if (!E.canEdit()) return; const from = hitAttachable(e.clientX, e.clientY);
      const c = E.mk('connector', { x: 0, y: 0, w: 0, h: 0, a: from ? { id: from, anchor: 'auto' } : { x: w.x, y: w.y }, b: { x: w.x, y: w.y }, style: E.tool === 'line' ? 'straight' : E.toolOpts.connector === 'line' ? 'straight' : E.toolOpts.connector, head: E.tool === 'line' ? 'none' : 'arrow', tail: 'none', color: '#20233a', sw: 3, dash: false });
      drag.current = { kind: 'newconn', c, from, w0: w }; setPreview(c); return;
    }
    if (E.tool === 'draw') { if (!E.canEdit()) return; if (E.toolOpts.draw.mode === 'eraser') { drag.current = { kind: 'erase', dels: new Set() }; eraseAt(e.clientX, e.clientY); return; } drag.current = { kind: 'draw', pts: [[w.x, w.y]] }; setPreview({ type: 'draw', pts: [[w.x, w.y]], ...E.toolOpts.draw, x: 0, y: 0 }); return; }
    if (E.tool === 'comment') { E.select([]); useE.setState({ commentDraft: { x: w.x, y: w.y }, tool: 'select' }); return; }
    // selection
    const hid = hitObj(e.clientX, e.clientY);
    if (hid) {
      const o = E.objects[hid];
      if (voting && eligible(o)) { E.send({ t: 'vote', action: 'cast', session: active.id, objId: hid, delta: e.shiftKey ? -1 : 1 }); return; }
      let ids = E.sel;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const g = E.groupOf(hid); ids = ids.includes(hid) ? ids.filter((i: string) => !g.includes(i)) : [...ids, ...g]; E.select(ids); drag.current = { kind: 'click' }; return; }
      if (!ids.includes(hid)) { selectWithGroups([hid]); ids = useE.getState().sel; }
      drag.current = { kind: 'move', w0: w, sx: e.clientX, sy: e.clientY, started: false, alt: e.altKey, ids, hid };
    } else {
      if (e.pointerType === 'touch') { drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v0: { ...E.view }, tap: true }; return; }
      if (!(e.shiftKey)) E.select([]); drag.current = { kind: 'marquee', w0: w, base: e.shiftKey ? E.sel : [], sx: e.clientX, sy: e.clientY };
    }
  };
  const eraseAt = (cx: number, cy: number) => { const E = useE.getState(); const els = document.elementsFromPoint(cx, cy); for (const el of els) { const d = (el as HTMLElement).closest?.('[data-id]') as HTMLElement | null; const o = d && E.objects[d.dataset.id!]; if (o && o.type === 'draw' && !drag.current.dels.has(o.id)) { drag.current.dels.add(o.id); E.commit([{ op: 'del', id: o.id }], { undo: true }); } } };

  const onMove = (e: React.PointerEvent) => {
    const E = useE.getState(); const d = drag.current;
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    const w = E.toWorld(e.clientX, e.clientY);
    // cursor broadcast
    const now = Date.now(); if (now - ((onMove as any)._t || 0) > 60) { (onMove as any)._t = now; E.send({ t: 'cursor', x: Math.round(w.x), y: Math.round(w.y) }); }
    if (E.laser) E.laserAt(w.x, w.y);
    if (d?.kind === 'laser') return;
    if (!d) return;
    if (d.kind === 'pinch') { if (ptrs.current.size < 2) return; const [a, b] = [...ptrs.current.values()]; const dist = Math.hypot(a.x - b.x, a.y - b.y); const f = dist / d.d0; const z = Math.min(4, Math.max(0.03, d.v0.z * f)); const r = vp.current!.getBoundingClientRect(); const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top; const c0 = { x: d.c0.x - r.left, y: d.c0.y - r.top }; useE.setState({ view: { z, x: cx - ((c0.x - d.v0.x) / d.v0.z) * z, y: cy - ((c0.y - d.v0.y) / d.v0.z) * z } }); return; }
    if (d.kind === 'pan') { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true; useE.setState({ view: { ...d.v0, x: d.v0.x + e.clientX - d.sx, y: d.v0.y + e.clientY - d.sy }, following: null }); return; }
    if (d.kind === 'marquee') { const r = { x: Math.min(d.w0.x, w.x), y: Math.min(d.w0.y, w.y), w: Math.abs(w.x - d.w0.x), h: Math.abs(w.y - d.w0.y) }; setMarquee(r); const ids = list.filter((o) => { if (o.priv && o.priv !== you?.id) return false; const b = objBounds(o, E.objects); return o.type === 'area' ? inside(b, r) : rectsHit(b, r); }).map((o) => o.id); selectWithGroups([...d.base, ...ids]); return; }
    if (d.kind === 'place') { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6) { d.moved = true; setPreview({ type: 'box', x: Math.min(d.w0.x, w.x), y: Math.min(d.w0.y, w.y), w: Math.abs(w.x - d.w0.x), h: Math.abs(w.y - d.w0.y) }); } return; }
    if (d.kind === 'draw') { d.pts.push([w.x, w.y]); setPreview({ type: 'draw', pts: d.pts.slice(), ...E.toolOpts.draw, x: 0, y: 0 }); return; }
    if (d.kind === 'erase') { eraseAt(e.clientX, e.clientY); return; }
    if (d.kind === 'newconn') { const to = hitAttachable(e.clientX, e.clientY, d.from); const c = { ...d.c, b: to ? { id: to, anchor: 'auto' } : { x: w.x, y: w.y } }; d.c = c; setPreview(c); setHoverId(to); return; }
    if (d.kind === 'cend') { const to = hitAttachable(e.clientX, e.clientY, d.id); const ep = to ? { id: to, anchor: 'auto' } : { x: w.x, y: w.y }; E.live(d.id, { [d.end]: ep }); setHoverId(to); return; }
    if (d.kind === 'rotate') { let a = (Math.atan2(w.y - d.c.y, w.x - d.c.x) * 180) / Math.PI + 90; if (e.shiftKey) a = Math.round(a / 15) * 15; E.live(d.id, { rot: Math.round(((a % 360) + 360) % 360) }); return; }
    if (d.kind === 'resize') { doResize(d, w, e.shiftKey); return; }
    if (d.kind === 'move') {
      if (!d.started) { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return; d.started = true;
        let ids = d.ids.filter((i: string) => E.objects[i]); if (!E.canEdit()) { drag.current = null; return; }
        if (d.alt) { const cl = E.pasteObjs(ids.map((i: string) => E.objects[i]), undefined, 0); if (cl) { ids = cl.map((o: any) => o.id); } }
        const F = useE.getState(); // fresh state: Alt-drag copies were just added
        ids = ids.filter((i: string) => { const o = F.objects[i]; return !!o && canMove(o); });
        const extra = new Set<string>(); for (const i of ids) { const o = F.objects[i]; if (o?.type === 'area' && !e.altKey) { const b = objBounds(o, F.objects); for (const x of list) if (!ids.includes(x.id) && x.type !== 'area' && x.type !== 'connector' && inside(objBounds(x, F.objects), b) && canMove(x)) extra.add(x.id); } }
        const all = [...new Set([...ids, ...extra])]; d.all = all; d.snap = E.snapshot(all); d.b0 = unionBounds(all.map((i) => F.objects[i]).filter(Boolean), F.objects); d.mv = ids;
        d.others = list.filter((o) => !all.includes(o.id) && !['connector', 'draw'].includes(o.type)).map((o) => objBounds(o, E.objects)); }
      if (!d.all) return; let dx = w.x - d.w0.x, dy = w.y - d.w0.y; const gs: any[] = [];
      if (E.gridSnap && !e.ctrlKey && d.b0) { dx = Math.round((d.b0.x + dx) / GRID) * GRID - d.b0.x; dy = Math.round((d.b0.y + dy) / GRID) * GRID - d.b0.y; }
      else if (E.snap && !e.ctrlKey && d.b0) { const th = 6 / E.view.z; const nb = { x: d.b0.x + dx, y: d.b0.y + dy, w: d.b0.w, h: d.b0.h }; let bx: any = null, by: any = null;
        for (const o of d.others) { for (const mx of [nb.x, nb.x + nb.w / 2, nb.x + nb.w]) for (const ox of [o.x, o.x + o.w / 2, o.x + o.w]) { const df = ox - mx; if (Math.abs(df) < th && (!bx || Math.abs(df) < Math.abs(bx.df))) bx = { df, at: ox, o }; }
          for (const my of [nb.y, nb.y + nb.h / 2, nb.y + nb.h]) for (const oy of [o.y, o.y + o.h / 2, o.y + o.h]) { const df = oy - my; if (Math.abs(df) < th && (!by || Math.abs(df) < Math.abs(by.df))) by = { df, at: oy, o }; } }
        if (bx) { dx += bx.df; gs.push({ v: true, at: bx.at, a: Math.min(nb.y, bx.o.y), b: Math.max(nb.y + nb.h, bx.o.y + bx.o.h) }); } if (by) { dy += by.df; gs.push({ v: false, at: by.at, a: Math.min(nb.x, by.o.x), b: Math.max(nb.x + nb.w, by.o.x + by.o.w) }); } }
      setGuides(gs);
      for (const id of d.all) { const o = d.snap[id]; if (!o) continue; if (o.type === 'connector') { const patch: any = {}; if (!o.a.id) patch.a = { x: o.a.x + dx, y: o.a.y + dy }; if (!o.b.id) patch.b = { x: o.b.x + dx, y: o.b.y + dy }; if (patch.a || patch.b) E.live(id, patch); } else E.live(id, { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }); }
    }
  };
  const doResize = (d: any, w: any, shift: boolean) => {
    const E = useE.getState(); const dx = w.x - d.w0.x, dy = w.y - d.w0.y; const h = d.h; const sx = h.includes('e') ? 1 : h.includes('w') ? -1 : 0, sy = h.includes('s') ? 1 : h.includes('n') ? -1 : 0;
    if (d.ids.length === 1) {
      const o = d.snap[d.ids[0]]; const th = ((o.rot || 0) * Math.PI) / 180; const cs = Math.cos(th), sn = Math.sin(th); const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
      let nw = Math.max(24, o.w + sx * lx), nh = Math.max(o.type === 'text' ? 20 : 24, o.h + sy * ly);
      const keep = shift || (['sticky', 'icon', 'image'].includes(o.type) || o.kind === 'emoji') && sx && sy;
      if (keep && sx && sy) { const r = o.w / o.h; if (nw / nh > r) nw = nh * r; else nh = nw / r; }
      if (o.type === 'text' && o.kind !== 'emoji') nh = o.h; if (o.type === 'table') { nh = Math.max(24, nh); }
      const ddx = ((nw - o.w) / 2) * sx, ddy = ((nh - o.h) / 2) * sy; const cx = o.x + o.w / 2 + ddx * cs - ddy * sn, cy = o.y + o.h / 2 + ddx * sn + ddy * cs;
      const patch: any = { x: Math.round(cx - nw / 2), y: Math.round(cy - nh / 2), w: Math.round(nw), h: Math.round(nh) }; if (o.type === 'icon') { patch.h = patch.w; } if (o.kind === 'emoji') { patch.h = patch.w; patch.fs = Math.max(12, Math.round(patch.w * 0.72)); }
      E.live(o.id, patch);
    } else {
      const b = d.b0; const nw = Math.max(40, b.w + sx * dx), nh = Math.max(40, b.h + sy * dy); const fx = nw / b.w, fy = nh / b.h; const ox = sx < 0 ? b.x + b.w : b.x, oy = sy < 0 ? b.y + b.h : b.y;
      for (const id of d.ids) { const o = d.snap[id]; if (E.frozen(o)) continue; if (o.type === 'connector') { const patch: any = {}; for (const k of ['a', 'b']) if (!o[k].id) patch[k] = { x: ox + (o[k].x - ox) * fx, y: oy + (o[k].y - oy) * fy }; if (Object.keys(patch).length) E.live(id, patch); continue; } E.live(id, { x: Math.round(ox + (o.x - ox) * fx), y: Math.round(oy + (o.y - oy) * fy), w: Math.round(Math.max(10, o.w * fx)), h: Math.round(Math.max(10, o.h * fy)) }); }
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const E = useE.getState(); const d = drag.current; ptrs.current.delete(e.pointerId); try { vp.current!.releasePointerCapture(e.pointerId); } catch {}
    if (d?.kind === 'pinch') { if (ptrs.current.size < 2) drag.current = null; return; }
    if (d?.kind === 'laser') { drag.current = null; if (E.laser) { const w = E.toWorld(e.clientX, e.clientY); E.laserAt(w.x, w.y); } return; }
    drag.current = null; setMarquee(null); setGuides([]); setHoverId(null);
    if (!d) return; const w = E.toWorld(e.clientX, e.clientY);
    if (d.kind === 'move' && d.started && d.mv) { const extraSnap: any = {}; snapIntoGrids(d.mv.filter((i: string) => !NOSNAP.has(E.objects[i]?.type))); Object.assign(d.snap, extraSnap); }
    if (d.kind === 'move' || d.kind === 'resize' || d.kind === 'rotate') { if (d.snap) E.finish(d.snap); E.flushLive(); }
    if (d.kind === 'cend') { E.finish(d.snap); const c = E.objects[d.id]; if (d.fresh && c && !c.b.id && ptDist(anchorPt(E.objects[d.from], c.a.anchor), c.b) < 12) E.commit([{ op: 'del', id: c.id }], { undo: false }); }
    if (d.kind === 'pan' && d.tap && !d.moved) E.select([]);
    if (d.kind === 'place') {
      setPreview(null); if (d.tool === 'mindmap') { addMindMapRoot(w); return; } const dragBox = d.moved ? { x: Math.min(d.w0.x, w.x), y: Math.min(d.w0.y, w.y), w: Math.abs(w.x - d.w0.x), h: Math.abs(w.y - d.w0.y) } : null;
      let type = d.tool === 'frame' ? 'area' : d.tool; const to = E.toolOpts; let base: any;
      if (type === 'sticky') base = defaults('sticky', { color: to.stickyColor, shape: to.stickyShape });
      else if (type === 'text') base = defaults('text', { kind: to.textKind }); else if (type === 'shape') base = defaults('shape', { shape: to.shape }); else if (type === 'icon') base = defaults('icon', { name: to.icon }); else if (type === 'area') base = defaults('area', { kind: to.areaKind || 'freeform' }); else base = defaults('table', { rows: to.tableRows, cols: to.tableCols });
      if (type === 'icon') base.color = to.iconColor || '#3E63DD';
      let x, y; if (dragBox && dragBox.w > 12 && dragBox.h > 12 && type !== 'sticky' && type !== 'icon') { x = dragBox.x; y = dragBox.y; base.w = Math.max(40, dragBox.w); if (type !== 'text') base.h = Math.max(30, dragBox.h); } else { x = w.x - base.w / 2; y = w.y - base.h / 2; }
      if (E.gridSnap) { x = Math.round(x / GRID) * GRID; y = Math.round(y / GRID) * GRID; }
      const o = E.mk(type, { ...base, x: Math.round(x), y: Math.round(y) }); if (type !== 'area') Object.assign(o, gridSlot(o) || {}); E.commit([{ op: 'add', obj: o }]); E.select([o.id]); // slot computed before the commit, so redo re-creates it in the cell
      if (['sticky', 'text', 'shape', 'area'].includes(type)) useE.setState({ editing: o.id });
      if (!e.shiftKey) useE.setState({ tool: 'select' });
    }
    if (d.kind === 'newconn') { setPreview(null); const c = d.c; const dist = c.a.id || c.b.id ? 999 : ptDist(c.a, c.b); if (dist > 12 || (c.a.id && c.b.id) || (c.a.id && ptDist(center(E.objects[c.a.id]), w) > 30)) { c.z = E.nextZ(); E.commit([{ op: 'add', obj: c }]); E.select([c.id]); } if (!e.shiftKey) useE.setState({ tool: 'select' }); }
    if (d.kind === 'draw') { setPreview(null); const pts = d.pts; const xs = pts.map((p: any) => p[0]), ys = pts.map((p: any) => p[1]); const x = Math.min(...xs), y = Math.min(...ys); const D = E.toolOpts.draw; const o = E.mk('draw', { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, pts: pts.map((p: any) => [Math.round((p[0] - x) * 10) / 10, Math.round((p[1] - y) * 10) / 10]), color: D.color, sw: D.width, hl: D.mode === 'marker' }); E.commit([{ op: 'add', obj: o }]); }
    if (d.kind === 'marquee') { /* selection already set */ }
    if (d.kind === 'move' && !d.started && !(e.shiftKey)) { /* click selects only that group */ if (E.sel.length > 1 && !d.alt) { const g = E.groupOf(d.hid); if (E.sel.length > g.length) E.select(g); } }
  };
  const onDbl = (e: React.MouseEvent) => {
    const E = useE.getState(); if (E.laser || !E.canEdit() || E.tool !== 'select') return; const hid = hitObj(e.clientX, e.clientY); const w = E.toWorld(e.clientX, e.clientY);
    if (hid) { const o = E.objects[hid]; if (o.locked || (o.flock && !E.fac())) return; if (o.type === 'file') { const u = safeSrc(o.src); if (u) window.open(u, '_blank', 'noopener'); return; } if (o.type === 'image') { useE.setState({ lightbox: safeSrc(o.src) }); return; } if (TEXTY.has(o.type)) { E.select([hid]); useE.setState({ editing: hid }); } return; }
    if (E.toolHidden('sticky')) return; // the facilitator hid sticky notes from the toolbar
    const base = defaults('sticky', { color: E.toolOpts.stickyColor, shape: E.toolOpts.stickyShape }); const o = E.mk('sticky', { ...base, x: Math.round(w.x - base.w / 2), y: Math.round(w.y - base.h / 2) }); E.commit([{ op: 'add', obj: o }]); E.select([o.id]); useE.setState({ editing: o.id });
  };
  const onCtx = (e: React.MouseEvent) => { e.preventDefault(); const E = useE.getState(); const hid = hitObj(e.clientX, e.clientY); if (hid && !E.sel.includes(hid)) selectWithGroups([hid]); else if (!hid) E.select([]); useE.setState({ ctxWorld: E.toWorld(e.clientX, e.clientY) }); openCtx(e.clientX, e.clientY); };

  /* drag-drop files */
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); const w = useE.getState().toWorld(e.clientX, e.clientY); (window as any).nmUpload?.(Array.from(e.dataTransfer.files), w); };

  // promote the world layer to its own compositor layer only while the view moves: panning becomes a cheap
  // composite instead of a full repaint, and text is re-rastered crisply once the view settles.
  const worldRef = useRef<HTMLDivElement>(null); const settleT = useRef<any>(null);
  useEffect(() => { const w = worldRef.current; if (!w) return; w.classList.add('moving'); clearTimeout(settleT.current); settleT.current = setTimeout(() => w.classList.remove('moving'), 220); }, [view.x, view.y, view.z]);
  const selObjs = sel.map((i: string) => objects[i]).filter(Boolean);
  const sb = selObjs.length ? unionBounds(selObjs, objects) : null; const single = selObjs.length === 1 ? selObjs[0] : null;
  const z = view.z; const hs = 9 / z;
  const showHandles = sb && !editing && S.canEdit() && !(single && (single.type === 'draw'));
  const connSel = single?.type === 'connector' ? connGeom(single, objects) : null;
  const toScreen = (p: any) => ({ x: p.x * z + view.x, y: p.y * z + view.y });
  const myCursor = tool === 'select' ? 'default' : tool === 'hand' ? 'grab' : tool === 'draw' ? 'crosshair' : 'crosshair';

  return <div id="viewport" ref={vp} className={'viewport tool-' + tool + (S.presenting ? ' presenting' : '')} style={{ cursor: myCursor, backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * z}px ${24 * z}px` }}
    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDbl} onContextMenu={onCtx} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
    <div className="world" ref={worldRef} style={{ transform: `translate(${view.x}px,${view.y}px) scale(${z})` }}>
      <WorldObjects list={list} objects={objects} editing={editing} votes={votes} hlSet={hlSet} />
      {voting && list.filter(eligible).map((o) => { const b = objBounds(o, objects); return <div key={'v' + o.id} className="vote-target" style={{ left: b.x - 4, top: b.y - 4, width: b.w + 8, height: b.h + 8 }} />; })}
      {active?.area && voting && <div className="vote-area" style={{ left: active.area.x, top: active.area.y, width: active.area.w, height: active.area.h }} />}
      {preview?.type === 'connector' && <ConnView o={preview} objs={objects} />}
      {preview?.type === 'draw' && <ObjView o={{ ...preview, id: 'pv', z: 99999, w: 1, h: 1 }} />}
      {preview?.type === 'box' && <div className="place-box" style={{ left: preview.x, top: preview.y, width: preview.w, height: preview.h }} />}
      {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, borderWidth: 1 / z }} />}
      {hoverId && objects[hoverId] && <div className="conn-target" style={{ left: objects[hoverId].x - 6, top: objects[hoverId].y - 6, width: objects[hoverId].w + 12, height: objects[hoverId].h + 12 }} />}
      {guides.map((g, i) => <div key={i} className="guide" style={g.v ? { left: g.at, top: g.a, width: 1 / z, height: g.b - g.a } : { top: g.at, left: g.a, height: 1 / z, width: g.b - g.a }} />)}
      {showHandles && sb && !connSel && <div className="sel-box" style={{ left: sb.x, top: sb.y, width: sb.w, height: sb.h, borderWidth: 2 / z, transform: single?.rot ? `rotate(${single.rot}deg)` : undefined, ...(single && single.rot ? { left: single.x, top: single.y, width: single.w, height: single.h } : {}) }}>
        {!(single?.locked || (single?.flock && !S.fac())) && <>
          {(single?.type === 'text' ? ['e', 'w'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']).map((h) => <i key={h} className={'handle h-' + h} data-handle={h} style={{ width: hs, height: hs, borderWidth: 1.5 / z }} />)}
          {single && !['connector', 'draw'].includes(single.type) && <><i className="handle rot" data-handle="rot" title="Rotate" style={{ width: hs * 1.2, height: hs * 1.2, top: -26 / z, left: `calc(100% + ${12 / z}px)`, borderWidth: 1.5 / z }} /></>}
          {single && ['sticky', 'shape', 'image', 'icon', 'text', 'table'].includes(single.type) && ['t', 'r', 'b', 'l'].map((s) => <i key={s} className={'anchor a-' + s} data-handle={'anchor-' + s} title="Drag to connect" style={{ width: hs * 1.1, height: hs * 1.1, borderWidth: 1.5 / z }} />)}</>}
      </div>}
      {showHandles && connSel && <><div className="conn-sel" /><i className="handle round" data-handle="ca" style={{ left: connSel.A.x - hs / 2, top: connSel.A.y - hs / 2, width: hs, height: hs, borderWidth: 1.5 / z }} /><i className="handle round" data-handle="cb" style={{ left: connSel.B.x - hs / 2, top: connSel.B.y - hs / 2, width: hs, height: hs, borderWidth: 1.5 / z }} /></>}
      {sel.length > 1 && sb && <div className="sel-multi" style={{ left: sb.x - 4, top: sb.y - 4, width: sb.w + 8, height: sb.h + 8, borderWidth: 1.5 / z }} />}
      {sel.map((id: string) => { const o = objects[id]; if (!o || o.type === 'connector' || sel.length === 1 || o.type === 'draw') return null; const b = objBounds(o, objects); return <div key={'s' + id} className="sel-item" style={{ left: b.x, top: b.y, width: b.w, height: b.h, borderWidth: 1.5 / z }} />; })}
    </div>
    <Overlay />
  </div>;
}
export default React.memo(Canvas);
