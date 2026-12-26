import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Pencil, Plus, UserPlus } from 'lucide-react';
import { auth } from '../firebase';
import { tap, success, warn } from '../utils/haptics';
import {
  PERSON_COLORS, PERSON_EMOJI, DEFAULT_SETTINGS, addDays, clockStr, dayStr, fmtClock, fmtHHMM, ageOnDay, focusSlot, medTitle, parseDay, planDay, slotMinutes, totalsOf,
  type Med, type MedSettings, type Person, type SlotGroup,
} from '../utils/medLogic';
import { addPerson, markTaken, unmarkTaken, updatePerson, watchMeds, watchMonth, watchPeople, watchSettings } from '../services/medService';
import { BIG_INPUT, LABEL, Sheet, Toast, hhmmOf, toneOf, useToast } from './medUi';
import { MedicineManage } from './MedicineManage';
import { MedicineReport } from './MedicineReport';

type Section = 'today' | 'meds' | 'report';
type Item = SlotGroup['items'][number];

// ---------------------------------------------------------------- one medicine, with a big tick and a swipe

function DoseRow({ item, locked, onSet }: { item: Item; locked: boolean; onSet: (taken: boolean) => void }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; live: boolean } | null>(null);
  const moved = useRef(false);
  const taken = item.status === 'taken';

  const look = {
    taken: { box: 'bg-emerald-50 border-emerald-300', chip: 'bg-emerald-100 text-emerald-800', word: item.takenAt ? `Taken ${fmtHHMM(item.takenAt)}` : 'Taken' },
    due: { box: 'bg-amber-50 border-amber-300', chip: 'bg-amber-100 text-amber-800', word: 'Due now' },
    missed: { box: 'bg-rose-50 border-rose-300', chip: 'bg-rose-100 text-rose-800', word: 'Missed' },
    later: { box: 'bg-white border-slate-200', chip: 'bg-slate-100 text-slate-600', word: 'Later' },
  }[item.status];

  const down = (e: React.PointerEvent) => { if (locked) return; start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, live: false }; moved.current = false; };
  const move = (e: React.PointerEvent) => {
    const s = start.current; if (!s) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (!s.live) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { start.current = null; return; }
      if (Math.abs(mx) > 12) { s.live = true; (e.currentTarget as HTMLElement).setPointerCapture?.(s.id); }
      else return;
    }
    moved.current = true;
    setDx(Math.max(-140, Math.min(140, mx)));
  };
  const up = () => {
    const s = start.current; start.current = null;
    const d = dx; setDx(0);
    if (!s?.live) return;
    if (!taken && d > 90) onSet(true);
    else if (taken && d < -90) onSet(false);
  };
  const click = () => { if (locked || moved.current) { moved.current = false; return; } onSet(!taken); };

  const hint = dx > 20 && !taken ? 'Taken ✓' : dx < -20 && taken ? 'Undo' : '';
  return (
    <div className="relative rounded-2xl overflow-hidden">
      {hint && (
        <div className={`absolute inset-0 flex items-center px-5 text-[18px] font-black text-white ${dx > 0 ? 'bg-emerald-500 justify-start' : 'bg-slate-500 justify-end'}`}>{hint}</div>
      )}
      <div
        role="button" tabIndex={0}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; setDx(0); }}
        onClick={click}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!locked) onSet(!taken); } }}
        style={{ transform: `translateX(${dx}px)`, touchAction: 'pan-y', transition: dx === 0 ? 'transform .18s' : 'none' }}
        className={`relative flex items-center gap-3 border-2 rounded-2xl px-3 py-3 min-h-[76px] select-none ${look.box} ${locked ? 'opacity-70' : 'active:brightness-95'}`}
        aria-label={`${medTitle(item.med)}, ${look.word}. Tap to ${taken ? 'undo' : 'mark as taken'}`}>
        <span className={`shrink-0 w-14 h-14 rounded-full flex items-center justify-center border-[3px] transition-colors ${taken ? 'bg-emerald-500 border-emerald-500 text-white' : item.status === 'missed' ? 'border-rose-400 bg-white text-transparent' : item.status === 'due' ? 'border-amber-500 bg-white text-transparent' : 'border-slate-300 bg-white text-transparent'}`}>
          <Check size={34} strokeWidth={4} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[21px] font-black text-slate-900 leading-tight break-words">{medTitle(item.med)}</span>
          <span className="block text-[17px] font-bold text-slate-600 leading-snug">
            {item.med.dose || 'Dose not set'}
          </span>
          {item.med.note && <span className="block text-[15px] font-semibold text-slate-500 leading-snug">{item.med.note}</span>}
        </span>
        <span className={`shrink-0 text-[14px] font-black rounded-full px-2.5 py-1 ${look.chip}`}>{look.word}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- one time of day

