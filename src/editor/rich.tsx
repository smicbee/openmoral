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

// text of the current line up to the caret (lines end at <br>, newlines and block elements)
function lineBeforeCaret(root: HTMLElement) {
  const s = getSelection(); if (!s || !s.rangeCount || !s.isCollapsed || !root.contains(s.anchorNode)) return null;
  const r = document.createRange(); r.setStart(root, 0); r.setEnd(s.anchorNode!, s.anchorOffset); const d = document.createElement('div'); d.appendChild(r.cloneContents());
  d.querySelectorAll('br').forEach((b) => b.replaceWith('\n')); d.querySelectorAll('div,p,li,ul,ol').forEach((b) => b.append('\n'));
  return (d.textContent || '').split('\n').pop();
}
// turn the current line into a list item and drop the typed marker. The list is created first: on an emptied
// trailing line the browser would otherwise wrap the previous line instead.
function toList(cmd: string, marker: string, root: HTMLElement) {
  // a line break typed at the end of a bold/italic run sits inside that run: move it out, otherwise the browser
  // nests the new list inside the formatting element and the list inherits bold/italic
  for (const el of [...root.querySelectorAll('b,strong,i,em,u,s,strike,del')].reverse()) { const t = el.lastChild; if (t?.nodeType === 3 && t.textContent!.endsWith('\n') && t.textContent!.length > 0) { t.textContent = t.textContent!.slice(0, -1); el.after('\n'); } }
  fmt(cmd); const s = getSelection()!; let li: Node | null = s.anchorNode; while (li && li.nodeName !== 'LI') li = li.parentNode; if (!li) return;
  const w = document.createTreeWalker(li, NodeFilter.SHOW_TEXT); const t = w.nextNode(); if (t && t.textContent!.startsWith(marker)) t.textContent = t.textContent!.slice(marker.length);
  const list = li.parentNode as Node; let prev: Node | null = list?.previousSibling || null; while (prev && prev.nodeType !== 3) prev = prev.lastChild;
  if (prev?.textContent!.endsWith('\n')) prev.textContent = prev.textContent!.slice(0, -1); // the line break is now the list boundary
  const r = document.createRange(); if ((li.textContent || '').length && t) r.setStart(t, 0); else { (li as HTMLElement).innerHTML = '<br>'; r.setStart(li, 0); }
  r.collapse(true); s.removeAllRanges(); s.addRange(r); // caret where the marker was
}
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
    if (e.key === ' ' && !inList) { // markdown-style list shortcuts at the start of any line: "* ", "- ", "1. "
      const marker = lineBeforeCaret(ref.current!); const ul = marker === '*' || marker === '-', ol = marker === '1.';
      if (ul || ol) { e.preventDefault(); toList(ul ? 'insertUnorderedList' : 'insertOrderedList', marker, ref.current!); }
    }
  };
  return <div ref={ref} className="edit-ta rich-edit txt" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" style={style} spellCheck={false}
    onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onBlur={() => finish()} onKeyDown={onKey}
    onPaste={(e) => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />;
}
