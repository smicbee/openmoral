import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useE, useStill } from './store';
import { api, rid } from '../api';
import { Icon, Modal } from '../ui';
import { defaults } from './Canvas';
import { STICKY, unionBounds } from './geometry';
import { isMM } from './mindmap';

// AI assist: the server calls the configured model and returns validated, structured results. The editor turns them
// into canvas operations, shows them as a local preview (only this user sees it) and, on Accept, commits them as one
// undoable step that is broadcast to everybody like any other edit.

const clone = (o: any) => JSON.parse(JSON.stringify(o));
const SW = 138, GAP = 20, STEP = SW + GAP;
const TEXT_TYPES = new Set(['sticky', 'text', 'shape', 'area', 'connector', 'table']);
const REWRITE_TYPES = new Set(['sticky', 'text', 'shape', 'area', 'connector']);
const CAT_COLORS = ['blue', 'green', 'orange', 'pink', 'purple', 'teal', 'lime', 'red', 'grey', 'yellow'];
const SENTIMENT: any = { positive: 'green', neutral: 'yellow', negative: 'red' };
export const LANGUAGES = ['English', 'German', 'French', 'Spanish', 'Italian', 'Portuguese', 'Dutch', 'Polish', 'Turkish', 'Japanese', 'Chinese (Simplified)'];
export const ACTION_LABEL: any = { ideas: 'Generate ideas', similar: 'More like these', cluster: 'Cluster by topic', summarize: 'Summarize', mindmap: 'Expand mind map', diagram: 'Create flow chart', rewrite: 'Rewrite', sentiment: 'Classify sentiment', categorize: 'Categorize', actions: 'Extract action items', board: 'Generate board' };
const MODE_LABEL: any = { rewrite: 'Rewrite', shorten: 'Shorten', professional: 'Make professional', fix: 'Fix spelling & grammar', translate: 'Translate' };

let abortCtl: AbortController | null = null;
export async function loadAi(mid: string) {
  try { const a = await api(`/murals/${mid}/ai`); useE.setState({ ai: a }); } catch { useE.setState({ ai: { available: false, reason: 'error' } }); }
}
const selObjs = () => { const E = useE.getState(); return E.sel.map((i: string) => E.objects[i]).filter(Boolean); };
const textIds = (os: any[], types = TEXT_TYPES) => os.filter((o: any) => types.has(o.type) && (o.text || o.html || o.title || o.cells)).map((o: any) => o.id);
const stickyIds = (os: any[]) => os.filter((o: any) => o.type === 'sticky' && (o.text || o.html)).map((o: any) => o.id);

