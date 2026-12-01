import React, { useEffect, useRef } from 'react';
import DOMPurify from 'dompurify';
import { useE } from './store';

// Rich text for sticky notes, text and shapes. Stored as `html` (allow-listed tags, no attributes) plus plain `text`
// (used by search, CSV, voting labels, thumbnails and exports). The server re-sanitises every write.
const TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ul', 'ol', 'li', 'br', 'div', 'p'];
export const cleanHtml = (h: string) => DOMPurify.sanitize(h || '', { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: [] }) as string;
const FORMATTED = /<(b|strong|i|em|u|s|strike|del|ul|ol)>/;
export const RICH_TYPES = new Set(['sticky', 'text', 'shape']);

export function RichText({ o, style }: any) {
  if (o.html) return <div className="txt rich" style={style} dangerouslySetInnerHTML={{ __html: cleanHtml(o.html) }} />;
  return <div className="txt" style={style}>{o.text}</div>;
}

export const fmt = (cmd: string) => { document.execCommand(cmd, false); };
export const RT_CMDS: [string, string, string][] = [['bold', 'Bold', 'Bold'], ['italic', 'Italic', 'Italic'], ['underline', 'Underline', 'Underline'], ['strikeThrough', 'Strikethrough', 'Strikethrough'], ['insertUnorderedList', 'Bulleted list', 'List'], ['insertOrderedList', 'Numbered list', 'ListOrdered']];

export function RichEdit({ o, style, onDone }: any) {
  const ref = useRef<HTMLDivElement>(null); const done = useRef(false);
  useEffect(() => {
    const el = ref.current!; if (o.html) el.innerHTML = cleanHtml(o.html); else el.innerText = o.text || '';
    el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
  }, []);
  const finish = (next?: string) => {
    if (done.current) return; done.current = true; const el = ref.current!; const E = useE.getState();
    const html = cleanHtml(el.innerHTML); const text = el.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
    const patch: any = FORMATTED.test(html) ? { html, text } : { text, html: null };
    if (o.type === 'text') { const h = Math.max(Math.round((o.fs || 18) * 1.5), Math.ceil(el.offsetHeight)); if (Math.abs(h - o.h) > 2) patch.h = h; }
    const cur = E.objects[o.id]; if (cur && (patch.text !== (cur.text || '') || (patch.html || null) !== (cur.html || null) || patch.h)) E.commit([{ op: 'set', id: o.id, patch }]);
    useE.setState({ editing: null }); onDone?.(text, next);
  };
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation(); const mod = e.ctrlKey || e.metaKey; const inList = !!(getSelection()?.anchorNode as any)?.parentElement?.closest?.('li') || (getSelection()?.anchorNode as any)?.nodeName === 'LI';
    if (e.key === 'Escape') { e.preventDefault(); finish(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'x') { e.preventDefault(); fmt('strikeThrough'); return; }
    if (mod && e.shiftKey && (e.key === '8' || e.key === '*')) { e.preventDefault(); fmt('insertUnorderedList'); return; }
    if (mod && e.shiftKey && (e.key === '7' || e.key === '&')) { e.preventDefault(); fmt('insertOrderedList'); return; }
    if (e.key === 'Enter' && mod) { e.preventDefault(); finish(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !inList && (o.type === 'sticky' || o.type === 'shape')) { e.preventDefault(); finish(o.mm ? 'enter' : undefined); return; }
    if (e.key === 'Tab' && (o.type === 'sticky' || o.mm) && !inList) { e.preventDefault(); finish('tab'); return; }
    if (e.key === 'Tab' && inList) { e.preventDefault(); fmt(e.shiftKey ? 'outdent' : 'indent'); return; }
    if (e.key === ' ') { // markdown-style list shortcuts: "* ", "- ", "1. "
      const s = getSelection(); const n = s?.anchorNode; if (!s || !n || n.nodeType !== 3 || !s.isCollapsed) return;
      const before = (n.textContent || '').slice(0, s.anchorOffset); const ul = before === '*' || before === '-', ol = before === '1.';
      if ((ul || ol) && !n.previousSibling && !inList) { e.preventDefault(); const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, s.anchorOffset); r.deleteContents(); fmt(ul ? 'insertUnorderedList' : 'insertOrderedList'); }
    }
  };
  return <div ref={ref} className="edit-ta rich-edit txt" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" style={style} spellCheck={false}
    onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onBlur={() => finish()} onKeyDown={onKey}
    onPaste={(e) => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />;
}
