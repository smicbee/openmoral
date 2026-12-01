import { SHAPES, connGeom, headPath, unionBounds, fitFont } from './geometry';
import { loadAllIcons, iconComponent } from '../ui';
import { cleanHtml } from './rich';
import { safeSrc } from './store';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';

/* ------------------------------------------------------------------------------------------------
   One board renderer for every export. It draws through a small 2D-context interface, so the same
   code produces the PNG/PDF/PowerPoint raster (real canvas) and the SVG vector file (SvgCtx below).
   ------------------------------------------------------------------------------------------------ */
type Box = { x: number; y: number; w: number; h: number };
const FONT = 'Figtree Variable, Figtree, Inter, system-ui, sans-serif';
const P = (d: string) => ({ d, p: new Path2D(d) });

// ---- rich text: allow-listed HTML (b/i/u/s, lists, line breaks) -> blocks of styled runs ----
type Run = { t: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean };
type Block = { runs: Run[]; bullet?: string; indent: number; list?: boolean };
export function parseRich(html: string): Block[] {
  const doc = new DOMParser().parseFromString('<div>' + cleanHtml(html) + '</div>', 'text/html'); const blocks: Block[] = []; let cur: Block | null = null;
  const open = (indent: number, bullet?: string) => { cur = { runs: [], indent, bullet, list: !!bullet }; blocks.push(cur); return cur; };
  const walk = (n: Node, st: Run, indent: number, listKind: string | null, counter: { n: number }) => {
    if (n.nodeType === 3) { const t = (n.textContent || '').replace(/\s+/g, ' '); if (!t) return; (cur || open(indent)).runs.push({ ...st, t }); return; }
    if (n.nodeType !== 1) return; const tag = (n as Element).tagName.toLowerCase(); let s2 = st;
    if (tag === 'br') { const c: any = cur; open(c?.list ? c.indent : indent); return; }
    if (tag === 'b' || tag === 'strong') s2 = { ...st, b: true }; else if (tag === 'i' || tag === 'em') s2 = { ...st, i: true }; else if (tag === 'u') s2 = { ...st, u: true }; else if (tag === 's' || tag === 'strike' || tag === 'del') s2 = { ...st, s: true };
    if (tag === 'div' || tag === 'p') { if (cur && (cur as Block).runs.length) cur = null; n.childNodes.forEach((c) => walk(c, s2, indent, listKind, counter)); cur = null; return; }
    if (tag === 'ul' || tag === 'ol') { cur = null; const c2 = { n: 0 }; n.childNodes.forEach((c) => walk(c, st, indent + 1, tag, c2)); cur = null; return; }
    if (tag === 'li') { counter.n++; open(Math.max(0, indent - 1), listKind === 'ol' ? counter.n + '.' : '•'); n.childNodes.forEach((c) => walk(c, st, indent, listKind, counter)); cur = null; return; }
    n.childNodes.forEach((c) => walk(c, s2, indent, listKind, counter));
  };
  doc.body.firstChild!.childNodes.forEach((c) => walk(c, {} as Run, 0, null, { n: 0 }));
  while (blocks.length && !blocks[blocks.length - 1].runs.length) blocks.pop();
  return blocks.map((b) => ({ ...b, runs: b.runs.map((r, i) => (i === 0 ? { ...r, t: r.t.replace(/^ /, '') } : r)) }));
}
const plainBlocks = (text: string): Block[] => String(text || '').split('\n').map((t) => ({ runs: t ? [{ t }] : [], indent: 0 }));

