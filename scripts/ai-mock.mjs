// Offline mock model servers for tests (no network): an OpenAI-compatible and an Anthropic Messages API endpoint.
// They answer the OpenMoral AI task prompts with canned JSON and deliberately exercise the robustness paths:
// <think> blocks, ```json fences, prose before JSON, a first answer without JSON (forces the corrective retry),
// non-streaming answers, slow streams (timeouts) and authentication failures.
import http from 'node:http';

const items = (text) => [...String(text).matchAll(/^\[(\d+)\] (.*)$/gm)].map((m) => ({ n: +m[1], text: m[2] }));
const num = (re, t, d) => { const m = re.exec(t); return m ? +m[1] : d; };
export function answer(system, msgs) {
  const task = /Task type: (\w+)/.exec(system)?.[1] || 'unknown'; const user = msgs.find((m) => m.role === 'user')?.content || ''; const it = items(user);
  const retry = msgs.length > 1;
  switch (task) {
    case 'ideas': case 'similar': { const n = num(/exactly (\d+)/, user, 5); return `<think>The user wants ${n} ideas.</think>Here you go:\n\`\`\`json\n${JSON.stringify({ ideas: Array.from({ length: n }, (_, i) => `${task === 'ideas' ? 'Idea' : 'Similar idea'} ${i + 1}`) })}\n\`\`\``; }
    case 'cluster': return JSON.stringify({ clusters: [{ title: 'Theme A', items: it.filter((x) => x.n % 2).map((x) => x.n) }, { title: 'Theme B', items: it.filter((x) => !(x.n % 2) && x.n !== it.length).map((x) => x.n) }] });
    case 'summarize': return retry ? JSON.stringify({ summary: `Summary of ${it.length} items.` }) : 'Sure! The notes are mostly about teamwork.';
    case 'mindmap': { const n = num(/Suggest (\d+)/, user, 3); if (it[0]?.text === 'Echo root' && !retry) return JSON.stringify({ children: [{ text: 'Echo root' }] }); if (it[0]?.text === 'Wrap root') return JSON.stringify({ children: [{ text: 'Wrap root', children: ['Alpha', 'Beta', 'Gamma'] }] }); return JSON.stringify({ children: Array.from({ length: n }, (_, i) => ({ text: `Branch ${i + 1}`, children: ['Sub a', 'Sub b'] })) }); }
    case 'diagram': return 'Result: ' + JSON.stringify({ nodes: [{ id: 's', label: 'Start', type: 'start' }, { id: 'a', label: 'Collect input', type: 'step' }, { id: 'd', label: 'Valid?', type: 'decision' }, { id: 'b', label: 'Fix input', type: 'step' }, { id: 'e', label: 'Done', type: 'end' }], edges: [{ from: 's', to: 'a' }, { from: 'a', to: 'd' }, { from: 'd', to: 'e', label: 'yes' }, { from: 'd', to: 'b', label: 'no' }, { from: 'b', to: 'a' }, { from: 'x', to: 'e' }] });
    case 'rewrite': if (/Translate each board item into Klingon/.test(user)) return JSON.stringify({ items: it.map((x) => ({ n: x.n, text: retry ? 'tlhIngan ' + x.text : x.text })) }); return JSON.stringify({ items: it.map((x) => ({ n: x.n, text: (x.n === 1 ? `[${x.n}] (sticky) ` : '') + 'Rewritten: ' + x.text })) }); // item 1 echoes the prompt marker
    case 'sentiment': return JSON.stringify({ items: it.map((x) => ({ n: x.n, sentiment: ['positive', 'neutral', 'negative'][x.n % 3] })) });
    case 'categorize': { const cats = [...user.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((c) => !c.includes(' ')).slice(0, 4); const use = cats.length ? cats : ['Alpha', 'Beta']; return JSON.stringify({ categories: use, items: it.map((x) => ({ n: x.n, category: use[x.n % use.length] })) }); }
    case 'actions': return JSON.stringify({ actions: [{ text: 'Schedule a follow-up', owner: '' }, { text: 'Share the summary', owner: 'Sam' }] });
    case 'board': return JSON.stringify({ title: 'Mock board', areas: [{ title: 'Goals', stickies: ['Goal 1', 'Goal 2'] }, { title: 'Risks', stickies: ['Risk 1'] }, { title: 'Next steps', stickies: [] }] });
  }
  return '{"ok": true, "answer": "pong"}';
}
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => r(b)); });
const chunks = (s, n = 7) => s.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g')) || [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// kind: 'openai' | 'anthropic'; key: required API key (or null). Returns { url, calls, close }.
export function startMock({ kind = 'openai', key = null, port = 0 } = {}) {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    const body = await readBody(req); const j = (() => { try { return JSON.parse(body || '{}'); } catch { return {}; } })();
    const auth = kind === 'anthropic' ? req.headers['x-api-key'] : (req.headers.authorization || '').replace(/^Bearer /, '');
    calls.push({ path: req.url, method: req.method, auth: auth || null, version: req.headers['anthropic-version'] || null, body: j });
    const json = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (key && auth !== key) return json(401, kind === 'anthropic' ? { type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key ${auth}` } } : { error: { message: `Incorrect API key provided: ${auth}`, type: 'invalid_request_error' } });
    if (kind === 'anthropic' && !req.headers['anthropic-version']) return json(400, { type: 'error', error: { message: 'anthropic-version header is required' } });
    const models = kind === 'anthropic' ? ['claude-mock-1', 'claude-mock-2'] : ['mock-model', 'mock-nostream', 'mock-slow', 'mock-empty'];
    if (req.method === 'GET' && /\/models/.test(req.url)) return json(200, { object: 'list', data: models.map((id) => ({ id, object: 'model' })) });
    const isChat = kind === 'anthropic' ? req.url === '/v1/messages' : /\/chat\/completions$/.test(req.url);
    if (!isChat) return json(404, { error: { message: 'not found: ' + req.url } });
    if (!models.includes(j.model)) return json(404, { error: { message: `model "${j.model}" not found` } });
    const system = kind === 'anthropic' ? j.system : (j.messages || []).find((m) => m.role === 'system')?.content || '';
    const msgs = (j.messages || []).filter((m) => m.role !== 'system');
    let text = j.model === 'mock-empty' ? '' : answer(system, msgs);
    if (j.model === 'mock-nostream' || !j.stream) {
      return json(200, kind === 'anthropic' ? { type: 'message', content: [{ type: 'text', text }] } : { choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] });
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const delay = j.model === 'mock-slow' ? 2000 : 2; let closed = false; res.on('close', () => { closed = true; });
    if (kind === 'anthropic') {
      const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
      ev('message_start', { message: { id: 'msg_mock', role: 'assistant', content: [] } });
      ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } }); ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'Considering the task…' } }); ev('content_block_stop', { index: 0 });
      ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
      for (const c of chunks(text)) { if (closed) return; ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: c } }); await sleep(delay); }
      ev('content_block_stop', { index: 1 }); ev('message_delta', { delta: { stop_reason: 'end_turn' } }); ev('message_stop', {}); return res.end();
    }
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: '', reasoning: 'thinking…' } }] })}\n\n`);
    for (const c of chunks(text)) { if (closed) return; res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`); await sleep(delay); }
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); res.end();
  });
  return new Promise((resolve) => srv.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${srv.address().port}`, calls, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) })));
}

// standalone: node scripts/ai-mock.mjs [openai|anthropic] [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await startMock({ kind: process.argv[2] || 'openai', port: +process.argv[3] || 0 });
  console.log(`mock ${process.argv[2] || 'openai'} listening on ${m.url}${(process.argv[2] || 'openai') === 'anthropic' ? '' : '/v1'}`);
}
