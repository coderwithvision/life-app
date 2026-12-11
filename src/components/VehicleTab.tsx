import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Car, Wrench, Fuel, ShieldCheck, Plus, Trash2, Edit3, Compass, MapPin, ShoppingBag, Activity, PhoneCall, FileSpreadsheet, Lock,
} from 'lucide-react';
import { useBackLayer } from '../utils/backNav';
import { useCurrencySymbol } from '../lib/currency';
import { auth } from '../firebase';
import type { Renewal, Vehicle, VehicleRecord, VehicleRecordKind } from '../types';
import { renewalsService } from '../services/renewalsService';
import { watchRecords, deleteRecord, deleteVehicleDeep, saveLinked } from '../services/vehicleService';
import { useVehicles } from './VehicleQuickSheet';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { BatchRefuelModal } from './BatchRefuelModal';
import { SheetMigrationModal } from './SheetMigrationModal';
import { VehicleForm } from './VehicleForm';
import { RecordForm, LinkedForm, RECORD_TITLES } from './VehicleEntryForms';
import { VehicleInsights } from './VehicleInsights';
import { expiryRing, TONE_COLORS } from '../utils/renewalRing';
import { LINKED_KINDS, KIND_META, entriesOf, linkedFor, type LinkedEntry, type LinkedKind } from '../utils/linkedRenewals';
import { fmtDay, stampMs } from '../utils/vehicleDates';
import {
  costSummary, currentOdometer, fuelSummary, mileageLinks, ofKind, parkingLabel, serviceStatus, tyreTrend, vehicleLife, daysLeft,
} from '../utils/vehicleStats';

type Filter = 'all' | VehicleRecordKind | LinkedKind;

const GRID: { id: VehicleRecordKind | LinkedKind; label: string; Icon: typeof Fuel; cls: string; icon: string }[] = [
  { id: 'fuel', label: 'Refuel', Icon: Fuel, cls: 'bg-slate-900 text-white border-slate-700', icon: 'text-emerald-400' },
  { id: 'service', label: 'Service', Icon: Wrench, cls: 'bg-rose-50 text-rose-900 border-rose-200/80', icon: 'text-rose-600' },
  { id: 'bodyshop', label: 'Body shop', Icon: Car, cls: 'bg-orange-50 text-orange-900 border-orange-200/80', icon: 'text-orange-600' },
  { id: 'tyre', label: 'Tyre', Icon: Compass, cls: 'bg-sky-50 text-sky-900 border-sky-200/80', icon: 'text-sky-600' },
  { id: 'parking', label: 'Parking', Icon: MapPin, cls: 'bg-amber-50 text-amber-900 border-amber-200/80', icon: 'text-amber-600' },
  { id: 'accessory', label: 'Accessory', Icon: ShoppingBag, cls: 'bg-indigo-50 text-indigo-900 border-indigo-200/80', icon: 'text-indigo-600' },
  { id: 'insurance', label: 'Insurance', Icon: ShieldCheck, cls: 'bg-blue-50 text-blue-900 border-blue-200/80', icon: 'text-blue-600' },
  { id: 'pollution', label: 'PUC', Icon: Activity, cls: 'bg-emerald-50 text-emerald-900 border-emerald-200/80', icon: 'text-emerald-600' },
  { id: 'roadside', label: 'Roadside', Icon: PhoneCall, cls: 'bg-purple-50 text-purple-900 border-purple-200/80', icon: 'text-purple-600' },
];
const isLinked = (k: string): k is LinkedKind => (LINKED_KINDS as string[]).includes(k);

interface Row {
  key: string;
  ms: number;
  kind: VehicleRecordKind | LinkedKind;
  title: string;
  sub: string;
  badge?: string;
  rec?: VehicleRecord;
  entry?: LinkedEntry;
  /** the newest entry of a linked renewal cannot be removed on its own */
  keep?: boolean;
}

