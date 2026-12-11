import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { X, FileSpreadsheet, Upload, Loader2, CheckCircle2, AlertCircle, Car, ArrowRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import { collection, doc, query, where, serverTimestamp } from 'firebase/firestore';
import { getDocs, writeBatch, addDoc, updateDoc } from '../services/firestoreMeter';
import { legacyToRecord, legacyToLinked, shortHash } from '../utils/vehicleLegacy';
import { saveLinked } from '../services/vehicleService';
import type { LinkedEntry, LinkedKind } from '../utils/linkedRenewals';
import { db } from '../firebase';
import type { Vehicle, Renewal } from '../types';
import {
  buildPlan, matchVehicleId, normName, COLLECTIONS,
  type MigrationPlan, type SheetRow, type PlannedVehicle,
} from '../utils/sheetMigration';

interface Props {
  vehicles: Vehicle[];
  renewals?: Renewal[];
  currentUserUid: string;
  onClose: () => void;
  onDone: () => void;
}

const LABELS: Record<string, string> = {
  [COLLECTIONS.fuel]: 'Fuel fill-ups',
  [COLLECTIONS.service]: 'Service & RTO',
  [COLLECTIONS.insurance]: 'Insurance',
  [COLLECTIONS.roadside]: 'Roadside cover',
  [COLLECTIONS.accessory]: 'Accessories',
  [COLLECTIONS.tyre]: 'Tyre air',
  [COLLECTIONS.parking]: 'Parking',
  [COLLECTIONS.pollution]: 'Pollution checks',
};

const clean = <T extends Record<string, any>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function SheetMigrationModal({ vehicles, renewals = [], currentUserUid, onClose, onDone }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<MigrationPlan | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  const readFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setPlan(null);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const sheets: Record<string, SheetRow[]> = {};
      wb.SheetNames.forEach((n) => {
        sheets[n] = XLSX.utils.sheet_to_json<SheetRow>(wb.Sheets[n], { defval: '', raw: true });
      });
      const p = buildPlan(sheets);
      if (p.tabsFound.length === 0) {
        setError('I could not find any of the expected tabs (FuelEconomy, ServiceCost, VehicleMaster …) in this file. Download the whole sheet as .xlsx, not a single tab as CSV.');
      } else {
        setPlan(p);
      }
    } catch (e: any) {
      setError(`Could not read that file: ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const findExisting = (v: PlannedVehicle) =>
    vehicles.find((x) => normName(x.registrationNumber || '') === normName(v.registrationNumber) || normName(x.vehicleName) === normName(v.vehicleName));

  const counts = plan
    ? Object.values(COLLECTIONS).map((c) => ({ key: c, label: LABELS[c], n: plan.logs.filter((l) => l.collection === c).length })).filter((x) => x.n > 0)
    : [];
  const newVehicles = plan ? plan.vehicles.filter((v) => !findExisting(v)) : [];

  const runImport = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      // 1. vehicles: reuse the ones you already have, create the rest
      setProgress('Setting up vehicles…');
      const known: { id: string; vehicleName: string }[] = vehicles.map((v) => ({ id: v.id, vehicleName: v.vehicleName }));
      const idByName = new Map<string, string>();
      known.forEach((v) => idByName.set(normName(v.vehicleName), v.id));

      for (const pv of plan.vehicles) {
        const existing = findExisting(pv);
        if (existing) { idByName.set(normName(pv.vehicleName), existing.id); continue; }
        const key = normName(pv.vehicleName);
        const ref = await addDoc(collection(db, 'vehicles'), clean({
          ...pv,
          odometerReading: plan.maxOdometer[key] || 0,
          userId: currentUserUid,
          createdAt: serverTimestamp(),
        }));
        idByName.set(key, ref.id);
        known.push({ id: ref.id, vehicleName: pv.vehicleName });
      }

      // 2. what is already imported (so running this twice never doubles anything)
      setProgress('Checking what is already in your garage…');
      const have = new Set<string>();
      const snap = await getDocs(query(collection(db, 'vehicle_records'), where('userId', '==', currentUserUid)));
      snap.forEach((d) => { const k = (d.data() as any).importKey; if (k) have.add(k); });

      // 3. write the new rows: entries go to the vehicle log, insurance / PUC / roadside go to Renewals
      const todo = plan.logs.filter((l) => !have.has(l.importKey));
      let unmatched = 0;
      let written = 0;
      const linkedByVehicle = new Map<string, { vehicleId: string; kind: LinkedKind; entries: LinkedEntry[] }>();
      for (let i = 0; i < todo.length; i += 400) {
        setProgress(`Saving ${Math.min(i + 400, todo.length)} of ${todo.length}…`);
        const batch = writeBatch(db);
        let ops = 0;
        for (const l of todo.slice(i, i + 400)) {
          const vehicleId = idByName.get(normName(l.vehicleName)) || matchVehicleId(l.vehicleName, known);
          if (!vehicleId) { unmatched++; continue; }
          const oldId = shortHash(`${vehicleId}|${l.importKey}`);
          const src = { ...l.data, vehicleId, importKey: l.importKey };
          const rec = legacyToRecord(l.collection, oldId, src);
          if (rec) {
            batch.set(doc(db, 'vehicle_records', rec.id), { ...rec.data, userId: currentUserUid, createdAt: serverTimestamp() });
            ops++;
            continue;
          }
          const lk = legacyToLinked(l.collection, oldId, src);
          if (lk && lk.entry.expiry) {
            const key = `${lk.vehicleId}|${lk.kind}`;
            const cur = linkedByVehicle.get(key) || { vehicleId: lk.vehicleId, kind: lk.kind, entries: [] };
            cur.entries.push(lk.entry);
            linkedByVehicle.set(key, cur);
            written++;
          }
        }
        if (ops) { await batch.commit(); written += ops; }
      }
      for (const grp of linkedByVehicle.values()) {
        const veh = known.find((k) => k.id === grp.vehicleId);
        const full = vehicles.find((x) => x.id === grp.vehicleId) || (veh ? ({ id: veh.id, vehicleName: veh.vehicleName } as Vehicle) : null);
        if (full) await saveLinked(full, grp.kind, renewals, { add: grp.entries });
      }

      // 4. bring existing vehicles' odometer up to date (never backwards)
      for (const v of vehicles) {
        const key = normName(v.vehicleName);
        const patch: Record<string, any> = {};
        if ((plan.maxOdometer[key] || 0) > (v.odometerReading || 0)) patch.odometerReading = plan.maxOdometer[key];
        if (Object.keys(patch).length) { try { await updateDoc(doc(db, 'vehicles', v.id), patch); } catch { /* non-blocking */ } }
      }

      const skippedAlready = plan.logs.length - todo.length;
      setResult(
        `Imported ${written} entries${newVehicles.length ? ` and ${newVehicles.length} new vehicle${newVehicles.length === 1 ? '' : 's'}` : ''}.` +
        (skippedAlready ? ` ${skippedAlready} were already there and were left alone.` : '') +
        (unmatched ? ` ${unmatched} belonged to a vehicle that is not in your garage.` : ''),
      );
      setProgress('');
      onDone();
    } catch (e: any) {
      console.error('sheet migration failed', e);
      setError(`Import stopped: ${e?.message || e}. Nothing is lost; you can run it again and it will carry on.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
      >
        <div className="flex items-center gap-2 p-4 border-b border-slate-100 shrink-0">
          <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><FileSpreadsheet size={19} /></span>
          <div className="flex-1 min-w-0">
            <h3 className="text-[16px] font-black text-slate-900">Bring in my old vehicle sheet</h3>
            <p className="text-[12px] text-slate-400 font-semibold">AppSheet / Google Sheet → this app</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-xl text-slate-400 active:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto overscroll-contain">
          {!plan && !result && (
            <>
              <ol className="text-[14px] text-slate-600 space-y-1.5 list-decimal pl-5">
                <li>Open your Google Sheet.</li>
                <li>Tap <b>File → Download → Microsoft Excel (.xlsx)</b>. This saves every tab together.</li>
                <li>Pick that file below.</li>
              </ol>
              <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} />
              <button onClick={() => fileRef.current?.click()} disabled={busy}
                className="w-full py-3.5 rounded-2xl bg-slate-900 text-white font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50">
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />} Choose the .xlsx file
              </button>
              <p className="text-[12px] text-slate-400">Your sheet is read on this device and saved to your own account. Nothing is shared.</p>
            </>
          )}

          {plan && !result && (
            <>
              <p className="text-[13px] text-slate-500 font-semibold truncate">{fileName}</p>
              <div className="grid grid-cols-2 gap-2">
                {counts.map((c) => (
                  <div key={c.key} className="bg-slate-50 rounded-xl px-3 py-2.5">
                    <p className="text-[20px] font-black text-slate-900 leading-none">{c.n}</p>
                    <p className="text-[12px] text-slate-500 font-semibold mt-1">{c.label}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-[13px] font-black text-slate-800 flex items-center gap-1.5"><Car size={15} /> Vehicles</p>
                {plan.vehicles.length === 0 ? (
                  <p className="text-[13px] text-slate-500 mt-1">No VehicleMaster tab found. Entries will go to vehicles in your garage with the same name.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {plan.vehicles.map((v) => {
                      const ex = findExisting(v);
                      return (
                        <li key={v.vehicleName + v.registrationNumber} className="flex items-center justify-between gap-2 text-[13px]">
                          <span className="truncate text-slate-700 font-semibold">{v.vehicleName} <span className="text-slate-400">· {v.registrationNumber}</span></span>
                          <span className={`shrink-0 text-[12px] font-bold px-2 py-0.5 rounded-full ${ex ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'}`}>{ex ? 'already here' : 'will be added'}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {(plan.skipped.length > 0 || plan.tabsIgnored.length > 0) && (
                <p className="text-[12px] text-slate-400">
                  {plan.skipped.length > 0 && `${plan.skipped.length} blank or incomplete row${plan.skipped.length === 1 ? '' : 's'} will be skipped. `}
                  {plan.tabsIgnored.length > 0 && `Not imported (calculated charts): ${plan.tabsIgnored.join(', ')}.`}
                </p>
              )}
              <p className="text-[12px] text-slate-400">Safe to run twice: entries already imported are recognised and not duplicated.</p>

              <div className="flex gap-2">
                <button onClick={() => { setPlan(null); setFileName(''); }} disabled={busy} className="px-4 py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold text-[14px]">Back</button>
                <button onClick={runImport} disabled={busy}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
                  {busy ? <><Loader2 size={18} className="animate-spin" /> {progress || 'Working…'}</> : <>Import {plan.logs.length} entries <ArrowRight size={17} /></>}
                </button>
              </div>
            </>
          )}

          {result && (
            <div className="text-center py-4 space-y-2">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <p className="text-[15px] font-black text-slate-900">All done</p>
              <p className="text-[14px] text-slate-600">{result}</p>
              <button onClick={onClose} className="mt-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-[14px]">Open my garage</button>
            </div>
          )}

          {error && (
            <div className="flex gap-2 items-start bg-rose-50 border border-rose-100 text-rose-700 rounded-xl p-3 text-[13px] font-semibold">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{error}</span>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
