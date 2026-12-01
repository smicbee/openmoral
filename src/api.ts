export async function api(path: string, opts: any = {}) {
  const r = await fetch('/api' + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: opts.body ? { 'content-type': 'application/json' } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  let data: any = null; try { data = await r.json(); } catch {}
  if (!r.ok) { const e: any = new Error(data?.error || r.statusText); e.status = r.status; e.data = data; throw e; }
  return data;
}
export const go = (path: string) => { history.pushState({}, '', path); window.dispatchEvent(new Event('nm-nav')); };
export const rid = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);
