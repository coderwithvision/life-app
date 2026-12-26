import { collection, deleteField, doc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { addDoc, getDoc, setDoc, updateDoc, writeBatch, onSnapshot } from './firestoreMeter';
import { shareListener } from './sharedListener';
import { watchOwned } from './watch';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType } from '../types';
import {
  DEFAULT_SETTINGS, MAX_CUSTOM_SLOTS, MAX_SLOT_LABEL, cleanName, entryKey, monthDocId, monthOf, monthsBetween, planEdit, stopUntil,
  type CustomSlot, type EditPatch, type Med, type MedSettings, type MonthLogs, type Person,
} from '../utils/medLogic';

export const PEOPLE = 'med_people';
export const MEDS = 'med_meds';
export const LOGS = 'med_logs';
export const SETTINGS = 'med_settings';

const uidOrThrow = () => {
  const u = auth.currentUser?.uid;
  if (!u) throw new Error('Not authenticated');
  return u;
};

const clean = <T extends Record<string, any>>(o: T): T => {
  const out: any = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out;
};

// ------------------------------------------------------------------ live data

export const watchPeople = (userId: string, cb: (items: Person[]) => void) => watchOwned<Person>(PEOPLE, userId, cb);
export const watchMeds = (userId: string, cb: (items: Med[]) => void) => watchOwned<Med>(MEDS, userId, cb);

/** Meal times and extra times of day. One small document per user. */
export function watchSettings(userId: string, cb: (s: MedSettings) => void): () => void {
  return shareListener<MedSettings>(
    `${SETTINGS}:${userId}`,
    (emit) => onSnapshot(
      doc(db, SETTINGS, userId),
      (snap) => {
        const d: any = snap.exists() ? snap.data() : {};
        emit({
          meals: { ...DEFAULT_SETTINGS.meals, ...(d.meals || {}) },
          customSlots: Array.isArray(d.customSlots) ? d.customSlots : [],
        });
      },
      (e) => handleFirestoreError(e, OperationType.GET, SETTINGS),
    ),
    cb,
  );
}

/** What was taken for one person in one month: one document, so a whole month costs one read. */
export function watchMonth(personId: string, month: string, cb: (entries: Record<string, string>) => void): () => void {
  return shareListener<Record<string, string>>(
    `${LOGS}:${personId}:${month}`,
    (emit) => onSnapshot(
      doc(db, LOGS, monthDocId(personId, month)),
      (snap) => emit(snap.exists() ? ((snap.data() as any).entries || {}) : {}),
      (e) => handleFirestoreError(e, OperationType.GET, LOGS),
    ),
    cb,
  );
}

// ------------------------------------------------------------------ people

export async function addPerson(p: { name: string; emoji?: string; color?: string; age?: number | null; gender?: 'M' | 'F' | null }, today?: string): Promise<string> {
  const userId = uidOrThrow();
  const name = cleanName(p.name, 40);
  if (!name) throw new Error('Please type a name');
  const ref = await addDoc(collection(db, PEOPLE), clean({ userId, name, emoji: p.emoji, color: p.color, archived: false, ...ageFields(p.age, today), gender: p.gender || undefined }));
  return ref.id;
}

/** Age is kept as typed, with the day it was typed, so the printed report can show the age as it is on the day. */
function ageFields(age: number | null | undefined, today?: string): { age?: number; ageOn?: string } {
  if (age === null || age === undefined || !Number.isFinite(age)) return {};
  const a = Math.min(120, Math.max(0, Math.floor(age)));
  return { age: a, ageOn: today };
}

export async function updatePerson(id: string, patch: { name?: string; emoji?: string; color?: string; archived?: boolean; age?: number | null; gender?: 'M' | 'F' | null }, today?: string): Promise<void> {
  const userId = uidOrThrow();
  const { age, gender, ...rest } = patch;
  const upd: any = { userId, ...rest };
  if (age !== undefined) {
    if (age === null) { upd.age = deleteField(); upd.ageOn = deleteField(); } else Object.assign(upd, ageFields(age, today));
  }
  if (gender !== undefined) upd.gender = gender === null ? deleteField() : gender;
  if (patch.name !== undefined) {
    upd.name = cleanName(patch.name, 40);
    if (!upd.name) throw new Error('Please type a name');
  }
  await updateDoc(doc(db, PEOPLE, id), clean(upd));
}

// ------------------------------------------------------------------ medicines

export interface NewMed { personId: string; name: string; kind?: string; unit?: string; amount?: string; dose: string; slots: string[]; days?: number[]; since: string; until?: string; note?: string }

export async function addMed(m: NewMed): Promise<string> {
  const userId = uidOrThrow();
  const name = cleanName(m.name);
  if (!name) throw new Error('Please type the medicine name');
  if (!m.slots.length) throw new Error('Please choose when it is taken');
  const ref = doc(collection(db, MEDS));
  await setDoc(ref, clean({
    userId, personId: m.personId, groupId: ref.id, name, kind: m.kind || undefined, unit: m.unit || undefined, amount: m.amount || undefined, dose: cleanName(m.dose, 40), slots: m.slots,
    days: m.days && m.days.length && m.days.length < 7 ? [...m.days].sort() : [], since: m.since, until: m.until,
    note: (m.note || '').trim().slice(0, 200),
  }));
  return ref.id;
}

