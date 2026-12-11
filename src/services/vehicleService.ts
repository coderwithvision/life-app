/**
 * All writes of the Vehicle module.
 *
 *  - vehicle_records: one collection for fuel, service, body shop, tyre, parking and accessory entries.
 *  - tyre / parking / accessory entries also create an expense (transactions); both sides are changed together.
 *  - insurance / PUC / roadside live in Renewals as one linked renewal per vehicle and kind.
 */
import { collection, doc, serverTimestamp, deleteField } from 'firebase/firestore';
import { writeBatch, setDoc, updateDoc, getDoc, getDocs, deleteDoc } from './firestoreMeter';
import { query, where } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { watchOwned } from './watch';
import { peekShared } from './sharedListener';
import { sanitizeData, cleanHistoryRecord, renewalsService } from './renewalsService';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType } from '../types';
import type { Renewal, Transaction, Vehicle, VehicleRecord, VehicleRecordKind, Tag } from '../types';
import { buildLinked, linkedRenewalId, linkedFor, LINKED_KINDS, type LinkedEntry, type LinkedKind } from '../utils/linkedRenewals';
import { parseStamp, toIso, dayKey } from '../utils/vehicleDates';
import { legacyToRecord, legacyToLinked, LEGACY_COLLECTIONS } from '../utils/vehicleLegacy';

export const RECORDS = 'vehicle_records';
/** Kinds that are also an expense. */
export const EXPENSE_KINDS: VehicleRecordKind[] = ['tyre', 'parking', 'accessory'];
export const VEHICLE_TAG = 'Vehicle';

const uidOrThrow = () => {
  const u = auth.currentUser?.uid;
  if (!u) throw new Error('Not authenticated');
  return u;
};

export const watchRecords = (userId: string, cb: (items: VehicleRecord[]) => void) => watchOwned<VehicleRecord>(RECORDS, userId, (items) => cb(items.filter((r) => !!r.kind)));

// ------------------------------------------------------------------ position, taken quietly

