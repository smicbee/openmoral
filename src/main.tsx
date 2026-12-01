import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import '@fontsource-variable/figtree/wght-italic.css';
import './styles.css';
import { api, go } from './api';
import { Login, Invite, Visit } from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Admin from './pages/Admin';
import Editor from './editor/Editor';
import Embed from './editor/Embed';

function App() {
  const [path, setPath] = useState(location.pathname + location.search);
  const [me, setMe] = useState<any>(undefined);
  useEffect(() => { const f = () => setPath(location.pathname + location.search); window.addEventListener('popstate', f); window.addEventListener('nm-nav', f); return () => { window.removeEventListener('popstate', f); window.removeEventListener('nm-nav', f); }; }, []);
  const embed = path.split('?')[0].match(/^\/embed\/([\w-]+)\/?$/);
  useEffect(() => { if (!embed) api('/me').then((d) => setMe(d.user)).catch(() => setMe(null)); }, []);
  if (embed) return <Embed token={embed[1]} />;
  if (me === undefined) return <div className="splash"><img src="/logo.svg" width={56} /></div>;
  const p = path.split('?')[0];
  let m;
  if ((m = p.match(/^\/invite\/(.+)$/))) return <Invite token={m[1]} onAuth={(u: any) => { setMe(u); go('/'); }} />;
  if ((m = p.match(/^\/s\/(.+)$/))) return <Visit token={m[1]} me={me} onAuth={(u: any, mid: string) => { setMe(u); go('/m/' + mid); }} />;
  if (!me) return <Login onAuth={(u: any) => { setMe(u); if (p === '/login') go('/'); }} />;
  if ((m = p.match(/^\/m\/([\w-]+)$/))) return <Editor key={m[1]} id={m[1]} me={me} />;
  if (p === '/admin') return <Admin me={me} />;
  return <Dashboard me={me} path={path} onLogout={() => setMe(null)} setMe={setMe} />;
}
// After a deploy, an open tab may ask for a lazy chunk of the previous build that is gone: reload once instead of failing.
window.addEventListener('vite:preloadError', (e: any) => { if (sessionStorage.getItem('nm_reloaded') !== '1') { e.preventDefault?.(); sessionStorage.setItem('nm_reloaded', '1'); location.reload(); } });
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('nm_reloaded'), 10000));
createRoot(document.getElementById('root')!).render(<App />);