export function VehicleTab() {
  const sym = useCurrencySymbol();
  const uid = auth.currentUser?.uid || '';
  const { vehicles, current: selectedVehicle, setVehicleId } = useVehicles(uid, true);
  const [records, setRecords] = useState<VehicleRecord[]>([]);
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(25);

  const [vehicleForm, setVehicleForm] = useState<{ editing: Vehicle | null } | null>(null);
  const [recordForm, setRecordForm] = useState<{ kind: VehicleRecordKind; editing?: VehicleRecord } | null>(null);
  const [linkedForm, setLinkedForm] = useState<{ kind: LinkedKind; editing?: LinkedEntry } | null>(null);
  const [toDeleteVehicle, setToDeleteVehicle] = useState<Vehicle | null>(null);
  const [toDeleteRecord, setToDeleteRecord] = useState<VehicleRecord | null>(null);
  const [toDeleteEntry, setToDeleteEntry] = useState<{ kind: LinkedKind; entry: LinkedEntry } | null>(null);
  const [showBatch, setShowBatch] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useBackLayer(toDeleteVehicle !== null, () => setToDeleteVehicle(null));
  useBackLayer(toDeleteRecord !== null, () => setToDeleteRecord(null));
  useBackLayer(toDeleteEntry !== null, () => setToDeleteEntry(null));
  useBackLayer(showBatch, () => setShowBatch(false));
  useBackLayer(showImport, () => setShowImport(false));
  useBodyScrollLock(Boolean(toDeleteVehicle || toDeleteRecord || toDeleteEntry || showBatch || showImport));

  useEffect(() => { if (!uid) return; return watchRecords(uid, setRecords); }, [uid]);
  useEffect(() => { if (!uid) return; return renewalsService.subscribeRenewals(uid, setRenewals); }, [uid]);
  useEffect(() => { setLimit(25); setFilter('all'); }, [selectedVehicle?.id]);

  const v = selectedVehicle;
  const mine = useMemo(() => (v ? records.filter((r) => r.vehicleId === v.id) : []), [records, v?.id]);
  const linked = useMemo(() => {
    const out = {} as Record<LinkedKind, Renewal | undefined>;
    if (v) for (const k of LINKED_KINDS) out[k] = linkedFor(renewals, v.id, k);
    return out;
  }, [renewals, v?.id]);

  const fuel = useMemo(() => fuelSummary(v, mine), [v, mine]);
  const service = useMemo(() => (v ? serviceStatus(v, mine) : null), [v, mine]);
  const cost = useMemo(() => {
    if (!v) return null;
    const extra = LINKED_KINDS.flatMap((k) => entriesOf(linked[k]).map((e) => ({ at: e.date, amount: e.cost, kind: k as string })));
    return costSummary(v, mine, extra);
  }, [v, mine, linked]);
  const tyre = useMemo(() => tyreTrend(mine), [mine]);
  const links = useMemo(() => mileageLinks(mine, fuel), [mine, fuel]);
  const odometer = v ? currentOdometer(v, mine) : 0;
  const kmlOf = useMemo(() => new Map(fuel.rows.map((r) => [r.id, r] as const)), [fuel]);

  const rows = useMemo<Row[]>(() => {
    if (!v) return [];
    const out: Row[] = [];
    for (const r of mine) {
      const fr = kmlOf.get(r.id);
      const money = r.amount ? `${sym}${Math.round(r.amount).toLocaleString()}` : '';
      const parts = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(' · ');
      let title = RECORD_TITLES[r.kind];
      let sub = '';
      let badge: string | undefined;
      if (r.kind === 'fuel') {
        title = `${r.quantity ?? 0} L · ${money}`;
        badge = fr?.kml ? `${(Math.round(fr.kml * 10) / 10).toLocaleString()} km/L` : undefined;
        sub = parts(fmtDay(r.at), r.odometer ? `${r.odometer.toLocaleString()} km` : '', fr?.distance ? `+${Math.round(fr.distance).toLocaleString()} km` : '', r.pricePerLiter ? `${sym}${r.pricePerLiter}/L` : '', r.fullTank === false && 'part fill');
      } else if (r.kind === 'service' || r.kind === 'bodyshop') {
        title = r.remarks || RECORD_TITLES[r.kind];
        sub = parts(fmtDay(r.at), r.odometer ? `${r.odometer.toLocaleString()} km` : '', money);
      } else if (r.kind === 'tyre') {
        title = `${r.psi ?? '–'} PSI`;
        sub = parts(fmtDay(r.at), money);
      } else if (r.kind === 'parking') {
        title = `Parking · ${parkingLabel(r)}`;
        sub = parts(fmtDay(r.at), money);
      } else {
        title = r.description || 'Accessory';
        sub = parts(fmtDay(r.at), r.source, money);
      }
      out.push({ key: r.id, ms: stampMs(r.at), kind: r.kind, title, sub, badge, rec: r });
    }
    for (const k of LINKED_KINDS) {
      const es = entriesOf(linked[k]);
      es.forEach((e, i) => {
        const money = e.cost ? `${sym}${Math.round(e.cost).toLocaleString()}` : '';
        out.push({
          key: `${k}-${e.id}`, ms: new Date(`${e.date}T12:00:00`).getTime(), kind: k,
          title: `${KIND_META[k].short} · valid to ${fmtDay(e.expiry)}`,
          sub: [fmtDay(e.date), e.issuer || linked[k]?.issuer, money].filter(Boolean).join(' · '),
          entry: e, keep: i === 0,
        });
      });
    }
    return out.sort((a, b) => b.ms - a.ms);
  }, [mine, linked, kmlOf, sym, v]);

  const shown = rows.filter((r) => filter === 'all' || r.kind === filter);

  const openAdd = (id: VehicleRecordKind | LinkedKind) => (isLinked(id) ? setLinkedForm({ kind: id }) : setRecordForm({ kind: id }));

  // ---- status chips (days left)
  const insuranceUpto = linked.insurance?.expiryDate;
  const statuses = v ? [
    { label: 'Insurance', date: insuranceUpto },
    { label: 'PUC', date: linked.pollution?.expiryDate },
    { label: 'Roadside', date: linked.roadside?.expiryDate },
    { label: 'Vehicle life', date: vehicleLife(v, insuranceUpto) },
  ].filter((s) => s.date) : [];

  const chip = (date: string) => {
    const d = daysLeft(date);
    const ring = expiryRing(date);
    const tone = TONE_COLORS[ring.tone];
    return { d, tone, text: d === null ? '–' : d < 0 ? `expired ${-d}d ago` : d === 0 ? 'today' : `${d} days left` };
  };

  const removeVehicle = async () => {
    if (!toDeleteVehicle) return;
    const target = toDeleteVehicle;
    setToDeleteVehicle(null);
    setBusy(true);
    try {
      await deleteVehicleDeep(target, records, renewals);
      const left = vehicles.filter((x) => x.id !== target.id);
      if (left[0]) setVehicleId(left[0].id);
    } finally { setBusy(false); }
  };

  const removeEntry = async () => {
    if (!toDeleteEntry || !v) return;
    const { kind, entry } = toDeleteEntry;
    setToDeleteEntry(null);
    setBusy(true);
    try { await saveLinked(v, kind, renewals, { removeIds: [entry.id] }); } catch (e: any) { setNotice(String(e?.message || 'Could not delete')); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-black text-slate-900 leading-tight">My garage</h2>
          <p className="text-[13px] text-slate-400 font-semibold">{vehicles.length === 0 ? 'No vehicles yet' : `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}`}</p>
        </div>
        <button onClick={() => setShowImport(true)} aria-label="Import from my old sheet" className="bg-white border border-slate-200 text-slate-700 font-bold px-3 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition">
          <FileSpreadsheet size={16} className="text-emerald-600" /> Import
        </button>
        <button onClick={() => setVehicleForm({ editing: null })} className="bg-slate-900 text-white font-bold px-3.5 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition">
          <Plus size={16} /> Add vehicle
        </button>
      </div>

      {notice && <div className="text-[13px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2" onClick={() => setNotice('')}>{notice}</div>}

      {vehicles.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1 snap-x">
          {vehicles.map((x) => {
            const sel = x.id === v?.id;
            const ins = linkedFor(renewals, x.id, 'insurance')?.expiryDate;
            const ring = expiryRing(ins);
            const tone = TONE_COLORS[ring.tone];
            const odo = currentOdometer(x, records.filter((r) => r.vehicleId === x.id));
            return (
              <button key={x.id} onClick={() => setVehicleId(x.id)}
                className={`snap-start shrink-0 w-[11.5rem] text-left rounded-2xl p-3 border transition-all active:scale-[0.98] ${sel ? 'bg-slate-900 border-slate-900 text-white shadow-md' : 'bg-white border-slate-100 text-slate-800 shadow-sm'}`}>
                <span className="flex items-center justify-between">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${sel ? 'bg-white/15' : 'bg-slate-100 text-slate-600'}`}><Car size={19} /></span>
                  {ins && <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${sel ? 'bg-white/15 text-white' : tone.chip}`}>{ring.tone === 'expired' ? 'Insurance expired' : `${ring.main} ${ring.sub}`}</span>}
                </span>
                <span className="block text-[15px] font-black truncate mt-2">{x.vehicleName}</span>
                <span className={`block text-[12px] font-semibold truncate ${sel ? 'text-white/70' : 'text-slate-400'}`}>{x.registrationNumber}{odo ? ` · ${odo.toLocaleString()} km` : ''}</span>
              </button>
            );
          })}
        </div>
      )}

      {vehicles.length === 0 && (
        <div className="bg-white rounded-2xl p-8 text-center border border-dashed border-slate-200 space-y-2">
          <Car className="w-10 h-10 text-slate-300 mx-auto" />
          <h4 className="text-[15px] font-black text-slate-800">Your garage is empty</h4>
          <p className="text-[13px] text-slate-400 max-w-xs mx-auto">Add a vehicle by scanning its RC. Details are filled in for you.</p>
          <button onClick={() => setVehicleForm({ editing: null })} className="mt-1 bg-slate-900 text-white font-bold px-4 py-2.5 rounded-xl text-[14px] inline-flex items-center gap-1.5"><Plus size={16} /> Add first vehicle</button>
        </div>
      )}

      {v && service && cost && (
        <div className="space-y-3">
          <div className="bg-gradient-to-br from-slate-900 to-indigo-900 text-white rounded-2xl p-3.5 shadow-sm">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <h3 className="text-[17px] font-black truncate">{v.vehicleName}</h3>
                <p className="text-[12px] text-white/70 font-semibold capitalize truncate">{v.registrationNumber} · {v.fuelType} {v.vehicleType}{v.makeYear ? ` · ${v.makeYear}` : ''}</p>
              </div>
              <button onClick={() => setVehicleForm({ editing: v })} aria-label="Edit vehicle" className="p-2 rounded-lg bg-white/10 active:bg-white/20"><Edit3 size={16} /></button>
              <button onClick={() => setToDeleteVehicle(v)} aria-label="Delete vehicle" className="p-2 rounded-lg bg-white/10 active:bg-rose-500/60"><Trash2 size={16} /></button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mt-3">
              {[
                { label: 'Odometer', value: odometer ? odometer.toLocaleString() : '–', sub: 'km' },
                { label: 'Mileage', value: fuel.avgKml ? (Math.round(fuel.avgKml * 10) / 10).toString() : '–', sub: 'km/L avg' },
                { label: 'Fuel', value: `${sym}${Math.round(fuel.totalSpend).toLocaleString()}`, sub: `${fuel.fills} fills` },
                { label: 'Service', value: `${sym}${Math.round(cost.byKind.service || 0).toLocaleString()}`, sub: `${ofKind(mine, 'service').length} visits` },
              ].map((t) => (
                <div key={t.label} className="bg-white/10 rounded-xl px-2 py-2 text-center min-w-0">
                  <p className="text-[12px] text-white/60 font-semibold truncate">{t.label}</p>
                  <p className="text-[15px] font-black truncate leading-tight mt-0.5">{t.value}</p>
                  <p className="text-[12px] text-white/60 truncate">{t.sub}</p>
                </div>
              ))}
            </div>
            {statuses.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {statuses.map((s) => {
                  const c = chip(s.date!);
                  return (
                    <span key={s.label} className="text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: c.tone.track, color: c.tone.text }}>
                      {s.label} · {c.text}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <VehicleInsights vehicle={v} sym={sym} fuel={fuel} service={service} cost={cost} tyre={tyre} links={links} />

          <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[15px] font-black text-slate-900">Add an entry</h4>
              <button type="button" onClick={() => setShowBatch(true)} className="text-[13px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95 transition">
                <FileSpreadsheet size={15} /> Import refuels
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {GRID.map(({ id, label, Icon, cls, icon }) => (
                <button key={id} onClick={() => openAdd(id)} className={`${cls} border p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all shadow-sm`}>
                  <Icon size={20} className={`${icon} mb-1`} />
                  <span className="text-[13px] font-black">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm space-y-2.5">
            <h4 className="text-[15px] font-black text-slate-900">History</h4>
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1">
              {([['all', 'All'], ...GRID.map((g) => [g.id, g.label])] as [Filter, string][]).map(([id, label]) => {
                const n = id === 'all' ? rows.length : rows.filter((r) => r.kind === id).length;
                if (id !== 'all' && n === 0) return null;
                return (
                  <button key={id} onClick={() => { setFilter(id); setLimit(25); }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[13px] font-bold ${filter === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{label} {n}</button>
                );
              })}
            </div>
            {shown.length === 0 && <p className="text-[13px] text-slate-400 italic py-3 text-center">Nothing here yet.</p>}
            <div className="space-y-1.5">
              {shown.slice(0, limit).map((r) => {
                const meta = GRID.find((g) => g.id === r.kind)!;
                const lockedRenewal = !!r.entry;
                return (
                  <div key={r.key} className="bg-slate-50 border border-slate-100 rounded-xl p-2.5 flex items-center gap-2.5">
                    <span className={`w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0 ${meta.icon}`}><meta.Icon size={16} /></span>
                    <button className="flex-1 min-w-0 text-left" onClick={() => (r.rec ? setRecordForm({ kind: r.rec.kind, editing: r.rec }) : r.entry && setLinkedForm({ kind: r.kind as LinkedKind, editing: r.entry }))}>
                      <span className="flex items-center gap-1.5">
                        <span className="text-[14px] font-bold text-slate-800 truncate">{r.title}</span>
                        {r.badge && <span className="text-[11px] font-black bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded-md shrink-0">{r.badge}</span>}
                      </span>
                      <span className="block text-[12px] text-slate-400 truncate">{r.sub}</span>
                    </button>
                    {lockedRenewal && r.keep ? (
                      <span title="The current insurance, PUC or roadside record stays with the vehicle" className="p-1.5 text-slate-300"><Lock size={14} /></span>
                    ) : (
                      <button aria-label="Delete" onClick={() => (r.rec ? setToDeleteRecord(r.rec) : r.entry && setToDeleteEntry({ kind: r.kind as LinkedKind, entry: r.entry }))}
                        className="p-1.5 text-slate-400 active:text-rose-600"><Trash2 size={15} /></button>
                    )}
                  </div>
                );
              })}
            </div>
            {shown.length > limit && <button onClick={() => setLimit(limit + 25)} className="w-full text-[13px] font-bold text-slate-500 py-2">Show more ({shown.length - limit})</button>}
          </div>
        </div>
      )}

      {vehicleForm && (
        <VehicleForm editing={vehicleForm.editing} renewals={renewals} onClose={() => setVehicleForm(null)} onSaved={(id) => setVehicleId(id)} />
      )}
      {recordForm && v && (
        <RecordForm kind={recordForm.kind} vehicle={v} records={records} editing={recordForm.editing} sym={sym} onClose={() => setRecordForm(null)} />
      )}
      {linkedForm && v && (
        <LinkedForm kind={linkedForm.kind} vehicle={v} renewals={renewals} editing={linkedForm.editing} sym={sym} onClose={() => setLinkedForm(null)} />
      )}

      {(toDeleteVehicle || toDeleteRecord || toDeleteEntry) && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto"><Trash2 size={24} /></div>
            {toDeleteVehicle && (<div>
              <h3 className="text-lg font-black text-slate-900">Delete {toDeleteVehicle.vehicleName}?</h3>
              <p className="text-xs text-slate-500 mt-1">All of its entries go with it: fuel, service, tyre, parking and accessories (and their expenses), plus its insurance, PUC and roadside records in Renewals. This cannot be undone.</p>
            </div>)}
            {toDeleteRecord && (<div>
              <h3 className="text-lg font-black text-slate-900">Delete this entry?</h3>
              <p className="text-xs text-slate-500 mt-1">{toDeleteRecord.txId ? 'Its expense in Expenses is removed too. ' : ''}This cannot be undone.</p>
            </div>)}
            {toDeleteEntry && (<div>
              <h3 className="text-lg font-black text-slate-900">Delete this past {KIND_META[toDeleteEntry.kind].short} entry?</h3>
              <p className="text-xs text-slate-500 mt-1">Only the history line is removed. The current record stays with the vehicle.</p>
            </div>)}
            <div className="flex items-center gap-3 pt-1">
              <button type="button" onClick={() => { setToDeleteVehicle(null); setToDeleteRecord(null); setToDeleteEntry(null); }} className="flex-1 bg-slate-100 text-slate-800 font-bold py-3 rounded-2xl text-xs">Cancel</button>
              <button type="button" disabled={busy}
                onClick={() => {
                  if (toDeleteVehicle) void removeVehicle();
                  else if (toDeleteRecord) { const r = toDeleteRecord; setToDeleteRecord(null); void deleteRecord(r).catch((e) => setNotice(String(e?.message || 'Could not delete'))); }
                  else void removeEntry();
                }}
                className="flex-1 bg-red-600 text-white font-black py-3 rounded-2xl text-xs shadow-md">Delete</button>
            </div>
          </motion.div>
        </div>
      )}

      {showImport && <SheetMigrationModal vehicles={vehicles} renewals={renewals} currentUserUid={uid} onClose={() => setShowImport(false)} onDone={() => {}} />}
      {showBatch && <BatchRefuelModal vehicles={vehicles} selectedVehicleId={v?.id || null} currentUserUid={uid} onClose={() => setShowBatch(false)} onSuccess={() => setShowBatch(false)} />}
    </div>
  );
}
