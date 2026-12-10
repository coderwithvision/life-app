import React, { useEffect, useState } from 'react';
import { appInfo, getUpdateStatus } from '../services/liveUpdate';
import { isNativeApp } from '../lib/platform';

/** Small "Updates" block for Settings: which build runs and what the last update check found. */
export default function UpdateStatus() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!isNativeApp()) return null;
  const info = appInfo();
  return (
    <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-[11px] text-slate-500 space-y-1">
      <div className="flex items-center justify-between">
        <span className="font-black text-slate-700 uppercase tracking-wide">Updates</span>
        <button onClick={() => window.dispatchEvent(new Event('life-check-update'))} className="px-2 py-1 bg-slate-900 text-white font-bold">Check now</button>
      </div>
      <div>Build {info.build} · shell {info.native} · running from {info.from} · saved {info.active}</div>
      <div className="break-words">Last start: {info.note}</div>
      <div className="break-words">{getUpdateStatus()}</div>
    </div>
  );
}
