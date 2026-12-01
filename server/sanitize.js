// Server-side sanitising of canvas objects. Every object write (add/set) passes through here, so clients
// cannot store script URLs, CSS payloads in colour fields or arbitrary HTML in rich text.
const COLOR = /^(#[0-9a-fA-F]{3,8}|none|transparent|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\))$/;
const COLOR_KEYS = ['color', 'fill', 'stroke', 'tc', 'hlc'];
const SRC = /^(\/uploads\/[\w-]+\/[\w.-]+|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/;
const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ul', 'ol', 'li', 'br', 'div', 'p']);
const STR_MAX = { text: 20000, title: 500, name: 300, alt: 500, label: 500, tag: 60 };

// Allow-list HTML sanitiser for rich text: keeps only formatting tags, strips every attribute,
// escapes any other markup. Output is safe to assign to innerHTML.
export function cleanHtml(input) {
  const s = String(input ?? '').slice(0, 40000); let out = '';
  for (const m of s.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^<>]*>|<!--[\s\S]*?-->|[^<]+|</g)) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    if (m[1]) { const t = m[1].toLowerCase(); if (TAGS.has(t)) out += t === 'br' ? '<br>' : tok.startsWith('</') ? `</${t}>` : `<${t}>`; continue; }
    out += tok.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  return out;
}
export const htmlToText = (h) => String(h || '').replace(/<br>|<\/(div|p|li)>/g, '\n').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '');

// Cleans an object or patch in place. Returns the cleaned value. For patches, invalid keys are removed.
export function cleanFields(o) {
  for (const k of COLOR_KEYS) if (k in o && o[k] !== null && !(typeof o[k] === 'string' && COLOR.test(o[k].trim()))) delete o[k];
  if ('src' in o && o.src !== null && !(typeof o.src === 'string' && SRC.test(o.src))) delete o.src;
  if ('html' in o && o.html !== null) { o.html = cleanHtml(o.html); if (!('text' in o)) o.text = htmlToText(o.html); }
  for (const [k, max] of Object.entries(STR_MAX)) if (k in o && o[k] !== null) o[k] = String(o[k]).slice(0, max);
  for (const k of ['x', 'y', 'w', 'h', 'z', 'rot', 'fs', 'sw']) if (k in o && o[k] !== null && (typeof o[k] !== 'number' || !isFinite(o[k]))) delete o[k];
  delete o._pv; // local AI-preview marker, never stored
  if ('icon' in o && typeof o.icon === 'string') o.icon = o.icon.replace(/[^\w-]/g, '').slice(0, 60);
  return o;
}
export const cleanColor = (c, d) => (typeof c === 'string' && COLOR.test(c.trim()) ? c.trim() : d);
