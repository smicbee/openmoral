import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon, Modal } from '../ui';

// Administration → AI assist: global switch, limits, per-workspace switch and the provider registry.
// API keys are write-only: the server only reports whether one is set.
const KIND_LABEL: any = { 'openai-compatible': 'OpenAI-compatible', anthropic: 'Anthropic' };
const EXAMPLES: any = { 'openai-compatible': 'https://api.openai.com/v1  ·  http://localhost:11434/v1 (Ollama)  ·  http://localhost:1234/v1 (LM Studio)', anthropic: 'https://api.anthropic.com' };
const blank = { name: '', kind: 'openai-compatible', baseUrl: '', apiKey: '', model: '', temperature: 0.7, maxTokens: 2048, timeoutMs: 120000, extra: '', isDefault: false };

export function AiAdmin() {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(''); const [edit, setEdit] = useState<any>(null); const [msg, setMsg] = useState<any>({});
  const load = () => api('/admin/ai').then(setD).catch((e) => setErr(e.message)); useEffect(() => { load(); }, []);
  if (err) return <section><h2>AI assist</h2><div className="err">{err}</div></section>; if (!d) return null;
  const s = d.settings; const save = async (p: any) => { setD((x: any) => ({ ...x, settings: { ...x.settings, ...p } })); try { const r = await api('/admin/ai/settings', { method: 'PUT', body: p }); setD((x: any) => ({ ...x, settings: r.settings })); } catch (e: any) { alert(e.message); load(); } };
  const test = async (p: any) => { setMsg({ ...msg, [p.id]: { busy: true } }); try { const r = await api('/admin/ai/test', { body: { providerId: p.id } }); setMsg({ ...msg, [p.id]: { ok: true, text: `Connected in ${(r.ms / 1000).toFixed(1)} s${r.json ? '' : ' (answer was not JSON – the model may struggle with AI actions)'}` } }); } catch (e: any) { setMsg({ ...msg, [p.id]: { ok: false, text: e.message } }); } };
  const ready = d.providers.some((p: any) => p.isDefault && p.model);
  return <section className="ai-admin" aria-labelledby="ai-h"><h2 id="ai-h">AI assist</h2>
    <p className="muted">Optional AI features in the editor (generate ideas, cluster, summarize, rewrite, translate, flow charts …). They use a model endpoint you register here: any <b>OpenAI-compatible</b> API (OpenAI, OpenRouter, Ollama, LM Studio, vLLM …) or the <b>Anthropic</b> Messages API. Requests always go through this server; keys are stored encrypted and never shown again. <b>Board content selected by users is sent to the provider.</b></p>
    <label className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} /><b>Enable AI assist for all workspaces</b></label>
    {s.enabled && !ready && <p className="err small">Enabled, but no default provider with a model is configured yet – users will see “not available”.</p>}
    <div className="grid2">
      <label>Requests per user per minute<input type="number" min={1} max={600} defaultValue={s.perMinute} onBlur={(e) => save({ perMinute: +e.target.value })} /></label>
      <label>Requests per user per day<input type="number" min={1} max={100000} defaultValue={s.perDay} onBlur={(e) => save({ perDay: +e.target.value })} /></label>
      <label>Max. characters sent per request<input type="number" min={1000} max={400000} step={1000} defaultValue={s.maxInputChars} onBlur={(e) => save({ maxInputChars: +e.target.value })} /></label>
    </div>
    <h3>Providers</h3>
    {!d.providers.length && <p className="muted small">No provider registered yet.</p>}
    {d.providers.map((p: any) => <div key={p.id} className="prov" data-provider={p.name}>
      <Icon name="Bot" size={22} /><div className="grow"><b>{p.name} {p.isDefault && <span className="pill">Default</span>}</b><span className="muted small">{KIND_LABEL[p.kind]} · {p.baseUrl} · model <code>{p.model || '—'}</code> · key {p.hasKey ? 'set' : 'not set'}</span>
        {msg[p.id] && <div className={'small ' + (msg[p.id].busy ? 'muted' : msg[p.id].ok ? 'ok' : 'bad')}>{msg[p.id].busy ? 'Testing…' : msg[p.id].text}</div>}</div>
      <button className="btn sm" onClick={() => test(p)}>Test connection</button>
      {!p.isDefault && <button className="btn sm" onClick={async () => { const r = await api(`/admin/ai/providers/${p.id}/default`, { body: {} }); setD({ ...d, providers: r.providers }); }}>Make default</button>}
      <button className="btn sm" onClick={() => setEdit({ ...blank, ...p, apiKey: '' })}>Edit</button>
      <button className="btn sm danger" onClick={async () => { if (!confirm(`Remove provider “${p.name}”? Its stored API key is deleted.`)) return; const r = await api(`/admin/ai/providers/${p.id}`, { method: 'DELETE' }); setD({ ...d, providers: r.providers }); }}>Remove</button></div>)}
    <button className="btn primary" onClick={() => setEdit({ ...blank })}><Icon name="Plus" size={16} />Add provider</button>
    <h3>Workspaces</h3><p className="muted small">AI assist can be switched off for single workspaces.</p>
    {d.workspaces.map((w: any) => <label key={w.id} className="check"><input type="checkbox" checked={!w.aiOff} onChange={async (e) => { const r = await api(`/admin/ai/workspaces/${w.id}`, { method: 'PATCH', body: { aiOff: !e.target.checked } }); setD({ ...d, workspaces: r.workspaces }); }} />{w.name}</label>)}
    <p className="muted small">Private network addresses for providers are {d.allowPrivateHosts ? 'allowed' : <b>blocked</b>} (<code>AI_ALLOW_PRIVATE_HOSTS</code>). Encryption key from {d.keySource === 'env' ? <code>AI_SECRET_KEY</code> : 'the key file in the data directory'}.</p>
    {edit && <ProviderForm init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
  </section>;
}

