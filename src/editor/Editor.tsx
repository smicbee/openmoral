import React, { useEffect, useRef, useState } from 'react';
import { useE, useStill } from './store';
import { api, go, rid } from '../api';
import { Icon, Avatar, Menu, Modal } from '../ui';
import Canvas, { defaults, TEXTY } from './Canvas';
import FormatBar, { alignOps, duplicate, groupOps, layerOps, lockOps } from './format';
import { TemplatePicker } from '../pages/Dashboard';
import { STICKY, PALETTE, objBounds, unionBounds } from './geometry';
import { isMM, addMMChild } from './mindmap';
import { AiFlyout, AiJobBar, CommandPalette, aiCommands, aiMenuItems, loadAi, discardAi } from './ai';
import { exportCSV, exportJSON, exportPDF, exportPNG, exportSVG, exportHTMLZip, exportPPTX } from './export';
import { ActivityPanel, AreasPanel, CommentComposer, CommentThread, CommentsPanel, Confetti, FindBar, IconsPanel, LibraryPanel, Minimap, OutlinePanel, PresentBar, ShapesPanel, ShareModal, ShortcutsModal, TimerBadge, TimerModal, UsersPanel, VoteBar, VoteBegin, VoteDelete, VoteResults, VoteStartModal, ROLE_LABEL } from './panels';

const MAC = /Mac/i.test(navigator.platform);
const EMOJIS = ['👍', '❤️', '😂', '👏', '🎉', '😮', '🤔', '👎'];
const STAMPS = ['👍', '👎', '❤️', '⭐', '✅', '❌', '❓', '❗', '💡', '🔥', '🎯', '🚀', '⚠️', '📌', '🏆', '💬', '😀', '😂', '😍', '🤔', '😮', '😢', '😡', '🙌', '👏', '🎉', '💰', '⏰', '📈', '📉', '🐞', '🔒'];