let lastFix: { at: number; text: string } | null = null;
/** "lat, long" from the phone, or '' when it is not available quickly. Never asked from the person. */
export async function quietPlace(timeoutMs = 2500): Promise<string> {
  if (lastFix && Date.now() - lastFix.at < 5 * 60000) return lastFix.text;
  try {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return '';
    const text = await new Promise<string>((resolve) => {
      const t = setTimeout(() => resolve(''), timeoutMs + 300);
      navigator.geolocation.getCurrentPosition(
        (pos) => { clearTimeout(t); resolve(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`); },
        () => { clearTimeout(t); resolve(''); },
        { timeout: timeoutMs, maximumAge: 300000 },
      );
    });
    if (text) lastFix = { at: Date.now(), text };
    return text;
  } catch { return ''; }
}

// ------------------------------------------------------------------ expense mirror

const KIND_TITLE: Record<VehicleRecordKind, string> = {
  fuel: 'Fuel', service: 'Service', bodyshop: 'Body shop', tyre: 'Tyre air', parking: 'Parking', accessory: 'Accessory',
};

export function expenseTitle(rec: Pick<VehicleRecord, 'kind' | 'description'>, vehicleName: string): string {
  const base = rec.kind === 'accessory' && rec.description ? rec.description : KIND_TITLE[rec.kind];
  return `${base} · ${vehicleName}`.slice(0, 190);
}

function txData(rec: VehicleRecord, vehicleName: string, userId: string) {
  const when = parseStamp(rec.at) || new Date();
  return {
    title: expenseTitle(rec, vehicleName),
    type: 'expense' as const,
    amount: rec.amount,
    tags: [VEHICLE_TAG],
    date: when,
    note: 'From the Vehicle tab',
    vehicleId: rec.vehicleId,
    vehicleRecordId: rec.id,
    userId,
  };
}

/** The "Vehicle" tag is created once, the first time a vehicle entry becomes an expense. */
let tagEnsured = false;
async function ensureVehicleTag(userId: string) {
  if (tagEnsured) return;
  tagEnsured = true;
  try {
    const known = peekShared<Tag[]>(`tags:${userId}`);
    if (known && known.some((t) => t.name === VEHICLE_TAG)) return;
    const { metaService } = await import('./dataService');
    await metaService.addTag(VEHICLE_TAG, '#0ea5e9', 'Car');
  } catch { /* the expense is saved with the tag name either way */ }
}

// ------------------------------------------------------------------ records

export type NewRecord = Omit<VehicleRecord, 'id' | 'userId' | 'vehicleId' | 'createdAt' | 'at' | 'amount'> & { at?: string; amount?: number };

const clean = <T extends object>(o: T): T => sanitizeData(o) as T;

/** Adds an entry. Tyre, parking and accessory entries with an amount also become an expense. */
export async function addRecord(vehicle: Vehicle, input: NewRecord, curOdometer?: number): Promise<string> {
  const userId = uidOrThrow();
  try {
    const ref = doc(collection(db, RECORDS));
    const rec: VehicleRecord = {
      ...(input as any),
      id: ref.id,
      userId,
      vehicleId: vehicle.id,
      at: input.at || toIso(),
      amount: Math.max(0, Number(input.amount) || 0),
    };
    if (input.kind !== 'tyre' && input.kind !== 'accessory' && rec.place === undefined) rec.place = await quietPlace();
    const batch = writeBatch(db);
    if (EXPENSE_KINDS.includes(rec.kind) && rec.amount > 0) {
      const txRef = doc(collection(db, 'transactions'));
      rec.txId = txRef.id;
      batch.set(txRef, clean(txData(rec, vehicle.vehicleName, userId)));
      void ensureVehicleTag(userId);
    }
    const { id: _id, ...body } = rec as any;
    batch.set(ref, clean({ ...body, createdAt: serverTimestamp() }));
    const odo = Number(rec.odometer) || 0;
    if (odo > Math.max(Number(vehicle.odometerReading) || 0, Number(curOdometer) || 0)) {
      batch.update(doc(db, 'vehicles', vehicle.id), { odometerReading: odo });
    }
    await batch.commit();
    return ref.id;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, RECORDS);
    throw e;
  }
}

/** Changes an entry (and its expense, if it has one). */
export async function updateRecord(vehicle: Vehicle, rec: VehicleRecord, patch: Partial<VehicleRecord>): Promise<void> {
  const userId = uidOrThrow();
  try {
    const next: VehicleRecord = { ...rec, ...patch };
    const batch = writeBatch(db);
    const body: Record<string, any> = { ...patch };
    delete body.id; delete body.userId; delete body.createdAt;
    if (EXPENSE_KINDS.includes(next.kind)) {
      if (next.amount > 0 && next.txId) {
        batch.update(doc(db, 'transactions', next.txId), clean({ title: expenseTitle(next, vehicle.vehicleName), amount: next.amount, date: parseStamp(next.at) || new Date() }));
      } else if (next.amount > 0 && !next.txId) {
        const txRef = doc(collection(db, 'transactions'));
        body.txId = txRef.id;
        batch.set(txRef, clean(txData({ ...next, txId: txRef.id }, vehicle.vehicleName, userId)));
        void ensureVehicleTag(userId);
      } else if (next.amount <= 0 && next.txId) {
        batch.delete(doc(db, 'transactions', next.txId));
        body.txId = deleteField();
      }
    }
    batch.update(doc(db, RECORDS, rec.id), clean(body));
    await batch.commit();
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `${RECORDS}/${rec.id}`);
    throw e;
  }
}

export async function deleteRecord(rec: VehicleRecord): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, RECORDS, rec.id));
    if (rec.txId) batch.delete(doc(db, 'transactions', rec.txId));
    await batch.commit();
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `${RECORDS}/${rec.id}`);
    throw e;
  }
}

// ------------------------------------------------------------------ the expense side calls these

/** An expense that mirrors a vehicle entry was edited: carry the amount and day over. */
export async function expenseEdited(tx: Transaction | undefined, updates: Partial<Transaction>): Promise<void> {
  if (!tx?.vehicleRecordId) return;
  const patch: Record<string, any> = {};
  if (typeof updates.amount === 'number') patch.amount = updates.amount;
  if (updates.date) { const d = parseStamp(updates.date); if (d) patch.at = d.toISOString(); }
  if (!Object.keys(patch).length) return;
  try { await updateDoc(doc(db, RECORDS, tx.vehicleRecordId), patch); } catch (e) { console.warn('Could not update the vehicle entry of this expense', e); }
}

/** An expense that mirrors a vehicle entry was deleted: remove the entry too. */
export async function expenseDeleted(tx: Transaction | undefined): Promise<void> {
  if (!tx?.vehicleRecordId) return;
  try {
    await deleteDoc(doc(db, RECORDS, tx.vehicleRecordId));
  } catch (e) { console.warn('Could not delete the vehicle entry of this expense', e); }
}

// ------------------------------------------------------------------ linked renewals

/** Adds / removes entries of a vehicle's insurance, PUC or roadside renewal (creating it the first time). */
export async function saveLinked(
  vehicle: Vehicle,
  kind: LinkedKind,
  renewals: Renewal[],
  change: { add?: LinkedEntry[]; removeIds?: string[]; details?: Partial<Pick<Renewal, 'issuer' | 'documentNumber' | 'notes' | 'title'>> },
): Promise<void> {
  const userId = uidOrThrow();
  const id = linkedRenewalId(vehicle.id, kind);
  const existing = linkedFor(renewals, vehicle.id, kind);
  try {
    const built: any = buildLinked(vehicle, kind, existing, change.add || [], change.removeIds || []);
    delete built.id; delete built.createdAt; delete built.userId;
    built.renewalHistory = (built.renewalHistory || []).map(cleanHistoryRecord);
    Object.assign(built, change.details || {});
    if (existing) {
      await updateDoc(doc(db, 'renewals', existing.id), sanitizeData(built));
    } else {
      await setDoc(doc(db, 'renewals', id), sanitizeData({ ...built, userId, createdAt: serverTimestamp() }));
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `renewals/${id}`);
    throw e;
  }
}

// ------------------------------------------------------------------ deleting a vehicle

/** Removes the vehicle with everything that belongs to it: its entries, their expenses and its linked renewals. */
export async function deleteVehicleDeep(vehicle: Vehicle, records: VehicleRecord[], renewals: Renewal[]): Promise<void> {
  const mine = records.filter((r) => r.vehicleId === vehicle.id);
  const linked = renewals.filter((r) => r.vehicleId === vehicle.id || LINKED_KINDS.some((k) => r.id === linkedRenewalId(vehicle.id, k)));
  const refs: ReturnType<typeof doc>[] = [];
  for (const r of mine) { refs.push(doc(db, RECORDS, r.id)); if (r.txId) refs.push(doc(db, 'transactions', r.txId)); }
  for (const r of linked) refs.push(doc(db, 'renewals', r.id));
  try {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'vehicles', vehicle.id));
    await batch.commit();
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `vehicles/${vehicle.id}`);
    throw e;
  }
}

// ------------------------------------------------------------------ one-time move from the old collections

const FLAG = (uid: string) => `life.vehicleV2.${uid}`;

/**
 * Copies the old per-type collections into vehicle_records / linked renewals. The old documents are left in place.
 * Safe to run twice: every new document gets an id derived from the old one.
 */
export async function migrateVehicleData(userId: string): Promise<{ moved: number } | null> {
  try { if (localStorage.getItem(FLAG(userId))) return null; } catch { /* storage unavailable */ }
  const settingsRef = doc(db, 'settings', userId);
  const marker = await getDoc(settingsRef);
  if (marker.exists() && (marker.data() as any).vehicleDataV2) {
    try { localStorage.setItem(FLAG(userId), '1'); } catch { /* ignore */ }
    return null;
  }

  const vehiclesSnap = await getDocs(query(collection(db, 'vehicles'), where('userId', '==', userId)));
  const vehicles = vehiclesSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Vehicle);
  const records: { id: string; data: any }[] = [];
  const linkedEntries = new Map<string, { vehicleId: string; kind: LinkedKind; entries: LinkedEntry[] }>();

  for (const coll of LEGACY_COLLECTIONS) {
    const snap = await getDocs(query(collection(db, coll), where('userId', '==', userId)));
    for (const d of snap.docs) {
      const data = d.data() as any;
      const rec = legacyToRecord(coll, d.id, data);
      if (rec) { records.push(rec); continue; }
      const linked = legacyToLinked(coll, d.id, data);
      if (linked) {
        const key = `${linked.vehicleId}|${linked.kind}`;
        const cur = linkedEntries.get(key) || { vehicleId: linked.vehicleId, kind: linked.kind, entries: [] };
        if (linked.entry.expiry) cur.entries.push(linked.entry);
        linkedEntries.set(key, cur);
      }
    }
  }

  let moved = 0;
  for (let i = 0; i < records.length; i += 400) {
    const batch = writeBatch(db);
    for (const r of records.slice(i, i + 400)) {
      batch.set(doc(db, RECORDS, r.id), clean({ ...r.data, userId, createdAt: r.data.createdAt || serverTimestamp() }));
      moved++;
    }
    await batch.commit();
  }
  for (const grp of linkedEntries.values()) {
    const vehicle = vehicles.find((v) => v.id === grp.vehicleId);
    if (!vehicle) continue;
    const built: any = buildLinked(vehicle, grp.kind, undefined, grp.entries);
    built.renewalHistory = (built.renewalHistory || []).map(cleanHistoryRecord);
    await setDoc(doc(db, 'renewals', linkedRenewalId(vehicle.id, grp.kind)), sanitizeData({ ...built, userId, createdAt: serverTimestamp() }));
    moved += grp.entries.length;
  }
  // A vehicle that only had an insurance date typed in (no insurance entries) gets that date as its insurance renewal.
  await setDoc(settingsRef, { vehicleDataV2: true }, { merge: true });
  try { localStorage.setItem(FLAG(userId), '1'); } catch { /* ignore */ }
  return { moved };
}

export { dayKey };