function ProviderForm({ init, onClose, onSaved }: any) {
  const [f, setF] = useState<any>(init); const [models, setModels] = useState<string[]>([]); const [note, setNote] = useState<any>(null); const [busy, setBusy] = useState('');
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const body = () => ({ providerId: f.id, name: f.name, kind: f.kind, baseUrl: f.baseUrl, model: f.model, temperature: +f.temperature, maxTokens: +f.maxTokens, timeoutMs: Math.round(+f.timeoutSec * 1000 || +f.timeoutMs), extra: f.extra, ...(f.apiKey ? { apiKey: f.apiKey } : {}), ...(f.clearApiKey ? { clearApiKey: true } : {}) });
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setNote(null); try { await fn(); } catch (e: any) { setNote({ ok: false, text: e.message }); } finally { setBusy(''); } };
  const loadModels = () => run('models', async () => { const r = await api('/admin/ai/models', { body: body() }); setModels(r.models); setNote({ ok: true, text: `${r.models.length} model${r.models.length === 1 ? '' : 's'} found` }); if (!f.model && r.models[0]) set('model', r.models[0]); });
  const test = () => run('test', async () => { const r = await api('/admin/ai/test', { body: body() }); setNote({ ok: r.ok, text: r.ok ? `Model answered in ${(r.ms / 1000).toFixed(1)} s${r.json ? ' with valid JSON' : ' – but not with JSON; AI actions may fail with this model'}.` : 'The model returned an empty answer.' }); });
  const save = () => run('save', async () => { if (f.id) await api('/admin/ai/providers/' + f.id, { method: 'PATCH', body: { ...body(), isDefault: f.isDefault || undefined } }); else await api('/admin/ai/providers', { body: { ...body(), isDefault: f.isDefault } }); onSaved(); });
  return <Modal title={f.id ? 'Edit AI provider' : 'Add AI provider'} onClose={onClose} wide footer={<><span className={'small grow ' + (note ? (note.ok ? 'ok' : 'bad') : '')} role="status">{busy ? (busy === 'save' ? 'Saving…' : busy === 'models' ? 'Loading models…' : 'Testing…') : note?.text}</span><button className="btn" onClick={test} disabled={!!busy || !f.baseUrl || !f.model}>Test connection</button><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={!!busy || !f.name || !f.baseUrl}>Save</button></>}>
    <div className="ai-admin"><div className="grid2">
      <label>Name<input value={f.name} maxLength={80} placeholder="e.g. Company LLM" onChange={(e) => set('name', e.target.value)} /></label>
      <label>Type<select value={f.kind} onChange={(e) => set('kind', e.target.value)} style={{ display: 'block', marginTop: 5, width: '100%' }}><option value="openai-compatible">OpenAI-compatible (/v1/chat/completions)</option><option value="anthropic">Anthropic Messages API (/v1/messages)</option></select></label>
    </div>
    <label>Base URL<input value={f.baseUrl} placeholder={f.kind === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.example.com/v1'} onChange={(e) => set('baseUrl', e.target.value)} /><span className="muted small">Examples: {EXAMPLES[f.kind]}</span></label>
    <label>API key<input type="password" autoComplete="new-password" value={f.apiKey} placeholder={f.hasKey ? 'Stored – leave empty to keep it' : f.kind === 'anthropic' ? 'required' : 'optional for local servers'} onChange={(e) => set('apiKey', e.target.value)} /></label>
    {f.hasKey && <label className="check"><input type="checkbox" checked={!!f.clearApiKey} onChange={(e) => set('clearApiKey', e.target.checked)} />Remove the stored key</label>}
    <label>Model<div className="row" style={{ gap: 8, marginTop: 5 }}><input list="ai-models" value={f.model} placeholder="model id" onChange={(e) => set('model', e.target.value)} style={{ marginTop: 0 }} /><button className="btn" type="button" onClick={loadModels} disabled={!!busy || !f.baseUrl}><Icon name="RefreshCw" size={14} />Load models</button></div>
      <datalist id="ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>{models.length > 0 && <select aria-label="Available models" value={models.includes(f.model) ? f.model : ''} onChange={(e) => e.target.value && set('model', e.target.value)} style={{ marginTop: 6, width: '100%' }}><option value="">Choose from {models.length} models…</option>{models.map((m) => <option key={m}>{m}</option>)}</select>}</label>
    <div className="grid2">
      <label>Temperature<input type="number" min={0} max={2} step={0.1} value={f.temperature} onChange={(e) => set('temperature', e.target.value)} /></label>
      <label>Max tokens (answer)<input type="number" min={64} max={64000} step={64} value={f.maxTokens} onChange={(e) => set('maxTokens', e.target.value)} /></label>
      <label>Timeout (seconds)<input type="number" min={5} max={600} value={f.timeoutSec ?? Math.round(f.timeoutMs / 1000)} onChange={(e) => set('timeoutSec', e.target.value)} /></label>
      <label className="check" style={{ marginTop: 30 }}><input type="checkbox" checked={!!f.isDefault} onChange={(e) => set('isDefault', e.target.checked)} />Use as default provider</label>
    </div>
    <label>Extra request fields (JSON, optional)<textarea rows={2} value={f.extra} placeholder={'{"reasoning_effort": "none"}'} onChange={(e) => set('extra', e.target.value)} /><span className="muted small">Merged into every request, e.g. to turn off “thinking” of local reasoning models. <code>model</code>, <code>messages</code> and <code>stream</code> cannot be overridden.</span></label>
  </div></Modal>;
}