type Seg = { t: string; st: Run; w: number };
type Line = { segs: Seg[]; w: number; x0: number; bullet?: string; bx: number };
const fontOf = (o: any, st: Run, fs: number) => `${st.i || o.i ? 'italic ' : ''}${st.b || o.b ? '700 ' : '400 '}${fs}px ${FONT}`;
export function layoutRich(g: any, blocks: Block[], o: any, w: number, fs: number): Line[] {
  const lines: Line[] = [];
  for (const bl of blocks) {
    const ind = bl.indent * fs * 1.2; const bw = bl.bullet || bl.list ? fs * 1.3 : 0; const x0 = ind + bw; const avail = Math.max(fs, w - x0);
    let line: Line = { segs: [], w: 0, x0, bullet: bl.bullet, bx: ind }; const push = () => { lines.push(line); line = { segs: [], w: 0, x0, bx: ind }; };
    if (!bl.runs.length) { push(); continue; }
    for (const r of bl.runs) for (const tok of r.t.split(/(\s+)/)) {
      if (!tok) continue; g.font = fontOf(o, r, fs); const space = /^\s+$/.test(tok); let tw = g.measureText(tok).width;
      if (space && !line.segs.length) continue;
      if (!space && line.w + tw > avail && line.segs.length) push();
      if (!space && tw > avail) { // break very long words by characters
        let part = ''; for (const ch of tok) { if (line.w + g.measureText(part + ch).width > avail && (part || line.segs.length)) { if (part) { const pw = g.measureText(part).width; line.segs.push({ t: part, st: r, w: pw }); line.w += pw; } push(); part = ch; } else part += ch; }
        tw = g.measureText(part).width; line.segs.push({ t: part, st: r, w: tw }); line.w += tw; continue;
      }
      const last = line.segs[line.segs.length - 1]; if (last && last.st === r) { last.t += tok; last.w += tw; } else line.segs.push({ t: tok, st: r, w: tw }); line.w += tw;
    }
    push();
  }
  for (const l of lines) while (l.segs.length && /^\s+$/.test(l.segs[l.segs.length - 1].t)) l.w -= l.segs.pop()!.w;
  return lines;
}
function drawRich(g: any, o: any, x: number, y: number, w: number, h: number, fs: number, vcenter: boolean) {
  const blocks = o.html ? parseRich(o.html) : plainBlocks(o.text); const lines = layoutRich(g, blocks, o, w, fs); const lh = fs * 1.25;
  let ty = vcenter ? y + (h - lines.length * lh) / 2 : y; const color = o.tc || '#20233a'; const th = Math.max(1, fs / 16);
  for (const l of lines) {
    let tx = x + l.x0; if (!l.x0) { if (o.al === 'center') tx = x + (w - l.w) / 2; else if (o.al === 'right') tx = x + w - l.w; }
    if (l.bullet) { g.font = fontOf(o, {} as Run, fs); g.fillStyle = color; g.fillText(l.bullet, x + l.bx, ty); }
    for (const s of l.segs) { g.font = fontOf(o, s.st, fs); g.fillStyle = color; g.fillText(s.t, tx, ty); if (s.st.u || o.u) g.fillRect(tx, ty + fs * 1.06, s.w, th); if (s.st.s) g.fillRect(tx, ty + fs * 0.55, s.w, th); tx += s.w; }
    ty += lh;
  }
}

function loadImg(src: string): Promise<HTMLImageElement | null> { return new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
async function iconImg(o: any) { await loadAllIcons(); const C: any = iconComponent(o.name); if (!C) return null; let svg = renderToStaticMarkup(React.createElement(C, { size: 128, color: o.color, strokeWidth: 1.6 }));
  if (!/^<svg[^>]*\sxmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); // Lucide already sets it: a duplicate attribute makes the SVG invalid and the icon vanished from every export
  return loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)); }

