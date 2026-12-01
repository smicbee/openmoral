import React, { useEffect, useRef, useState } from 'react';
import { CORE } from './iconsCore';

export const pascal = (n: string) => n.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
// The full Lucide set (~1,500 icons) is only needed for the icon picker and icon objects; it is loaded on demand.
let FULL: any = null; let loading: Promise<any> | null = null; const waiting = new Set<() => void>();
// Lucide 1.x exposes some icons only as top-level exports, so both maps are merged for lookups; the picker lists `icons`.
export const loadAllIcons = (): Promise<any> => loading || (loading = import('lucide-react').then((m: any) => { FULL = { ...m, ...m.icons }; waiting.forEach((f) => f()); waiting.clear(); return m.icons; }));
export const iconComponent = (name: string) => lookup(name);
const lookup = (name: string) => CORE[name] || CORE[pascal(name)] || FULL?.[name] || FULL?.[pascal(name)];
export function Icon({ name, size = 18, color, stroke = 1.8, style }: any) {
  const [, tick] = useState(0); let C: any = lookup(String(name || ''));
  useEffect(() => { if (!C && !FULL) { const f = () => tick((n) => n + 1); waiting.add(f); loadAllIcons(); return () => { waiting.delete(f); }; } }, [name]);
  if (!C) { if (!FULL) return <span aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, ...style }} />; C = FULL.Square; }
  return <C size={size} color={color} strokeWidth={stroke} style={style} />;
}
export const ago = (t: number) => { if (!t) return ''; const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; if (s < 604800) return Math.floor(s / 86400) + ' d ago'; return new Date(t).toLocaleDateString(); };
const AVATAR_RE = /^\/api\/avatars\/[\w-]+\.png\?v=[\w-]+$/;
export function Avatar({ u, size = 28, ring }: any) {
  const n = (u?.name || '?').trim(); const ini = n.split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase(); const [bad, setBad] = useState(false);
  const src = !bad && typeof u?.avatar === 'string' && AVATAR_RE.test(u.avatar) ? u.avatar : null;
  return <span className={'avatar' + (src ? ' has-img' : '')} title={n} style={{ width: size, height: size, background: u?.color || '#6e6e6e', fontSize: size * 0.4, boxShadow: ring ? `0 0 0 2px #fff, 0 0 0 4px ${u?.color}` : undefined }}>{src ? <img src={src} alt="" width={size} height={size} onError={() => setBad(true)} /> : ini}</span>;
}
// Center-crops an image file to a square and re-encodes it as a 256 px PNG (the server only accepts square PNGs).
export async function squareAvatar(file: File, px = 256): Promise<Blob> {
  if (!/^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, GIF, WebP or BMP image.');
  if (file.size > 15 * 1024 * 1024) throw new Error('The image is larger than 15 MB.');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('This image could not be read.'); });
  const side = Math.min(bmp.width, bmp.height); const c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high'; g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, px, px); bmp.close?.();
  const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png')); if (!blob) throw new Error('Could not encode the picture.');
  if (blob.size > 1024 * 1024) throw new Error('The cropped picture is too large.'); return blob;
}
export function Modal({ title, onClose, children, wide, footer, cls }: any) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  return <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}><div className={'modal ' + (wide ? 'wide ' : '') + (cls || '')} role="dialog" aria-label={title}>
    <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close" title="Close"><Icon name="X" /></button></div>
    <div className="modal-body">{children}</div>{footer && <div className="modal-foot">{footer}</div>}</div></div>;
}
// Dropdown menu. items: {label, icon, onClick, shortcut, sub:[...], danger, divider, disabled, checked}
export function Menu({ items, onClose, style, className }: any) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose?.(); }; setTimeout(() => window.addEventListener('mousedown', f), 0); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', k); return () => { window.removeEventListener('mousedown', f); window.removeEventListener('keydown', k); }; }, []);
  return <div ref={ref} className={'menu ' + (className || '')} style={style} role="menu" onContextMenu={(e) => e.preventDefault()}>{items.filter(Boolean).map((it: any, i: number) => <MenuItem key={i} it={it} onClose={onClose} />)}</div>;
}
function MenuItem({ it, onClose }: any) {
  const [open, setOpen] = useState(false);
  if (it.divider) return <div className="menu-div" />;
  if (it.header) return <div className="menu-head">{it.header}</div>;
  return <div className={'menu-item' + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '')} role="menuitem" title={it.tip} onMouseEnter={() => it.sub && setOpen(true)} onMouseLeave={() => it.sub && setOpen(false)}
    onClick={(e) => { if (it.disabled) return; if (it.sub) { setOpen(!open); return; } onClose?.(); it.onClick?.(e); }}>
    <span className="mi-ic">{it.checked ? <Icon name="Check" size={15} /> : it.icon ? <Icon name={it.icon} size={16} /> : null}</span><span className="mi-label">{it.label}</span>
    {it.shortcut && <span className="mi-key">{it.shortcut}</span>}{it.sub && <Icon name="ChevronRight" size={14} />}
    {it.sub && open && <div className="menu submenu" onClick={(e) => e.stopPropagation()}>{it.sub.filter(Boolean).map((s: any, j: number) => <MenuItem key={j} it={{ ...s, onClick: (e: any) => { s.onClick?.(e); } }} onClose={() => { setOpen(false); onClose?.(); }} />)}</div>}
  </div>;
}
export function Popover({ anchor, children, onClose, className, style }: any) { return <Menu.Wrap onClose={onClose} className={className} style={style}>{children}</Menu.Wrap>; }
Menu.Wrap = function Wrap({ children, onClose, className, style }: any) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose?.(); }; setTimeout(() => window.addEventListener('mousedown', f), 0); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', k); return () => { window.removeEventListener('mousedown', f); window.removeEventListener('keydown', k); }; }, []);
  return <div ref={ref} className={'popover ' + (className || '')} style={style}>{children}</div>;
};
export function useToast() {
  const [t, setT] = useState<any>(null); const tm = useRef<any>();
  const show = (msg: string, kind = 'info') => { setT({ msg, kind }); clearTimeout(tm.current); tm.current = setTimeout(() => setT(null), 3500); };
  return [t ? <div className={'toast ' + t.kind} role="status">{t.msg}</div> : null, show] as const;
}
