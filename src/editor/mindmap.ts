import { useE } from './store';
import { defaults } from './Canvas';

// Mind maps are regular shapes with mm metadata, linked by curved connectors (mm: 'edge').
// Tab adds a child, Enter (after editing) adds a sibling, deleting a node removes its subtree.
const BRANCH = ['#3E63DD', '#E5484D', '#30A46C', '#F76B15', '#8E4EC6', '#12A594', '#D6409F'];
export const isMM = (o: any) => !!o && o.type === 'shape' && (o.mm === 'root' || o.mm === 'node');

export function addMindMapRoot(at: { x: number; y: number }) {
  const E = useE.getState(); const base = defaults('shape', { shape: 'rounded' });
  const o = E.mk('shape', { ...base, w: 220, h: 72, x: Math.round(at.x - 110), y: Math.round(at.y - 36), fill: '#20233a', stroke: '#20233a', tc: '#ffffff', fs: 20, b: true, text: '', mm: 'root', mmDepth: 0 });
  o.mmRoot = o.id; E.commit([{ op: 'add', obj: o }]); E.select([o.id]); useE.setState({ editing: o.id, tool: 'select' }); return o;
}

export function addMMChild(id: string, sibling = false) {
  const E = useE.getState(); const objs = E.objects; let p = objs[id]; if (!isMM(p)) return null;
  if (sibling && p.mmParent && objs[p.mmParent]) p = objs[p.mmParent];
  const kids = (Object.values(objs) as any[]).filter((o) => isMM(o) && o.mmParent === p.id);
  const depth = (p.mmDepth || 0) + 1; const color = depth === 1 ? BRANCH[kids.length % BRANCH.length] : p.stroke;
  const w = depth === 1 ? 180 : 160, h = depth === 1 ? 56 : 48;
  const x = p.x + p.w + 90; const y = kids.length ? Math.max(...kids.map((k) => k.y + k.h)) + 22 : Math.round(p.y + p.h / 2 - h / 2);
  const base = defaults('shape', { shape: 'rounded' }); const z = E.nextZ();
  const n = E.mk('shape', { ...base, w, h, x: Math.round(x), y: Math.round(y), fill: depth === 1 ? color : '#ffffff', stroke: color, sw: 3, tc: depth === 1 ? '#ffffff' : '#20233a', fs: depth === 1 ? 17 : 15, b: depth === 1, text: '', mm: 'node', mmParent: p.id, mmRoot: p.mmRoot || p.id, mmDepth: depth, z: z + 1 });
  const c = E.mk('connector', { x: 0, y: 0, w: 0, h: 0, a: { id: p.id, anchor: 'r' }, b: { id: n.id, anchor: 'l' }, style: 'curved', head: 'none', tail: 'none', color, sw: 3, dash: false, mm: 'edge', z });
  E.commit([{ op: 'add', obj: c }, { op: 'add', obj: n }]); E.select([n.id]); useE.setState({ editing: n.id }); return n;
}

// ids of all descendants of the given mind-map nodes
export function mmSubtree(ids: string[], objects: any): string[] {
  const out = new Set(ids); let grew = true;
  while (grew) { grew = false; for (const o of Object.values(objects) as any[]) if (isMM(o) && o.mmParent && out.has(o.mmParent) && !out.has(o.id)) { out.add(o.id); grew = true; } }
  return [...out];
}
