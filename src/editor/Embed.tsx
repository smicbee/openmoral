import React, { useEffect, useRef, useState } from 'react';
import { useE } from './store';
import { Icon } from '../ui';
import Canvas from './Canvas';

// Read-only embed (iframe) of a mural shared by link. Uses the share token instead of a session; never edits.
export default function Embed({ token }: { token: string }) {
  const [info, setInfo] = useState<any>(null); const [err, setErr] = useState(''); const status = useE((s: any) => s.status); const title = useE((s: any) => s.title); const you = useE((s: any) => s.you);
  useEffect(() => {
    (window as any).__nm = useE;
    useE.setState({ objects: {}, sel: [], status: 'connecting', comments: [], sessions: [], state: { outline: [] }, tool: 'hand', view: { x: 0, y: 0, z: 1 }, you: null, panel: null, editing: null });
    fetch('/api/embed/' + encodeURIComponent(token)).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setInfo(d); useE.getState().connect(d.muralId, token); }).catch((e) => setErr(e.message || 'Not available'));
    return () => useE.getState().disconnect();
  }, [token]);
  const fitted = useRef(false);
  useEffect(() => { if (you && !fitted.current) { fitted.current = true; setTimeout(() => useE.getState().fitAll(), 50); } }, [you]);
  if (err || status === 'denied') return <div className="auth-wrap single"><div className="auth-card"><h2>This mural cannot be shown</h2><p className="muted">{err || 'Sharing was turned off or the link was reset.'}</p></div></div>;
  const S = useE.getState();
  return <div className="embed-shell editor">
    <div className="embed-bar"><img src="/logo.svg" alt="" width={20} height={20} /><span className="ellip">{title || info?.title || 'Mural'}</span><span className="pill">View only</span><a href={'/s/' + token} target="_blank" rel="noopener">Open in OpenMoral</a></div>
    <main className="canvas-wrap"><Canvas openCtx={() => {}} />
      <div className="zoom-bar"><button className="icon-btn sm" title="Zoom out" aria-label="Zoom out" onClick={() => S.zoomBy(0.8)}><Icon name="Minus" size={16} /></button><button className="icon-btn sm" title="Zoom in" aria-label="Zoom in" onClick={() => S.zoomBy(1.25)}><Icon name="Plus" size={16} /></button><button className="icon-btn sm" title="Zoom to fit" aria-label="Zoom to fit" onClick={() => S.fitAll()}><Icon name="Maximize" size={16} /></button></div>
      {status === 'reconnecting' && <div className="banner warn"><Icon name="WifiOff" size={16} />Reconnecting…</div>}
    </main></div>;
}
