// Unit tests for server/sanitize.js. Usage: node scripts/unit-sanitize.mjs
import { cleanHtml, cleanFields, htmlToText } from '../server/sanitize.js';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const bad = ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<b onclick="alert(1)">x</b>', '<a href="javascript:alert(1)">x</a>', '<svg/onload=alert(1)>', '<b', '<<b>>', '<iframe srcdoc="<script>">', '<!--<img src=x onerror=1>-->', '<div style="background:url(//evil)">x</div>', '<B>caps</B>', '<p/onmouseover=alert(1)>x'];
for (const b of bad) { const c = cleanHtml(b); ok(!/<(?!\/?(b|i|u|s|em|strong|strike|del|ul|ol|li|br|div|p)>)/i.test(c) && !/on\w+=|javascript:|style=/i.test(c.replace(/&lt;[^&]*&gt;/g, '').replace(/&lt;.*/g, '')), `cleanHtml neutralises ${JSON.stringify(b)} -> ${JSON.stringify(c)}`); }
ok(cleanHtml('<b>bold</b> <i>it</i><ul><li>one</li></ul>') === '<b>bold</b> <i>it</i><ul><li>one</li></ul>', 'allowed formatting survives unchanged');
ok(htmlToText('<div>a</div><div><b>b</b></div>') === 'a\nb', 'htmlToText keeps line structure');
const o = cleanFields({ src: 'javascript:alert(1)', color: 'red;background:url(//evil)', fill: '#fff', stroke: 'rgba(0,0,0,.5)', tc: 'expression(alert(1))', x: 'NaN', html: '<b onclick=1>hi</b>' });
ok(!('src' in o), 'javascript: src removed'); ok(!('color' in o) && !('tc' in o), 'CSS payload colours removed'); ok(o.fill === '#fff' && o.stroke === 'rgba(0,0,0,.5)', 'valid colours kept'); ok(!('x' in o), 'non-numeric geometry removed'); ok(o.html === '<b>hi</b>' && o.text === 'hi', 'html cleaned and text derived');
ok(cleanFields({ src: '/uploads/abc123/F1le_x.png' }).src === '/uploads/abc123/F1le_x.png', 'upload src kept'); ok(!('src' in cleanFields({ src: '/uploads/../../etc/passwd' })), 'traversal src removed'); ok(!('src' in cleanFields({ src: 'https://evil.example/x.png' })), 'external src removed');
console.log(`RESULT fail=${fail}`); process.exit(fail ? 1 : 0);
