// Removes hashed build chunks that are older than 14 days and not referenced by the current index.html.
import fs from 'node:fs'; import path from 'node:path';
const dir = path.resolve('dist/assets'); const html = fs.readFileSync('dist/index.html', 'utf8'); const keep = Date.now() - 14 * 864e5; let n = 0;
for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (!html.includes(f) && fs.statSync(p).mtimeMs < keep) { fs.rmSync(p); n++; } }
console.log('pruned', n, 'old assets');
