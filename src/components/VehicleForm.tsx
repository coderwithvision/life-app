import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Sparkles, Upload, Loader2, CheckCircle, FileText, ChevronDown } from 'lucide-react';
import { collection, doc, serverTimestamp } from 'firebase/firestore';
import { addDoc, updateDoc } from '../services/firestoreMeter';
import { db, auth } from '../firebase';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType, Renewal, Vehicle } from '../types';
import { apiFetch } from '../lib/api';
import { downscaleForAi } from '../utils/imageScale';
import { recordAiCall } from '../utils/aiUsageTracker';
import { checkPreflightAiLimits, recordCloudAiUsage } from '../services/aiUsageCloudService';
import { useBackLayer } from '../utils/backNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { isLinkedRenewal } from '../utils/linkedRenewals';
import { vehicleLife } from '../utils/vehicleStats';

const input = 'w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-[14px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500';
const lab = 'text-[11px] font-black text-slate-700 uppercase tracking-wider';

/** Add / edit a vehicle: scan the RC (or pick it from Renewals) and fill in the rest. */
export function VehicleForm({ editing, renewals, onClose, onSaved }: {
  editing: Vehicle | null;
  renewals: Renewal[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const uid = auth.currentUser?.uid;
  useBackLayer(true, onClose);
  useBodyScrollLock(true);

  const [vehicleName, setVehicleName] = useState(editing?.vehicleName || '');
  const [registrationNumber, setRegistrationNumber] = useState(editing?.registrationNumber || '');
  const [vehicleType, setVehicleType] = useState<Vehicle['vehicleType']>(editing?.vehicleType || 'car');
  const [fuelType, setFuelType] = useState<Vehicle['fuelType']>(editing?.fuelType || 'petrol');
  const [makeYear, setMakeYear] = useState<number>(editing?.makeYear || new Date().getFullYear());
  const [odometer, setOdometer] = useState<number>(editing?.odometerReading || 0);
  const [life, setLife] = useState(editing ? vehicleLife(editing) : '');
  const [ownerName, setOwnerName] = useState(editing?.ownerName || '');
  const [vinNumber, setVinNumber] = useState(editing?.vinNumber || '');
  const [notes, setNotes] = useState(editing?.notes || '');
  const [rcDocumentUrl, setRcDocumentUrl] = useState(editing?.rcDocumentUrl || '');
  const [tank, setTank] = useState<string>(editing?.tankCapacityL ? String(editing.tankCapacityL) : '');
  const [everyKm, setEveryKm] = useState<string>(editing?.serviceEveryKm ? String(editing.serviceEveryKm) : '');
  const [everyMonths, setEveryMonths] = useState<string>(editing?.serviceEveryMonths ? String(editing.serviceEveryMonths) : '');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const apply = (d: any) => {
    if (d.vehicleName) setVehicleName(d.vehicleName);
    if (d.registrationNumber) setRegistrationNumber(d.registrationNumber);
    if (d.vehicleType) setVehicleType(d.vehicleType);
    if (d.fuelType) setFuelType(d.fuelType);
    if (d.makeYear) setMakeYear(Number(d.makeYear));
    if (d.odometerReading) setOdometer(Number(d.odometerReading));
    if (d.vehicleLifeDate) setLife(String(d.vehicleLifeDate));
    if (d.ownerName) setOwnerName(d.ownerName);
    if (d.vinNumber) setVinNumber(d.vinNumber);
    if (d.notes) setNotes(d.notes);
  };

  const scan = async (dataUrl: string) => {
    setScanning(true);
    setScanError(null);
    try {
      const who = uid || auth.currentUser?.uid;
      await checkPreflightAiLimits(who);
      const response = await apiFetch('/api/scan-vehicle-rc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentImage: await downscaleForAi(dataUrl) }),
      });
      const result = await response.json();
      const tokens = result.usage?.totalTokenCount || 900;
      if (who) await recordCloudAiUsage(who, '/api/scan-vehicle-rc', tokens, result.usage?.promptTokenCount, result.usage?.candidatesTokenCount).catch(console.warn);
      recordAiCall('/api/scan-vehicle-rc', tokens, result.usage?.promptTokenCount, result.usage?.candidatesTokenCount);
      if (result.success && result.data) apply(result.data);
      else setScanError(result.error || 'Could not read details from that document.');
    } catch (err: any) {
      setScanError(err?.message || 'Could not reach the scanner.');
    } finally {
      setScanning(false);
    }
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { const url = reader.result as string; setRcDocumentUrl(url); void scan(url); };
    reader.readAsDataURL(file);
  };

  const fromRenewal = async (r: Renewal) => {
    setPicker(false);
    const img = r.frontImageUrl || r.backImageUrl || '';
    setVehicleName(r.title);
    if (r.documentNumber) setRegistrationNumber(r.documentNumber);
    if (r.holderName) setOwnerName(r.holderName);
    if (r.notes) setNotes(r.notes);
    if (img) { setRcDocumentUrl(img); await scan(img); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !vehicleName.trim() || !registrationNumber.trim() || saving) return;
    setSaving(true);
    try {
      const data: Record<string, any> = {
        vehicleName: vehicleName.trim(),
        registrationNumber: registrationNumber.trim().toUpperCase(),
        vehicleType, fuelType,
        makeYear: Number(makeYear) || new Date().getFullYear(),
        odometerReading: Number(odometer) || 0,
        vehicleLifeDate: life || '',
        ownerName: ownerName.trim(),
        vinNumber: vinNumber.trim(),
        notes: notes.trim(),
        rcDocumentUrl,
        tankCapacityL: Number(tank) || 0,
        serviceEveryKm: Number(everyKm) || 0,
        serviceEveryMonths: Number(everyMonths) || 0,
        userId: uid,
      };
      if (editing) {
        await updateDoc(doc(db, 'vehicles', editing.id), data);
        onSaved(editing.id);
      } else {
        const ref = await addDoc(collection(db, 'vehicles'), { ...data, createdAt: serverTimestamp() });
        onSaved(ref.id);
      }
      onClose();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'vehicles');
      setSaving(false);
    }
  };

  const docs = renewals.filter((r) => !isLinkedRenewal(r));

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
        className="bg-white rounded-3xl max-w-xl w-full shadow-2xl flex flex-col max-h-[92dvh] my-auto overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 p-5 pb-4 shrink-0">
          <div>
            <h3 className="text-lg font-black text-slate-900">{editing ? 'Edit vehicle' : 'Add a vehicle'}</h3>
            <p className="text-xs text-slate-500 font-medium">Scan the RC or fill in the details yourself.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 text-slate-400 rounded-xl active:bg-slate-100"><X size={18} /></button>
        </div>

        <form onSubmit={save} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 space-y-4 overflow-y-auto overscroll-contain flex-1">
            {docs.length > 0 && (
              <div className="space-y-2">
                <button type="button" onClick={() => setPicker(!picker)}
                  className="w-full bg-gradient-to-r from-sky-500 to-indigo-600 text-white font-black px-4 py-3 rounded-2xl flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2"><FileText size={16} /> Use a document from Renewals ({docs.length})</span>
                  <ChevronDown size={14} className={picker ? 'rotate-180' : ''} />
                </button>
                {picker && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2 max-h-52 overflow-y-auto space-y-1.5">
                    {docs.map((r) => (
                      <button type="button" key={r.id} onClick={() => fromRenewal(r)} className="w-full text-left bg-white border border-slate-200 p-2.5 rounded-xl">
                        <span className="block text-xs font-black text-slate-900">{r.title}</span>
                        <span className="block text-[10px] text-slate-500 font-medium">{r.documentNumber || r.issuer || r.category}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="bg-blue-50 p-4 rounded-2xl border border-blue-200/80 space-y-2">
              <div className="flex items-center gap-2 text-blue-900 font-bold text-xs"><Sparkles size={16} className="text-blue-600" /> Scan the RC</div>
              <label className="border-2 border-dashed border-blue-300 bg-white/80 rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer text-center">
                {scanning ? (
                  <span className="flex items-center gap-2 text-xs font-bold text-blue-900"><Loader2 className="w-5 h-5 animate-spin text-blue-600" /> Reading the RC…</span>
                ) : (
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-800"><Upload size={18} className="text-blue-600" /> {rcDocumentUrl ? 'Replace the RC image or PDF' : 'Upload the RC image or PDF'}</span>
                )}
                <input type="file" accept="image/*,application/pdf" onChange={onFile} className="hidden" />
              </label>
              {rcDocumentUrl && !scanning && !scanError && (
                <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 text-xs font-bold"><CheckCircle size={15} /> RC saved with this vehicle</div>
              )}
              {scanError && <div className="text-red-600 bg-red-50 p-2.5 rounded-xl border border-red-200 text-xs font-bold">{scanError}</div>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1"><label className={lab}>Make &amp; model *</label>
                <input className={input} value={vehicleName} onChange={(e) => setVehicleName(e.target.value)} placeholder="e.g. Hyundai Creta" required /></div>
              <div className="space-y-1"><label className={lab}>Registration number *</label>
                <input className={input} value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} placeholder="e.g. MH-12-AB-1234" required /></div>
              <div className="space-y-1"><label className={lab}>Type</label>
                <select className={input} value={vehicleType} onChange={(e) => setVehicleType(e.target.value as Vehicle['vehicleType'])}>
                  {['car', 'suv', 'motorcycle', 'scooter', 'ev', 'truck', 'other'].map((t) => <option key={t} value={t}>{t}</option>)}
                </select></div>
              <div className="space-y-1"><label className={lab}>Fuel</label>
                <select className={input} value={fuelType} onChange={(e) => setFuelType(e.target.value as Vehicle['fuelType'])}>
                  {['petrol', 'diesel', 'electric', 'hybrid', 'cng'].map((t) => <option key={t} value={t}>{t}</option>)}
                </select></div>
              <div className="space-y-1"><label className={lab}>Make year</label>
                <input type="number" className={input} value={makeYear} onChange={(e) => setMakeYear(Number(e.target.value))} /></div>
              <div className="space-y-1"><label className={lab}>Vehicle life (RC valid upto)</label>
                <input type="date" className={input} value={life} onChange={(e) => setLife(e.target.value)} /></div>
              <div className="space-y-1"><label className={lab}>Owner (as on RC)</label>
                <input className={input} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} /></div>
              <div className="space-y-1"><label className={lab}>VIN / chassis</label>
                <input className={input} value={vinNumber} onChange={(e) => setVinNumber(e.target.value)} /></div>
            </div>

            <details className="bg-slate-50 rounded-2xl border border-slate-200 p-3">
              <summary className="text-[12px] font-black text-slate-600 uppercase tracking-wide cursor-pointer">Optional: helps the calculations</summary>
              <div className="grid grid-cols-3 gap-2 mt-3">
                <div className="space-y-1"><label className={lab}>Tank (L)</label>
                  <input type="number" inputMode="decimal" className={input} value={tank} onChange={(e) => setTank(e.target.value)} placeholder="auto" /></div>
                <div className="space-y-1"><label className={lab}>Service every km</label>
                  <input type="number" inputMode="numeric" className={input} value={everyKm} onChange={(e) => setEveryKm(e.target.value)} placeholder="auto" /></div>
                <div className="space-y-1"><label className={lab}>…or months</label>
                  <input type="number" inputMode="numeric" className={input} value={everyMonths} onChange={(e) => setEveryMonths(e.target.value)} placeholder="auto" /></div>
              </div>
              <div className="space-y-1 mt-3"><label className={lab}>Odometer when you started (km)</label>
                <input type="number" inputMode="numeric" className={input} value={odometer} onChange={(e) => setOdometer(Number(e.target.value))} />
                <p className="text-[11px] text-slate-400">After this the app keeps the odometer up to date from your fuel and service entries.</p></div>
            </details>

            <div className="space-y-1"><label className={lab}>Notes</label>
              <textarea rows={2} className={input} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>

          <div className="flex justify-end gap-3 p-4 px-5 border-t border-slate-100 shrink-0">
            <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 active:bg-slate-100">Cancel</button>
            <button type="submit" disabled={saving} className="px-6 py-2.5 rounded-2xl text-xs font-black bg-blue-600 text-white shadow-md disabled:opacity-50">
              {editing ? 'Save changes' : 'Add vehicle'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
