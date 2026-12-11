import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import type { Renewal, Vehicle, VehicleRecord, VehicleRecordKind } from '../types';
import { addRecord, updateRecord, saveLinked } from '../services/vehicleService';
import { AmountStepper, CountStepper } from './AmountStepper';
import { useBackLayer } from '../utils/backNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { dayKey, isoFromDay } from '../utils/vehicleDates';
import { currentOdometer, ofKind, byTime } from '../utils/vehicleStats';
import { addOneYear, entriesOf, KIND_META, linkedFor, type LinkedEntry, type LinkedKind } from '../utils/linkedRenewals';

const field = 'w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-[14px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500';
const lab = 'text-[11px] font-black text-slate-700 uppercase block mb-1';

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useBackLayer(true, onClose);
  useBodyScrollLock(true);
  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain">
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 p-4 shrink-0">
          <h3 className="text-[16px] font-black text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 text-slate-400 rounded-xl active:bg-slate-100"><X size={18} /></button>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

const Actions = ({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) => (
  <div className="flex justify-end gap-3 p-4 border-t border-slate-100 shrink-0">
    <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 active:bg-slate-100">Cancel</button>
    <button type="submit" disabled={busy} className="px-6 py-2.5 rounded-2xl text-xs font-black bg-slate-900 text-white shadow-md disabled:opacity-50">{label}</button>
  </div>
);

export const RECORD_TITLES: Record<VehicleRecordKind, string> = {
  fuel: 'Refuel', service: 'Service', bodyshop: 'Body shop', tyre: 'Tyre pressure', parking: 'Parking', accessory: 'Accessory',
};

/** Add or edit one fuel / service / body shop / tyre / parking / accessory entry. */
export function RecordForm({ kind, vehicle, records, editing, onClose, sym }: {
  kind: VehicleRecordKind; vehicle: Vehicle; records: VehicleRecord[]; editing?: VehicleRecord | null; onClose: () => void; sym: string;
}) {
  const mine = useMemo(() => records.filter((r) => r.vehicleId === vehicle.id), [records, vehicle.id]);
  const cur = currentOdometer(vehicle, mine);
  const last = useMemo(() => { const l = byTime(ofKind(mine, kind)); return l[l.length - 1]; }, [mine, kind]);
  const e = editing || undefined;

  const [day, setDay] = useState(dayKey(e?.at) || dayKey(new Date()));
  const [odo, setOdo] = useState<string>(e?.odometer ? String(e.odometer) : '');
  const [density, setDensity] = useState<number>(e?.density ?? last?.density ?? 0.745);
  const [price, setPrice] = useState<string>(e?.pricePerLiter ? String(e.pricePerLiter) : last?.pricePerLiter ? String(last.pricePerLiter) : '');
  const [qty, setQty] = useState<string>(e?.quantity ? String(e.quantity) : '');
  const [full, setFull] = useState<boolean>(e ? e.fullTank !== false : true);
  const [amount, setAmount] = useState<number>(e ? e.amount : kind === 'parking' ? 10 : 0);
  const [bill, setBill] = useState<string>(e && (kind === 'service' || kind === 'bodyshop' || kind === 'accessory') ? String(e.amount || '') : '');
  const [remarks, setRemarks] = useState(e?.remarks || '');
  const [psi, setPsi] = useState<string>(e?.psi ? String(e.psi) : last?.psi ? String(last.psi) : '32');
  const [days, setDays] = useState<number>(e?.days ?? 0);
  const [hours, setHours] = useState<number>(e?.hours ?? 1);
  const [desc, setDesc] = useState(e?.description || '');
  const [source, setSource] = useState(e?.source || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const total = (Number(price) || 0) * (Number(qty) || 0);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setError('');
    const at = e && day === dayKey(e.at) ? e.at : isoFromDay(day);
    let data: Partial<VehicleRecord> & { kind: VehicleRecordKind };
    if (kind === 'fuel') {
      if (!(Number(odo) > 0) || !(Number(qty) > 0) || !(Number(price) > 0)) { setError('Odometer, price and litres are needed.'); return; }
      data = { kind, at, odometer: Number(odo), density, pricePerLiter: Number(price), quantity: Number(qty), amount: Math.round(total * 100) / 100, fullTank: full };
    } else if (kind === 'service') {
      data = { kind, at, odometer: Number(odo) > 0 ? Number(odo) : cur > 0 ? cur : undefined, amount: Number(bill) || 0, remarks };
    } else if (kind === 'bodyshop') {
      data = { kind, at, amount: Number(bill) || 0, remarks };
    } else if (kind === 'tyre') {
      if (!(Number(psi) > 0)) { setError('Enter the pressure.'); return; }
      data = { kind, at, psi: Number(psi), amount };
    } else if (kind === 'parking') {
      data = { kind, at, amount, days, hours };
    } else {
      if (!desc.trim()) { setError('Say what you bought.'); return; }
      data = { kind, at, description: desc.trim(), source: source.trim(), amount: Number(bill) || 0 };
    }
    setBusy(true);
    try {
      if (e) await updateRecord(vehicle, e, data);
      else await addRecord(vehicle, data as any, cur);
      onClose();
    } catch (err: any) {
      setError(String(err?.message || 'Could not save'));
      setBusy(false);
    }
  };

  return (
    <Shell title={`${e ? 'Edit' : 'Add'} · ${RECORD_TITLES[kind]}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="p-4 space-y-3 overflow-y-auto overscroll-contain">
          <div><label className={lab}>Date</label><input type="date" className={field} value={day} max={dayKey(new Date())} onChange={(x) => setDay(x.target.value)} /></div>

          {kind === 'fuel' && (<>
            <div><label className={lab}>Odometer (km) *</label>
              <input type="number" inputMode="numeric" className={field} value={odo} onChange={(x) => setOdo(x.target.value)} placeholder={cur ? `last known ${cur.toLocaleString()}` : ''} required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lab}>Price / litre ({sym}) *</label><input type="number" inputMode="decimal" step="0.01" className={field} value={price} onChange={(x) => setPrice(x.target.value)} required /></div>
              <div><label className={lab}>Litres *</label><input type="number" inputMode="decimal" step="0.01" className={field} value={qty} onChange={(x) => setQty(x.target.value)} required /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lab}>Density (g/ml)</label><input type="number" step="0.001" className={field} value={density} onChange={(x) => setDensity(Number(x.target.value))} /></div>
              <div><label className={lab}>Total ({sym})</label><input readOnly className={`${field} bg-slate-100 font-black`} value={total ? total.toFixed(2) : ''} /></div>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-bold text-slate-700">
              <input type="checkbox" checked={full} onChange={(x) => setFull(x.target.checked)} className="w-4 h-4" /> Filled the tank to the top
            </label>
          </>)}

          {kind === 'service' && (<>
            <div><label className={lab}>Odometer (km), optional</label>
              <input type="number" inputMode="numeric" className={field} value={odo} onChange={(x) => setOdo(x.target.value)} placeholder={cur ? `blank = latest known ${cur.toLocaleString()}` : 'blank to skip'} /></div>
            <div><label className={lab}>Bill ({sym})</label><input type="number" inputMode="decimal" className={field} value={bill} onChange={(x) => setBill(x.target.value)} /></div>
            <div><label className={lab}>Work done *</label><textarea rows={3} className={field} value={remarks} onChange={(x) => setRemarks(x.target.value)} placeholder="Oil change, filters, coolant…" required /></div>
          </>)}

          {kind === 'bodyshop' && (<>
            <div><label className={lab}>Bill ({sym})</label><input type="number" inputMode="decimal" className={field} value={bill} onChange={(x) => setBill(x.target.value)} /></div>
            <div><label className={lab}>Work done *</label><textarea rows={3} className={field} value={remarks} onChange={(x) => setRemarks(x.target.value)} placeholder="Dent removal, repaint…" required /></div>
          </>)}

          {kind === 'tyre' && (<>
            <div><label className={lab}>Pressure (PSI) *</label><input type="number" inputMode="decimal" className={field} value={psi} onChange={(x) => setPsi(x.target.value)} required /></div>
            <AmountStepper label={`Price paid (${sym})`} value={amount} onChange={setAmount} step={10} />
          </>)}

          {kind === 'parking' && (<>
            <AmountStepper label={`Price paid (${sym})`} value={amount} onChange={setAmount} step={10} />
            <div className="grid grid-cols-2 gap-3">
              <CountStepper label="Days" unit="day" value={days} onChange={setDays} />
              <CountStepper label="Hours" unit="hour" value={hours} onChange={setHours} max={23} />
            </div>
            <p className="text-[11px] text-slate-400">The place is noted from your phone's location in the background.</p>
          </>)}

          {kind === 'accessory' && (<>
            <div><label className={lab}>What did you buy? *</label><input className={field} value={desc} onChange={(x) => setDesc(x.target.value)} placeholder="Dashcam, floor mats…" required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lab}>Price ({sym})</label><input type="number" inputMode="decimal" className={field} value={bill} onChange={(x) => setBill(x.target.value)} /></div>
              <div><label className={lab}>Bought from</label><input className={field} value={source} onChange={(x) => setSource(x.target.value)} /></div>
            </div>
          </>)}

          {(kind === 'tyre' || kind === 'parking' || kind === 'accessory') && (
            <p className="text-[11px] text-slate-400">Also shows in Expenses; changing the amount or deleting it on either side applies to both.</p>
          )}
          {error && <p className="text-[13px] font-bold text-red-600">{error}</p>}
        </div>
        <Actions onClose={onClose} busy={busy} label={e ? 'Save changes' : 'Save'} />
      </form>
    </Shell>
  );
}

const addMonthsDay = (day: string, months: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + months, d || 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

/** Add or edit one insurance / PUC / roadside entry (kept in Renewals). */
export function LinkedForm({ kind, vehicle, renewals, editing, onClose, sym }: {
  kind: LinkedKind; vehicle: Vehicle; renewals: Renewal[]; editing?: LinkedEntry | null; onClose: () => void; sym: string;
}) {
  const existing = linkedFor(renewals, vehicle.id, kind);
  const last = entriesOf(existing)[0];
  const today = dayKey(new Date());
  const e = editing || undefined;
  const [date, setDate] = useState(e?.date || today);
  const [expiry, setExpiry] = useState(e?.expiry || (kind === 'pollution' ? addMonthsDay(today, 6) : addOneYear(today)));
  const [issuer, setIssuer] = useState(e?.issuer ?? last?.issuer ?? existing?.issuer ?? '');
  const [number, setNumber] = useState(e?.number || '');
  const [cost, setCost] = useState<string>(e ? String(e.cost || '') : last?.cost ? String(last.cost) : '');
  const [notes, setNotes] = useState(e?.notes || '');
  const [plan, setPlan] = useState(e?.extra?.find((x) => x.key === 'Plan')?.value || existing?.customFields?.find((x) => x.key === 'Plan')?.value || '');
  const [helpline, setHelpline] = useState(e?.extra?.find((x) => x.key === 'Helpline')?.value || existing?.customFields?.find((x) => x.key === 'Helpline')?.value || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const dateLabel = kind === 'insurance' ? 'Renewal date' : kind === 'pollution' ? 'Test date' : 'Start date';
  const issuerLabel = kind === 'insurance' ? 'Insurance company' : kind === 'pollution' ? 'Testing station' : 'Provider';
  const numberLabel = kind === 'insurance' ? 'Policy number' : 'Certificate number';

  const setDateAndExpiry = (v: string) => {
    setDate(v);
    if (!e && v) setExpiry(kind === 'pollution' ? addMonthsDay(v, 6) : addOneYear(v));
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    if (!date || !expiry) { setError('Both dates are needed.'); return; }
    if (kind !== 'pollution' && !issuer.trim()) { setError(`${issuerLabel} is needed.`); return; }
    setBusy(true);
    try {
      const entry: LinkedEntry = {
        id: e?.id || `n-${Date.now().toString(36)}`,
        date, expiry, cost: Number(cost) || 0, notes: notes.trim(), issuer: issuer.trim(), number: number.trim(),
        start: kind === 'roadside' ? date : undefined,
        extra: kind === 'roadside' ? [...(plan.trim() ? [{ key: 'Plan', value: plan.trim() }] : []), ...(helpline.trim() ? [{ key: 'Helpline', value: helpline.trim() }] : [])] : undefined,
      };
      await saveLinked(vehicle, kind, renewals, { add: [entry] });
      onClose();
    } catch (err: any) {
      setError(String(err?.message || 'Could not save'));
      setBusy(false);
    }
  };

  return (
    <Shell title={`${e ? 'Edit' : 'Add'} · ${KIND_META[kind].label}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="p-4 space-y-3 overflow-y-auto overscroll-contain">
          <div className="grid grid-cols-2 gap-3">
            <div><label className={lab}>{dateLabel} *</label><input type="date" className={field} value={date} onChange={(x) => setDateAndExpiry(x.target.value)} required /></div>
            <div><label className={lab}>Valid upto *</label><input type="date" className={field} value={expiry} onChange={(x) => setExpiry(x.target.value)} required /></div>
          </div>
          <div><label className={lab}>{issuerLabel}{kind === 'pollution' ? '' : ' *'}</label><input className={field} value={issuer} onChange={(x) => setIssuer(x.target.value)} /></div>
          {kind === 'roadside' && <div className="grid grid-cols-2 gap-3">
            <div><label className={lab}>Plan name</label><input className={field} value={plan} onChange={(x) => setPlan(x.target.value)} /></div>
            <div><label className={lab}>Helpline</label><input className={field} value={helpline} onChange={(x) => setHelpline(x.target.value)} /></div>
          </div>}
          {kind !== 'roadside' && <div><label className={lab}>{numberLabel}</label><input className={field} value={number} onChange={(x) => setNumber(x.target.value)} /></div>}
          <div><label className={lab}>{kind === 'insurance' ? 'Premium' : 'Cost'} ({sym})</label><input type="number" inputMode="decimal" className={field} value={cost} onChange={(x) => setCost(x.target.value)} /></div>
          <div><label className={lab}>Remarks</label><input className={field} value={notes} onChange={(x) => setNotes(x.target.value)} /></div>
          <p className="text-[11px] text-slate-400">This is the same record as in Renewals. It stays there as long as the vehicle does.</p>
          {error && <p className="text-[13px] font-bold text-red-600">{error}</p>}
        </div>
        <Actions onClose={onClose} busy={busy} label={e ? 'Save changes' : 'Save'} />
      </form>
    </Shell>
  );
}
