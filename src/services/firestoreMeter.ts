/**
 * Thin counting layer over the Firestore calls the app uses.
 *
 * Every read/write/delete the app asks for is tallied per collection and per day (stored on the phone),
 * so Settings can show exactly where the free daily quota goes. It also has a safety brake:
 * if the app tries to write far more than a person could, the writes pause instead of burning the quota.
 *
 * Billing rules this mirrors: a listener's first answer costs one read per document, later changes cost
 * one read per changed document, answers from the local cache are free, a write is one write.
 */
import * as fs from 'firebase/firestore';

type Tally = Record<string, number>;
interface Day { day: string; reads: Tally; writes: Tally; deletes: Tally; tripped: string; }

const KEY = 'life.fsmeter.v1';
// More write calls than this inside one minute cannot come from a person tapping: it is a loop.
const WRITE_CALLS_PER_MINUTE = 600;

const today = () => new Date().toISOString().slice(0, 10);
const blank = (): Day => ({ day: today(), reads: {}, writes: {}, deletes: {}, tripped: '' });

let state: Day = (() => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const p = JSON.parse(raw) as Day;
      if (p && p.day === today()) return { ...blank(), ...p };
    }
  } catch { /* ignore */ }
  return blank();
})();

let dirty = false;
const active: Record<string, number> = {};
const recentWrites: number[] = [];

function roll() {
  if (state.day !== today()) { state = blank(); dirty = true; }
}

function save() {
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}
if (typeof setInterval !== 'undefined') setInterval(save, 3000);
if (typeof window !== 'undefined') window.addEventListener('pagehide', save);

function bump(t: Tally, label: string, n: number) {
  if (n <= 0) return;
  roll();
  t[label] = (t[label] || 0) + n;
  dirty = true;
}

/** Collection name of a document, collection or query reference. */
export function labelOf(ref: any): string {
  try {
    if (!ref) return '?';
    if (typeof ref.path === 'string') return ref.path.split('/')[0] || '?';
    const q = ref._query || ref.query?._query;
    const p = q?.path?.canonicalString?.();
    if (p) return String(p).split('/')[0];
  } catch { /* ignore */ }
  return '?';
}

function brake(label: string): void {
  const now = Date.now();
  recentWrites.push(now);
  while (recentWrites.length && now - recentWrites[0] > 60000) recentWrites.shift();
  if (recentWrites.length > WRITE_CALLS_PER_MINUTE) {
    roll();
    state.tripped = `Writes paused at ${new Date().toLocaleTimeString()}: ${recentWrites.length} write calls in a minute (last: ${label}).`;
    dirty = true;
    throw new Error('Too many writes in a minute - paused to protect the daily free limit.');
  }
}

export const addDoc: typeof fs.addDoc = ((ref: any, data: any) => {
  const l = labelOf(ref);
  try { brake(l); } catch (e) { return Promise.reject(e); }
  bump(state.writes, l, 1);
  return (fs.addDoc as any)(ref, data);
}) as any;

export const setDoc: typeof fs.setDoc = ((ref: any, ...rest: any[]) => {
  const l = labelOf(ref);
  try { brake(l); } catch (e) { return Promise.reject(e); }
  bump(state.writes, l, 1);
  return (fs.setDoc as any)(ref, ...rest);
}) as any;

export const updateDoc: typeof fs.updateDoc = ((ref: any, ...rest: any[]) => {
  const l = labelOf(ref);
  try { brake(l); } catch (e) { return Promise.reject(e); }
  bump(state.writes, l, 1);
  return (fs.updateDoc as any)(ref, ...rest);
}) as any;

export const deleteDoc: typeof fs.deleteDoc = ((ref: any) => {
  const l = labelOf(ref);
  bump(state.deletes, l, 1);
  return (fs.deleteDoc as any)(ref);
}) as any;

export const writeBatch: typeof fs.writeBatch = ((db: any) => {
  const batch: any = (fs.writeBatch as any)(db);
  const ops: { label: string; kind: 'w' | 'd' }[] = [];
  for (const [name, kind] of [['set', 'w'], ['update', 'w'], ['delete', 'd']] as const) {
    const orig = batch[name].bind(batch);
    batch[name] = (ref: any, ...rest: any[]) => {
      ops.push({ label: labelOf(ref), kind });
      return orig(ref, ...rest);
    };
  }
  const commit = batch.commit.bind(batch);
  batch.commit = () => {
    try { brake('batch'); } catch (e) { return Promise.reject(e); }
    for (const o of ops) bump(o.kind === 'w' ? state.writes : state.deletes, o.label, 1);
    return commit();
  };
  return batch;
}) as any;

export const getDocs: typeof fs.getDocs = (async (q: any) => {
  const snap: any = await (fs.getDocs as any)(q);
  if (!snap.metadata?.fromCache) bump(state.reads, labelOf(q), Math.max(1, snap.size ?? 0));
  return snap;
}) as any;

export const getDoc: typeof fs.getDoc = (async (ref: any) => {
  const snap: any = await (fs.getDoc as any)(ref);
  if (!snap.metadata?.fromCache) bump(state.reads, labelOf(ref), 1);
  return snap;
}) as any;

export const onSnapshot: typeof fs.onSnapshot = ((ref: any, ...args: any[]) => {
  const label = labelOf(ref);
  const i = args.findIndex((a) => typeof a === 'function');
  if (i >= 0) {
    const next = args[i];
    let first = true;
    args[i] = (snap: any) => {
      if (!snap.metadata?.fromCache) {
        const n = typeof snap.docChanges === 'function' ? snap.docChanges().length : 1;
        bump(state.reads, label, first ? Math.max(1, n) : n);
        first = false;
      }
      return next(snap);
    };
  }
  active[label] = (active[label] || 0) + 1;
  const unsub: () => void = (fs.onSnapshot as any)(ref, ...args);
  let closed = false;
  return () => {
    if (!closed) { closed = true; active[label] = Math.max(0, (active[label] || 1) - 1); }
    unsub();
  };
}) as any;

const sum = (t: Tally) => Object.values(t).reduce((a, b) => a + b, 0);

export interface MeterView {
  day: string; reads: number; writes: number; deletes: number; listeners: number;
  readsBy: Tally; writesBy: Tally; tripped: string; activeBy: Tally;
}

export function meterView(): MeterView {
  roll();
  return {
    day: state.day,
    reads: sum(state.reads), writes: sum(state.writes), deletes: sum(state.deletes),
    listeners: sum(active),
    readsBy: state.reads, writesBy: state.writes, tripped: state.tripped, activeBy: { ...active },
  };
}

export function resetMeterTrip(): void {
  state.tripped = '';
  recentWrites.length = 0;
  dirty = true;
}
