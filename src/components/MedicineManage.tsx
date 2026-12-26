import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Clock, Plus, RotateCcw, Search, Settings2, Trash2 } from 'lucide-react';
import {
  AMOUNT_CHIPS, MAX_CUSTOM_SLOTS, MAX_SLOT_LABEL, MED_KINDS, MED_UNITS, SLOT_SUGGESTIONS, addDays, allSlots, cleanName, composeDose, fmtClock, isCurrent, kindOf, laterVersion, medTitle, parseAmount, parseDose, pickVersion, slotLabel, slotMinutes, suggestMedNames, unitOf,
  type CustomSlot, type Med, type MedSettings, type Person,
} from '../utils/medLogic';
import { addMed, newSlotId, restartMed, saveMedEdit, saveSettings, stopMed, updatePerson } from '../services/medService';
import { BIG_INPUT, HINT, LABEL, Sheet } from './medUi';
import { tap } from '../utils/haptics';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const daysText = (days?: number[]) => (!days || !days.length || days.length >= 7 ? 'Every day' : days.map((d) => DAYS[d]).join(', '));

// ---------------------------------------------------------------- meal times and own timings

function SettingsSheet({ settings, allMeds, today, people, onClose }: { settings: MedSettings; allMeds: Med[]; today: string; people: Person[]; onClose: () => void }) {
  const [meals, setMeals] = useState(settings.meals);
  const [custom, setCustom] = useState<CustomSlot[]>(settings.customSlots);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const hidden = people.filter((p) => p.archived);
  const save = async () => {
    setBusy(true); setErr('');
    try { await saveSettings({ meals, customSlots: custom }); onClose(); } catch (e: any) { setErr(e?.message || 'Could not save'); setBusy(false); }
  };
  const mealRow = (key: 'b' | 'l' | 'd', label: string) => (
    <div className="flex items-center gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3">
      <span className="flex-1 text-[19px] font-black text-slate-800">{label}</span>
      <input type="time" value={meals[key]} onChange={(e) => e.target.value && setMeals({ ...meals, [key]: e.target.value })} className="h-12 px-3 rounded-xl border-2 border-slate-200 text-[19px] font-black text-slate-900 bg-white" />
    </div>
  );
  return (
    <Sheet title="Meal times" onClose={onClose}
      footer={<>
        {err && <p className="text-[16px] font-bold text-rose-600">{err}</p>}
        <button disabled={busy} onClick={save} className="w-full h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black disabled:opacity-40 active:scale-[0.98] transition">{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <p className={HINT}>"Before" and "after" a meal are worked out from these times. They decide when a medicine counts as due, and when it counts as missed.</p>
      <div className="space-y-2.5">{mealRow('b', 'Breakfast')}{mealRow('l', 'Lunch')}{mealRow('d', 'Dinner')}</div>

      <div>
        <h3 className={LABEL}>Your own timings</h3>
        {custom.length === 0 ? <p className={HINT}>None yet. Choose "Other" when adding a medicine to make one.</p> : (
          <div className="space-y-2">
            {custom.map((c) => {
              const used = allMeds.some((m) => isCurrent(m, today) && m.slots.includes(c.id));
              return (
                <div key={c.id} className="flex items-center gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[19px] font-black text-slate-900 truncate">{c.label}</p>
                    <p className="text-[15px] font-semibold text-slate-500">After {slotLabel(c.after, []).toLowerCase()} · about {fmtClock(slotMinutes(c.id, { meals, customSlots: custom }))}</p>
                  </div>
                  <button disabled={used} onClick={() => setCustom(custom.filter((x) => x.id !== c.id))} aria-label={`Remove ${c.label}`}
                    className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center disabled:opacity-30"><Trash2 size={20} /></button>
                </div>
              );
            })}
            {custom.some((c) => allMeds.some((m) => isCurrent(m, today) && m.slots.includes(c.id))) && <p className={HINT}>A timing that a medicine still uses can't be removed.</p>}
          </div>
        )}
      </div>

      {hidden.length > 0 && (
        <div>
          <h3 className={LABEL}>Hidden people</h3>
          <div className="space-y-2">
            {hidden.map((p) => (
              <div key={p.id} className="flex items-center gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3">
                <span className="flex-1 text-[19px] font-black text-slate-700">{p.emoji} {p.name}</span>
                <button onClick={() => updatePerson(p.id, { archived: false }).catch(() => {})} className="h-12 px-4 rounded-xl bg-slate-900 text-white text-[16px] font-black">Show again</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- add / change a medicine

function MedForm({ med, person, personMeds, settings, today, onClose, toast }: {
  med: Med | null; person: Person; personMeds: Med[]; settings: MedSettings; today: string; onClose: () => void; toast: (t: string, o?: { bad?: boolean }) => void;
}) {
  const stopped = !!med && !isCurrent(med, today);
  const [name, setName] = useState(med?.name || '');
  const startDose = useMemo(() => (med?.unit ? { unit: med.unit, amount: med.amount || '' } : parseDose(med?.dose || '') || { unit: '', amount: '' }), [med]);
  const [kind, setKind] = useState(med?.kind || '');
  const [unit, setUnit] = useState(startDose.unit);
  const [amount, setAmount] = useState(startDose.amount);
  const [oldDose] = useState(med?.dose || ''); // an older dose that cannot be split into a unit and an amount is kept as it is until changed
  const [effective, setEffective] = useState(today); // the day a change to the dose, timings or days starts
  const [slots, setSlots] = useState<string[]>(med?.slots || []);
  const [days, setDays] = useState<number[]>(med?.days || []);
  const [since, setSince] = useState(med?.since || today);
  const [until, setUntil] = useState(med?.until && med.until >= today ? med.until : '');
  const [note, setNote] = useState(med?.note || '');
  const [extra, setExtra] = useState<CustomSlot[]>([]); // timings made here, before the saved settings catch up
  const [other, setOther] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [after, setAfter] = useState('after_dinner');
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const customAll = useMemo(() => [...settings.customSlots, ...extra.filter((e) => !settings.customSlots.some((c) => c.id === e.id))], [settings.customSlots, extra]);
  const slotList = useMemo(() => allSlots(customAll), [customAll]);
  const eff: MedSettings = { meals: settings.meals, customSlots: customAll };
  const same = !med ? personMeds.find((m) => isCurrent(m, today) && m.name.toLowerCase() === name.trim().toLowerCase()) : null;
  const suggestions = !med && name.trim() ? suggestMedNames(personMeds, name, 4) : [];
  const untouched = !!med && unit === startDose.unit && amount === startDose.amount; // an older free-text dose stays word for word until changed
  const doseText = untouched ? med!.dose : unit ? composeDose(unit, amount) : '';
  const later = med ? laterVersion(personMeds, med) : undefined;
  const sameSetOf = (a: (string | number)[], b: (string | number)[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
  const normDays = (d?: number[]) => (d && d.length && d.length < 7 ? d : []);
  const timingChanged = !!med && (doseText !== med.dose || !sameSetOf(slots, med.slots) || !sameSetOf(normDays(days), normDays(med.days)));
  const timingWillChange = !!med && !stopped && med.since < effective && timingChanged;
  const pickKind = (id: string) => {
    tap();
    const k = kindOf(id);
    setKind(kind === id ? '' : id);
    if (kind !== id && k && !unit) setUnit(k.unit); // a sensible unit comes with the type, still changeable
  };

  const toggleSlot = (id: string) => { tap(); setSlots((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); };
  const addOther = async () => {
    const label = cleanName(otherText, MAX_SLOT_LABEL);
    if (!label) return;
    const hit = slotList.find((s) => s.label.toLowerCase() === label.toLowerCase());
    if (hit) { setSlots((s) => (s.includes(hit.id) ? s : [...s, hit.id])); setOther(false); setOtherText(''); return; }
    if (customAll.length >= MAX_CUSTOM_SLOTS) { setErr(`You can keep up to ${MAX_CUSTOM_SLOTS} of your own timings.`); return; }
    const c: CustomSlot = { id: newSlotId(), label, after };
    try {
      await saveSettings({ meals: settings.meals, customSlots: [...settings.customSlots, ...extra, c] });
      setExtra((e) => [...e, c]); setSlots((s) => [...s, c.id]); setOther(false); setOtherText(''); setErr('');
    } catch (e: any) { setErr(e?.message || 'Could not add that timing'); }
  };

  const save = async () => {
    setErr('');
    if (!cleanName(name)) { setErr('Please type the medicine name.'); return; }
    if (!slots.length) { setErr('Please choose when it is taken.'); return; }
    if (!unit && !(med && !startDose.unit && oldDose)) { setErr('Please choose the unit of the dose.'); return; }
    if (unit && parseAmount(amount) === null) { setErr('Please enter how much, for example 500 or 1.'); return; }
    if (until && until < since) { setErr('The last day cannot be before the first day.'); return; }
    if (med && timingChanged && effective < since && !stopped) { setErr('The change cannot start before the first day.'); return; }
    if (med && timingChanged && later && effective >= later.since) { setErr(`A change is already planned from ${later.since}. Choose a day before that, or edit that planned change.`); return; }
    if (med) {
      // an earlier version of the same medicine must have ended before this one starts
      const before = personMeds.filter((m) => m.groupId === med.groupId && m.id !== med.id && m.since < med.since).map((m) => m.until || m.since);
      const lastEnd = before.sort().pop();
      if (lastEnd && since <= lastEnd) { setErr(`This medicine's earlier timings run until ${lastEnd}, so the first day must be after that.`); return; }
    }
    setBusy(true);
    try {
      if (!med) {
        await addMed({ personId: person.id, name, kind, unit, amount: unit ? amount.trim() : '', dose: doseText, slots, days, since, until: until || undefined, note });
        toast(`${medTitle({ name: cleanName(name), kind })} added for ${person.name}`);
      } else {
        await saveMedEdit(med, { name, kind, unit, amount: unit ? amount.trim() : undefined, dose: doseText, slots, days, note, since, effective: timingChanged ? effective : undefined, until: until || null }, today);
        toast(timingWillChange ? `Saved. The change starts ${effective === today ? 'today' : effective}; the past is kept.` : 'Saved');
      }
      onClose();
    } catch (e: any) { setErr(e?.message || 'Could not save. Please try again.'); setBusy(false); }
  };

  const stop = async () => {
    if (!med) return;
    setBusy(true);
    try { await stopMed(med, today); toast(`${medTitle(med)} stopped. Its history is kept.`); onClose(); } catch (e: any) { setErr(e?.message || 'Could not stop it'); setBusy(false); }
  };
  const restart = async () => {
    if (!med) return;
    setBusy(true);
    try { await restartMed(med, today); toast(`${medTitle(med)} started again from today`); onClose(); } catch (e: any) { setErr(e?.message || 'Could not restart it'); setBusy(false); }
  };

  if (stopped && med) {
    return (
      <Sheet title={medTitle(med)} onClose={onClose} footer={<>
        {err && <p className="text-[16px] font-bold text-rose-600">{err}</p>}
        <button disabled={busy} onClick={restart} className="w-full h-16 rounded-2xl bg-emerald-600 text-white text-[20px] font-black flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition"><RotateCcw size={22} /> Start again from today</button>
      </>}>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5">
          <p className="text-[20px] font-black text-slate-900">{med.dose || 'Dose not set'}</p>
          <p className="text-[17px] font-bold text-slate-600">{med.slots.map((s) => slotLabel(s, customAll)).join(' · ')}</p>
          <p className="text-[17px] font-bold text-slate-600">{daysText(med.days)}</p>
          <p className="text-[16px] font-semibold text-slate-500">Taken from {med.since} to {med.until}</p>
        </div>
        <p className={HINT}>This medicine is stopped. Everything that was ticked is still in the reports. Starting it again keeps the same timings; change them afterwards if needed.</p>
      </Sheet>
    );
  }

  return (
    <Sheet title={med ? 'Change medicine' : `New medicine for ${person.name}`} onClose={onClose}
      footer={<>
        {err && <p className="text-[16px] font-bold text-rose-600">{err}</p>}
        {confirmStop ? (
          <div className="rounded-2xl bg-rose-50 border-2 border-rose-200 p-3 space-y-2.5">
            <p className="text-[17px] font-bold text-rose-900 leading-snug">Stop {med ? medTitle(med) : ''}? It will no longer appear each day. Nothing is deleted, and past records stay in the reports.</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button onClick={() => setConfirmStop(false)} className="h-14 rounded-xl bg-white text-slate-800 text-[18px] font-black border border-slate-200">Keep it</button>
              <button disabled={busy} onClick={stop} className="h-14 rounded-xl bg-rose-600 text-white text-[18px] font-black disabled:opacity-40">Yes, stop it</button>
            </div>
          </div>
        ) : (
          <>
            <button disabled={busy} onClick={save} className="w-full h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black disabled:opacity-40 active:scale-[0.98] transition">{busy ? 'Saving…' : med ? 'Save changes' : 'Add medicine'}</button>
            {med && <button disabled={busy} onClick={() => setConfirmStop(true)} className="w-full h-14 rounded-2xl bg-rose-50 text-rose-700 text-[17px] font-black active:scale-[0.98] transition">Stop this medicine</button>}
          </>
        )}
      </>}>
      <div>
        <label className={LABEL}>Type of medicine</label>
        <div className="grid grid-cols-3 gap-2">
          {MED_KINDS.map((k) => (
            <button key={k.id} onClick={() => pickKind(k.id)} aria-pressed={kind === k.id}
              className={`min-h-[56px] rounded-2xl border-2 px-2 py-1.5 text-center leading-tight ${kind === k.id ? 'bg-emerald-50 border-emerald-500' : 'bg-white border-slate-200'}`}>
              <span className="block text-[18px] font-black text-slate-900">{k.abbr || 'Other'}</span>
              {k.abbr && k.abbr.toLowerCase() !== k.label.toLowerCase() && <span className="block text-[12px] font-bold text-slate-500">{k.label}</span>}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={LABEL}>Medicine name</label>
        <div className="flex items-stretch gap-2">
          {kindOf(kind)?.abbr ? <span className="shrink-0 min-w-[64px] px-3 rounded-2xl bg-slate-900 text-white text-[19px] font-black flex items-center justify-center">{kindOf(kind)!.abbr}</span> : null}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="For example: Metformin" className={`${BIG_INPUT} min-w-0`} autoFocus={!med} />
        </div>
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">{suggestions.map((s) => <button key={s} onClick={() => setName(s)} className="h-11 px-4 rounded-full bg-slate-100 text-slate-700 text-[16px] font-black">{s}</button>)}</div>
        )}
        {same && <p className="mt-2 text-[16px] font-bold text-amber-700">{medTitle(same)} is already in {person.name}'s list. You can still add it, for example for a different time.</p>}
      </div>

      <div>
        <label className={LABEL}>Dose: first the unit</label>
        <div className="grid grid-cols-4 gap-2">
          {MED_UNITS.map((u) => (
            <button key={u.id} onClick={() => { tap(); setUnit(u.id); }} aria-pressed={unit === u.id}
              className={`min-h-[52px] rounded-xl border-2 px-1 text-[16px] font-black leading-tight ${unit === u.id ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{u.label}</button>
          ))}
        </div>
        {!unit && med && !startDose.unit && oldDose && <p className={`${HINT} mt-2`}>Current dose: {oldDose}. Choose a unit above to set it again.</p>}
        {unit && (
          <div className="mt-3 space-y-2">
            <label className="block text-[17px] font-black text-slate-800">How many {unitOf(unit)?.plural || unitOf(unit)?.label}?</label>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} maxLength={10} inputMode="decimal" placeholder="For example: 500" className={BIG_INPUT} />
            <div className="flex flex-wrap gap-2">
              {(AMOUNT_CHIPS[unit] || []).map((a) => (
                <button key={a} onClick={() => { tap(); setAmount(a); }} className={`h-11 min-w-[52px] px-4 rounded-full text-[17px] font-black ${amount.trim() === a ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>{a}</button>
              ))}
            </div>
            {doseText ? <p className="text-[19px] font-black text-emerald-700">Dose: {doseText}</p> : amount.trim() ? <p className="text-[16px] font-bold text-rose-600">Please enter a number, like 500, 2.5 or ½.</p> : null}
          </div>
        )}
      </div>

      <div>
        <label className={LABEL}>When is it taken? <span className="font-semibold text-slate-500">(choose all that apply)</span></label>
        <div className="grid grid-cols-2 gap-2.5">
          {slotList.map((s) => {
            const on = slots.includes(s.id);
            return (
              <button key={s.id} onClick={() => toggleSlot(s.id)} aria-pressed={on}
                className={`min-h-[64px] rounded-2xl border-2 px-3 py-2 text-left flex items-center gap-2 transition ${on ? 'bg-emerald-50 border-emerald-500' : 'bg-white border-slate-200'}`}>
                <span className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center ${on ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300 text-transparent'}`}><Check size={22} strokeWidth={4} /></span>
                <span className="min-w-0">
                  <span className="block text-[18px] font-black text-slate-900 leading-tight">{s.label}</span>
                  <span className="block text-[14px] font-bold text-slate-500">about {fmtClock(slotMinutes(s.id, eff))}</span>
                </span>
              </button>
            );
          })}
          <button onClick={() => setOther(!other)} className={`min-h-[64px] rounded-2xl border-2 border-dashed px-3 py-2 flex items-center justify-center gap-2 text-[18px] font-black ${other ? 'border-slate-900 bg-white text-slate-900' : 'border-slate-300 text-slate-600'}`}>
            <Plus size={22} /> Other…
          </button>
        </div>
        {other && (
          <div className="mt-3 rounded-2xl bg-white border-2 border-slate-900 p-3 space-y-3">
            <label className="block text-[16px] font-black text-slate-800">Name this timing</label>
            <input value={otherText} onChange={(e) => setOtherText(e.target.value)} maxLength={MAX_SLOT_LABEL} placeholder="For example: At bedtime" className={BIG_INPUT} autoFocus />
            <div className="flex flex-wrap gap-2">
              {SLOT_SUGGESTIONS.filter((x) => !slotList.some((s) => s.label.toLowerCase() === x.toLowerCase())).map((x) => (
                <button key={x} onClick={() => setOtherText(x)} className="h-11 px-4 rounded-full bg-slate-100 text-slate-700 text-[16px] font-black">{x}</button>
              ))}
            </div>
            <div>
              <label className="block text-[16px] font-black text-slate-800 mb-1.5">It comes after</label>
              <div className="relative">
                <select value={after} onChange={(e) => setAfter(e.target.value)} className={`${BIG_INPUT} appearance-none pr-10`}>
                  {allSlots(customAll).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <ChevronDown size={22} className="absolute right-3 top-4 text-slate-500 pointer-events-none" />
              </div>
              <p className={`${HINT} mt-1.5`}>This decides where it sits in the day's list. It is kept, so you can pick it again for other medicines.</p>
            </div>
            <button disabled={!cleanName(otherText)} onClick={addOther} className="w-full h-14 rounded-2xl bg-slate-900 text-white text-[18px] font-black disabled:opacity-40">Add this timing</button>
          </div>
        )}
      </div>

      <div>
        <label className={LABEL}>Which days?</label>
        <button onClick={() => setDays([])} className={`w-full h-14 rounded-2xl text-[18px] font-black border-2 mb-2 ${!days.length ? 'bg-emerald-50 border-emerald-500 text-slate-900' : 'bg-white border-slate-200 text-slate-600'}`}>Every day</button>
        <div className="grid grid-cols-7 gap-1.5">
          {DAYS.map((d, i) => {
            const on = days.includes(i);
            return <button key={d} onClick={() => setDays(on ? days.filter((x) => x !== i) : [...days, i])} className={`h-14 rounded-xl text-[15px] font-black border-2 ${on ? 'bg-emerald-50 border-emerald-500 text-slate-900' : 'bg-white border-slate-200 text-slate-500'}`}>{d}</button>;
          })}
        </div>
        {days.length > 0 && days.length < 7 && <p className={`${HINT} mt-1.5`}>Only on {daysText(days)}.</p>}
      </div>

      {med && !stopped && (
        <div className={`rounded-2xl border-2 p-3 space-y-2.5 ${timingChanged ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
          <label className="block text-[18px] font-black text-slate-900">Date of this change</label>
          <p className={HINT}>{timingChanged ? 'The new dose, timings or days start on this day. What was ticked before stays exactly as it was.' : 'Used only if you change the dose, timings or days.'}</p>
          <input type="date" value={effective} min={med.since} onChange={(e) => e.target.value && setEffective(e.target.value)} className={BIG_INPUT} />
          <div className="grid grid-cols-3 gap-2">
            {([['Yesterday', addDays(today, -1)], ['Today', today], ['Tomorrow', addDays(today, 1)]] as const).map(([label, d]) => (
              <button key={label} onClick={() => setEffective(d < med.since ? med.since : d)} className={`h-12 rounded-xl text-[16px] font-black ${effective === d ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>{label}</button>
            ))}
          </div>
          {timingChanged && effective < today && <p className="text-[15px] font-bold text-amber-800">This is a past date. Days since then use the new timings, so check them in the Report.</p>}
          {later && <p className="text-[15px] font-bold text-slate-700">A change is already planned from {later.since} ({later.dose || 'dose not set'}).</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL}>First day</label>
          <input type="date" value={since} onChange={(e) => e.target.value && setSince(e.target.value)} className={BIG_INPUT} />
        </div>
        <div>
          <label className={LABEL}>Last day <span className="font-semibold text-slate-500">(optional)</span></label>
          <input type="date" value={until} min={since} onChange={(e) => setUntil(e.target.value)} className={BIG_INPUT} />
        </div>
      </div>
      {until && <button onClick={() => setUntil('')} className="text-[16px] font-black text-slate-600 underline">No last day, keep going</button>}

      <div>
        <label className={LABEL}>Note <span className="font-semibold text-slate-500">(optional)</span></label>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="For example: with a glass of water" className={BIG_INPUT} />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the list

export function MedicineManage({ person, people, allMeds, settings, today, toast }: {
  person: Person; people: Person[]; allMeds: Med[]; settings: MedSettings; today: string; toast: (t: string, o?: { bad?: boolean }) => void;
}) {
  const [q, setQ] = useState('');
  const [by, setBy] = useState<'name' | 'time'>('name');
  const [form, setForm] = useState<null | 'new' | Med>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showStopped, setShowStopped] = useState(false);

  const mine = useMemo(() => allMeds.filter((m) => m.personId === person.id), [allMeds, person.id]);
  const search = q.trim().toLowerCase();
  const match = (m: Med) => !search || medTitle(m).toLowerCase().includes(search) || m.dose.toLowerCase().includes(search);

  // One entry per medicine: the version in force (or the latest one, for a stopped medicine).
  const { current, stopped } = useMemo(() => {
    const byGroup = new Map<string, Med[]>();
    for (const m of mine) byGroup.set(m.groupId, [...(byGroup.get(m.groupId) || []), m]);
    const all = [...byGroup.values()].map((v) => pickVersion(v, today));
    return {
      current: all.filter((m) => isCurrent(m, today)).sort((a, b) => medTitle(a).localeCompare(medTitle(b))),
      stopped: all.filter((m) => !isCurrent(m, today)).sort((a, b) => (b.until || '').localeCompare(a.until || '')),
    };
  }, [mine, today]);

  const shownCurrent = current.filter(match);
  const shownStopped = stopped.filter(match);
  const slotsOrder = allSlots(settings.customSlots);

  const card = (m: Med, quiet = false) => (
    <button key={m.id} onClick={() => setForm(m)} className={`w-full text-left rounded-2xl border-2 px-4 py-3.5 min-h-[72px] active:scale-[0.99] transition ${quiet ? 'bg-slate-50 border-slate-200' : 'bg-white border-slate-200'}`}>
      <span className="flex items-baseline gap-2 flex-wrap">
        <span className="text-[21px] font-black text-slate-900 leading-tight break-words">{medTitle(m)}</span>
        <span className="text-[17px] font-bold text-slate-600">{m.dose}</span>
      </span>
      <span className="block text-[16px] font-bold text-slate-500 leading-snug mt-0.5">
        {m.slots.map((s) => slotLabel(s, settings.customSlots)).join(' · ')}
        {m.days && m.days.length > 0 && m.days.length < 7 ? ` · ${daysText(m.days)}` : ''}
        {m.until && m.until >= today ? ` · until ${m.until}` : ''}
        {m.since > today ? ` · starts ${m.since}` : ''}
      </span>
      {(() => { const n = laterVersion(mine, m); return n ? <span className="block text-[15px] font-black text-amber-700 mt-0.5">Changes on {n.since}: {n.dose || 'new timings'}</span> : null; })()}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2.5">
        <button onClick={() => setForm('new')} className="flex-1 h-16 rounded-2xl bg-slate-900 text-white text-[20px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition"><Plus size={26} /> Add medicine</button>
        <button onClick={() => setShowSettings(true)} aria-label="Meal times and timings" className="w-16 h-16 rounded-2xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center active:scale-95 transition"><Settings2 size={26} /></button>
      </div>

      {current.length > 5 && (
        <>
          <div className="relative">
            <Search size={22} className="absolute left-4 top-[17px] text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a medicine (${current.length} in the list)`} className={`${BIG_INPUT} pl-12`} />
          </div>
          <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 rounded-2xl p-1.5">
            {([['name', 'By name'], ['time', 'By time of day']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setBy(id)} className={`h-12 rounded-xl text-[16px] font-black ${by === id ? 'bg-white text-slate-900 shadow' : 'text-slate-600'}`}>{label}</button>
            ))}
          </div>
        </>
      )}

      {current.length === 0 && stopped.length === 0 && (
        <div className="bg-white rounded-3xl p-6 text-center border border-slate-100"><p className="text-[19px] font-black text-slate-700">No medicines for {person.name} yet.</p></div>
      )}

      {by === 'name' || current.length <= 5 ? (
        <div className="space-y-2.5">{shownCurrent.map((m) => card(m))}</div>
      ) : (
        <div className="space-y-4">
          {slotsOrder.map((s) => {
            const list = shownCurrent.filter((m) => m.slots.includes(s.id));
            if (!list.length) return null;
            return (
              <div key={s.id} className="space-y-2">
                <h3 className="flex items-center gap-2 text-[19px] font-black text-slate-800"><Clock size={18} /> {s.label} <span className="text-slate-400 font-bold text-[16px]">· {list.length}</span></h3>
                {list.map((m) => card(m))}
              </div>
            );
          })}
        </div>
      )}
      {search && shownCurrent.length === 0 && shownStopped.length === 0 && <p className="text-[17px] font-bold text-slate-500 text-center">Nothing matches "{q}".</p>}

      {stopped.length > 0 && (
        <div className="space-y-2.5">
          <button onClick={() => setShowStopped(!showStopped)} className="w-full h-14 rounded-2xl bg-slate-100 text-slate-700 text-[17px] font-black flex items-center justify-between px-4">
            <span>Stopped medicines ({stopped.length})</span><ChevronDown size={22} className={`transition-transform ${showStopped ? 'rotate-180' : ''}`} />
          </button>
          {(showStopped || !!search) && shownStopped.map((m) => card(m, true))}
          {showStopped && <p className={HINT}>Their history stays in the reports. Tap one to start it again.</p>}
        </div>
      )}

      {form && (
        <MedForm med={form === 'new' ? null : form} person={person} personMeds={mine} settings={settings} today={today} toast={toast} onClose={() => setForm(null)} />
      )}
      {showSettings && <SettingsSheet settings={settings} allMeds={allMeds} today={today} people={people} onClose={() => setShowSettings(false)} />}
    </div>
  );
}
