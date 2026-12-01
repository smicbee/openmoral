export type Pt = { x: number; y: number };
export const STICKY: Record<string, string> = { yellow: '#FFF2A0', orange: '#FFC989', red: '#FF9E9E', pink: '#FFB6DC', purple: '#D5B8FF', blue: '#A5D2FF', teal: '#9BE7DA', green: '#B8EAA6', lime: '#E3F29A', grey: '#E4E4E7' };
export const PALETTE = ['#20233a', '#6b6f85', '#ffffff', '#E5484D', '#F76B15', '#F5C518', '#30A46C', '#12A594', '#0091FF', '#3E63DD', '#8E4EC6', '#D6409F', '#FFF2A0', '#FFC989', '#FF9E9E', '#A5D2FF', '#B8EAA6', '#D5B8FF'];
export const SHAPES: Record<string, { label: string; d: string }> = {
  rect: { label: 'Rectangle', d: 'M0 0H100V100H0Z' },
  rounded: { label: 'Rounded rectangle', d: 'M12 0H88A12 12 0 0 1 100 12V88A12 12 0 0 1 88 100H12A12 12 0 0 1 0 88V12A12 12 0 0 1 12 0Z' },
  ellipse: { label: 'Oval', d: 'M50 0A50 50 0 1 1 50 100A50 50 0 1 1 50 0Z' },
  triangle: { label: 'Triangle', d: 'M50 0L100 100H0Z' },
  rtriangle: { label: 'Right triangle', d: 'M0 0L100 100H0Z' },
  diamond: { label: 'Diamond', d: 'M50 0L100 50L50 100L0 50Z' },
  parallelogram: { label: 'Parallelogram', d: 'M20 0H100L80 100H0Z' },
  trapezoid: { label: 'Trapezoid', d: 'M20 0H80L100 100H0Z' },
  pentagon: { label: 'Pentagon', d: 'M50 0L100 38L81 100H19L0 38Z' },
  hexagon: { label: 'Hexagon', d: 'M25 0H75L100 50L75 100H25L0 50Z' },
  octagon: { label: 'Octagon', d: 'M30 0H70L100 30V70L70 100H30L0 70V30Z' },
  star: { label: 'Star', d: 'M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z' },
  cross: { label: 'Cross', d: 'M35 0H65V35H100V65H65V100H35V65H0V35H35Z' },
  arrowr: { label: 'Arrow right', d: 'M0 30H60V0L100 50L60 100V70H0Z' },
  arrowl: { label: 'Arrow left', d: 'M100 30H40V0L0 50L40 100V70H100Z' },
  chevron: { label: 'Chevron', d: 'M0 0H70L100 50L70 100H0L30 50Z' },
  speech: { label: 'Speech bubble', d: 'M5 0H95Q100 0 100 5V65Q100 70 95 70H40L20 100V70H5Q0 70 0 65V5Q0 0 5 0Z' },
  cloud: { label: 'Cloud', d: 'M25 85A20 20 0 0 1 20 45A28 28 0 0 1 72 30A24 24 0 0 1 82 85Z' },
  heart: { label: 'Heart', d: 'M50 95C10 60 0 40 0 25A25 25 0 0 1 50 20A25 25 0 0 1 100 25C100 40 90 60 50 95Z' },
  cylinder: { label: 'Cylinder', d: 'M0 15A50 15 0 0 1 100 15V85A50 15 0 0 1 0 85Z' },
  document: { label: 'Document', d: 'M0 0H100V85Q75 70 50 85T0 85Z' },
};
export const center = (o: any): Pt => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
const rot = (p: Pt, c: Pt, deg: number): Pt => { if (!deg) return p; const a = (deg * Math.PI) / 180, s = Math.sin(a), co = Math.cos(a), dx = p.x - c.x, dy = p.y - c.y; return { x: c.x + dx * co - dy * s, y: c.y + dx * s + dy * co }; };
export const SIDE: Record<string, Pt> = { t: { x: 0, y: -1 }, r: { x: 1, y: 0 }, b: { x: 0, y: 1 }, l: { x: -1, y: 0 } };
export function anchorPt(o: any, side: string): Pt {
  const c = center(o); const p = side === 't' ? { x: c.x, y: o.y } : side === 'r' ? { x: o.x + o.w, y: c.y } : side === 'b' ? { x: c.x, y: o.y + o.h } : { x: o.x, y: c.y };
  return rot(p, c, o.rot || 0);
}
export function pickSide(o: any, toward: Pt): string {
  const c = center(o); const dx = toward.x - c.x, dy = toward.y - c.y;
  return Math.abs(dx) / (o.w || 1) > Math.abs(dy) / (o.h || 1) ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'b' : 't';
}
export function connGeom(c: any, objs: Record<string, any>) {
  const oa = c.a?.id ? objs[c.a.id] : null, ob = c.b?.id ? objs[c.b.id] : null;
  const ca: Pt = oa ? center(oa) : { x: c.a?.x || 0, y: c.a?.y || 0 }, cb: Pt = ob ? center(ob) : { x: c.b?.x || 0, y: c.b?.y || 0 };
  let sa = oa ? (c.a.anchor && c.a.anchor !== 'auto' ? c.a.anchor : pickSide(oa, cb)) : null;
  let sb = ob ? (c.b.anchor && c.b.anchor !== 'auto' ? c.b.anchor : pickSide(ob, ca)) : null;
  const A = oa ? anchorPt(oa, sa!) : ca, B = ob ? anchorPt(ob, sb!) : cb;
  const dx = B.x - A.x, dy = B.y - A.y;
  if (!sa) sa = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'b' : 't';
  if (!sb) sb = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'l' : 'r') : dy > 0 ? 't' : 'b';
  const style = c.style || 'straight'; const da = SIDE[sa], db = SIDE[sb];
  let d = '', pts: Pt[] = [A, B], ua: Pt, ub: Pt, mid: Pt = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const norm = (p: Pt) => { const l = Math.hypot(p.x, p.y) || 1; return { x: p.x / l, y: p.y / l }; };
  if (style === 'elbow') {
    const g = 24, p1 = oa ? { x: A.x + da.x * g, y: A.y + da.y * g } : A, p3 = ob ? { x: B.x + db.x * g, y: B.y + db.y * g } : B;
    const ha = sa === 'l' || sa === 'r', hb = sb === 'l' || sb === 'r'; let mids: Pt[];
    // same side on both ends (e.g. left → left): run along the outside instead of through the middle
    if (ha && hb) { const mx = sa === sb ? (sa === 'l' ? Math.min(p1.x, p3.x) : Math.max(p1.x, p3.x)) : (p1.x + p3.x) / 2; mids = [{ x: mx, y: p1.y }, { x: mx, y: p3.y }]; } else if (!ha && !hb) { const my = sa === sb ? (sa === 't' ? Math.min(p1.y, p3.y) : Math.max(p1.y, p3.y)) : (p1.y + p3.y) / 2; mids = [{ x: p1.x, y: my }, { x: p3.x, y: my }]; } else if (ha) mids = [{ x: p3.x, y: p1.y }]; else mids = [{ x: p1.x, y: p3.y }];
    pts = [A, ...(oa ? [p1] : []), ...mids, ...(ob ? [p3] : []), B]; d = pts.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ');
    ua = norm({ x: pts[0].x - pts[1].x, y: pts[0].y - pts[1].y }); ub = norm({ x: pts[pts.length - 1].x - pts[pts.length - 2].x, y: pts[pts.length - 1].y - pts[pts.length - 2].y }); mid = pts[Math.floor(pts.length / 2)];
  } else if (style === 'curved') {
    const k = Math.max(40, Math.hypot(dx, dy) / 2.5); const c1 = { x: A.x + da.x * k, y: A.y + da.y * k }, c2 = { x: B.x + db.x * k, y: B.y + db.y * k };
    d = `M${A.x} ${A.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${B.x} ${B.y}`; pts = [A, c1, c2, B]; ua = norm({ x: A.x - c1.x, y: A.y - c1.y }); ub = norm({ x: B.x - c2.x, y: B.y - c2.y }); mid = { x: (A.x + 3 * c1.x + 3 * c2.x + B.x) / 8, y: (A.y + 3 * c1.y + 3 * c2.y + B.y) / 8 };
  } else { d = `M${A.x} ${A.y} L${B.x} ${B.y}`; ua = norm({ x: -dx, y: -dy }); ub = norm({ x: dx, y: dy }); }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { d, A, B, ua, ub, mid, bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } };
}
export function headPath(kind: string, p: Pt, u: Pt, s: number): { d: string; fill: boolean } | null {
  if (!kind || kind === 'none') return null; const n = { x: -u.y, y: u.x }, f = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const b = { x: p.x - u.x * s, y: p.y - u.y * s };
  if (kind === 'arrow') return { d: `M${f(b.x + n.x * s * 0.55, b.y + n.y * s * 0.55)} L${f(p.x, p.y)} L${f(b.x - n.x * s * 0.55, b.y - n.y * s * 0.55)}`, fill: false };
  if (kind === 'triangle') return { d: `M${f(p.x, p.y)} L${f(b.x + n.x * s * 0.5, b.y + n.y * s * 0.5)} L${f(b.x - n.x * s * 0.5, b.y - n.y * s * 0.5)}Z`, fill: true };
  if (kind === 'diamond') { const m = { x: p.x - u.x * s, y: p.y - u.y * s }, e = { x: p.x - u.x * s * 2, y: p.y - u.y * s * 2 }; return { d: `M${f(p.x, p.y)} L${f(m.x + n.x * s * 0.5, m.y + n.y * s * 0.5)} L${f(e.x, e.y)} L${f(m.x - n.x * s * 0.5, m.y - n.y * s * 0.5)}Z`, fill: true }; }
  if (kind === 'circle') { const c = { x: p.x - u.x * s * 0.5, y: p.y - u.y * s * 0.5 }, r = s * 0.5; return { d: `M${f(c.x - r, c.y)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0Z`, fill: true }; }
  return null;
}
export function objBounds(o: any, objs: Record<string, any>) {
  if (o.type === 'connector') return connGeom(o, objs).bbox;
  if (!o.rot) return { x: o.x, y: o.y, w: o.w, h: o.h };
  const c = center(o); const cs = [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }].map((p) => rot(p, c, o.rot));
  const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
export function unionBounds(list: any[], objs: Record<string, any>) {
  if (!list.length) return null; const bs = list.map((o) => objBounds(o, objs)); const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y)); return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
}
export const rectsHit = (a: any, b: any) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const inside = (a: any, b: any) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
export function fitFont(text: string, w: number, h: number, fs: number) {
  if (!text) return fs; const lines = text.split('\n'); let f = fs;
  for (let i = 0; i < 40; i++) { const cpl = Math.max(1, Math.floor((w - 20) / (f * 0.56))); let n = 0; for (const l of lines) n += Math.max(1, Math.ceil(l.length / cpl)); if (n * f * 1.25 <= h - 20 || f <= 8) break; f -= 1; }
  return f;
}
