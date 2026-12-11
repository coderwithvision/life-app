import React, { useEffect, useState } from 'react';
import { meterView, resetMeterTrip } from '../services/firestoreMeter';
import { sharedListenerCount } from '../services/sharedListener';

const READ_LIMIT = 50000;
const WRITE_LIMIT = 20000;

const top = (t: Record<string, number>, n = 5) =>
  Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none yet';

/** Settings block: what this phone has asked the database to do today, against the free daily limits. */
export default function UsageMeter() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, []);
  const v = meterView();
  const pct = (n: number, lim: number) => Math.min(100, Math.round((n / lim) * 100));
  return (
    <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-[11px] text-slate-500 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="font-black text-slate-700 uppercase tracking-wide">Database use today</span>
        <span>{v.day}</span>
      </div>
      <div>
        Reads {v.reads.toLocaleString()} of {READ_LIMIT.toLocaleString()} ({pct(v.reads, READ_LIMIT)}%) · Writes {v.writes.toLocaleString()} of {WRITE_LIMIT.toLocaleString()} ({pct(v.writes, WRITE_LIMIT)}%) · Deletes {v.deletes}
      </div>
      <div className="h-1.5 bg-slate-200 overflow-hidden"><div className="h-full bg-slate-700" style={{ width: `${pct(v.reads, READ_LIMIT)}%` }} /></div>
      <div className="h-1.5 bg-slate-200 overflow-hidden"><div className="h-full bg-slate-900" style={{ width: `${pct(v.writes, WRITE_LIMIT)}%` }} /></div>
      <div className="break-words">Reads by collection: {top(v.readsBy)}</div>
      <div className="break-words">Writes by collection: {top(v.writesBy)}</div>
      <div>Live listeners open: {v.listeners} ({sharedListenerCount()} shared)</div>
      <div className="text-[10px] text-slate-400">This phone only. Other devices and other apps in the same Firebase project count toward the same free limit.</div>
      {v.tripped && (
        <div className="text-red-600 font-bold break-words">
          {v.tripped}{' '}
          <button className="underline" onClick={() => { resetMeterTrip(); tick((n) => n + 1); }}>Resume writes</button>
        </div>
      )}
    </div>
  );
}
