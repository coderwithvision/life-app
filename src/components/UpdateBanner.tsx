import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { applyUpdate, checkForUpdate, type UpdateState } from '../services/liveUpdate';
import { isNativeApp } from '../lib/platform';

/**
 * Small notice at the top: "Update ready, restart" (a new version was downloaded in the background), or
 * "needs a fresh install" (a change that live updates cannot carry). Does nothing outside the Android/iOS app.
 */
export default function UpdateBanner() {
  const [state, setState] = useState<UpdateState>({ kind: 'idle' });
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const last = useRef(0);

  useEffect(() => {
    if (!isNativeApp()) return;
    let alive = true;
    const run = async () => {
      if (Date.now() - last.current < 5 * 60 * 1000) return; // at most every 5 minutes
      last.current = Date.now();
      const s = await checkForUpdate();
      if (alive && s.kind !== 'idle') { setState(s); setHidden(false); }
    };
    const first = setTimeout(run, 2500); // let the app finish opening first
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    const onManual = () => { last.current = 0; run(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('life-check-update', onManual);
    return () => { alive = false; clearTimeout(first); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('life-check-update', onManual); };
  }, []);

  if (hidden || state.kind === 'idle') return null;
  return (
    <div
      className="fixed inset-x-2 z-[200] rounded-2xl bg-slate-900 text-white shadow-2xl px-3 py-2.5 flex items-center gap-2"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
      role="status"
    >
      <Download className="w-5 h-5 shrink-0 text-sky-300" />
      <div className="flex-1 min-w-0 text-[13px] leading-tight">
        {state.kind === 'ready' ? (
          <>
            <div className="font-extrabold">Update ready</div>
            <div className={failed ? 'text-rose-300' : 'text-slate-300 truncate'}>{failed ? `Could not restart: ${failed}` : state.notes || `Version ${state.version}`}</div>
          </>
        ) : (
          <>
            <div className="font-extrabold">New version needs a fresh install</div>
            <div className="text-slate-300">Download the latest APK from GitHub (Actions) once.</div>
          </>
        )}
      </div>
      {state.kind === 'ready' && (
        <button
          disabled={busy}
          onClick={() => { setBusy(true); setFailed(''); applyUpdate(state.id).catch((e) => { setBusy(false); setFailed(String(e?.message || e || 'failed').slice(0, 120)); }); }}
          className="px-3 py-1.5 rounded-lg bg-sky-500 text-[13px] font-extrabold active:bg-sky-600 disabled:opacity-60"
        >
          {busy ? 'Restarting…' : 'Restart now'}
        </button>
      )}
      <button onClick={() => setHidden(true)} aria-label="Later" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 active:bg-white/10">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
