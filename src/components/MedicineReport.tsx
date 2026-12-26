import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Share2 } from 'lucide-react';
import { addDays, buildReport, daysBetween, fmtDayLong, fmtHHMM, reportSheet, reportText, type Med, type MedSettings, type Person, type Report } from '../utils/medLogic';
import { loadLogs } from '../services/medService';
import { saveFile } from '../lib/saveFile';
import { makeXlsx } from '../lib/xlsxLite';
import { reportPdf } from '../utils/medPdf';
import { BIG_INPUT, LABEL, toneOf } from './medUi';

const MAX_DAYS = 366;
const safeName = (s: string) => s.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'person';

export function MedicineReport({ person, people, onPerson, meds, settings, today }: {
  person: Person; people: Person[]; onPerson: (id: string) => void; meds: Med[]; settings: MedSettings; today: string;
}) {
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [onlyMissed, setOnlyMissed] = useState(false);
  const [busy, setBusy] = useState('');

  const mine = useMemo(() => meds.filter((m) => m.personId === person.id), [meds, person.id]);
  const days = from <= to ? daysBetween(from, to).length : 0;
  const tooLong = days > MAX_DAYS;

  useEffect(() => {
    setReport(null); setErr('');
    if (!from || !to || from > to || tooLong) return;
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const logs = await loadLogs(person.id, from, to);
        if (!alive) return;
        setReport(buildReport(mine, logs, from, to, new Date(), settings));
      } catch (e: any) { if (alive) setErr(e?.message || 'Could not load the report'); }
      finally { if (alive) setLoading(false); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [person.id, from, to, mine, settings, tooLong]);

  const range = (label: string, f: string, t: string) => (
    <button key={label} onClick={() => { setFrom(f); setTo(t); }} className={`h-12 px-4 rounded-full text-[16px] font-black shrink-0 ${from === f && to === t ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>{label}</button>
  );
  const monthStart = today.slice(0, 8) + '01';
  const prevEnd = addDays(monthStart, -1);
  const prevStart = prevEnd.slice(0, 8) + '01';

  const byDay = useMemo(() => {
    if (!report) return [];
    const m = new Map<string, Report['rows']>();
    for (const r of report.rows) {
      if (onlyMissed && r.status !== 'missed') continue;
      (m.get(r.day) || m.set(r.day, []).get(r.day)!).push(r);
    }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [report, onlyMissed]);

  const share = async (kind: 'txt' | 'xlsx' | 'pdf') => {
    if (!report) return;
    setBusy(kind);
    try {
      const name = `medicines_${safeName(person.name)}_${from}_to_${to}.${kind}`;
      if (kind === 'pdf') {
        await saveFile(name, reportPdf(person, report, settings, today), 'application/pdf');
      } else if (kind === 'xlsx') {
        await saveFile(name, makeXlsx(reportSheet(person.name, report, settings), 'Medicines'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      } else {
        await saveFile(name, new Blob([reportText(person.name, report)], { type: 'text/plain' }), 'text/plain');
      }
    } catch (e: any) { setErr(e?.message || 'Could not save the file'); }
    setBusy('');
  };

  const t = report?.totals;
  return (
    <div className="space-y-4">
      <div>
        <label className={LABEL}>Who</label>
        <div className="flex gap-2 flex-wrap">
          {people.map((p) => {
            const tn = toneOf(p.color); const sel = p.id === person.id;
            return (
              <button key={p.id} onClick={() => onPerson(p.id)} className={`h-14 pl-2 pr-4 rounded-2xl border-2 flex items-center gap-2 text-[18px] font-black ${sel ? `${tn.soft} border-slate-900 text-slate-900` : 'bg-white border-slate-200 text-slate-600'}`}>
                <span className={`w-10 h-10 rounded-full ${tn.bg} flex items-center justify-center text-[22px]`}>{p.emoji || '🙂'}</span>{p.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-1 px-1 pb-1">
        {range('Last 7 days', addDays(today, -6), today)}
        {range('Last 30 days', addDays(today, -29), today)}
        {range('This month', monthStart, today)}
        {range('Last month', prevStart, prevEnd)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className={LABEL}>From</label><input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className={BIG_INPUT} /></div>
        <div><label className={LABEL}>To</label><input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} className={BIG_INPUT} /></div>
      </div>
      {from > to && <p className="text-[17px] font-bold text-rose-600">The "From" day must be before the "To" day.</p>}
      {tooLong && <p className="text-[17px] font-bold text-rose-600">Please pick at most a year at a time.</p>}
      {err && <p className="text-[17px] font-bold text-rose-600">{err}</p>}
      {loading && <p className="text-[18px] font-bold text-slate-400 text-center py-4">Preparing the report…</p>}

      {report && t && !loading && (
        <>
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-4 space-y-3">
            <p className="text-[17px] font-bold text-slate-500">{person.name} · {fmtDayLong(from)} to {fmtDayLong(to)}</p>
            <div className="flex items-center gap-4">
              <div className="w-[96px] h-[96px] rounded-full flex items-center justify-center shrink-0" style={{ background: t.percent === null ? '#e2e8f0' : `conic-gradient(#10b981 ${t.percent}%, #fda4af 0)` }}>
                <div className="w-[70px] h-[70px] rounded-full bg-white flex items-center justify-center text-[24px] font-black text-slate-900">{t.percent === null ? '–' : `${t.percent}%`}</div>
              </div>
              <div className="flex-1 grid gap-1.5">
                <div className="flex justify-between rounded-xl bg-emerald-100 text-emerald-900 px-3 py-1.5 text-[17px] font-black"><span>✓ Taken</span><span>{t.taken}</span></div>
                <div className="flex justify-between rounded-xl bg-rose-100 text-rose-900 px-3 py-1.5 text-[17px] font-black"><span>✕ Missed</span><span>{t.missed}</span></div>
                {t.pending > 0 && <div className="flex justify-between rounded-xl bg-amber-100 text-amber-900 px-3 py-1.5 text-[17px] font-black"><span>⏰ Still to come</span><span>{t.pending}</span></div>}
              </div>
            </div>
            {report.rows.length === 0 && <p className="text-[17px] font-bold text-slate-500">No medicines were scheduled in these days.</p>}
          </div>

          {report.rows.length > 0 && (
            <div className="grid grid-cols-2 gap-2.5">
              <button disabled={!!busy} onClick={() => share('pdf')} className="col-span-2 h-16 rounded-2xl bg-emerald-600 text-white text-[19px] font-black flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"><FileText size={22} /> {busy === 'pdf' ? 'Preparing…' : 'PDF report (A4)'}</button>
              {person.age === undefined && !person.gender && <p className="col-span-2 text-[15px] font-bold text-slate-500">Tip: add {person.name}'s age and gender (tap their name on the Today page, then "Change {person.name}'s name or picture") to show them on the PDF.</p>}
              <button disabled={!!busy} onClick={() => share('txt')} className="h-16 rounded-2xl bg-slate-900 text-white text-[18px] font-black flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"><Share2 size={22} /> Share report</button>
              <button disabled={!!busy} onClick={() => share('xlsx')} className="h-16 rounded-2xl bg-white border-2 border-slate-900 text-slate-900 text-[18px] font-black flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"><Download size={22} /> Spreadsheet</button>
            </div>
          )}

          {report.perMed.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[20px] font-black text-slate-900">Each medicine</h3>
              {report.perMed.map((m) => (
                <div key={m.groupId} className="bg-white rounded-2xl border border-slate-200 p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[19px] font-black text-slate-900 leading-tight min-w-0 break-words">{m.name} <span className="text-[16px] font-bold text-slate-500">{m.dose}</span></p>
                    <p className="text-[19px] font-black text-slate-900 shrink-0">{m.percent === null ? '–' : `${m.percent}%`}</p>
                  </div>
                  <div className="h-3 rounded-full bg-rose-200 overflow-hidden mt-2"><div className="h-full bg-emerald-500" style={{ width: `${m.percent ?? 0}%` }} /></div>
                  <p className="text-[16px] font-bold text-slate-600 mt-1.5">Taken {m.taken} · Missed {m.missed}{m.pending ? ` · Still to come ${m.pending}` : ''}</p>
                </div>
              ))}
            </div>
          )}

          {report.rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[20px] font-black text-slate-900">Day by day</h3>
                <button onClick={() => setOnlyMissed(!onlyMissed)} className={`h-11 px-4 rounded-full text-[15px] font-black ${onlyMissed ? 'bg-rose-600 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>Only missed</button>
              </div>
              {byDay.length === 0 && <p className="text-[17px] font-bold text-emerald-700">Nothing was missed 🎉</p>}
              {byDay.map(([day, rows]) => (
                <div key={day} className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <p className="px-4 py-2.5 bg-slate-100 text-[17px] font-black text-slate-800">{fmtDayLong(day)}</p>
                  <div className="divide-y divide-slate-100">
                    {rows.map((r, i) => {
                      const ok = r.status === 'taken' || r.status === 'extra';
                      return (
                        <div key={i} className="flex items-center gap-3 px-4 py-3">
                          <span className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[18px] font-black text-white ${ok ? 'bg-emerald-500' : r.status === 'missed' ? 'bg-rose-500' : 'bg-slate-300'}`}>{ok ? '✓' : r.status === 'missed' ? '✕' : '…'}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-[18px] font-black text-slate-900 leading-tight break-words">{r.name}{r.dose ? <span className="font-bold text-slate-500"> · {r.dose}</span> : null}</span>
                            <span className="block text-[15px] font-bold text-slate-500">{r.slotLabel}</span>
                          </span>
                          <span className={`text-[15px] font-black shrink-0 ${ok ? 'text-emerald-700' : r.status === 'missed' ? 'text-rose-700' : 'text-slate-500'}`}>
                            {ok ? (r.at ? fmtHHMM(r.at) : 'Taken') : r.status === 'missed' ? 'Missed' : 'Later'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