async function drawBoard(g: any, objs: any[], all: Record<string, any>) {
  const sorted = objs.slice().sort((a, b) => (a.z || 0) - (b.z || 0)); g.textBaseline = 'top';
  for (const o of sorted) {
    g.save(); if (o.rot && o.type !== 'connector') { g.translate(o.x + o.w / 2, o.y + o.h / 2); g.rotate((o.rot * Math.PI) / 180); g.translate(-(o.x + o.w / 2), -(o.y + o.h / 2)); }
    if (o.type === 'area') { g.fillStyle = o.fill || '#F7F7FA'; g.strokeStyle = o.stroke || '#c9cbd6'; g.lineWidth = o.sw || 2; g.fillRect(o.x, o.y, o.w, o.h); g.strokeRect(o.x, o.y, o.w, o.h); if (o.kind === 'grid') { g.setLineDash([6, 6]); g.lineWidth = 1; for (let i = 1; i < o.cols; i++) { g.beginPath(); g.moveTo(o.x + (o.w * i) / o.cols, o.y); g.lineTo(o.x + (o.w * i) / o.cols, o.y + o.h); g.stroke(); } for (let i = 1; i < o.rows; i++) { g.beginPath(); g.moveTo(o.x, o.y + (o.h * i) / o.rows); g.lineTo(o.x + o.w, o.y + (o.h * i) / o.rows); g.stroke(); } g.setLineDash([]); } g.font = `600 20px ${FONT}`; g.fillStyle = o.tc || '#20233a'; g.fillText(o.title || '', o.x + 4, o.y - 28); }
    else if (o.type === 'sticky') { g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 8; g.shadowOffsetY = 2; g.fillStyle = o.color || '#FFF2A8'; if (o.shape === 'circle') { g.beginPath(); g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); g.fill(); } else g.fillRect(o.x, o.y, o.w, o.h); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; const fs = fitFont(o.text, o.w, o.h, o.fs || 18); drawRich(g, o, o.x + 10, o.y + 10, o.w - 20, o.h - 20, fs, true); }
    else if (o.type === 'text') { if (o.fill) { g.fillStyle = o.fill; g.fillRect(o.x, o.y, o.w, o.h); } drawRich(g, o, o.x, o.y, o.w, o.h, o.fs || 18, false); }
    else if (o.type === 'shape') { const path = P((SHAPES as any)[o.shape]?.d || SHAPES.rect.d); g.save(); g.translate(o.x, o.y); g.scale(o.w / 100, o.h / 100); if (o.fill && o.fill !== 'none') { g.fillStyle = o.fill; g.fill(path); } g.restore(); g.save(); g.strokeStyle = o.stroke; if (o.dash) g.setLineDash([8, 6]); g.translate(o.x, o.y); g.scale(o.w / 100, o.h / 100); g.lineWidth = o.sw / ((o.w + o.h) / 200); g.stroke(path); g.restore(); if (o.text) drawRich(g, o, o.x + 8, o.y + 8, o.w - 16, o.h - 16, o.fs || 18, true); }
    else if (o.type === 'draw') { g.strokeStyle = o.color; g.lineWidth = o.sw; g.lineCap = 'round'; g.lineJoin = 'round'; g.globalAlpha = o.hl ? 0.45 : 1; g.beginPath(); (o.pts || []).forEach((p: number[], i: number) => (i ? g.lineTo(o.x + p[0], o.y + p[1]) : g.moveTo(o.x + p[0], o.y + p[1]))); g.stroke(); g.globalAlpha = 1; }
    else if (o.type === 'image') { const im = await loadImg(safeSrc(o.src)); if (im) g.drawImage(im, o.x, o.y, o.w, o.h); }
    else if (o.type === 'icon') { const im = await iconImg(o); if (im) g.drawImage(im, o.x, o.y, o.w, o.h); }
    else if (o.type === 'file') { g.fillStyle = '#fff'; g.strokeStyle = '#c9cbd6'; g.lineWidth = 1; g.fillRect(o.x, o.y, o.w, o.h); g.strokeRect(o.x, o.y, o.w, o.h); g.fillStyle = '#20233a'; g.font = `600 14px ${FONT}`; g.fillText(o.name || 'file', o.x + 12, o.y + 26); }
    else if (o.type === 'table') { const rh = o.h / o.rows, cw = o.w / o.cols; g.fillStyle = o.fill; g.fillRect(o.x, o.y, o.w, o.h); g.strokeStyle = o.stroke; g.lineWidth = 1; for (let r = 0; r < o.rows; r++) for (let c2 = 0; c2 < o.cols; c2++) { g.strokeRect(o.x + c2 * cw, o.y + r * rh, cw, rh); g.fillStyle = '#20233a'; g.font = `${o.hdr && r === 0 ? '700 ' : '400 '}${o.fs || 16}px ${FONT}`; g.fillText(String(o.cells?.[r]?.[c2] || '').slice(0, 40), o.x + c2 * cw + 8, o.y + r * rh + (rh - (o.fs || 16)) / 2); } }
    else if (o.type === 'connector') { const geo = connGeom(o, all); g.strokeStyle = o.color || '#20233a'; g.fillStyle = o.color || '#20233a'; g.lineWidth = o.sw || 3; g.lineCap = 'round'; g.lineJoin = 'round'; if (o.dash) g.setLineDash([(o.sw || 3) * 3, (o.sw || 3) * 2]); g.stroke(P(geo.d)); g.setLineDash([]); const hs = 10 + (o.sw || 3) * 2.5; for (const [k, p, u] of [[o.head, geo.B, geo.ub], [o.tail, geo.A, geo.ua]] as any) { const hd = headPath(k, p, u, hs); if (hd) { const hp = P(hd.d); if (hd.fill) g.fill(hp); g.stroke(hp); } } if (o.text) { g.font = `14px ${FONT}`; g.fillStyle = '#20233a'; g.fillText(o.text, geo.mid.x - g.measureText(o.text).width / 2, geo.mid.y - 8); } }
    g.restore();
  }
}
// Path2D wrapper: canvases need the Path2D, the SVG context the path string
const realCtx = (g: CanvasRenderingContext2D) => new Proxy(g as any, { get(t, k) { if (k === 'fill' || k === 'stroke') return (p?: any) => (p ? t[k](p.p) : t[k]()); const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }, set(t, k, v) { t[k] = v; return true; } });
const inRect = (o: any, r: Box, all: any) => { const b = unionBounds([o], all); return !!b && b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y; };
export async function renderPNG(objs: any[], all: Record<string, any>, scale = 2, bg: string | null = '#ffffff', frame?: Box) {
  const b = frame || unionBounds(objs, all); if (!b) return null; const pad = frame ? 0 : 40; let sc = scale; const maxDim = 8000; while ((b.w + pad * 2) * sc > maxDim || (b.h + pad * 2) * sc > maxDim) sc *= 0.8;
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil((b.w + pad * 2) * sc)); c.height = Math.max(1, Math.ceil((b.h + pad * 2) * sc)); const g = c.getContext('2d')!;
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.scale(sc, sc); g.translate(pad - b.x, pad - b.y); if (frame) { g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip(); }
  await drawBoard(realCtx(g), frame ? objs.filter((o) => inRect(o, frame, all)) : objs, all); return c;
}

