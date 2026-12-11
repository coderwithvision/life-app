import React, { useEffect, useState } from 'react';
import { Fuel, Gauge, MapPin, X, Loader2 } from 'lucide-react';
import { watchOwned } from '../services/watch';
import { addRecord, watchRecords } from '../services/vehicleService';
import { AmountStepper, CountStepper } from './AmountStepper';
import type { Vehicle, VehicleRecord } from '../types';
import { success } from '../utils/haptics';
import { currentOdometer } from '../utils/vehicleStats';
import { stampMs } from '../utils/vehicleDates';

export type VehicleEntryKind = 'fuel' | 'tyre' | 'parking';

const LAST = 'today.vehicle';
const mem = {
  get: (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

/** Vehicles of the signed-in user (same collection as the Vehicle tab), for the pick list on the Today screen. */
export function useVehicles(userId: string, enabled: boolean) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleIdState] = useState<string>(() => mem.get(LAST));
  useEffect(() => {
    if (!userId || !enabled) return;
    return watchOwned<Vehicle>('vehicles', userId, setVehicles);
  }, [userId, enabled]);
  const current = vehicles.find((v) => v.id === vehicleId) || vehicles[0];
  const setVehicleId = (id: string) => { setVehicleIdState(id); mem.set(LAST, id); };
  return { vehicles, current, setVehicleId };
}

const fieldCls = 'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[14px] font-semibold text-slate-800';
const labelCls = 'text-[11px] font-black text-slate-500 uppercase tracking-wide';

/** Small bottom sheet: pick the vehicle, then add a fuel, tyre-pressure or parking entry (the same records as the Vehicle tab). */
export default function VehicleQuickSheet({ userId, symbol, vehicles, vehicleId, onPick, initial, onClose }: {
  userId: string;
  symbol: string;
  vehicles: Vehicle[];
  vehicleId: string;
  onPick: (id: string) => void;
  initial: VehicleEntryKind;
  onClose: () => void;
}) {
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const [records, setRecords] = useState<VehicleRecord[]>([]);
  useEffect(() => watchRecords(userId, setRecords), [userId]);
  const mine = records.filter((r) => r.vehicleId === vehicleId);
  const cur = currentOdometer(vehicle, mine);
  const lastFuel = mine.filter((r) => r.kind === 'fuel').sort((a, b) => stampMs(b.at) - stampMs(a.at))[0];

  const [kind, setKind] = useState<VehicleEntryKind>(initial);
  const [odo, setOdo] = useState<string>('');
  const [price, setPrice] = useState<string>(mem.get('today.fuelPrice'));
  const [litres, setLitres] = useState<string>('');
  const [full, setFull] = useState(true);
  const [psi, setPsi] = useState<string>(mem.get('today.psi') || '32');
  const [tyreCost, setTyreCost] = useState<number>(0);
  const [parkCost, setParkCost] = useState<number>(10);
  const [days, setDays] = useState<number>(0);
  const [hours, setHours] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const total = (Number(price) || 0) * (Number(litres) || 0);
  const ready = !!vehicle && (kind === 'fuel' ? Number(price) > 0 && Number(litres) > 0 && Number(odo) > 0 : kind === 'tyre' ? Number(psi) > 0 : days > 0 || hours > 0);

  const save = async () => {
    if (!vehicle || !ready || busy) return;
    setBusy(true);
    setError('');
    try {
      if (kind === 'fuel') {
        await addRecord(vehicle, {
          kind: 'fuel', odometer: Number(odo), density: lastFuel?.density ?? 0.745, pricePerLiter: Number(price),
          quantity: Number(litres), amount: Math.round(total * 100) / 100, fullTank: full,
        }, cur);
        mem.set('today.fuelPrice', price);
      } else if (kind === 'tyre') {
        await addRecord(vehicle, { kind: 'tyre', psi: Number(psi), amount: tyreCost }, cur);
        mem.set('today.psi', psi);
      } else {
        await addRecord(vehicle, { kind: 'parking', amount: parkCost, days, hours }, cur);
      }
      success();
      onClose();
    } catch (e: any) {
      setError(String(e?.message || 'Could not save'));
      setBusy(false);
    }
  };

  const KINDS: { id: VehicleEntryKind; label: string; Icon: typeof Fuel }[] = [
    { id: 'fuel', label: 'Fuel', Icon: Fuel },
    { id: 'tyre', label: 'Tyre', Icon: Gauge },
    { id: 'parking', label: 'Parking', Icon: MapPin },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-t-3xl p-4 pb-5 shadow-2xl space-y-3 max-h-full overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-black text-slate-900">Vehicle entry</h3>
          <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-full text-slate-400 active:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>

        <div>
          <label className={labelCls}>Vehicle</label>
          <select value={vehicleId} onChange={(e) => onPick(e.target.value)} className={fieldCls}>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicleName}{v.registrationNumber ? ` · ${v.registrationNumber}` : ''}</option>)}
          </select>
        </div>

        <div className="flex bg-slate-100 p-0.5 rounded-xl">
          {KINDS.map(({ id, label, Icon }) => (
            <button key={id} onClick={() => setKind(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px] font-bold ${kind === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        {kind === 'fuel' && (
          <div className="grid grid-cols-3 gap-2">
            <div><label className={labelCls}>Odometer</label><input inputMode="decimal" value={odo} onChange={(e) => setOdo(e.target.value)} placeholder={cur ? String(cur) : ''} className={fieldCls} /></div>
            <div><label className={labelCls}>{symbol}/litre</label><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={fieldCls} /></div>
            <div><label className={labelCls}>Litres</label><input inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} className={fieldCls} /></div>
            <label className="col-span-2 flex items-center gap-2 text-[13px] font-bold text-slate-600"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Tank filled to the top</label>
            <div className="text-[13px] font-bold text-slate-500 text-right">Total {symbol}{Math.round(total * 100) / 100}</div>
          </div>
        )}
        {kind === 'tyre' && (
          <div className="grid grid-cols-2 gap-2">
            <div><label className={labelCls}>Pressure (PSI)</label><input inputMode="decimal" value={psi} onChange={(e) => setPsi(e.target.value)} className={`${fieldCls} h-11`} /></div>
            <AmountStepper label={`Paid (${symbol})`} value={tyreCost} onChange={setTyreCost} step={10} size="sm" />
          </div>
        )}
        {kind === 'parking' && (
          <div className="space-y-2">
            <AmountStepper label={`Paid (${symbol})`} value={parkCost} onChange={setParkCost} step={10} />
            <div className="grid grid-cols-2 gap-2">
              <CountStepper label="Days" unit="day" value={days} onChange={setDays} />
              <CountStepper label="Hours" unit="hour" value={hours} onChange={setHours} max={23} />
            </div>
          </div>
        )}
        {(kind === 'tyre' || kind === 'parking') && <p className="text-[11px] text-slate-400">Shows in Expenses too, when an amount is paid.</p>}

        {error && <p className="text-[12px] font-semibold text-rose-600">{error}</p>}
        <button onClick={save} disabled={!ready || busy}
          className="w-full py-3 rounded-xl bg-slate-900 text-white text-[14px] font-black disabled:opacity-40 flex items-center justify-center gap-2">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save {kind === 'fuel' ? 'fuel' : kind === 'tyre' ? 'tyre pressure' : 'parking'}
        </button>
      </div>
    </div>
  );
}