/* ---------- running a request ---------- */
async function readStream(r: Response, onEvent: (e: string, d: any) => void) {
  const reader = r.body!.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.*)$/m.exec(blk)?.[1]; const data = /^data: (.*)$/m.exec(blk)?.[1]; if (ev && data) onEvent(ev, JSON.parse(data)); }
  }
}
export async function runAi(action: string, input: any, opts: any = {}) {
  const E = useE.getState(); if (!E.canEdit()) return E.toastMsg('You need edit access to use AI assist.', 'err');
  if (E.aiJob?.status === 'running') return E.toastMsg('An AI request is already running.', 'err');
  if (E.aiJob?.status === 'preview') discardAi();
  const mid = location.pathname.split('/')[2]; const ctx = { ...opts, anchor: anchorOf(input.ids || []), center: E.viewCenter() };
  const job = { id: rid(), action, input, ctx, label: opts.label || ACTION_LABEL[action], status: 'running', chars: 0, thinking: 0, attempt: 1, t0: Date.now() };
  useE.setState({ aiJob: job }); abortCtl?.abort(); const ac = new AbortController(); abortCtl = ac;
  const upd = (p: any) => { const j = useE.getState().aiJob; if (j?.id === job.id) useE.setState({ aiJob: { ...j, ...p } }); };
  try {
    const r = await fetch(`/api/murals/${mid}/ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...input }), credentials: 'same-origin', signal: ac.signal });
    if (!(r.headers.get('content-type') || '').includes('event-stream')) { let d: any = null; try { d = await r.json(); } catch {} throw Object.assign(new Error(d?.error || `Request failed (HTTP ${r.status}).`), { code: d?.code }); }
    let result: any = null, err: any = null;
    await readStream(r, (ev, d) => { if (ev === 'progress') upd({ chars: d.chars || 0, thinking: d.thinking || 0, attempt: d.attempt || 1 }); else if (ev === 'start') upd({ model: d.model }); else if (ev === 'result') result = d.result; else if (ev === 'error') err = d; });
    if (err) throw Object.assign(new Error(err.error), { code: err.code });
    if (!result) throw new Error('The connection ended before the AI answered.');
    if (useE.getState().aiJob?.id !== job.id) return;
    const pv: any = buildOps(action, result, input, ctx);
    if (!pv.ops.length) throw new Error(pv.empty || 'The AI result did not change anything.');
    showPreview(job.id, pv);
  } catch (e: any) {
    if (e.name === 'AbortError') { const j = useE.getState().aiJob; if (j?.id === job.id) useE.setState({ aiJob: null }); return; }
    if (e.code === 'disabled' || e.code === 'no-provider' || e.code === 'workspace' || e.code === 'role') loadAi(mid);
    upd({ status: 'error', error: e.message || 'AI request failed.' });
  } finally { if (abortCtl === ac) abortCtl = null; }
}
export function cancelAi() { abortCtl?.abort(); }
function anchorOf(ids: string[]) { const E = useE.getState(); const os = ids.map((i) => E.objects[i]).filter(Boolean); return os.length ? unionBounds(os, E.objects) : null; }

/* ---------- preview / accept / discard ---------- */
const vp0 = () => document.getElementById('viewport');
function showPreview(jobId: string, pv: any) {
  const E = useE.getState(); const objs = E.objects; const added: string[] = []; const inv: any[] = [];
  for (const op of pv.ops) {
    if (op.op === 'add' && !objs[op.obj.id]) added.push(op.obj.id);
    else if (op.op === 'set' && objs[op.id]) { const p: any = { _pv: null }; for (const k of Object.keys(op.patch)) p[k] = objs[op.id][k] === undefined ? null : clone(objs[op.id][k]); inv.push({ op: 'set', id: op.id, patch: p }); }
  }
  E.applyLocal(pv.ops.map((op: any) => (op.op === 'add' ? { ...op, obj: { ...op.obj, _pv: 1 } } : op.op === 'set' ? { ...op, patch: { ...op.patch, _pv: 1 } } : op)));
  useE.setState({ aiJob: { ...useE.getState().aiJob, status: 'preview', preview: { ...pv, added, inv } }, sel: [] });
  if (pv.focus && vp0()) { // bring the preview into view; zoom out if needed, never in
    const vp = vp0()!; const v = E.view; const r = pv.focus; const W = vp.clientWidth, H = vp.clientHeight;
    const vis = r.x * v.z + v.x >= 0 && r.y * v.z + v.y >= 0 && (r.x + r.w) * v.z + v.x <= W && (r.y + r.h) * v.z + v.y <= H;
    if (!vis) { const z = Math.max(0.05, Math.min(v.z, (W - 160) / Math.max(r.w, 1), (H - 160) / Math.max(r.h, 1))); useE.setState({ view: { z, x: W / 2 - (r.x + r.w / 2) * z, y: H / 2 - (r.y + r.h / 2) * z } }); }
  }
}
function revert(pv: any) { const E = useE.getState(); E.applyLocal([...pv.added.map((id: string) => ({ op: 'del', id })), ...pv.inv]); }
export function discardAi() { const j = useE.getState().aiJob; if (j?.preview) revert(j.preview); useE.setState({ aiJob: null }); }
export function acceptAi() {
  const E = useE.getState(); const j = E.aiJob; if (!j?.preview) return; revert(j.preview);
  const live = useE.getState().objects; // skip changes to objects that were deleted meanwhile
  const ops = j.preview.ops.filter((op: any) => op.op === 'add' || live[op.id]);
  E.commit(ops); useE.setState({ aiJob: null, sel: j.preview.select || ops.filter((o: any) => o.op === 'add' && o.obj.type !== 'connector' && o.obj.type !== 'area').map((o: any) => o.obj.id) });
  E.toastMsg(`${j.label}: applied (undo with ${/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+'}Z)`);
}
export function retryAi(extra: any = {}) { const j = useE.getState().aiJob; if (!j) return; const { action, input, ctx } = j; if (j.preview) revert(j.preview); useE.setState({ aiJob: null }); runAi(action, { ...input, ...extra }, { label: ctx.label }); }

/* ---------- result → canvas operations ---------- */
function stickyObj(E: any, z: number, text: string, x: number, y: number, color = 'yellow', props: any = {}) { return { ...E.mk('sticky', {}), ...defaults('sticky', { color }), text, x: Math.round(x), y: Math.round(y), z, ...props }; }
// nearest free rectangle (w×h) to `start`, so generated content never covers existing objects
export function freeSpot(w: number, h: number, start: { x: number; y: number }, ignore: Set<string> = new Set()) {
  const objs = useE.getState().objects; const PAD = 40; const boxes: any[] = [];
  for (const o of Object.values(objs) as any[]) if (!ignore.has(o.id) && o.type !== 'connector' && !o._pv) boxes.push(o);
  const free = (x: number, y: number) => !boxes.some((b) => x < b.x + b.w + PAD && x + w + PAD > b.x && y < b.y + b.h + PAD && y + h + PAD > b.y);
  if (free(start.x, start.y)) return { x: Math.round(start.x), y: Math.round(start.y) };
  const S = 60, cand: [number, number, number][] = [];
  for (let i = -30; i <= 50; i++) for (let j = -30; j <= 40; j++) cand.push([i, j, Math.abs(i) * (i < 0 ? 1.6 : 1) + Math.abs(j) * 1.3]);
  cand.sort((a, b) => a[2] - b[2]);
  for (const [i, j] of cand) { const x = start.x + i * S, y = start.y + j * S; if (free(x, y)) return { x: Math.round(x), y: Math.round(y) }; }
  return { x: Math.round(start.x), y: Math.round(start.y) };
}
const right = (ctx: any, w: number, h: number) => freeSpot(w, h, ctx.anchor ? { x: ctx.anchor.x + ctx.anchor.w + 80, y: ctx.anchor.y } : { x: ctx.center.x - w / 2, y: ctx.center.y - h / 2 });
const colorKey = (c: string) => Object.keys(STICKY).find((k) => STICKY[k] === c) || 'yellow';
export function buildOps(action: string, r: any, input: any, ctx: any): { ops: any[]; focus?: any; select?: string[]; note: string; empty?: string } {
  const E = useE.getState(); const objs = E.objects; let z = E.nextZ(); const ops: any[] = [];
  const add = (o: any) => { ops.push({ op: 'add', obj: o }); return o; };
  const fin = (note: string, select?: string[]) => { const list = ops.filter((o) => o.op === 'add').map((o) => o.obj).filter((o) => o.type !== 'connector'); const moved = ops.filter((o) => o.op === 'set' && o.patch.x !== undefined).map((o) => ({ ...objs[o.id], ...o.patch })); const all = [...list, ...moved]; return { ops, note, select, focus: all.length ? unionBounds(all, { ...objs, ...Object.fromEntries(list.map((o: any) => [o.id, o])) }) : null }; };
  switch (action) {
    case 'ideas': case 'similar': {
      const n = r.ideas.length; const cols = Math.min(5, Math.ceil(Math.sqrt(n))); const rows = Math.ceil(n / cols); const p = right(ctx, cols * STEP, rows * STEP);
      const first = (input.ids || []).map((i: string) => objs[i]).find((o: any) => o?.type === 'sticky'); const color = first ? colorKey(first.color) : E.toolOpts.stickyColor;
      r.ideas.forEach((t: string, i: number) => add(stickyObj(E, z++, t, p.x + (i % cols) * STEP, p.y + Math.floor(i / cols) * STEP, color)));
      return fin(`${n} new sticky note${n === 1 ? '' : 's'}`);
    }
    case 'cluster': {
      const dims = r.clusters.map((c: any) => { const k = c.ids.length; const cols = Math.min(3, Math.ceil(Math.sqrt(k))); return [cols, Math.ceil(k / cols)]; });
      const totalW = dims.reduce((s: number, [c]: any) => s + c * STEP + 100, -60), totalH = Math.max(...dims.map(([, rr]: any) => rr * STEP + 40)) + 40;
      const a0 = ctx.anchor || { x: ctx.center.x - totalW / 2, y: ctx.center.y - totalH / 2 }; const a = freeSpot(totalW, totalH, { x: a0.x, y: a0.y + 40 }, new Set(r.clusters.flatMap((c: any) => c.ids))); a.y -= 0; let x = a.x; let minZ = E.minZ();
      for (const c of r.clusters) {
        const [cols, rows] = dims[r.clusters.indexOf(c)]; const w = cols * STEP + 40, h = rows * STEP + 40;
        add({ ...E.mk('area', {}), ...defaults('area'), x: Math.round(x), y: Math.round(a.y), w, h, title: c.title, z: minZ-- });
        c.ids.forEach((id: string, i: number) => { if (objs[id]) ops.push({ op: 'set', id, patch: { x: Math.round(x + 20 + (i % cols) * STEP + 10), y: Math.round(a.y + 30 + Math.floor(i / cols) * STEP) } }); });
        x += w + 60;
      }
      return fin(`${r.clusters.length} clusters`, r.clusters.flatMap((c: any) => c.ids));
    }
    case 'summarize': {
      const len = r.summary.length; const w = 360, h = Math.max(138, Math.min(560, 50 + Math.ceil(len / 34) * 24)); const p = right(ctx, w, h);
      add(stickyObj(E, z++, r.summary, p.x, p.y, 'blue', { shape: 'rect', w, h, fs: 16, al: 'left' }));
      return fin('summary note');
    }
    case 'mindmap': {
      const p = objs[r.node]; if (!isMM(p)) return { ops: [], note: '' };
      const kids = (Object.values(objs) as any[]).filter((o) => isMM(o) && o.mmParent === p.id);
      const BR = ['#3E63DD', '#E5484D', '#30A46C', '#F76B15', '#8E4EC6', '#12A594', '#D6409F'];
      const node = (parent: any, text: string, x: number, y: number, idx: number) => {
        const depth = (parent.mmDepth || 0) + 1; const color = depth === 1 ? BR[idx % BR.length] : parent.stroke; const w = depth === 1 ? 180 : 160, h = depth === 1 ? 56 : 48;
        const n = { ...E.mk('shape', {}), ...defaults('shape', { shape: 'rounded' }), w, h, x: Math.round(x), y: Math.round(y), fill: depth === 1 ? color : '#ffffff', stroke: color, sw: 3, tc: depth === 1 ? '#ffffff' : '#20233a', fs: depth === 1 ? 17 : 15, b: depth === 1, text, mm: 'node', mmParent: parent.id, mmRoot: parent.mmRoot || parent.id, mmDepth: depth, z: z + 1 };
        add({ ...E.mk('connector', {}), x: 0, y: 0, w: 0, h: 0, a: { id: parent.id, anchor: 'r' }, b: { id: n.id, anchor: 'l' }, style: 'curved', head: 'none', tail: 'none', color, sw: 3, dash: false, mm: 'edge', z }); z += 2; return add(n);
      };
      let y = kids.length ? Math.max(...kids.map((k) => k.y + k.h)) + 22 : Math.round(p.y + p.h / 2 - 28 - ((r.children.length - 1) * 78) / 2);
      r.children.forEach((c: any, i: number) => { const n = node(p, c.text, p.x + p.w + 90, y, kids.length + i); let sy = y; (c.children || []).forEach((s: string) => { node(n, s, n.x + n.w + 90, sy, 0); sy += 64; }); y = Math.max(y + n.h, sy - 16) + 22; });
      return fin(`${r.children.length} branch${r.children.length === 1 ? '' : 'es'}`);
    }
    case 'diagram': {
      const nodes = r.nodes; const idx: any = Object.fromEntries(nodes.map((n: any, i: number) => [n.id, i])); const N = nodes.length; const rank = new Array(N).fill(0);
      // layered layout: drop back edges found by DFS from the start nodes, rank = longest path, order by parents (fewer crossings)
      const indeg = new Array(N).fill(0); const adj: number[][] = nodes.map(() => []); r.edges.forEach((e: any) => { indeg[idx[e.to]]++; adj[idx[e.from]].push(idx[e.to]); });
      const roots = nodes.map((_: any, i: number) => i).filter((i: number) => nodes[i].type === 'start' || !indeg[i]); if (!roots.length) roots.push(0);
      const st = new Array(N).fill(0); const fwd: [number, number][] = [];
      const dfs = (u: number) => { st[u] = 1; for (const v of adj[u]) { if (st[v] === 1) continue; fwd.push([u, v]); if (!st[v]) dfs(v); } st[u] = 2; };
      roots.forEach((u: number) => !st[u] && dfs(u)); nodes.forEach((_: any, i: number) => !st[i] && dfs(i));
      for (let it = 0; it < N; it++) { let ch = false; for (const [a, b] of fwd) if (rank[a] + 1 > rank[b]) { rank[b] = rank[a] + 1; ch = true; } if (!ch) break; }
      const byRank: any[] = []; nodes.forEach((n: any, i: number) => (byRank[rank[i]] ||= []).push(i)); const rows = byRank.filter(Boolean);
      const col: number[] = new Array(N).fill(0);
      rows.forEach((row: number[]) => { const key = (i: number) => { const ps = fwd.filter(([, b]) => b === i).map(([a]) => col[a]); return ps.length ? ps.reduce((s, x) => s + x, 0) / ps.length : 0; }; row.sort((a, b) => key(a) - key(b) || a - b); row.forEach((i, k) => (col[i] = k - (row.length - 1) / 2)); });
      const widest = Math.max(...rows.map((x) => x.length)); const W = widest * 260, H = rows.length * 170; const o0 = freeSpot(W, H, { x: ctx.center.x - W / 2, y: ctx.center.y - H / 2 });
      const made: any = {};
      rows.forEach((row: number[], ri: number) => row.forEach((ni: number, ci: number) => {
        const n = nodes[ni]; const shape = n.type === 'decision' ? 'diamond' : n.type === 'start' || n.type === 'end' ? 'ellipse' : 'rounded'; const w = n.type === 'decision' ? 200 : 190, h = n.type === 'decision' ? 110 : 76;
        const cx = o0.x + W / 2 + col[ni] * 260; void ci; const fill = n.type === 'start' ? '#E3F7E1' : n.type === 'end' ? '#FDE7E7' : n.type === 'decision' ? '#FFF2DB' : '#E5EEFF';
        made[n.id] = add({ ...E.mk('shape', {}), ...defaults('shape', { shape }), x: Math.round(cx - w / 2), y: Math.round(o0.y + ri * 170 + (110 - h) / 2), w, h, fill, text: n.label, fs: 15, z: z++ });
      }));
      const isFwd = new Set(fwd.map(([a, b]) => a + '>' + b));
      // back edges run along the left side, edges skipping ranks along the right side (never through other steps)
      for (const e of r.edges) { const a0 = idx[e.from], b0 = idx[e.to]; const back = !isFwd.has(a0 + '>' + b0) || rank[b0] <= rank[a0]; const skip = !back && rank[b0] - rank[a0] > 1 && rows.slice(rank[a0] + 1, rank[b0]).flat().some((k: number) => Math.abs(col[k] - (col[a0] + col[b0]) / 2) < 0.75);
        // pick the outer side whose vertical run (24 px outside the further anchor) clears every step between both ranks
        const side = (s: string) => { const xa = made[e.from].x + (s === 'l' ? -24 : made[e.from].w + 24), xb = made[e.to].x + (s === 'l' ? -24 : made[e.to].w + 24); const x = s === 'l' ? Math.min(xa, xb) : Math.max(xa, xb); const lo = Math.min(rank[a0], rank[b0]), hi = Math.max(rank[a0], rank[b0]); return !nodes.some((n: any, k: number) => k !== a0 && k !== b0 && rank[k] >= lo && rank[k] <= hi && made[n.id].x - 8 < x && x < made[n.id].x + made[n.id].w + 8); };
        const an = back || skip ? (back ? (side('l') ? 'l' : side('r') ? 'r' : 'l') : side('r') ? 'r' : side('l') ? 'l' : 'r') : 'auto'; add({ ...E.mk('connector', {}), x: 0, y: 0, w: 0, h: 0, a: { id: made[e.from].id, anchor: an }, b: { id: made[e.to].id, anchor: an }, style: 'elbow', head: 'arrow', tail: 'none', color: '#20233a', sw: 2, dash: false, text: e.label || undefined, z: z++ }); }
      return fin(`flow chart with ${N} steps`);
    }
    case 'rewrite': {
      for (const it of r.items) { const o = objs[it.id]; if (!o) continue; const cur = o.type === 'area' ? o.title : o.text; if ((cur || '').trim() === it.text.trim()) continue; ops.push({ op: 'set', id: o.id, patch: o.type === 'area' ? { title: it.text.slice(0, 500) } : { text: it.text, html: null } }); }
      if (!ops.length) return { ops: [], note: '', empty: input.mode === 'fix' ? 'No spelling or grammar mistakes found.' : 'The AI returned the texts unchanged.' };
      return fin(`${ops.length} text${ops.length === 1 ? '' : 's'} changed`, r.items.map((i: any) => i.id));
    }
    case 'sentiment': {
      for (const it of r.items) if (objs[it.id]?.type === 'sticky') ops.push({ op: 'set', id: it.id, patch: { color: STICKY[SENTIMENT[it.sentiment]], tag: it.sentiment } });
      return fin(`${ops.length} sticky notes classified`, r.items.map((i: any) => i.id));
    }
    case 'categorize': {
      const col: any = Object.fromEntries(r.categories.map((c: string, i: number) => [c, STICKY[CAT_COLORS[i % CAT_COLORS.length]]]));
      for (const it of r.items) if (objs[it.id]?.type === 'sticky') ops.push({ op: 'set', id: it.id, patch: { color: col[it.category] || STICKY.grey, tag: it.category } });
      return fin(`${ops.length} sticky notes in ${r.categories.length} categories`, r.items.map((i: any) => i.id));
    }
    case 'actions': {
      if (!r.actions.length) return { ops: [], note: '' }; const n = r.actions.length; const w = 2 * 250 + 40, h = Math.ceil(n / 2) * 158 + 50; const p = right(ctx, w, h);
      add({ ...E.mk('area', {}), ...defaults('area'), x: Math.round(p.x), y: Math.round(p.y), w, h, title: 'Action items', fill: '#E5EEFF', z: E.minZ() });
      r.actions.forEach((a: any, i: number) => add(stickyObj(E, z++, a.text + (a.owner ? ` — ${a.owner}` : ''), p.x + 20 + (i % 2) * 250, p.y + 30 + Math.floor(i / 2) * 158, 'blue', { shape: 'rect', w: 230, al: 'left', fs: 16 })));
      return fin(`${n} action item${n === 1 ? '' : 's'}`);
    }
    case 'board': {
      const cols = Math.min(3, r.areas.length); const aw = 3 * STEP + 40; const ah = Math.max(...r.areas.map((a: any) => Math.max(1, Math.ceil(a.stickies.length / 3)))) * STEP + 50;
      const W = cols * (aw + 60) - 60, H = Math.ceil(r.areas.length / cols) * (ah + 80) + 90; const o0 = freeSpot(W, H, { x: ctx.center.x - W / 2, y: ctx.center.y - H / 2 });
      add({ ...E.mk('text', {}), ...defaults('text', { kind: 'title' }), x: Math.round(o0.x), y: Math.round(o0.y), w: Math.min(1200, Math.max(520, W)), h: 72, text: r.title, z: z++ });
      let minZ = E.minZ(); const colors = ['yellow', 'blue', 'green', 'pink', 'orange', 'purple', 'teal', 'lime'];
      r.areas.forEach((a: any, i: number) => {
        const ax = o0.x + (i % cols) * (aw + 60), ay = o0.y + 130 + Math.floor(i / cols) * (ah + 80);
        add({ ...E.mk('area', {}), ...defaults('area'), x: Math.round(ax), y: Math.round(ay), w: aw, h: ah, title: a.title, z: minZ-- });
        a.stickies.forEach((t: string, j: number) => add(stickyObj(E, z++, t, ax + 20 + (j % 3) * STEP + 10, ay + 30 + Math.floor(j / 3) * STEP, colors[i % colors.length])));
      });
      return fin(`board with ${r.areas.length} sections`);
    }
  }
  return { ops: [], note: '' };
}

/* ---------- entry points for menus ---------- */
export function aiAvailable() { const E = useE.getState(); return !!E.ai?.available && E.canEdit(); }
function mindmapIds(o: any) { const E = useE.getState(); const objs = E.objects; const ids = [o.id]; let p = objs[o.mmParent]; let g = 0; while (p && g++ < 10) { ids.push(p.id); p = objs[p.mmParent]; } for (const k of Object.values(objs) as any[]) if (isMM(k) && k.mmParent === o.id) ids.push(k.id); return ids; }
export function runOnSelection(action: string, extra: any = {}) {
  const os = selObjs(); const ids = action === 'cluster' || action === 'sentiment' || action === 'categorize' ? stickyIds(os) : action === 'rewrite' ? textIds(os, REWRITE_TYPES) : textIds(os);
  const E = useE.getState();
  if (action === 'mindmap') { const o = os.find((x: any) => isMM(x)); if (!o) return E.toastMsg('Select a mind-map node first.', 'err'); if (!(o.text || o.html)) return E.toastMsg('Give the mind-map node a label first.', 'err'); return runAi('mindmap', { ids: mindmapIds(o), count: 4, ...extra }); }
  const need = action === 'cluster' ? 2 : 1;
  if (ids.length < need) return E.toastMsg(action === 'cluster' || action === 'sentiment' || action === 'categorize' ? `Select at least ${need} sticky note${need > 1 ? 's' : ''} with text.` : 'Select objects with text first.', 'err');
  const label = action === 'rewrite' ? (extra.mode === 'translate' ? `Translate to ${extra.language}` : MODE_LABEL[extra.mode]) : undefined;
  runAi(action, { ids, count: action === 'similar' ? 5 : undefined, ...extra }, { label });
}
// items for the context menu / formatting bar dropdown (Menu format)
export function aiMenuItems(): any[] {
  const os = selObjs(); const st = stickyIds(os).length; const tx = textIds(os).length; const mm = os.length === 1 && isMM(os[0]);
  const ask = (q: string, def = '') => { const v = prompt(q, def); return v === null ? null : v.trim(); };
  return [
    { label: 'More like these', icon: 'Lightbulb', disabled: !tx, onClick: () => runOnSelection('similar') },
    { label: 'Cluster by topic', icon: 'Group', disabled: st < 2, tip: 'Moves the selected sticky notes into titled groups', onClick: () => runOnSelection('cluster') },
    { label: 'Summarize', icon: 'AlignLeft', disabled: !tx, onClick: () => runOnSelection('summarize') },
    mm && { label: 'Expand mind map', icon: 'GitBranchPlus', onClick: () => runOnSelection('mindmap') },
    { label: 'Rewrite', icon: 'PenLine', disabled: !tx, sub: ['rewrite', 'shorten', 'professional', 'fix'].map((m) => ({ label: MODE_LABEL[m], onClick: () => runOnSelection('rewrite', { mode: m }) })) },
    { label: 'Translate', icon: 'Languages', disabled: !tx, sub: [...LANGUAGES.map((l) => ({ label: l, onClick: () => runOnSelection('rewrite', { mode: 'translate', language: l }) })), { label: 'Other language…', onClick: () => { const l = ask('Translate into which language?'); if (l) runOnSelection('rewrite', { mode: 'translate', language: l }); } }] },
    { label: 'Classify sentiment', icon: 'Smile', disabled: !st, tip: 'Colours sticky notes green / yellow / red and tags them', onClick: () => runOnSelection('sentiment') },
    { label: 'Categorize…', icon: 'Tags', disabled: !st, onClick: () => { const c = ask('Categories, separated by commas (leave empty to let the AI choose):'); if (c === null) return; runOnSelection('categorize', { categories: c.split(',').map((x) => x.trim()).filter(Boolean) }); } },
    { label: 'Extract action items', icon: 'ListChecks', disabled: !tx, onClick: () => runOnSelection('actions') },
  ].filter(Boolean);
}

/* ---------- UI: hub flyout ---------- */
const AI_REASON: any = { disabled: 'AI assist is turned off on this server.', workspace: 'AI assist is turned off for this workspace.', 'no-provider': 'No AI provider is configured yet.', role: 'You need edit access to use AI assist.', error: 'AI status could not be loaded.' };
export function AiFlyout({ onClose, me }: any) {
  const S = useStill(); const [kind, setKind] = useState('ideas'); const [prompt, setPrompt] = useState(''); const [count, setCount] = useState(8); const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ta.current?.focus(); }, [kind]);
  const os = S.sel.map((i: string) => S.objects[i]).filter(Boolean); const running = S.aiJob?.status === 'running';
  if (!S.ai?.available) return <div className="flyout ai-fly"><div className="flyout-head"><b><Icon name="Sparkles" size={16} /> AI assist</b><button className="icon-btn sm" onClick={onClose}><Icon name="X" size={15} /></button></div><p className="muted small pad">{AI_REASON[S.ai?.reason] || 'AI assist is not available.'}{me?.isAdmin && S.ai?.reason !== 'role' ? ' Administrators can set it up under Administration → AI assist.' : ''}</p></div>;
  const mobileClose = () => { if (innerWidth <= 900) onClose(); }; // the flyout covers the canvas on phones
  const go = () => { if (!prompt.trim()) { ta.current?.focus(); return; } mobileClose(); runAi(kind, { prompt: prompt.trim(), count: kind === 'ideas' ? count : undefined, ids: kind === 'ideas' ? textIds(os) : [] }); };
  const PH: any = { ideas: 'e.g. Ways to make our onboarding more welcoming', diagram: 'e.g. How a customer return is processed, from request to refund', board: 'e.g. Kick-off workshop for a mobile app redesign' };
  return <div className="flyout wide ai-fly" onKeyDown={(e) => e.stopPropagation()}>
    <div className="flyout-head"><b><Icon name="Sparkles" size={16} /> AI assist</b><button className="icon-btn sm" onClick={onClose} aria-label="Close"><Icon name="X" size={15} /></button></div>
    <div className="ai-tabs" role="tablist">{[['ideas', 'Ideas', 'Lightbulb'], ['diagram', 'Flow chart', 'Workflow'], ['board', 'Board', 'LayoutDashboard']].map(([k, l, ic]) => <button key={k} role="tab" aria-selected={kind === k} className={'ai-tab' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}><Icon name={ic} size={16} />{l}</button>)}</div>
    <textarea ref={ta} className="ai-prompt" rows={3} maxLength={4000} placeholder={PH[kind]} value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } }} aria-label="Describe what to create" />
    <div className="row ai-row">{kind === 'ideas' && <label className="small muted">Ideas <select value={count} onChange={(e) => setCount(+e.target.value)}>{[3, 5, 8, 12, 16, 20].map((n) => <option key={n}>{n}</option>)}</select></label>}
      <button className="btn primary sm ai-go" disabled={running || !prompt.trim()} onClick={go}><Icon name="Sparkles" size={14} />{kind === 'ideas' ? 'Generate ideas' : kind === 'diagram' ? 'Create flow chart' : 'Generate board'}</button></div>
    {kind === 'ideas' && textIds(os).length > 0 && <p className="muted small pad">The {textIds(os).length} selected object(s) are used as context.</p>}
    <div className="sec-label">With the selection</div>
    {!os.length ? <p className="muted small pad">Select sticky notes or text to summarize, cluster, rewrite, translate, classify or extract action items.</p>
      : <div className="ai-sel-list">{aiMenuItems().map((it: any) => it.sub ? <details key={it.label} className="ai-sub"><summary className={'fly-item' + (it.disabled ? ' disabled' : '')}><Icon name={it.icon} size={18} /><span><b>{it.label}</b></span></summary>{!it.disabled && it.sub.map((s: any) => <button key={s.label} className="ai-subitem" onClick={() => { mobileClose(); s.onClick(); }}>{s.label}</button>)}</details>
        : <button key={it.label} className="fly-item" disabled={it.disabled || running} title={it.tip} onClick={() => { mobileClose(); it.onClick(); }}><Icon name={it.icon} size={18} /><span><b>{it.label}</b></span></button>)}</div>}
    <p className="muted small pad ai-note"><Icon name="ShieldCheck" size={13} /> Uses {S.ai.provider?.model}. Selected content is sent to the AI provider configured by your administrator. Results are previewed before anything changes.</p>
  </div>;
}