/* ---------- SVG: a recording 2D context that emits SVG elements ---------- */
const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number) => (Math.round(n * 100) / 100).toString();
class SvgCtx {
  out: string[] = []; m = new DOMMatrix(); stack: any[] = []; path = ''; meas = document.createElement('canvas').getContext('2d')!;
  fillStyle: any = '#000'; strokeStyle: any = '#000'; lineWidth = 1; lineCap = 'butt'; lineJoin = 'miter'; dash: number[] = []; globalAlpha = 1; textBaseline = 'top'; shadowColor = ''; shadowBlur = 0; shadowOffsetY = 0; _font = `16px ${FONT}`;
  get font() { return this._font; } set font(f: string) { this._font = f; this.meas.font = f; }
  measureText(t: string) { return this.meas.measureText(t); }
  save() { this.stack.push({ m: DOMMatrix.fromMatrix(this.m), fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, dash: this.dash, globalAlpha: this.globalAlpha, _font: this._font, lineCap: this.lineCap, lineJoin: this.lineJoin, shadowColor: this.shadowColor, shadowBlur: this.shadowBlur }); }
  restore() { const s = this.stack.pop(); if (!s) return; Object.assign(this, s); this.meas.font = s._font; }
  translate(x: number, y: number) { this.m = this.m.translate(x, y); } scale(x: number, y: number) { this.m = this.m.scale(x, y); } rotate(a: number) { this.m = this.m.rotate((a * 180) / Math.PI); }
  setLineDash(d: number[]) { this.dash = d; }
  tf() { const m = this.m; return m.isIdentity ? '' : ` transform="matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(num).join(' ')})"`; }
  paint(fill: boolean) { const a = this.globalAlpha < 1 ? ` opacity="${num(this.globalAlpha)}"` : ''; const sh = fill && this.shadowColor && this.shadowColor !== 'transparent' && this.shadowBlur ? ' filter="url(#sh)"' : ''; return fill ? ` fill="${esc(this.fillStyle)}"${a}${sh}` : ` fill="none" stroke="${esc(this.strokeStyle)}" stroke-width="${num(this.lineWidth)}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}"${this.dash.length ? ` stroke-dasharray="${this.dash.join(' ')}"` : ''}${a}`; }
  fillRect(x: number, y: number, w: number, h: number) { this.out.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${this.paint(true)}${this.tf()}/>`); }
  strokeRect(x: number, y: number, w: number, h: number) { this.out.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${this.paint(false)}${this.tf()}/>`); }
  fillText(t: string, x: number, y: number) { const f = this._font; const size = +(f.match(/(\d+(?:\.\d+)?)px/)?.[1] || 16); this.out.push(`<text x="${num(x)}" y="${num(y + size * 0.8)}" font-size="${num(size)}" font-family="Figtree, Inter, system-ui, sans-serif"${/\b700\b/.test(f) ? ' font-weight="700"' : /\b600\b/.test(f) ? ' font-weight="600"' : ''}${/italic/.test(f) ? ' font-style="italic"' : ''} fill="${esc(this.fillStyle)}" xml:space="preserve"${this.tf()}>${esc(t)}</text>`); }
  beginPath() { this.path = ''; } moveTo(x: number, y: number) { this.path += `M${num(x)} ${num(y)}`; } lineTo(x: number, y: number) { this.path += `L${num(x)} ${num(y)}`; }
  rect(x: number, y: number, w: number, h: number) { this.path += `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}Z`; }
  ellipse(cx: number, cy: number, rx: number, ry: number) { this.path += `M${num(cx - rx)} ${num(cy)}a${num(rx)} ${num(ry)} 0 1 0 ${num(rx * 2)} 0a${num(rx)} ${num(ry)} 0 1 0 ${num(-rx * 2)} 0Z`; }
  clip() {}
  fill(p?: any) { this.out.push(`<path d="${esc(p?.d ?? this.path)}"${this.paint(true)}${this.tf()}/>`); }
  stroke(p?: any) { this.out.push(`<path d="${esc(p?.d ?? this.path)}"${this.paint(false)}${this.tf()}/>`); }
  drawImage(im: HTMLImageElement, x: number, y: number, w: number, h: number) { let href = im.src; if (!href.startsWith('data:')) { try { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d')!.drawImage(im, 0, 0); href = c.toDataURL('image/png'); } catch { return; } } this.out.push(`<image x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="none" href="${esc(href)}"${this.tf()}/>`); }
}
export async function renderSVG(objs: any[], all: Record<string, any>) {
  const b = unionBounds(objs, all); if (!b) return null; const pad = 40; const g = new SvgCtx(); await drawBoard(g, objs, all);
  const vb = [b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(num).join(' ')}" width="${Math.ceil(vb[2])}" height="${Math.ceil(vb[3])}"><defs><filter id="sh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="2" stdDeviation="4" flood-opacity=".18"/></filter></defs><rect x="${num(vb[0])}" y="${num(vb[1])}" width="${num(vb[2])}" height="${num(vb[3])}" fill="#ffffff"/>${g.out.join('')}</svg>`;
}

/* ---------- ZIP writer (stored, no compression; images are already compressed) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let off = 0; const d = new Date();
  const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
  for (const f of files) {
    const nm = enc.encode(f.name); const crc = crc32(f.data); const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, f.data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + f.data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0); const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: 'application/zip' });
}
const canvasBytes = (c: HTMLCanvasElement): Promise<Uint8Array> => new Promise((r) => c.toBlob(async (b) => r(new Uint8Array(await b!.arrayBuffer())), 'image/png'));

/* ---------- sections: outline steps if present, else titled areas (HTML and PowerPoint) ---------- */
export function sections(objs: any[], all: any, outline: any[]) {
  const steps = (outline || []).map((s: any) => { const a = s.objId && all[s.objId]; const r = a ? { x: a.x, y: a.y - 36, w: a.w, h: a.h + 36 } : s.rect; return r && { title: s.title || 'Step', rect: r }; }).filter(Boolean);
  if (steps.length) return steps as { title: string; rect: Box }[];
  return objs.filter((o) => o.type === 'area').sort((a, b) => a.y - b.y || a.x - b.x).map((a) => ({ title: a.title || 'Area', rect: { x: a.x, y: a.y - 36, w: a.w, h: a.h + 36 } }));
}
const centerIn = (o: any, r: Box) => o.type !== 'connector' && o.type !== 'area' && o.x + o.w / 2 >= r.x && o.x + o.w / 2 <= r.x + r.w && o.y + o.h / 2 >= r.y && o.y + o.h / 2 <= r.y + r.h;
const reading = (a: any, b: any) => a.y - b.y || a.x - b.x;

export async function exportHTMLZip(title: string, objs: any[], all: any, outline: any[]) {
  const enc = new TextEncoder(); const files: { name: string; data: Uint8Array }[] = [];
  const png = await renderPNG(objs, all, 1.5); if (!png) return false; files.push({ name: 'board.png', data: await canvasBytes(png) });
  const svg = await renderSVG(objs, all); if (svg) files.push({ name: 'board.svg', data: enc.encode(svg) });
  const imgs: Record<string, string> = {}; let k = 0;
  for (const o of objs.filter((o) => o.type === 'image' && safeSrc(o.src))) { try { const r = await fetch(safeSrc(o.src)); if (!r.ok) continue; const ext = (String(o.src).match(/\.(png|jpe?g|gif|webp|svg)$/i)?.[1] || 'png').toLowerCase(); const nm = `images/${String(++k).padStart(3, '0')}.${ext}`; files.push({ name: nm, data: new Uint8Array(await r.arrayBuffer()) }); imgs[o.id] = nm; } catch {} }
  const textOf = (o: any) => (o.html ? cleanHtml(o.html) : esc(o.text || '').replace(/\n/g, '<br>'));
  const item = (o: any) => o.type === 'image' ? (imgs[o.id] ? `<li class="img"><img src="${imgs[o.id]}" alt="${esc(o.alt || o.name || '')}" loading="lazy"></li>` : '')
    : o.type === 'file' ? `<li class="file">${esc(o.name || 'file')} <span class="muted">(attachment, not included)</span></li>`
    : o.type === 'table' ? `<li class="wide"><table>${(o.cells || []).map((row: any[], r: number) => `<tr>${row.map((c) => (o.hdr && r === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`).join('')}</table></li>`
    : (o.text || o.html) ? `<li class="${esc(o.type)}"${o.type === 'sticky' ? ` style="background:${/^#[0-9a-f]{3,8}$/i.test(o.color || '') ? o.color : '#FFF2A8'}"` : ''}>${textOf(o)}</li>` : '';
  const secs = sections(objs, all, outline); const used = new Set<string>();
  let body = ''; for (const s of secs) { const inside = objs.filter((o) => centerIn(o, s.rect)).sort(reading); inside.forEach((o) => used.add(o.id)); const items = inside.map(item).filter(Boolean).join(''); body += `<section><h2>${esc(s.title)}</h2>${items ? `<ul class="items">${items}</ul>` : '<p class="muted">No content</p>'}</section>`; }
  const rest = objs.filter((o) => !used.has(o.id) && o.type !== 'area' && o.type !== 'connector' && o.type !== 'draw').sort(reading).map(item).filter(Boolean).join('');
  if (rest) body += `<section><h2>${secs.length ? 'Other content' : 'Content'}</h2><ul class="items">${rest}</ul></section>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1b1c22;margin:0;background:#f6f7fb}header{background:#fff;padding:20px 24px;border-bottom:1px solid #e3e5ee}h1{margin:0;font-size:24px}.muted{color:#5b5f76;font-size:14px}main{max-width:1100px;margin:0 auto;padding:24px}.board{display:block;overflow:auto;background:#fff;border:1px solid #e3e5ee;border-radius:12px;max-height:80vh}.board img{display:block;width:100%}section{background:#fff;border:1px solid #e3e5ee;border-radius:12px;padding:16px 20px;margin-top:20px}h2{margin:0 0 12px;font-size:19px}.items{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}.items li{padding:12px;border-radius:6px;background:#f1f2f9;overflow-wrap:anywhere}.items li ul,.items li ol{margin:4px 0;padding-left:20px}.items li.sticky{box-shadow:0 1px 4px rgba(0,0,0,.15)}.items li.img{padding:0;background:none}.items li.wide{grid-column:1/-1}.items img{width:100%;border-radius:6px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #c9cbd6;padding:4px 6px;text-align:left}a{color:#3E63DD}</style></head>
<body><header><h1>${esc(title)}</h1><div class="muted">Exported from OpenMoral on ${esc(new Date().toLocaleString())} · <a href="board.png">board.png</a> · <a href="board.svg">board.svg</a> (vector)</div></header>
<main><a class="board" href="board.png" title="Open the full-size image"><img src="board.png" alt="${esc(title)} – whole mural"></a>${body}</main></body></html>`;
  files.unshift({ name: 'index.html', data: enc.encode(html) });
  download(safeName(title) + '-html.zip', zip(files)); return true;
}

export async function exportPPTX(title: string, objs: any[], all: any, outline: any[]) {
  const mod: any = await import('pptxgenjs'); const PptxGen = mod.default || mod; const pptx = new PptxGen(); pptx.layout = 'LAYOUT_WIDE'; pptx.title = title; // 13.33 x 7.5 in
  const W = 13.333, H = 7.5; const fit = (c: HTMLCanvasElement, top: number) => { const mw = W - 1, mh = H - top - 0.4; const r = Math.min(mw / c.width, mh / c.height); const w = c.width * r, h = c.height * r; return { x: (W - w) / 2, y: top + (mh - h) / 2, w, h }; };
  const board = await renderPNG(objs, all, 1.5); if (!board) return false;
  const s0 = pptx.addSlide(); s0.addText(title, { x: 0.5, y: 0.25, w: W - 1, h: 0.7, fontSize: 28, bold: true, color: '1B1C22', fontFace: 'Arial' }); s0.addImage({ data: board.toDataURL('image/png'), ...fit(board, 1.05) });
  let n = 1;
  for (const sec of sections(objs, all, outline)) {
    const c = await renderPNG(objs, all, 2, '#ffffff', sec.rect); if (!c) continue; const s = pptx.addSlide(); n++;
    s.addText(sec.title, { x: 0.5, y: 0.25, w: W - 1, h: 0.7, fontSize: 24, bold: true, color: '1B1C22', fontFace: 'Arial' }); s.addImage({ data: c.toDataURL('image/png'), ...fit(c, 1.05) });
    const notes = objs.filter((o) => centerIn(o, sec.rect) && (o.text || '').trim()).sort(reading).map((o) => '• ' + o.text.replace(/\s+/g, ' ').trim()).join('\n'); if (notes) s.addNotes(notes);
  }
  const blob: Blob = await pptx.write({ outputType: 'blob' }); download(safeName(title) + '.pptx', blob); return n;
}

export function download(name: string, data: Blob | string, type = 'text/plain') { const blob = typeof data === 'string' ? new Blob([data], { type }) : data; const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
export const safeName = (s: string) => (s || 'mural').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'mural';
export async function exportPNG(title: string, objs: any[], all: any) { const c = await renderPNG(objs, all); if (!c) return false; c.toBlob((b) => b && download(safeName(title) + '.png', b), 'image/png'); return true; }
export async function exportSVG(title: string, objs: any[], all: any) { const s = await renderSVG(objs, all); if (!s) return false; download(safeName(title) + '.svg', s, 'image/svg+xml'); return true; }
export async function exportPDF(title: string, objs: any[], all: any) { const c = await renderPNG(objs, all, 1.5); if (!c) return false; const { jsPDF } = await import('jspdf'); const w = c.width, h = c.height; const pdf = new jsPDF({ orientation: w > h ? 'l' : 'p', unit: 'px', format: [w, h], compress: true }); pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h); pdf.save(safeName(title) + '.pdf'); return true; }
export function exportCSV(title: string, objs: any[], users: any) {
  const rows = objs.filter((o) => o.type === 'sticky').sort((a, b) => a.y - b.y || a.x - b.x); const q = (s: any) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const reacts = (o: any) => Object.entries(o.reactions || {}).map(([e, u]: any) => e + u.length).join(' ');
  const csv = ['Text,Color,X,Y,Reactions', ...rows.map((o) => [q(o.text), q(o.color), Math.round(o.x), Math.round(o.y), q(reacts(o))].join(','))].join('\r\n');
  download(safeName(title) + '-sticky-notes.csv', '\ufeff' + csv, 'text/csv;charset=utf-8'); return rows.length;
}
export function exportJSON(title: string, objs: any[]) { download(safeName(title) + '.openmoral.json', JSON.stringify({ app: 'openmoral', version: 1, title, objects: objs }, null, 1), 'application/json'); }
// test hook: lets the e2e suite inspect the rich-text layout used by the exports without pixel matching
(window as any).__nmExport = { parseRich, layoutRich, renderSVG, sections, renderPNG };