export default function Editor({ id, me }: { id: string; me: any }) {
  (window as any).__nm = useE;
  const S = useStill(); const [meta, setMeta] = useState<any>(null); const [modal, setModal] = useState<any>(null); const [menu, setMenu] = useState<any>(null); const [fly, setFly] = useState<string | null>(null);
  const [find, setFind] = useState(false); const [showMap, setShowMap] = useState(() => innerWidth > 900); const [titleEdit, setTitleEdit] = useState(false); const fileRef = useRef<HTMLInputElement>(null); const imgRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null); const [rooms, setRooms] = useState<any[]>([]); const [shareTab, setShareTab] = useState('share'); const laserHeld = useRef(false); const laserLatched = useRef(false); const uploadPos = useRef<any>(null);

  useEffect(() => { useE.getState().disconnect(); laserHeld.current = false; laserLatched.current = false; document.body.classList.remove('laser-on'); useE.setState({ objects: {}, sel: [], undoS: [], redoS: [], status: 'connecting', comments: [], sessions: [], timer: null, state: { outline: [] }, tool: 'select', view: { x: 0, y: 0, z: 1 }, you: null, panel: null, presenting: false, following: null, votingUi: null, openComment: null, commentDraft: null, editing: null, laser: false, lasers: {} }); api('/murals/' + id).then((d) => { setMeta(d.mural); if (d.mural.role === 'owner' && !me.isGuest) api(`/workspaces/${d.mural.wsId}/rooms`).then((r) => setRooms(r.rooms)).catch(() => {}); /* rooms only feed “Move to room” (owners) */ }).catch(() => useE.setState({ status: 'denied' })); useE.getState().connect(id); loadAi(id); return () => { discardAi(); laserHeld.current = false; laserLatched.current = false; document.body.classList.remove('laser-on'); useE.setState({ aiJob: null, ai: null, laser: false }); useE.getState().disconnect(); }; }, [id]);
  useEffect(() => { document.title = (S.title || 'Mural') + ' – OpenMoral'; return () => { document.title = 'OpenMoral'; }; }, [S.title]);
  // initial fit once the first hello arrives
  const fitted = useRef(false); useEffect(() => { if (S.you && !fitted.current) { fitted.current = true; setTimeout(() => { const o = Object.values(useE.getState().objects); if (o.length) useE.getState().fitAll(); else useE.setState({ view: { x: innerWidth / 2 - 100, y: innerHeight / 2 - 100, z: 1 } }); }, 50); } }, [S.you]);
  // broadcast own viewport
  // take-control
  useEffect(() => { if (S.control) S.send({ t: 'fx', kind: 'control', on: true, v: useE.getState().view }); }, [S.control]);
  useEffect(() => { const E = useE.getState(); const g = ({ sticky: 'sticky', text: 'text', shape: 'shapes', connector: 'shapes', line: 'shapes', icon: 'icon', area: 'area', table: 'table', draw: 'draw', mindmap: 'mindmap' } as any)[E.tool]; if (g && E.toolHidden(g)) { useE.setState({ tool: 'select' }); setFly(null); } }, [S.state.toolbarHidden, S.tool, S.role]);
  useEffect(() => { if (!S.toast) return; const t = setTimeout(() => useE.setState({ toast: null }), 3500); return () => clearTimeout(t); }, [S.toast]);

  /* uploads */
  const upload = async (files: File[], at?: any) => {
    const E = useE.getState(); if (!E.canEdit()) return E.toastMsg('You have view-only access.', 'err'); let w = at || E.viewCenter(); let n = 0;
    for (const f of files) {
      try {
        const r = await fetch(`/api/murals/${id}/upload`, { method: 'POST', headers: { 'x-openmoral': '1', 'x-filename': encodeURIComponent(f.name), 'content-type': f.type || 'application/octet-stream' }, body: f, credentials: 'same-origin' }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
        let o: any;
        if (/^image\/(png|jpe?g|gif|webp|svg\+xml)/.test(f.type)) { const dim: any = await new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res({ w: 300, h: 200 }); im.src = d.url; }); const sc = Math.min(1, 480 / Math.max(dim.w, 1), 480 / Math.max(dim.h, 1)); o = E.mk('image', { x: Math.round(w.x - (dim.w * sc) / 2 + n * 30), y: Math.round(w.y - (dim.h * sc) / 2 + n * 30), w: Math.round(dim.w * sc), h: Math.round(dim.h * sc), src: d.url, name: d.name }); }
        else o = E.mk('file', { x: Math.round(w.x - 120 + n * 30), y: Math.round(w.y - 36 + n * 30), w: 240, h: 72, src: d.url, name: d.name, size: d.size, mime: d.mime });
        E.commit([{ op: 'add', obj: o }]); E.select([o.id]); n++;
      } catch (e: any) { E.toastMsg('Upload failed: ' + e.message, 'err'); }
    }
  };
  useEffect(() => { (window as any).nmUpload = upload; return () => { delete (window as any).nmUpload; }; });

  /* keyboard */
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; if (t.matches?.('input,textarea,select,[contenteditable="true"]')) return; const E = useE.getState(); const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      if (mod && e.altKey) {
        const m: any = { KeyN: () => place('sticky', { shape: 'square' }), KeyM: () => place('sticky', { shape: 'rect' }), KeyX: () => place('sticky', { shape: 'circle' }), KeyH: () => place('text', { kind: 'title' }), KeyT: () => place('text', { kind: 'textbox' }), KeyR: () => place('shape', { shape: 'rect' }), KeyO: () => place('shape', { shape: 'ellipse' }), KeyL: () => useE.setState({ tool: 'line' }), KeyC: () => useE.setState({ tool: 'connector' }), KeyU: () => imgRef.current?.click(), Digit0: () => E.zoomBy(1 / E.view.z) };
        const toolOf: any = { KeyN: 'sticky', KeyM: 'sticky', KeyX: 'sticky', KeyH: 'text', KeyT: 'text', KeyR: 'shapes', KeyO: 'shapes', KeyL: 'shapes', KeyC: 'shapes', KeyU: 'image' }; // creation shortcuts need edit rights and a visible tool
        if (m[e.code]) { e.preventDefault(); if (toolOf[e.code] && (!E.canEdit() || E.toolHidden(toolOf[e.code]))) return; m[e.code](); return; } }
      if (mod && !e.altKey) {
        if (k === 'z') { e.preventDefault(); e.shiftKey ? E.redo() : E.undo(); return; } if (k === 'y') { e.preventDefault(); E.redo(); return; }
        if (k === 'c') { e.preventDefault(); E.copy(); return; } if (k === 'x') { e.preventDefault(); E.copy(true); return; } if (k === 'v') return; // paste event
        if (k === 'd') { e.preventDefault(); duplicate(); return; }
        if (k === 'a') { e.preventDefault(); const all = (Object.values(E.objects) as any[]).filter((o) => e.shiftKey || !(o.locked || o.flock)).map((o) => o.id); E.select(all); return; }
        if (k === 'g') { e.preventDefault(); groupOps(!e.shiftKey); return; } if (k === 'l' && e.shiftKey) { e.preventDefault(); lockOps(!E.sel.every((i: string) => E.objects[i]?.locked)); return; }
        // by physical key: with Shift the character is '}' / '{' on US layouts, and other layouts have no bracket key at all
        if (e.code === 'BracketRight' || e.key === ']' || e.key === '}') { e.preventDefault(); layerOps(e.shiftKey ? 'front' : 'forward'); return; } if (e.code === 'BracketLeft' || e.key === '[' || e.key === '{') { e.preventDefault(); layerOps(e.shiftKey ? 'back' : 'backward'); return; }
        if (k === 'f') { e.preventDefault(); setFind(true); return; } if (k === '0') { e.preventDefault(); E.fitAll(); return; }
        if (k === 'k') { e.preventDefault(); setModal('palette'); return; } return;
      }
      if (e.altKey && e.code === 'Digit1') { e.preventDefault(); E.fitAll(); return; } if (e.altKey && e.code === 'Digit2') { e.preventDefault(); E.fitSel(); return; } if (e.altKey && e.code === 'KeyZ') { E.zoomBy(0.8); return; }
      if (e.key === '?') { setModal('keys'); return; }
      if (e.key === 'Escape') { if (E.laser || laserLatched.current || laserHeld.current) { laserLatched.current = false; laserHeld.current = false; useE.getState().setLaser(false); } if (E.presenting) return; if (E.tool !== 'select') useE.setState({ tool: 'select' }); else if (E.commentDraft) useE.setState({ commentDraft: null }); else if (E.openComment) useE.setState({ openComment: null }); else if (find) { setFind(false); useE.setState({ findQ: '' }); } else E.select([]); setFly(null); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (E.sel.length) { e.preventDefault(); E.deleteSel(); } return; }
      if (e.key === 'Enter' && E.sel.length === 1) { const o = E.objects[E.sel[0]]; if (o && TEXTY.has(o.type) && !o.locked) { e.preventDefault(); useE.setState({ editing: o.id }); } return; }
      if (e.key.startsWith('Arrow') && E.sel.length && !E.presenting) { e.preventDefault(); const st = e.shiftKey ? 20 : 2; const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0; const ops: any[] = []; for (const i of E.sel) { const o = E.objects[i]; if (!o || o.locked || (o.flock && !E.fac())) continue; if (o.type === 'connector') { const p: any = {}; if (!o.a.id) p.a = { x: o.a.x + dx, y: o.a.y + dy }; if (!o.b.id) p.b = { x: o.b.x + dx, y: o.b.y + dy }; if (p.a || p.b) ops.push({ op: 'set', id: i, patch: p }); } else ops.push({ op: 'set', id: i, patch: { x: o.x + dx, y: o.y + dy } }); } E.commit(ops); return; }
      if (e.key === 'Tab' && E.sel.length === 1 && isMM(E.objects[E.sel[0]]) && E.canEdit()) { e.preventDefault(); addMMChild(E.sel[0]); return; }
      if (e.key === 'Tab' && E.sel.length === 1 && E.objects[E.sel[0]]?.type === 'sticky' && E.canEdit() && !E.toolHidden('sticky')) { e.preventDefault(); const o = E.objects[E.sel[0]]; const n = E.mk('sticky', { ...o, id: undefined, text: '', x: o.x + o.w + 30, reactions: undefined, grp: undefined, locked: undefined }); delete n.reactions; n.id = rid(); n.z = E.nextZ(); E.commit([{ op: 'add', obj: n }]); E.select([n.id]); useE.setState({ editing: n.id }); return; }
      if (e.key === 'h' && !mod && !e.altKey && E.fac()) { if (e.repeat) return; laserHeld.current = true; E.setLaser(true); return; }
      if (e.key === 'z' && !mod) { E.zoomBy(1.25); return; }
      if (!e.shiftKey && !e.altKey) { if (k === 'd') { if (!E.canEdit() || E.toolHidden('draw')) return; useE.setState({ tool: E.tool === 'draw' ? 'select' : 'draw' }); setFly(E.tool === 'draw' ? null : 'draw'); return; } if (k === 'c') { useE.setState({ tool: 'comment' }); return; } if (k === 'v') { useE.setState({ tool: 'select' }); return; } }
    };
    const ku = (e: KeyboardEvent) => { if ((e.key === 'h' || e.key === 'H') && laserHeld.current) { laserHeld.current = false; if (!laserLatched.current) useE.getState().setLaser(false); } };
    const paste = async (e: ClipboardEvent) => {
      const t = e.target as HTMLElement; if (t.matches?.('input,textarea,[contenteditable],[contenteditable] *')) return; const E = useE.getState(); if (!E.canEdit()) return; e.preventDefault();
      const files = Array.from(e.clipboardData?.files || []); if (files.length) { upload(files); return; }
      const txt = e.clipboardData?.getData('text/plain') || '';
      if (txt.startsWith('openmoral:')) { try { E.pasteObjs(JSON.parse(txt.slice(10)), E.viewCenter()); return; } catch {} }
      if (E.clipboard.length && !txt) { E.pasteObjs(E.clipboard, E.viewCenter()); return; }
      if (txt.trim()) { const base = defaults('sticky', { color: E.toolOpts.stickyColor }); const c = E.viewCenter(); const o = E.mk('sticky', { ...base, text: txt.slice(0, 600), x: Math.round(c.x - 70), y: Math.round(c.y - 70) }); E.commit([{ op: 'add', obj: o }]); E.select([o.id]); }
      else if (E.clipboard.length) E.pasteObjs(E.clipboard, E.viewCenter());
    };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('paste', paste); };
  }, [find, id]);

  const place = (type: string, o: any = {}) => { const E = useE.getState(); const w = E.viewCenter(); const base = defaults(type, { ...o, color: o.color || E.toolOpts.stickyColor }); const ob = E.mk(type, { ...base, x: Math.round(w.x - base.w / 2), y: Math.round(w.y - base.h / 2) }); E.commit([{ op: 'add', obj: ob }]); E.select([ob.id]); if (['sticky', 'text', 'shape'].includes(type)) useE.setState({ editing: ob.id }); };
  const selOf = () => { const E = useE.getState(); return E.sel.map((i: string) => E.objects[i]).filter(Boolean); };
  const ctxItems = (): any[] => {
    const E = useE.getState(); const os = selOf(); const mod = MAC ? '⌘' : 'Ctrl+'; const w = E.ctxWorld || E.viewCenter(); const edit = E.canEdit();
    if (!os.length) return [{ label: 'Add sticky note here', icon: 'StickyNote', disabled: !edit || E.toolHidden('sticky'), onClick: () => { const base = defaults('sticky', { color: E.toolOpts.stickyColor }); const o = E.mk('sticky', { ...base, x: Math.round(w.x - 69), y: Math.round(w.y - 69) }); E.commit([{ op: 'add', obj: o }]); E.select([o.id]); useE.setState({ editing: o.id }); } }, { label: 'Add comment', icon: 'MessageSquarePlus', onClick: () => useE.setState({ commentDraft: { x: w.x, y: w.y } }) }, { divider: true },
      { label: 'Paste', icon: 'ClipboardPaste', shortcut: mod + 'V', disabled: !edit || !E.clipboard.length, onClick: () => E.pasteObjs(E.clipboard, w) }, { label: 'Select all', icon: 'BoxSelect', shortcut: mod + 'A', onClick: () => E.select((Object.values(E.objects) as any[]).filter((o) => !(o.locked || o.flock)).map((o) => o.id)) }, { divider: true }, { label: 'Zoom to fit', icon: 'Maximize', shortcut: 'Alt+1', onClick: () => E.fitAll() }];
    const lockedAll = os.every((o: any) => o.locked); const frozenAll = os.every((o: any) => E.frozen(o)); const hasGroup = os.some((o: any) => o.grp); const stickies = os.length === 1 && os[0].type === 'sticky';
    return [
      { label: 'Cut', icon: 'Scissors', shortcut: mod + 'X', disabled: !edit || frozenAll, onClick: () => E.copy(true) }, { label: 'Copy', icon: 'Copy', shortcut: mod + 'C', onClick: () => E.copy() }, { label: 'Paste', icon: 'ClipboardPaste', shortcut: mod + 'V', disabled: !edit || !E.clipboard.length, onClick: () => E.pasteObjs(E.clipboard, w) }, { label: 'Duplicate', icon: 'CopyPlus', shortcut: mod + 'D', disabled: !edit, onClick: duplicate }, { label: 'Delete', icon: 'Trash2', shortcut: 'Del', danger: true, disabled: !edit || frozenAll, onClick: () => E.deleteSel() }, { divider: true },
      { label: 'Group', icon: 'Group', shortcut: mod + 'G', disabled: os.length < 2 || !edit, onClick: () => groupOps(true) }, { label: 'Ungroup', icon: 'Ungroup', shortcut: mod + 'Shift+G', disabled: !hasGroup || !edit, onClick: () => groupOps(false) }, { label: lockedAll ? 'Unlock' : 'Lock', icon: lockedAll ? 'LockOpen' : 'Lock', shortcut: mod + 'Shift+L', disabled: !edit, onClick: () => lockOps(!lockedAll) },
      E.fac() && { label: os.every((o: any) => o.flock) ? 'Remove facilitator lock' : 'Facilitator lock', icon: 'ShieldCheck', tip: 'Only facilitators can move or edit these objects', onClick: () => lockOps(!os.every((o: any) => o.flock), true) }, { divider: true },
      { label: 'Layer', icon: 'Layers', disabled: !edit, sub: [{ label: 'Bring to front', shortcut: mod + 'Shift+]', onClick: () => layerOps('front') }, { label: 'Bring forward', shortcut: mod + ']', onClick: () => layerOps('forward') }, { label: 'Send backward', shortcut: mod + '[', onClick: () => layerOps('backward') }, { label: 'Send to back', shortcut: mod + 'Shift+[', onClick: () => layerOps('back') }] },
      { label: 'Align', icon: 'AlignStartVertical', disabled: os.length < 2 || !edit, sub: [['left', 'Align left'], ['center', 'Align center'], ['right', 'Align right'], ['top', 'Align top'], ['middle', 'Align middle'], ['bottom', 'Align bottom']].map(([k, l]) => ({ label: l, onClick: () => alignOps(k) })) },
      { label: 'Distribute', icon: 'AlignHorizontalSpaceAround', disabled: os.length < 3 || !edit, sub: [{ label: 'Horizontally', onClick: () => alignOps('dist-h') }, { label: 'Vertically', onClick: () => alignOps('dist-v') }] },
      stickies && { label: 'React', icon: 'SmilePlus', disabled: !edit, sub: ['👍', '❤️', '😂', '🎉', '👏', '🤔'].map((em) => ({ label: em, onClick: () => E.send({ t: 'react', id: os[0].id, emoji: em }) })) }, { divider: true },
      E.ai?.available && edit && { label: 'AI actions', icon: 'Sparkles', sub: aiMenuItems() }, E.ai?.available && edit && { divider: true },
      { label: 'Add comment', icon: 'MessageSquarePlus', onClick: () => { const b = unionBounds(os, E.objects)!; useE.setState({ commentDraft: { x: b.x + b.w, y: b.y, objId: os.length === 1 ? os[0].id : null } }); } },
      E.fac() && { label: 'Add to outline', icon: 'ListTree', onClick: () => { const o = os.length === 1 ? os[0] : null; const steps = E.state.outline || []; E.send({ t: 'state', outline: [...steps, { id: rid(), title: (o?.title || o?.text || `Step ${steps.length + 1}`).split('\n')[0].slice(0, 40), objId: o?.type === 'area' ? o.id : null, rect: unionBounds(os, E.objects), hidden: false }] }); E.toastMsg('Added to outline'); } },
      { label: 'Zoom to selection', icon: 'ZoomIn', shortcut: 'Alt+2', onClick: () => E.fitSel() }, { label: 'Save to content library', icon: 'BookmarkPlus', onClick: async () => { const name = prompt('Name for the saved content', (os[0].text || os[0].title || 'Saved content').slice(0, 30)); if (name) { await api('/library', { body: { name, objects: os } }); E.toastMsg('Saved to content library'); } } },
      { label: 'Export selection as PNG', icon: 'Image', onClick: () => exportPNG(E.title + '-selection', os, E.objects) },
    ];
  };
  const openCtx = (x: number, y: number) => { const n = ctxItems().filter(Boolean).length; setMenu({ kind: 'ctx', x: Math.max(8, Math.min(x, innerWidth - 250)), y: Math.max(8, Math.min(y, innerHeight - n * 31 - 24)) }); };

  if (S.status === 'denied') return <div className="auth-wrap single"><div className="auth-card"><h2>No access to this mural</h2><p className="muted">It may not exist, or you do not have permission to open it.</p><a className="btn primary" href="/" onClick={(e) => { e.preventDefault(); go('/'); }}>Back to dashboard</a></div></div>;
  const role = S.role; const fac = S.fac(); const edit = S.canEdit(); const active = S.sessions.find((s: any) => s.status === 'active');
  const tools: any[] = [
    ...(S.ai?.available ? [{ id: 'ai', icon: 'Sparkles', label: 'AI assist', key: '', click: () => { setFly(fly === 'ai' ? null : 'ai'); loadAi(id); }, edit: true }] : []),
    { id: 'select', icon: 'MousePointer2', label: 'Select', key: 'V', click: () => { useE.setState({ tool: 'select' }); setFly(null); } },
    { id: 'hand', icon: 'Hand', label: 'Hand (pan the canvas)', key: 'Space', click: () => { useE.setState({ tool: S.tool === 'hand' ? 'select' : 'hand' }); setFly(null); } },
    { id: 'sticky', icon: 'StickyNote', label: 'Sticky note', key: MAC ? '⌃⌥N' : 'Ctrl+Alt+N', click: () => { useE.setState({ tool: 'sticky' }); setFly('sticky'); }, edit: true },
    { id: 'text', icon: 'Type', label: 'Text', key: MAC ? '⌃⌥T' : 'Ctrl+Alt+T', click: () => { useE.setState({ tool: 'text' }); setFly('text'); }, edit: true },
    { id: 'shapes', icon: 'Shapes', label: 'Shapes & connectors', key: '', click: () => setFly(fly === 'shapes' ? null : 'shapes'), edit: true, on: ['shape', 'connector', 'line'].includes(S.tool) },
    { id: 'icon', icon: 'Smile', label: 'Icons', key: '', click: () => setFly(fly === 'icons' ? null : 'icons'), edit: true, on: S.tool === 'icon' },
    { id: 'area', icon: 'Frame', label: 'Frameworks & areas', key: '', click: () => setFly(fly === 'areas' ? null : 'areas'), edit: true, on: S.tool === 'area' },
    { id: 'table', icon: 'Table2', label: 'Table', key: '', click: () => setFly(fly === 'table' ? null : 'table'), edit: true, on: S.tool === 'table' },
    { id: 'image', icon: 'ImagePlus', label: 'Images, emoji and files', key: MAC ? '⌃⌥U' : 'Ctrl+Alt+U', click: () => setFly(fly === 'image' ? null : 'image'), edit: true },
    { id: 'mindmap', icon: 'Network', label: 'Mind map', key: '', click: () => { useE.setState({ tool: S.tool === 'mindmap' ? 'select' : 'mindmap' }); setFly(null); S.toastMsg('Click the canvas to place the central topic. Tab adds a child, Enter a sibling.'); }, edit: true },
    { id: 'draw', icon: 'Pencil', label: 'Draw', key: 'D', click: () => { useE.setState({ tool: S.tool === 'draw' ? 'select' : 'draw' }); setFly(S.tool === 'draw' ? null : 'draw'); }, edit: true },
    { id: 'comment', icon: 'MessageSquare', label: 'Comment', key: 'C', click: () => useE.setState({ tool: S.tool === 'comment' ? 'select' : 'comment' }) },
    { id: 'templates', icon: 'LayoutTemplate', label: 'Templates', key: '', click: () => setModal('templates'), edit: true },
    { id: 'library', icon: 'Library', label: 'Content library', key: '', click: () => setFly(fly === 'library' ? null : 'library'), edit: true },
  ];
  const hiddenTools: string[] = fac ? [] : S.state.toolbarHidden || [];
  const isOn = (t: any) => t.on ?? (S.tool === t.id || (fly === t.id));
  const closeFly = () => setFly(null);
  const togglePanel = (p: string) => useE.setState({ panel: S.panel === p ? null : p });
  const mural = meta;
  const exportItems = [
    { label: 'Entire mural as PNG image', icon: 'Image', onClick: async () => { const o = Object.values(S.objects); if (!o.length) return S.toastMsg('The mural is empty.', 'err'); await exportPNG(S.title, o, S.objects); } },
    { label: 'Entire mural as PDF', icon: 'FileText', onClick: async () => { const o = Object.values(S.objects); if (!o.length) return S.toastMsg('The mural is empty.', 'err'); await exportPDF(S.title, o, S.objects); } },
    { label: 'Selection as PNG image', icon: 'Crop', disabled: !S.sel.length, onClick: () => exportPNG(S.title + '-selection', selOf(), S.objects) },
    { label: 'Entire mural as SVG (vector)', icon: 'PenTool', onClick: async () => { const o = Object.values(S.objects); if (!o.length) return S.toastMsg('The mural is empty.', 'err'); await exportSVG(S.title, o, S.objects); } },
    { label: 'HTML website (ZIP, works offline)', icon: 'FileArchive', tip: 'Static page with the board image, every area and its content, and all images', onClick: async () => { const o = Object.values(S.objects); if (!o.length) return S.toastMsg('The mural is empty.', 'err'); S.toastMsg('Preparing HTML export…'); await exportHTMLZip(S.title, o, S.objects, S.state.outline || []); } },
    { label: 'PowerPoint (.pptx)', icon: 'Presentation', tip: 'One slide for the whole mural, then one per outline step (or per titled area)', onClick: async () => { const o = Object.values(S.objects); if (!o.length) return S.toastMsg('The mural is empty.', 'err'); S.toastMsg('Preparing PowerPoint…'); const n = await exportPPTX(S.title, o, S.objects, S.state.outline || []); if (n) S.toastMsg(`Exported ${n} slide${n === 1 ? '' : 's'}`); } },
    { label: 'Sticky notes as CSV', icon: 'Table', onClick: () => { const n = exportCSV(S.title, Object.values(S.objects), S.users); S.toastMsg(`Exported ${n} sticky notes`); } },
    { label: 'Backup as JSON (.openmoral.json)', icon: 'Braces', onClick: () => exportJSON(S.title, Object.values(S.objects)) },
    fac && { label: 'Embed code…', icon: 'Code', tip: 'Embed a live, view-only copy of this mural in another web page', onClick: () => { setModal('share'); setShareTab('embed'); } },
    { divider: true }, { label: 'Publish as template…', icon: 'BookmarkPlus', disabled: role !== 'owner', onClick: async () => { const n = prompt('Template name', S.title); if (n) { await api(`/murals/${id}/publish`, { body: { name: n } }); S.toastMsg('Published to your workspace templates'); } } },
  ];
  const muralMenu = [
    { label: 'Back to dashboard', icon: 'ArrowLeft', onClick: () => go('/') }, { divider: true },
    { label: 'Rename', icon: 'Pencil', disabled: !fac, onClick: () => setTitleEdit(true) },
    { label: mural?.starred ? 'Remove from starred' : 'Add to starred', icon: 'Star', onClick: async () => { const d = await api('/murals/' + id, { method: 'PATCH', body: { starred: !mural.starred } }); setMeta(d.mural); } },
    { label: 'Make a copy', icon: 'CopyPlus', disabled: me.isGuest, onClick: async () => { const d = await api(`/murals/${id}/duplicate`, { body: {} }); S.toastMsg('Copy created'); window.open('/m/' + d.id, '_blank'); } },
    { label: 'Move to room', icon: 'FolderInput', disabled: role !== 'owner', sub: [{ label: '— No room —', checked: !mural?.roomId, onClick: async () => { const d = await api('/murals/' + id, { method: 'PATCH', body: { roomId: null } }); setMeta(d.mural); } }, ...rooms.map((r) => ({ label: r.name, checked: mural?.roomId === r.id, onClick: async () => { const d = await api('/murals/' + id, { method: 'PATCH', body: { roomId: r.id } }); setMeta(d.mural); } }))] },
    { label: 'Export', icon: 'Download', sub: exportItems.filter((x: any) => x && !x.divider) },
    { label: 'Import backup (.openmoral.json)…', icon: 'Upload', disabled: !edit, tip: 'Adds the content of a JSON backup to this mural', onClick: () => jsonRef.current?.click() }, { divider: true },
    { header: 'View' }, { label: 'Auto-align (snapping)', checked: S.snap, onClick: () => useE.setState({ snap: !S.snap }) }, { label: 'Snap to grid', checked: S.gridSnap, onClick: () => { localStorage.setItem('nm_grid', S.gridSnap ? '0' : '1'); useE.setState({ gridSnap: !S.gridSnap }); } }, { label: 'Show mini-map', checked: showMap, onClick: () => setShowMap(!showMap) }, { label: 'Hide other cursors', checked: S.hideCursors, onClick: () => useE.setState({ hideCursors: !S.hideCursors }) }, { label: 'Scroll wheel zooms (instead of panning)', checked: S.scrollMode === 'zoom', onClick: () => { const m = S.scrollMode === 'zoom' ? 'pan' : 'zoom'; localStorage.setItem('nm_scroll', m); useE.setState({ scrollMode: m }); } },
    { divider: true }, { label: 'Delete mural', icon: 'Trash2', danger: true, disabled: role !== 'owner', onClick: async () => { if (confirm('Move this mural to trash?')) { await api('/murals/' + id, { method: 'DELETE' }); go('/'); } } },
  ];
  const facMenu = [
    { label: 'Timer…', icon: 'Timer', onClick: () => setModal('timer') }, S.timer && { label: 'Stop timer', icon: 'TimerOff', onClick: () => S.send({ t: 'timer', action: 'reset' }) },
    { label: 'Voting', icon: 'Vote', sub: [{ label: 'Start voting session', icon: 'Play', disabled: !!active, onClick: () => setModal('voteStart') }, { label: 'Show results page', icon: 'BarChart3', onClick: () => setModal('voteResults') }, { label: 'Delete voting session', icon: 'Trash2', onClick: () => setModal('voteDelete') }] },
    { label: 'Private mode', icon: S.state.private ? 'EyeOff' : 'Eye', checked: !!S.state.private, tip: 'Everyone adds content privately until you end private mode', onClick: () => S.send({ t: 'private', on: !S.state.private }) },
    { label: 'Summon participants', icon: 'Megaphone', tip: 'Bring everyone to your current view', onClick: () => { S.send({ t: 'fx', kind: 'summon', v: useE.getState().view }); S.toastMsg('Participants summoned'); } },
    { label: S.control ? 'Stop taking control' : 'Take control', icon: 'Crosshair', tip: 'Everyone follows your view until you stop', onClick: () => { if (S.control) { S.send({ t: 'fx', kind: 'control', on: false }); useE.setState({ control: false, banner: null }); } else useE.setState({ control: true, banner: { msg: 'You are guiding the group. Everyone follows your view.', keep: true, mine: true } }); } },
    { label: 'Laser pointer', icon: 'Zap', shortcut: 'H', checked: !!S.laser, tip: 'Fading trail in your colour, visible to everyone. Hold H, or click again / Esc to stop.', onClick: () => { laserLatched.current = !laserLatched.current; const on = laserLatched.current || laserHeld.current; useE.getState().setLaser(on); if (on) useE.getState().toastMsg('Laser pointer on. Move to draw; Esc or this menu turns it off.'); } },
    { label: 'Celebrate', icon: 'PartyPopper', onClick: () => { S.send({ t: 'fx', kind: 'celebrate' }); useE.setState({ fxCelebrate: S.fxCelebrate + 1 }); } }, { divider: true },
    { label: 'Customize toolbar…', icon: 'PanelLeft', tip: 'Hide tools from participants to keep them focused', onClick: () => setModal('toolbar') },
    { label: 'Facilitator lock selection', icon: 'ShieldCheck', disabled: !S.sel.length, onClick: () => lockOps(!selOf().every((o: any) => o.flock), true) },
    { label: 'Hide cursors', icon: 'MousePointer2Off', checked: S.hideCursors, tip: 'Hide other people’s cursors on your screen', onClick: () => useE.setState({ hideCursors: !S.hideCursors }) },
    { label: 'Hide cursors for everyone', icon: 'EyeOff', checked: !!S.state.hideCursors, tip: 'Participants stop seeing each other’s cursors (facilitators still see them)', onClick: () => S.send({ t: 'state', hideCursors: !S.state.hideCursors }) },
  ];
  const open = (kind: string, e: React.MouseEvent, extra: any = {}) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ kind, x: Math.min(r.left, innerWidth - 260), y: r.bottom + 6, ...extra }); };
  const peers = S.users;
  const zoomMenu = [{ label: 'Zoom to fit', shortcut: 'Alt+1', onClick: () => S.fitAll() }, { label: 'Zoom to selection', shortcut: 'Alt+2', disabled: !S.sel.length, onClick: () => S.fitSel() }, { label: 'Actual size (100%)', shortcut: (MAC ? '⌘⌥' : 'Ctrl+Alt+') + '0', onClick: () => S.zoomBy(1 / useE.getState().view.z) }, { label: '50%', onClick: () => S.zoomBy(0.5 / useE.getState().view.z) }, { label: '200%', onClick: () => S.zoomBy(2 / useE.getState().view.z) }, { divider: true }, { header: 'Zoom settings' }, { label: 'Scroll wheel zooms', checked: S.scrollMode === 'zoom', onClick: () => { localStorage.setItem('nm_scroll', 'zoom'); useE.setState({ scrollMode: 'zoom' }); } }, { label: 'Scroll wheel pans (Ctrl+scroll zooms)', checked: S.scrollMode === 'pan', onClick: () => { localStorage.setItem('nm_scroll', 'pan'); useE.setState({ scrollMode: 'pan' }); } }];

  return <div className={'editor' + (S.presenting ? ' presenting' : '') + (S.state.private ? ' is-private' : '')}>
    {!S.presenting && <header className="topbar">
      <div className="tb-left"><button className="icon-btn" title="Back to dashboard" aria-label="Back to dashboard" onClick={() => go('/')}><Icon name="ArrowLeft" /></button><img src="/logo.svg" alt="" width={26} height={26} />
        {titleEdit ? <input className="title-input" autoFocus defaultValue={S.title} onBlur={async (e) => { setTitleEdit(false); if (e.target.value && e.target.value !== S.title) await api('/murals/' + id, { method: 'PATCH', body: { title: e.target.value } }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setTitleEdit(false); }} />
          : <button className="title-btn" title={fac ? 'Rename mural' : S.title} onClick={() => fac && setTitleEdit(true)}>{S.title}</button>}
        <button className="icon-btn" title="Mural menu" aria-label="Mural menu" onClick={(e) => open('mural', e)}><Icon name="ChevronDown" /></button>
        {role === 'viewer' && <span className="pill warn">View only</span>}</div>
      <div className="tb-center">{S.state.private && <span className="pill private" title="Private mode: what you add is only visible to you until the facilitator ends private mode"><Icon name="EyeOff" size={14} />Private mode</span>}<TimerBadge />{active && <VoteBar session={active} />}</div>
      <div className="tb-right">
        <button className="avatars desk" title="Users in this mural" onClick={() => togglePanel('users')}>{peers.slice(0, 4).map((u: any) => <Avatar key={u.cid} u={u} size={28} ring={u.cid === S.you?.cid} />)}{peers.length > 4 && <span className="avatar more">+{peers.length - 4}</span>}</button>
        <div className="tb-sep desk" />
        <button className="icon-btn desk" title={`Undo (${MAC ? '⌘' : 'Ctrl+'}Z)`} aria-label="Undo" disabled={!S.undoS.length || !edit} onClick={() => S.undo()}><Icon name="Undo2" /></button>
        <button className="icon-btn desk" title={`Redo (${MAC ? '⇧⌘' : 'Ctrl+Shift+'}Z)`} aria-label="Redo" disabled={!S.redoS.length || !edit} onClick={() => S.redo()}><Icon name="Redo2" /></button>
        <button className={'icon-btn desk' + (S.panel === 'activity' ? ' on' : '')} title="Activity log" aria-label="Activity log" onClick={() => togglePanel('activity')}><Icon name="History" /></button>
        <button className={'icon-btn desk' + (S.panel === 'outline' ? ' on' : '')} title="Outline" aria-label="Outline" onClick={() => togglePanel('outline')}><Icon name="ListTree" /></button>
        <button className="icon-btn desk" title="Present" aria-label="Present" disabled={!(S.state.outline || []).filter((s: any) => fac || !s.hidden).length} onClick={() => { const st = (S.state.outline || []).filter((s: any) => fac || !s.hidden); useE.setState({ presenting: true, presentIdx: 0, panel: null }); const r = st[0].objId && S.objects[st[0].objId] ? objBounds(S.objects[st[0].objId], S.objects) : st[0].rect; r && S.zoomTo(r, 60); }}><Icon name="Presentation" /></button>
        <button className={'icon-btn desk' + (S.panel === 'comments' ? ' on' : '')} title="Comments" aria-label="Comments" onClick={() => togglePanel('comments')}><Icon name="MessageSquareText" />{S.comments.filter((c: any) => !c.parent && !c.resolved).length > 0 && <i className="badge">{S.comments.filter((c: any) => !c.parent && !c.resolved).length}</i>}</button>
        <button className={'icon-btn desk' + (find ? ' on' : '')} title={`Find (${MAC ? '⌘' : 'Ctrl+'}F)`} aria-label="Find" onClick={() => setFind(!find)}><Icon name="Search" /></button>
        {fac && <button className={"btn facilitate desk" + (menu?.kind === "fac" ? " open" : "")} title="Facilitation superpowers" onClick={(e) => open('fac', e)}><Icon name="Sparkles" size={16} />Facilitate<Icon name="ChevronDown" size={14} /></button>}
        <button className="btn desk" title="Export" onClick={(e) => open('export', e)}><Icon name="Download" size={16} />Export</button>
        <button className="icon-btn mob" title="More actions" aria-label="More actions" onClick={(e) => open('more', e)}><Icon name="MoreHorizontal" /></button>
        <button className="btn primary" title="Share" onClick={() => setModal('share')}><Icon name="UserPlus" size={16} />Share</button>
        <button className="icon-btn" title="Help and shortcuts" aria-label="Help" onClick={(e) => open('help', e)}><Icon name="CircleHelp" /></button>
      </div></header>}
    <div className="stage">
      {!S.presenting && <nav className="toolbar" aria-label="Visual thinking toolbar">{tools.filter((t) => (!t.edit || edit) && !hiddenTools.includes(t.id)).map((t) => <button key={t.id} className={'tool' + (isOn(t) ? ' on' : '')} aria-label={t.label} onClick={t.click}><Icon name={t.icon} size={20} /><span className="tip">{t.label}{t.key && <kbd>{t.key}</kbd>}</span></button>)}</nav>}
      {!S.presenting && fly && edit && <div className="flyout-wrap">
        {fly === 'sticky' && <div className="flyout"><div className="flyout-head"><b>Sticky notes</b><button className="icon-btn sm" onClick={closeFly}><Icon name="X" size={15} /></button></div><div className="sw-grid">{Object.entries(STICKY).map(([k, v]) => <button key={k} title={k[0].toUpperCase() + k.slice(1)} className={'sw sq' + (S.toolOpts.stickyColor === k ? ' on' : '')} style={{ background: v }} onClick={() => { useE.setState({ toolOpts: { ...S.toolOpts, stickyColor: k }, tool: 'sticky' }); if (S.sel.length === 1 && S.objects[S.sel[0]]?.type === 'sticky') S.commit([{ op: 'set', id: S.sel[0], patch: { color: v } }]); }} />)}</div>
          <div className="sec-label">Shape</div><div className="row">{[['square', 'Square', 'Square'], ['rect', 'Rectangle', 'RectangleHorizontal'], ['circle', 'Circle', 'Circle']].map(([k, l, ic]) => <button key={k} title={l} className={'fb-btn' + (S.toolOpts.stickyShape === k ? ' on' : '')} onClick={() => useE.setState({ toolOpts: { ...S.toolOpts, stickyShape: k }, tool: 'sticky' })}><Icon name={ic} size={18} /></button>)}</div><p className="muted small pad">Click the canvas to place. Double-click anywhere to add one fast.</p></div>}
        {fly === 'text' && <div className="flyout"><div className="flyout-head"><b>Text</b><button className="icon-btn sm" onClick={closeFly}><Icon name="X" size={15} /></button></div>{[['title', 'Title', 'Heading1'], ['heading', 'Heading', 'Heading2'], ['paragraph', 'Paragraph', 'Pilcrow'], ['textbox', 'Text box', 'TextCursorInput']].map(([k, l, ic]) => <button key={k} className={'fly-item' + (S.toolOpts.textKind === k ? ' on' : '')} onClick={() => useE.setState({ toolOpts: { ...S.toolOpts, textKind: k }, tool: 'text' })}><Icon name={ic} size={20} /><span><b>{l}</b></span></button>)}</div>}
        {fly === 'ai' && <AiFlyout onClose={closeFly} me={me} />}
        {fly === 'shapes' && <ShapesPanel onClose={closeFly} />}
        {fly === 'icons' && <IconsPanel onClose={closeFly} onPick={(n: string) => { useE.setState({ tool: 'icon', toolOpts: { ...S.toolOpts, icon: n } }); closeFly(); }} />}
        {fly === 'areas' && <AreasPanel onClose={closeFly} />}
        {fly === 'library' && <LibraryPanel onClose={closeFly} />}
        {fly === 'table' && <div className="flyout"><div className="flyout-head"><b>Table</b><button className="icon-btn sm" onClick={closeFly}><Icon name="X" size={15} /></button></div><TablePicker onPick={(r: number, c: number) => { useE.setState({ tool: 'table', toolOpts: { ...S.toolOpts, tableRows: r, tableCols: c } }); closeFly(); }} /></div>}
        {fly === 'image' && <div className="flyout wide"><div className="flyout-head"><b>Images</b><button className="icon-btn sm" onClick={closeFly}><Icon name="X" size={15} /></button></div><button className="fly-item" onClick={() => { imgRef.current?.click(); closeFly(); }}><Icon name="Image" size={20} /><span><b>Image</b><small>PNG, JPG, GIF, WebP, SVG</small></span></button><button className="fly-item" onClick={() => { fileRef.current?.click(); closeFly(); }}><Icon name="Paperclip" size={20} /><span><b>File</b><small>Any file up to 30 MB</small></span></button><div className="sec-label">Emoji</div><div className="emoji-grid">{STAMPS.map((em) => <button key={em} title={'Add ' + em} aria-label={'Add emoji ' + em} onClick={() => { const E = useE.getState(); const c = E.viewCenter(); const o = E.mk('text', { kind: 'emoji', text: em, fs: 58, w: 80, h: 80, al: 'center', tc: '#20233a', x: Math.round(c.x - 40), y: Math.round(c.y - 40) }); E.commit([{ op: 'add', obj: o }]); E.select([o.id]); }}>{em}</button>)}</div>
          <p className="muted small pad">Drag & drop files onto the canvas or paste images from the clipboard. GIF search needs an external API key and is not included.</p></div>}
        {fly === 'draw' && <div className="flyout"><div className="flyout-head"><b>Draw</b><button className="icon-btn sm" onClick={() => { closeFly(); useE.setState({ tool: 'select' }); }}><Icon name="X" size={15} /></button></div>
          <div className="row">{[['pen', 'Pen', 'Pencil'], ['marker', 'Highlighter', 'Highlighter'], ['eraser', 'Eraser', 'Eraser']].map(([k, l, ic]) => <button key={k} title={l} className={'fb-btn' + (S.toolOpts.draw.mode === k ? ' on' : '')} onClick={() => useE.setState({ tool: 'draw', toolOpts: { ...S.toolOpts, draw: { ...S.toolOpts.draw, mode: k, width: k === 'marker' ? 16 : S.toolOpts.draw.width <= 16 && k === 'pen' ? 4 : S.toolOpts.draw.width } } })}><Icon name={ic} size={18} /></button>)}</div>
          <div className="sw-grid mt">{PALETTE.slice(0, 12).map((c) => <button key={c} className={'sw sq' + (S.toolOpts.draw.color === c ? ' on' : '')} style={{ background: c }} onClick={() => useE.setState({ toolOpts: { ...S.toolOpts, draw: { ...S.toolOpts.draw, color: c, mode: S.toolOpts.draw.mode === 'eraser' ? 'pen' : S.toolOpts.draw.mode } } })} />)}</div>
          <div className="sec-label">Width</div><input type="range" min={1} max={30} value={S.toolOpts.draw.width} onChange={(e) => useE.setState({ toolOpts: { ...S.toolOpts, draw: { ...S.toolOpts.draw, width: +e.target.value } } })} /></div>}
      </div>}
      <main className="canvas-wrap"><Canvas openCtx={openCtx} />
        <FormatBar openMore={(x: number, y: number) => openCtx(x, y)} />
        <CommentThread /><CommentComposer />{find && <FindBar onClose={() => { setFind(false); useE.setState({ findQ: '' }); }} />}
        {S.banner && <div className={'banner' + (S.banner.keep ? ' keep' : '')}><Icon name="Megaphone" size={16} />{S.banner.msg}{S.banner.mine && <button className="btn sm" onClick={() => { S.send({ t: 'fx', kind: 'control', on: false }); useE.setState({ control: false, banner: null }); }}>Stop</button>}{S.banner.keep && !S.banner.mine && <button className="btn sm" onClick={() => useE.setState({ following: null, banner: null })}>Leave</button>}</div>}
        {S.status === 'reconnecting' && <div className="banner warn"><Icon name="WifiOff" size={16} />Connection lost. Reconnecting…</div>}
        {S.toast && <div className={'toast ' + (S.toast.kind || '')} role="status">{S.toast.msg}</div>}
        {!S.presenting && <AiJobBar />}
        {S.following && S.users.find((u: any) => u.cid === S.following) && !S.banner?.keep && <div className="banner"><Icon name="Eye" size={16} />Following {S.users.find((u: any) => u.cid === S.following)?.name}<button className="btn sm" onClick={() => useE.setState({ following: null })}>Stop following</button></div>}
        {S.presenting && <PresentBar />}
        {!S.presenting && <div className="bottom-left">
          <div className="react-bar" title="Reactions">{EMOJIS.map((em) => <button key={em} aria-label={'React ' + em} title={'React with ' + em} onClick={() => { const c = S.viewCenter(); S.send({ t: 'fx', kind: 'react', emoji: em, x: c.x, y: c.y }); useE.setState({ reactions: [...useE.getState().reactions, { id: rid(), emoji: em, x: c.x, y: c.y, from: 'You', t: Date.now() }] }); }}>{em}</button>)}</div></div>}
        {!S.presenting && <div className="bottom-right">{showMap && <Minimap />}
          <div className="zoom-bar"><button className="icon-btn sm" title="Zoom out" aria-label="Zoom out" onClick={() => S.zoomBy(0.8)}><Icon name="Minus" size={16} /></button><button className="zoom-val" title="Zoom options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ kind: 'zoom', x: r.left - 120, y: r.top - 250 }); }}><ZoomPct /></button><button className="icon-btn sm" title="Zoom in" aria-label="Zoom in" onClick={() => S.zoomBy(1.25)}><Icon name="Plus" size={16} /></button><button className="icon-btn sm" title="Zoom to fit (Alt+1)" aria-label="Zoom to fit" onClick={() => S.fitAll()}><Icon name="Maximize" size={16} /></button><button className={'icon-btn sm' + (showMap ? ' on' : '')} title="Toggle mini-map" aria-label="Toggle mini-map" onClick={() => setShowMap(!showMap)}><Icon name="Map" size={16} /></button></div></div>}
      </main>
      {!S.presenting && S.panel === 'comments' && <CommentsPanel onClose={() => useE.setState({ panel: null })} />}
      {!S.presenting && S.panel === 'outline' && <OutlinePanel onClose={() => useE.setState({ panel: null })} />}
      {!S.presenting && S.panel === 'activity' && <ActivityPanel id={id} onClose={() => useE.setState({ panel: null })} />}
      {!S.presenting && S.panel === 'users' && <UsersPanel id={id} onClose={() => useE.setState({ panel: null })} />}
    </div>
    <Confetti /><ViewSync />
    <input ref={imgRef} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(Array.from(e.target.files || [])); e.target.value = ''; }} />
    <input ref={fileRef} type="file" multiple hidden onChange={(e) => { upload(Array.from(e.target.files || [])); e.target.value = ''; }} />
    <input ref={jsonRef} type="file" accept=".json,application/json" hidden aria-label="Import backup" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importBackup(await f.text()); }} />
    {menu?.kind === 'mural' && <Menu items={muralMenu} onClose={() => setMenu(null)} style={{ left: 60, top: 54 }} />}
    {menu?.kind === 'fac' && <Menu items={facMenu} onClose={() => setMenu(null)} style={{ left: menu.x - 100, top: menu.y }} />}
    {menu?.kind === 'export' && <Menu items={exportItems} onClose={() => setMenu(null)} style={{ left: menu.x - 160, top: menu.y }} />}
    {menu?.kind === 'help' && <Menu items={[{ label: 'Keyboard shortcuts', icon: 'Keyboard', shortcut: '?', onClick: () => setModal('keys') }, { label: 'Quick tips', icon: 'Lightbulb', onClick: () => setModal('tips') }, { label: 'About OpenMoral', icon: 'Info', onClick: () => setModal('about') }]} onClose={() => setMenu(null)} style={{ left: menu.x - 180, top: menu.y }} />}
    {menu?.kind === 'ctx' && <Menu items={ctxItems()} onClose={() => setMenu(null)} style={{ left: menu.x, top: menu.y }} />}
    {menu?.kind === 'more' && <Menu items={[
      { label: 'Undo', icon: 'Undo2', disabled: !S.undoS.length || !edit, onClick: () => S.undo() }, { label: 'Redo', icon: 'Redo2', disabled: !S.redoS.length || !edit, onClick: () => S.redo() }, { divider: true },
      { label: `Users (${S.users.length} online)`, icon: 'Users', onClick: () => togglePanel('users') }, { label: 'Comments', icon: 'MessageSquareText', onClick: () => togglePanel('comments') }, { label: 'Outline', icon: 'ListTree', onClick: () => togglePanel('outline') }, { label: 'Activity log', icon: 'History', onClick: () => togglePanel('activity') }, { label: 'Find', icon: 'Search', onClick: () => setFind(true) }, { divider: true },
      fac && { label: 'Facilitate', icon: 'Sparkles', sub: facMenu.filter(Boolean).filter((x: any) => !x.divider) }, { label: 'Export', icon: 'Download', sub: exportItems.filter((x: any) => x && !x.divider) }, { label: showMap ? 'Hide mini-map' : 'Show mini-map', icon: 'Map', onClick: () => setShowMap(!showMap) }]} onClose={() => setMenu(null)} style={{ right: 8, top: menu.y }} />}
    {menu?.kind === 'zoom' && <Menu items={zoomMenu} onClose={() => setMenu(null)} style={{ left: menu.x, top: menu.y }} />}
    {modal === 'share' && <ShareModal id={id} initialTab={shareTab} onClose={() => { setModal(null); setShareTab('share'); }} />}
    {modal === 'keys' && <ShortcutsModal onClose={() => setModal(null)} />}
    {modal === 'palette' && <CommandPalette onClose={() => setModal(null)} commands={[...aiCommands(() => setFly('ai')),
      { label: 'Zoom to fit', icon: 'Maximize', group: 'View', run: () => useE.getState().fitAll() }, { label: 'Zoom to selection', icon: 'ZoomIn', group: 'View', disabled: !S.sel.length, run: () => useE.getState().fitSel() },
      { label: 'Find on board', icon: 'Search', group: 'View', run: () => setFind(true) }, { label: showMap ? 'Hide mini-map' : 'Show mini-map', icon: 'Map', group: 'View', run: () => setShowMap(!showMap) },
      { label: 'Insert template…', icon: 'LayoutTemplate', group: 'Insert', disabled: !edit, run: () => setModal('templates') }, { label: 'Comments', icon: 'MessageSquareText', group: 'Panels', run: () => togglePanel('comments') },
      { label: 'Activity log', icon: 'History', group: 'Panels', run: () => togglePanel('activity') }, { label: 'Keyboard shortcuts', icon: 'Keyboard', group: 'Help', run: () => setModal('keys') }]} />}
    {modal === 'timer' && <TimerModal onClose={() => setModal(null)} />}
    {modal === 'voteStart' && <VoteStartModal onClose={() => setModal(null)} />}
    {(modal === 'voteResults' || S.votingUi?.results) && <VoteResults onClose={() => { setModal(null); useE.setState({ votingUi: S.votingUi?.begun ? S.votingUi : null }); }} />}
    {modal === 'voteDelete' && <VoteDelete onClose={() => setModal(null)} />}
    {S.votingUi?.modal && active && <VoteBegin session={active} onClose={() => useE.setState({ votingUi: null })} />}
    {modal === 'templates' && <TemplatePicker title="Insert a template" onClose={() => setModal(null)} onPick={async (t: any) => { setModal(null); const d = await api(`/templates/${t.id}/objects`); const objs = d.objects; if (objs.length) { const out = S.pasteObjs(objs, S.viewCenter()); if (out?.length) { const m: any = Object.fromEntries(out.map((o: any) => [o.id, o])); S.zoomTo(unionBounds(out, { ...S.objects, ...m }), 80); } } }} />}
    {modal === 'toolbar' && <Modal title="Customize toolbar" onClose={() => setModal(null)}><p className="muted small">Unchecked tools are hidden from participants (facilitators always see every tool).</p>{tools.filter((t) => t.id !== 'select' && t.id !== 'comment').map((t) => { const hid = (S.state.toolbarHidden || []).includes(t.id); return <label key={t.id} className="check"><input type="checkbox" checked={!hid} onChange={(e) => S.send({ t: 'state', toolbarHidden: e.target.checked ? (S.state.toolbarHidden || []).filter((x: string) => x !== t.id) : [...(S.state.toolbarHidden || []), t.id] })} />{t.label}</label>; })}</Modal>}
    {modal === 'tips' && <Modal title="Quick tips" onClose={() => setModal(null)}><ul className="tips"><li>Double-click the canvas to add a sticky note, press <kbd>Tab</kbd> while editing for the next one.</li><li>Drag from the round dots of a selected object to draw a connector.</li><li>Hold <kbd>Space</kbd> and drag to pan; scroll to zoom.</li><li>Facilitators: <b>Facilitate</b> → Voting, Timer, Private mode, Summon.</li><li>Right-click an object for layers, align, lock, comment and more.</li></ul></Modal>}
    {modal === 'about' && <Modal title="About OpenMoral" onClose={() => setModal(null)}><p><b>OpenMoral</b> is an independent, self-hosted visual collaboration board. It is an independent open-source project, not affiliated with or endorsed by any commercial whiteboard vendor. Icons by Lucide (ISC license).</p></Modal>}
    {S.votingUi?.show && <div className="show-votes"><Icon name="Vote" size={16} />Showing votes of “{S.sessions.find((s: any) => s.id === S.votingUi.show)?.name}”<button className="btn sm" onClick={() => useE.setState({ votingUi: null })}>Hide</button></div>}
    {S.lightbox && <div className="lightbox" onClick={() => useE.setState({ lightbox: null })}><img src={S.lightbox} alt="" /></div>}
  </div>;
}
// Restores a “Backup as JSON” file into the open mural (new ids, one undo step, at the centre of the view)
export function importBackup(text: string) {
  const E = useE.getState(); let j: any = null; try { j = JSON.parse(text); } catch {}
  const TYPES = new Set(['sticky', 'text', 'shape', 'connector', 'draw', 'image', 'file', 'icon', 'area', 'table']);
  const list = j?.app === 'openmoral' && Array.isArray(j.objects) ? j.objects.filter((o: any) => o && typeof o.id === 'string' && TYPES.has(o.type)) : null;
  if (!list) return E.toastMsg('This file is not an OpenMoral backup (.openmoral.json).', 'err');
  if (!list.length) return E.toastMsg('The backup contains no objects.', 'err');
  const out = E.pasteObjs(list, E.viewCenter()); if (out?.length) { const m: any = Object.fromEntries(out.map((o: any) => [o.id, o])); E.zoomTo(unionBounds(out, { ...useE.getState().objects, ...m }), 80); E.toastMsg(`Imported ${out.length} object${out.length === 1 ? '' : 's'}`); }
}
function TablePicker({ onPick }: any) {
  const [h, setH] = useState<[number, number]>([2, 2]);
  return <div className="table-pick"><div className="tp-grid" onMouseLeave={() => setH([2, 2])}>{Array.from({ length: 36 }, (_, i) => { const r = Math.floor(i / 6), c = i % 6; return <button key={i} className={r <= h[0] && c <= h[1] ? 'on' : ''} aria-label={`${r + 1} by ${c + 1}`} onMouseEnter={() => setH([r, c])} onClick={() => onPick(r + 1, c + 1)} />; })}</div><div className="muted small center">{h[0] + 1} × {h[1] + 1} table</div></div>;
}
// pan/zoom-dependent bits live in tiny components so the editor chrome does not re-render on every camera move
function ZoomPct() { const z = useE((s: any) => s.view.z); return <>{Math.round(z * 100)}%</>; }
function ViewSync() { const v = useE((s: any) => s.view); useEffect(() => { const t = setTimeout(() => useE.getState().send({ t: 'view', v }), 80); return () => clearTimeout(t); }, [v]); return null; }