/* ---------- UI: job bar ---------- */
const REFINE: any = { cluster: [['Fewer clusters', { hint: 'fewer' }], ['More clusters', { hint: 'more' }]], summarize: [['Shorter', { hint: 'concise' }], ['More detailed', { hint: 'detailed' }]], mindmap: [['With sub-ideas', { hint: 'deep' }]] };
export function AiJobBar() {
  const j = useE((s: any) => s.aiJob); const [, tick] = useState(0);
  useEffect(() => { if (j?.status !== 'running') return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [j?.status]);
  useEffect(() => { if (j?.status !== 'preview') return; const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).matches?.('input,textarea,[contenteditable="true"]')) return; if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); acceptAi(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); discardAi(); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [j?.status]);
  if (!j) return null; const secs = Math.round((Date.now() - j.t0) / 1000);
  if (j.status === 'running') return <div className="ai-job" role="status" aria-live="polite"><span className="ai-spin" /><div className="ai-job-txt"><b>{j.label}…</b><span className="muted small">{j.chars ? `${j.chars} characters received` : j.thinking ? `model is thinking (${j.thinking} characters)` : 'waiting for the model'}{j.attempt > 1 ? ' · second attempt (fixing the format)' : ''} · {secs}s</span></div><button className="btn sm" onClick={cancelAi}>Cancel</button></div>;
  if (j.status === 'error') return <div className="ai-job err" role="alert"><Icon name="TriangleAlert" size={18} /><div className="ai-job-txt"><b>{j.label} failed</b><span className="small">{j.error}</span></div><button className="btn sm" onClick={() => retryAi()}>Try again</button><button className="icon-btn sm" aria-label="Close" onClick={() => useE.setState({ aiJob: null })}><Icon name="X" size={15} /></button></div>;
  return <div className="ai-job pv" role="dialog" aria-label="AI preview"><Icon name="Sparkles" size={18} color="#8E4EC6" /><div className="ai-job-txt"><b>{j.label}: {j.preview.note}</b><span className="muted small">Preview – only you can see it until you accept.</span></div>
    {(REFINE[j.action] || []).map(([l, x]: any) => <button key={l} className="btn sm ghost" onClick={() => retryAi(x)}>{l}</button>)}
    <button className="btn sm ghost" title="Ask again" onClick={() => retryAi()}><Icon name="RefreshCw" size={14} />Try again</button><button className="btn sm" onClick={discardAi}>Discard</button><button className="btn sm primary" onClick={acceptAi}><Icon name="Check" size={14} />Accept</button></div>;
}