/** Saves an edit. A new dose, time or weekdays starts a new version from the chosen day (today unless `patch.effective` says otherwise), so what was taken before stays as it was. */
export async function saveMedEdit(old: Med, patch: EditPatch, today: string): Promise<void> {
  const userId = uidOrThrow();
  if (patch.name !== undefined && !cleanName(patch.name)) throw new Error('Please type the medicine name');
  if (patch.slots && !patch.slots.length) throw new Error('Please choose when it is taken');
  // A new first day is applied to this version itself, before anything else is decided.
  const since = patch.since && /^\d{4}-\d{2}-\d{2}$/.test(patch.since) && patch.since !== old.since ? patch.since : undefined;
  const plan = planEdit(since ? { ...old, since } : old, patch, today);
  if (plan.kind === 'inplace') {
    await updateDoc(doc(db, MEDS, old.id), clean({ userId, ...plan.update, since, until: patch.until === null ? deleteField() : patch.until }));
    return;
  }
  const batch = writeBatch(db);
  batch.update(doc(db, MEDS, old.id), clean({ userId, until: plan.closeUntil, since }));
  batch.set(doc(collection(db, MEDS)), clean({ userId, ...plan.create, until: patch.until || undefined }));
  await batch.commit();
}

/** Stops a medicine from today. Nothing is deleted: every tick stays in the reports. */
export async function stopMed(m: Med, today: string): Promise<void> {
  const userId = uidOrThrow();
  // Never taken a single day: end it before it began, so it only shows under Stopped and never appears in a day.
  if (m.since >= today) {
    await updateDoc(doc(db, MEDS, m.id), { userId, until: stopUntil(m.since) });
    return;
  }
  await updateDoc(doc(db, MEDS, m.id), { userId, until: stopUntil(today) });
}

/** Starts a stopped medicine again from today, as a new version of the same medicine. */
export async function restartMed(m: Med, today: string): Promise<void> {
  const userId = uidOrThrow();
  await addDoc(collection(db, MEDS), clean({
    userId, personId: m.personId, groupId: m.groupId, name: m.name, kind: m.kind, unit: m.unit, amount: m.amount, dose: m.dose, slots: m.slots, days: m.days || [],
    since: today, note: m.note || '',
  }));
}

// ------------------------------------------------------------------ ticks

const logRef = (personId: string, day: string) => doc(db, LOGS, monthDocId(personId, monthOf(day)));

/** Marks doses as taken. Several at once go into one write. */
export async function markTaken(personId: string, day: string, doses: { groupId: string; slot: string }[], time: string): Promise<void> {
  if (!doses.length) return;
  const userId = uidOrThrow();
  const entries: Record<string, string> = {};
  for (const d of doses) entries[entryKey(day, d.groupId, d.slot)] = time;
  await setDoc(logRef(personId, day), { userId, personId, month: monthOf(day), entries }, { merge: true });
}

export async function unmarkTaken(personId: string, day: string, doses: { groupId: string; slot: string }[]): Promise<void> {
  if (!doses.length) return;
  const userId = uidOrThrow();
  const upd: Record<string, any> = { userId };
  for (const d of doses) upd[`entries.${entryKey(day, d.groupId, d.slot)}`] = deleteField();
  try {
    await updateDoc(logRef(personId, day), upd);
  } catch (e: any) {
    if (e?.code !== 'not-found') throw e; // nothing was ever ticked this month: nothing to undo
  }
}

// ------------------------------------------------------------------ settings

export async function saveSettings(s: MedSettings): Promise<void> {
  const userId = uidOrThrow();
  const customSlots = s.customSlots.slice(0, MAX_CUSTOM_SLOTS).map((c) => ({ id: c.id, label: cleanName(c.label, MAX_SLOT_LABEL), after: c.after }));
  await setDoc(doc(db, SETTINGS, userId), { meals: s.meals, customSlots });
}

export const newSlotId = (): string => `c_${Math.random().toString(36).slice(2, 8)}`;
export type { CustomSlot };

// ------------------------------------------------------------------ reports

/** Every month's ticks that a report between two days needs: one read per month. */
export async function loadLogs(personId: string, from: string, to: string): Promise<MonthLogs> {
  const out: MonthLogs = {};
  await Promise.all(monthsBetween(from, to).map(async (m) => {
    try {
      const snap = await getDoc(doc(db, LOGS, monthDocId(personId, m)));
      out[m] = snap.exists() ? ((snap.data() as any).entries || {}) : {};
    } catch (e) {
      handleFirestoreError(e, OperationType.GET, LOGS);
    }
  }));
  return out;
}