function SlotSection(p: {
  group: SlotGroup; settings: MedSettings; open: boolean; isFocus: boolean; locked: boolean;
  onToggleOpen: () => void; onSet: (items: Item[], taken: boolean) => void;
}) {
  const { group: g } = p;
  const total = g.items.length;
  const done = g.counts.taken;
  const left = g.items.filter((i) => i.status !== 'taken');
  const allDone = done === total;
  const worst = g.counts.missed > 0 ? 'missed' : g.counts.due > 0 ? 'due' : allDone ? 'taken' : 'later';
  const head = {
    taken: 'bg-emerald-100 text-emerald-900',
    missed: 'bg-rose-100 text-rose-900',
    due: 'bg-amber-100 text-amber-900',
    later: 'bg-slate-100 text-slate-800',
  }[worst];
  return (
    <section className={`rounded-3xl overflow-hidden border-2 ${p.isFocus ? 'border-slate-900 shadow-md' : 'border-transparent'} bg-white`}>
      <button onClick={p.onToggleOpen} className={`w-full flex items-center gap-3 px-4 py-4 text-left ${head}`} aria-expanded={p.open}>
        <span className="flex-1 min-w-0">
          <span className="block text-[22px] font-black leading-tight">{g.slot.label}</span>
          <span className="flex items-center gap-1.5 text-[16px] font-bold opacity-80"><Clock size={16} /> about {fmtClock(g.minutes)}</span>
        </span>
        <span className="text-right shrink-0">
          <span className="block text-[20px] font-black">{allDone ? 'All taken ✓' : `${done} of ${total}`}</span>
          {g.counts.missed > 0 && <span className="block text-[14px] font-black">{g.counts.missed} missed</span>}
        </span>
        <ChevronDown size={24} className={`shrink-0 transition-transform ${p.open ? 'rotate-180' : ''}`} />
      </button>
      {p.open && (
        <div className="p-3 space-y-2.5">
          {left.length > 1 && !p.locked && (
            <button onClick={() => p.onSet(left, true)} className="w-full h-14 rounded-2xl bg-emerald-600 text-white text-[19px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <Check size={26} strokeWidth={4} /> Take all {left.length}
            </button>
          )}
          {g.items.map((it) => (
            <DoseRow key={`${it.med.groupId}_${g.slot.id}`} item={it} locked={p.locked} onSet={(t) => p.onSet([it], t)} />
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- progress ring

function Ring({ taken, total, color }: { taken: number; total: number; color: string }) {
  const r = 46, c = 2 * Math.PI * r;
  const f = total ? taken / total : 0;
  return (
    <div className="relative w-[116px] h-[116px] shrink-0">
      <svg viewBox="0 0 116 116" className="w-full h-full -rotate-90">
        <circle cx="58" cy="58" r={r} fill="none" stroke="#e2e8f0" strokeWidth="13" />
        <circle cx="58" cy="58" r={r} fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - f)} style={{ transition: 'stroke-dashoffset .5s' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-[30px] font-black text-slate-900">{taken}<span className="text-slate-400 text-[22px]">/{total}</span></span>
        <span className="text-[13px] font-black text-slate-500 mt-1">taken</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- person sheet (add / edit)

function PersonSheet({ person, today, onClose, onDone }: { person: Person | null; today: string; onClose: () => void; onDone: (id?: string) => void }) {
  const [name, setName] = useState(person?.name || '');
  const [age, setAge] = useState(() => { const a = person ? ageOnDay(person, today) : null; return a === null ? '' : String(a); });
  const [gender, setGender] = useState<'M' | 'F' | ''>(person?.gender || '');
  const [emoji, setEmoji] = useState(person?.emoji || PERSON_EMOJI[0]);
  const [color, setColor] = useState(person?.color || PERSON_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    const n = age.trim() === '' ? null : Number(age);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 120)) { setErr('Please enter an age between 0 and 120, or leave it empty.'); return; }
    setBusy(true); setErr('');
    try {
      if (person) { await updatePerson(person.id, { name, emoji, color, age: n, gender: gender || null }, today); onDone(person.id); }
      else { const id = await addPerson({ name, emoji, color, age: n, gender: gender || null }, today); onDone(id); }
    } catch (e: any) { setErr(e?.message || 'Could not save. Please try again.'); setBusy(false); }
  };
  return (
    <Sheet title={person ? 'Change person' : 'Add a person'} onClose={onClose}
      footer={<>
        {err && <p className="text-[16px] font-bold text-rose-600">{err}</p>}
        <button disabled={busy || !name.trim()} onClick={save} className="w-full h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black disabled:opacity-40 active:scale-[0.98] transition">{busy ? 'Saving…' : 'Save'}</button>
        {person && (
          <button disabled={busy} onClick={async () => { setBusy(true); try { await updatePerson(person.id, { archived: true }); onDone(); } catch (e: any) { setErr(e?.message || 'Could not hide'); setBusy(false); } }}
            className="w-full h-14 rounded-2xl bg-slate-100 text-slate-700 text-[17px] font-black active:scale-[0.98] transition">Hide this person (nothing is deleted)</button>
        )}
      </>}>
      <div>
        <label className={LABEL}>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="For example: Mom, Dad, Grandpa" className={BIG_INPUT} autoFocus={!person} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL}>Age <span className="font-semibold text-slate-500">(for the report)</span></label>
          <input value={age} onChange={(e) => setAge(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} inputMode="numeric" placeholder="For example: 72" className={BIG_INPUT} />
        </div>
        <div>
          <label className={LABEL}>Gender</label>
          <div className="grid grid-cols-2 gap-2">
            {(['M', 'F'] as const).map((g) => (
              <button key={g} onClick={() => setGender(gender === g ? '' : g)} aria-pressed={gender === g} className={`h-[60px] rounded-2xl border-2 text-[22px] font-black ${gender === g ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{g}</button>
            ))}
          </div>
        </div>
      </div>
      <div>
        <label className={LABEL}>Picture</label>
        <div className="grid grid-cols-4 gap-2.5">
          {PERSON_EMOJI.map((e) => (
            <button key={e} onClick={() => setEmoji(e)} className={`h-16 rounded-2xl text-[36px] flex items-center justify-center border-2 ${emoji === e ? 'border-slate-900 bg-white' : 'border-transparent bg-white/70'}`}>{e}</button>
          ))}
        </div>
      </div>
      <div>
        <label className={LABEL}>Colour</label>
        <div className="grid grid-cols-7 gap-2">
          {PERSON_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} aria-label={c} className={`h-12 rounded-full ${toneOf(c).bg} flex items-center justify-center ${color === c ? 'ring-4 ring-offset-2 ring-slate-900' : ''}`}>
              {color === c && <Check size={22} className="text-white" strokeWidth={4} />}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the tab

export default function MedicineTab() {
  const uid = auth.currentUser?.uid || '';
  const [people, setPeople] = useState<Person[] | null>(null);
  const [meds, setMeds] = useState<Med[] | null>(null);
  const [settings, setSettings] = useState<MedSettings>(DEFAULT_SETTINGS);
  const [personId, setPersonId] = useState<string>(() => { try { return localStorage.getItem('life_med_person') || ''; } catch { return ''; } });
  const [section, setSection] = useState<Section>('today');
  const [now, setNow] = useState(() => new Date());
  const today = dayStr(now);
  const [day, setDay] = useState(today);
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [entriesFor, setEntriesFor] = useState('');
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const [personSheet, setPersonSheet] = useState<null | 'new' | Person>(null);
  const { toast, show, clear } = useToast();

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!uid) return; return watchPeople(uid, setPeople); }, [uid]);
  useEffect(() => { if (!uid) return; return watchMeds(uid, setMeds); }, [uid]);
  useEffect(() => { if (!uid) return; return watchSettings(uid, setSettings); }, [uid]);

  const shown = useMemo(() => (people || []).filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name)), [people]);
  const person = shown.find((p) => p.id === personId) || shown[0] || null;
  useEffect(() => { if (person && person.id !== personId) setPersonId(person.id); }, [person?.id]);
  useEffect(() => { if (person) { try { localStorage.setItem('life_med_person', person.id); } catch { /* private mode */ } } }, [person?.id]);

  // This person's ticks for the month of the day on screen.
  const month = day.slice(0, 7);
  useEffect(() => {
    if (!person) return;
    const key = `${person.id}:${month}`;
    setEntriesFor('');
    return watchMonth(person.id, month, (e) => { setEntries(e); setEntriesFor(key); });
  }, [person?.id, month]);
  const ready = !!person && entriesFor === `${person.id}:${month}`;

  const mine = useMemo(() => (meds || []).filter((m) => m.personId === person?.id), [meds, person?.id]);
  const plan = useMemo(() => planDay(mine, day, now, settings, { [month]: entries }), [mine, day, now, settings, entries, month]);
  const totals = useMemo(() => totalsOf(plan), [plan]);
  const focus = day === today ? focusSlot(plan) : null;
  const future = day > today;

  const set = async (items: Item[], slotId: string, taken: boolean) => {
    if (!person || !items.length) return;
    const doses = items.map((i) => ({ groupId: i.med.groupId, slot: slotId }));
    const time = day === today ? clockStr(new Date()) : hhmmOf(slotMinutes(slotId, settings));
    try {
      if (taken) { success(); await markTaken(person.id, day, doses, time); }
      else { tap(); await unmarkTaken(person.id, day, doses); }
      const what = items.length === 1 ? medTitle(items[0].med) : `${items.length} medicines`;
      show(taken ? `${what} marked as taken` : `${what} marked as not taken`, {
        undo: () => { (taken ? unmarkTaken(person.id, day, doses) : markTaken(person.id, day, doses, time)).catch(() => {}); },
      });
    } catch (e: any) {
      warn();
      show(e?.message || 'Could not save. Please try again.', { bad: true });
    }
  };

  const dayName = day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : day === addDays(today, 1) ? 'Tomorrow' : parseDay(day).toLocaleDateString(undefined, { weekday: 'long' });
  const dayDate = parseDay(day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const focusGroup = plan.find((g) => g.slot.id === focus) || null;
  const focusLeft = focusGroup ? focusGroup.items.filter((i) => i.status !== 'taken') : [];
  const nextLater = day === today && !focusGroup ? plan.find((g) => g.counts.later > 0) : null;
  const tone = toneOf(person?.color);

  if (people === null || meds === null) return <p className="text-[18px] font-bold text-slate-400 px-1 py-6">Loading…</p>;

  // First time: ask who the medicines are for.
  if (!person) {
    return (
      <div className="space-y-4 pt-2">
        <div className="bg-white rounded-3xl p-6 text-center space-y-3 border border-slate-100 shadow-sm">
          <div className="text-[56px]">💊</div>
          <h2 className="text-[26px] font-black text-slate-900 leading-tight">Medicines</h2>
          <p className="text-[18px] font-semibold text-slate-600 leading-snug">Keep each person's medicines in one place, tick them off through the day, and print a report for the doctor.</p>
          <button onClick={() => setPersonSheet('new')} className="w-full h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition">
            <UserPlus size={24} /> Add the first person
          </button>
        </div>
        {personSheet && <PersonSheet person={personSheet === 'new' ? null : personSheet} today={today} onClose={() => setPersonSheet(null)} onDone={(id) => { if (id) setPersonId(id); setPersonSheet(null); }} />}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      {/* who */}
      <div className="flex items-stretch gap-2.5 overflow-x-auto scrollbar-none -mx-1 px-1 pb-1">
        {shown.map((p) => {
          const t = toneOf(p.color); const sel = p.id === person.id;
          return (
            <button key={p.id} onClick={() => { tap(); setPersonId(p.id); }}
              className={`shrink-0 flex items-center gap-2.5 rounded-3xl pl-2 pr-4 py-2 border-2 transition ${sel ? `${t.soft} border-slate-900` : 'bg-white border-slate-200'}`}>
              <span className={`w-12 h-12 rounded-full ${t.bg} flex items-center justify-center text-[28px]`}>{p.emoji || '🙂'}</span>
              <span className="text-[20px] font-black text-slate-900 max-w-[9rem] truncate">{p.name}</span>
            </button>
          );
        })}
        <button onClick={() => setPersonSheet('new')} aria-label="Add a person" className="shrink-0 w-[64px] rounded-3xl border-2 border-dashed border-slate-300 bg-white text-slate-500 flex items-center justify-center active:scale-95 transition"><Plus size={30} /></button>
      </div>

      {/* what to look at */}
      <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 rounded-2xl p-1.5">
        {([['today', 'Today'], ['meds', 'Medicines'], ['report', 'Report']] as const).map(([id, label]) => (
          <button key={id} onClick={() => setSection(id)} className={`h-14 rounded-xl text-[18px] font-black transition ${section === id ? 'bg-white text-slate-900 shadow' : 'text-slate-600'}`}>{label}</button>
        ))}
      </div>

      {section === 'today' && (
        <>
          {/* day */}
          <div className="flex items-center gap-2">
            <button onClick={() => setDay(addDays(day, -1))} aria-label="Previous day" className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center active:scale-95 transition"><ChevronLeft size={30} /></button>
            <button onClick={() => setDay(today)} className="flex-1 h-14 text-center leading-tight">
              <span className="block text-[24px] font-black text-slate-900">{dayName}</span>
              <span className="block text-[15px] font-bold text-slate-500">{dayDate}</span>
            </button>
            <button onClick={() => setDay(addDays(day, 1))} aria-label="Next day" className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center active:scale-95 transition"><ChevronRight size={30} /></button>
          </div>
          {day !== today && (
            <button onClick={() => setDay(today)} className="w-full h-12 rounded-2xl bg-slate-900 text-white text-[17px] font-black active:scale-[0.98] transition">Back to today</button>
          )}

          {totals.total === 0 ? (
            <div className="bg-white rounded-3xl p-6 text-center space-y-3 border border-slate-100">
              <p className="text-[20px] font-black text-slate-800">{mine.length === 0 ? `No medicines for ${person.name} yet` : 'No medicines on this day'}</p>
              {mine.length === 0 && (
                <button onClick={() => setSection('meds')} className="w-full h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition"><Plus size={26} /> Add a medicine</button>
              )}
            </div>
          ) : (
            <>
              {/* progress */}
              <div className="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm flex items-center gap-4">
                <Ring taken={totals.taken} total={totals.total} color={totals.missed > 0 ? '#f59e0b' : '#10b981'} />
                <div className="flex-1 grid gap-2">
                  <div className="flex items-center justify-between rounded-xl bg-emerald-100 text-emerald-900 px-3 py-2"><span className="text-[16px] font-black">✓ Taken</span><span className="text-[22px] font-black">{totals.taken}</span></div>
                  <div className="flex items-center justify-between rounded-xl bg-amber-100 text-amber-900 px-3 py-2"><span className="text-[16px] font-black">⏰ Pending</span><span className="text-[22px] font-black">{totals.due + totals.later}</span></div>
                  <div className="flex items-center justify-between rounded-xl bg-rose-100 text-rose-900 px-3 py-2"><span className="text-[16px] font-black">✕ Missed</span><span className="text-[22px] font-black">{totals.missed}</span></div>
                </div>
              </div>

              {/* what is next */}
              {day === today && focusGroup && focusLeft.length > 0 && (
                <div className={`rounded-3xl p-4 ${tone.soft} border-2 border-slate-900/10 space-y-3`}>
                  <p className="text-[20px] font-black text-slate-900 leading-snug">
                    {focusGroup.counts.missed > 0 && focusGroup.counts.due === 0 ? 'Not yet taken: ' : 'Time for: '}{focusGroup.slot.label}
                    <span className="block text-[17px] font-bold text-slate-600">{focusLeft.length} medicine{focusLeft.length === 1 ? '' : 's'} to take</span>
                  </p>
                  <button onClick={() => set(focusLeft, focusGroup.slot.id, true)} className="w-full h-16 rounded-2xl bg-emerald-600 text-white text-[21px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition">
                    <Check size={28} strokeWidth={4} /> {focusLeft.length === 1 ? 'I have taken it' : `I have taken all ${focusLeft.length}`}
                  </button>
                </div>
              )}
              {day === today && !focusGroup && totals.taken === totals.total && (
                <div className="rounded-3xl p-4 bg-emerald-100 text-emerald-900 text-center text-[21px] font-black">🎉 All done for today</div>
              )}
              {nextLater && (
                <div className="rounded-3xl p-4 bg-slate-100 text-slate-800 text-center text-[19px] font-black">Next: {nextLater.slot.label}, about {fmtClock(nextLater.minutes)}</div>
              )}
              {future && <p className="text-[16px] font-bold text-slate-500 text-center">This is a coming day, so it can't be ticked yet.</p>}

              {/* by time of day */}
              {!ready ? <p className="text-[17px] font-bold text-slate-400 text-center py-4">Loading…</p> : (
                <div className="space-y-3">
                  {plan.map((g) => {
                    const left = g.items.filter((i) => i.status !== 'taken').length;
                    const auto = day === today ? g.slot.id === focus || g.counts.missed > 0 || g.counts.due > 0 : left > 0 && !future;
                    const open = openMap[`${day}:${g.slot.id}`] ?? auto;
                    return (
                      <SlotSection key={g.slot.id} group={g} settings={settings} open={open} isFocus={g.slot.id === focus} locked={future}
                        onToggleOpen={() => setOpenMap((m) => ({ ...m, [`${day}:${g.slot.id}`]: !open }))}
                        onSet={(items, taken) => set(items, g.slot.id, taken)} />
                    );
                  })}
                  <p className="text-[15px] font-bold text-slate-400 text-center px-4">Tap a medicine to mark it taken. Swipe right to tick, swipe left to undo.</p>
                </div>
              )}
            </>
          )}
          <button onClick={() => setPersonSheet(person)} className="w-full h-12 rounded-2xl bg-white border border-slate-200 text-slate-600 text-[16px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition"><Pencil size={17} /> Change {person.name}'s name or picture</button>
        </>
      )}

      {section === 'meds' && <MedicineManage person={person} people={people || []} allMeds={meds} settings={settings} today={today} toast={show} />}
      {section === 'report' && <MedicineReport person={person} people={shown} onPerson={setPersonId} meds={meds} settings={settings} today={today} />}

      <Toast toast={toast} onGone={clear} />
      {personSheet && <PersonSheet person={personSheet === 'new' ? null : personSheet} today={today} onClose={() => setPersonSheet(null)} onDone={(id) => { if (id) setPersonId(id); setPersonSheet(null); }} />}
    </div>
  );
}