/* ---------- UI: command palette (Ctrl+K) ---------- */
export function CommandPalette({ commands, onClose }: { commands: any[]; onClose: () => void }) {
  const [q, setQ] = useState(''); const [i, setI] = useState(0);
  const list = useMemo(() => { const t = q.trim().toLowerCase(); return commands.filter((c) => !c.disabled && (!t || (c.label + ' ' + (c.group || '')).toLowerCase().includes(t))); }, [q, commands]);
  const run = (c: any) => { onClose(); setTimeout(() => c.run(), 0); };
  return <Modal title="Command palette" onClose={onClose} cls="palette"><input autoFocus className="palette-in" placeholder="Type a command, e.g. “summarize” or “cluster”" value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} aria-label="Search commands"
    onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(list.length - 1, i + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)); } else if (e.key === 'Enter' && list[i]) { e.preventDefault(); run(list[i]); } }} />
    <div className="palette-list" role="listbox">{list.length ? list.map((c, k) => <button key={c.label} role="option" aria-selected={k === i} className={'palette-item' + (k === i ? ' on' : '')} onMouseEnter={() => setI(k)} onClick={() => run(c)}><Icon name={c.icon || 'ChevronRight'} size={16} /><span>{c.label}</span>{c.group && <small className="muted">{c.group}</small>}</button>) : <p className="muted small pad">No matching command.</p>}</div></Modal>;
}
export function aiCommands(openHub: () => void): any[] {
  if (!aiAvailable()) return []; const os = selObjs(); const st = stickyIds(os).length; const tx = textIds(os).length; const mm = os.some((o: any) => isMM(o)); const g = 'AI assist';
  return [
    { label: 'Open AI assist (ideas, flow chart, board)', icon: 'Sparkles', group: g, run: openHub },
    { label: 'AI: More like these', icon: 'Lightbulb', group: g, disabled: !tx, run: () => runOnSelection('similar') },
    { label: 'AI: Cluster by topic', icon: 'Group', group: g, disabled: st < 2, run: () => runOnSelection('cluster') },
    { label: 'AI: Summarize selection', icon: 'AlignLeft', group: g, disabled: !tx, run: () => runOnSelection('summarize') },
    { label: 'AI: Expand mind map', icon: 'GitBranchPlus', group: g, disabled: !mm, run: () => runOnSelection('mindmap') },
    ...['rewrite', 'shorten', 'professional', 'fix'].map((m) => ({ label: 'AI: ' + MODE_LABEL[m], icon: 'PenLine', group: g, disabled: !tx, run: () => runOnSelection('rewrite', { mode: m }) })),
    ...LANGUAGES.slice(0, 6).map((l) => ({ label: 'AI: Translate to ' + l, icon: 'Languages', group: g, disabled: !tx, run: () => runOnSelection('rewrite', { mode: 'translate', language: l }) })),
    { label: 'AI: Classify sentiment', icon: 'Smile', group: g, disabled: !st, run: () => runOnSelection('sentiment') },
    { label: 'AI: Extract action items', icon: 'ListChecks', group: g, disabled: !tx, run: () => runOnSelection('actions') },
  ];
}
