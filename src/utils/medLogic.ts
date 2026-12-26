/**
 * Medicines: the rules, with no database and no screen in them (so they can be tested).
 *
 * A medicine is a record with the times of day it is taken ("slots"). Changing its dose or timings starts a new
 * version (same groupId), so what happened in the past is never rewritten. What was actually taken lives in one
 * document per person per month, as a small map: `d05_<groupId>_<slot>: "08:15"`. That keeps reads and writes tiny.
 */

// ---------------------------------------------------------------- dates (plain 'YYYY-MM-DD' strings, local time)

const p2 = (n: number) => String(n).padStart(2, '0');
export const dayStr = (d: Date): string => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parseDay = (s: string): Date => { const [y, m, d] = s.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const addDays = (s: string, n: number): string => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); };
export const monthOf = (s: string): string => s.slice(0, 7);
export const weekdayOf = (s: string): number => parseDay(s).getDay(); // 0 = Sunday
export const minutesOfDay = (d: Date): number => d.getHours() * 60 + d.getMinutes();
export const clockStr = (d: Date): string => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  if (!isDay(from) || !isDay(to) || from > to) return out;
  for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (const d of daysBetween(from, to)) { const m = monthOf(d); if (out[out.length - 1] !== m) out.push(m); }
  return out;
}

const toMinutes = (hhmm: string): number => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const fmtClock = (mins: number): string => { const m = ((Math.round(mins) % 1440) + 1440) % 1440; const h = Math.floor(m / 60); return `${h % 12 || 12}:${p2(m % 60)} ${h < 12 ? 'am' : 'pm'}`; };
export const fmtHHMM = (hhmm: string): string => fmtClock(toMinutes(hhmm));

// ---------------------------------------------------------------- times of day

export interface Meals { b: string; l: string; d: string } // breakfast, lunch, dinner as 'HH:mm'
export const DEFAULT_MEALS: Meals = { b: '08:00', l: '13:00', d: '20:00' };

export interface SlotDef { id: string; label: string; builtin: boolean; after?: string }
export interface CustomSlot { id: string; label: string; after: string }
export interface MedSettings { meals: Meals; customSlots: CustomSlot[] }
export const DEFAULT_SETTINGS: MedSettings = { meals: DEFAULT_MEALS, customSlots: [] };

const BUILTIN: { id: string; label: string; meal: keyof Meals; offset: number }[] = [
  { id: 'empty', label: 'Empty stomach', meal: 'b', offset: -90 },
  { id: 'before_breakfast', label: 'Before breakfast', meal: 'b', offset: -20 },
  { id: 'after_breakfast', label: 'After breakfast', meal: 'b', offset: 30 },
  { id: 'before_lunch', label: 'Before lunch', meal: 'l', offset: -20 },
  { id: 'after_lunch', label: 'After lunch', meal: 'l', offset: 30 },
  { id: 'before_dinner', label: 'Before dinner', meal: 'd', offset: -20 },
  { id: 'after_dinner', label: 'After dinner', meal: 'd', offset: 30 },
];
export const BUILTIN_SLOTS: SlotDef[] = BUILTIN.map((s) => ({ id: s.id, label: s.label, builtin: true }));
export const MAX_CUSTOM_SLOTS = 12;
export const MAX_SLOT_LABEL = 28;
/** Things people often want under "Other". */
export const SLOT_SUGGESTIONS = ['At bedtime', 'Mid-morning', 'Evening', 'Early morning', 'With food', 'Afternoon'];

/** Every time of day in the order it happens: the built-in ones, with each custom one placed right after the one it follows. */
export function allSlots(custom: CustomSlot[] = []): SlotDef[] {
  const out: SlotDef[] = [...BUILTIN_SLOTS];
  const seen = new Set(out.map((s) => s.id));
  for (const c of custom) {
    if (!c || seen.has(c.id) || !c.label) continue;
    seen.add(c.id);
    let at = out.findIndex((s) => s.id === c.after);
    if (at < 0) at = out.length - 1;
    while (at + 1 < out.length && !out[at + 1].builtin && out[at + 1].after === c.after) at++; // after earlier custom slots of the same anchor
    out.splice(at + 1, 0, { id: c.id, label: c.label, builtin: false, after: c.after });
  }
  return out;
}

export const slotLabel = (id: string, custom: CustomSlot[] = []): string => allSlots(custom).find((s) => s.id === id)?.label || 'Other time';

/** Minutes after midnight when this time of day normally happens (customs sit 20 minutes after the one they follow). */
export function slotMinutes(id: string, s: MedSettings = DEFAULT_SETTINGS): number {
  const b = BUILTIN.find((x) => x.id === id);
  if (b) return toMinutes(s.meals[b.meal] || DEFAULT_MEALS[b.meal]) + b.offset;
  const order = allSlots(s.customSlots);
  const idx = order.findIndex((x) => x.id === id);
  if (idx < 0) return toMinutes(s.meals.d) + 90;
  let k = 0, j = idx;
  while (j > 0 && !order[j].builtin) { j--; k++; }
  return slotMinutes(order[j].id, s) + 20 * k;
}

// ---------------------------------------------------------------- people and medicines

export type Gender = 'M' | 'F';
export interface Person { id: string; name: string; emoji?: string; color?: string; archived?: boolean; age?: number; ageOn?: string; gender?: Gender }

/** The age to show on a given day: the age that was typed in, plus the whole years since the day it was typed. */
export function ageOnDay(p: { age?: number; ageOn?: string }, day: string): number | null {
  if (p.age === undefined || p.age === null || !Number.isFinite(p.age) || p.age < 0) return null;
  if (!p.ageOn || !/^\d{4}-\d{2}-\d{2}$/.test(p.ageOn) || day <= p.ageOn) return Math.floor(p.age);
  let years = Number(day.slice(0, 4)) - Number(p.ageOn.slice(0, 4));
  if (day.slice(5) < p.ageOn.slice(5)) years--;
  return Math.floor(p.age) + Math.max(0, years);
}

export interface Med {
  id: string;
  groupId: string; // the same for every version of one medicine
  personId: string;
  name: string;
  kind?: string; // type of medication: MED_KINDS id (tab, cap, inj...)
  dose: string; // the dose as words, e.g. "500 mg" or "1 tablet" (made from unit + amount; older medicines only have this)
  unit?: string; // MED_UNITS id
  amount?: string; // how much of the unit, e.g. "500", "½", "2.5"
  slots: string[];
  days?: number[]; // 0 = Sunday ... 6; none = every day
  since: string; // first day (inclusive)
  until?: string; // last day (inclusive); none = still taken
  note?: string;
}

// ---------------------------------------------------------------- type of medication, dose unit and amount

export interface MedKind { id: string; label: string; abbr: string; unit: string }
/** Types of medication, with the short form used on prescriptions and the unit that usually goes with it. */
export const MED_KINDS: MedKind[] = [
  { id: 'tab', label: 'Tablet', abbr: 'Tab', unit: 'tablet' },
  { id: 'cap', label: 'Capsule', abbr: 'Cap', unit: 'capsule' },
  { id: 'syp', label: 'Syrup / liquid', abbr: 'Syp', unit: 'ml' },
  { id: 'inj', label: 'Injection', abbr: 'Inj', unit: 'unit' },
  { id: 'neb', label: 'Nebulizer', abbr: 'Neb', unit: 'ml' },
  { id: 'inh', label: 'Inhaler', abbr: 'Inh', unit: 'puff' },
  { id: 'eye', label: 'Eye drops', abbr: 'Eye drops', unit: 'drop' },
  { id: 'ear', label: 'Ear drops', abbr: 'Ear drops', unit: 'drop' },
  { id: 'nasal', label: 'Nasal drops / spray', abbr: 'Nasal', unit: 'spray' },
  { id: 'drops', label: 'Oral drops', abbr: 'Drops', unit: 'drop' },
  { id: 'oint', label: 'Cream / ointment', abbr: 'Oint', unit: 'application' },
  { id: 'gel', label: 'Gel', abbr: 'Gel', unit: 'application' },
  { id: 'pwd', label: 'Powder / sachet', abbr: 'Pwd', unit: 'sachet' },
  { id: 'patch', label: 'Patch', abbr: 'Patch', unit: 'patch' },
  { id: 'supp', label: 'Suppository', abbr: 'Supp', unit: 'suppository' },
  { id: 'other', label: 'Other', abbr: '', unit: 'tablet' },
];
export const kindOf = (id?: string): MedKind | undefined => MED_KINDS.find((k) => k.id === id);

export interface MedUnit { id: string; label: string; plural?: string; short?: string }
/** Units a dose can be given in. `plural` is used when the amount is more than one; no plural = the word never changes (mg, ml). */
export const MED_UNITS: MedUnit[] = [
  { id: 'mg', label: 'mg' },
  { id: 'mcg', label: 'mcg' },
  { id: 'g', label: 'g' },
  { id: 'ml', label: 'ml' },
  { id: 'unit', label: 'unit', plural: 'units' },
  { id: 'tablet', label: 'tablet', plural: 'tablets' },
  { id: 'capsule', label: 'capsule', plural: 'capsules' },
  { id: 'drop', label: 'drop', plural: 'drops' },
  { id: 'puff', label: 'puff', plural: 'puffs' },
  { id: 'spray', label: 'spray', plural: 'sprays' },
  { id: 'tsp', label: 'tsp' },
  { id: 'tbsp', label: 'tbsp' },
  { id: 'sachet', label: 'sachet', plural: 'sachets' },
  { id: 'patch', label: 'patch', plural: 'patches' },
  { id: 'application', label: 'application', plural: 'applications' },
  { id: 'suppository', label: 'suppository', plural: 'suppositories' },
];
export const unitOf = (id?: string): MedUnit | undefined => MED_UNITS.find((u) => u.id === id);

/** Handy amounts to tap for each unit. */
export const AMOUNT_CHIPS: Record<string, string[]> = {
  mg: ['2.5', '5', '10', '20', '25', '40', '50', '75', '100', '250', '500', '1000'],
  mcg: ['25', '50', '75', '100', '125', '150', '200', '500'],
  g: ['0.5', '1', '2', '5', '10'],
  ml: ['2.5', '5', '10', '15', '20'],
  unit: ['4', '6', '8', '10', '12', '16', '20', '30'],
  tablet: ['¼', '½', '1', '1½', '2', '3', '4'],
  capsule: ['1', '2', '3', '4'],
  drop: ['1', '2', '3', '4', '5'],
  puff: ['1', '2', '3', '4'],
  spray: ['1', '2', '3'],
  tsp: ['½', '1', '2'],
  tbsp: ['½', '1', '2'],
  sachet: ['½', '1', '2'],
  patch: ['1'],
  application: ['1', '2'],
  suppository: ['1'],
};

const FRACTIONS: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
/** "½", "1/2", "1 1/2", "1½", "2.5", "2,5" -> a number; anything else (or zero, or huge) -> null. */
export function parseAmount(raw: string): number | null {
  let t = (raw || '').trim().replace(',', '.');
  if (!t) return null;
  let total = 0;
  for (const [ch, v] of Object.entries(FRACTIONS)) if (t.includes(ch)) { total += v; t = t.replace(ch, ' ').trim(); }
  const parts = t.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    const f = part.match(/^(\d+)\/(\d+)$/);
    if (f) { if (Number(f[2]) === 0) return null; total += Number(f[1]) / Number(f[2]); continue; }
    if (!/^\d*\.?\d+$/.test(part)) return null;
    total += Number(part);
  }
  return total > 0 && total <= 100000 ? total : null;
}

/** A number as it reads best: 0.5 -> "½", 1.5 -> "1½", 2.5 mg stays "2.5" (decimals are clearer for mg/ml). */
export function fmtAmount(n: number, unit?: string): string {
  const whole = Math.floor(n + 1e-9);
  const frac = Math.round((n - whole) * 100) / 100;
  const words: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };
  const countable = !unit || ['tablet', 'capsule', 'tsp', 'tbsp', 'sachet'].includes(unit);
  if (countable && words[String(frac)]) return `${whole || ''}${words[String(frac)]}`;
  return String(Math.round(n * 1000) / 1000);
}

/** The words for a dose: composeDose('mg', '500') = "500 mg", composeDose('tablet', '2') = "2 tablets". */
export function composeDose(unit: string, amount: string): string {
  const u = unitOf(unit);
  const n = parseAmount(amount);
  if (!u || n === null) return '';
  const shown = fmtAmount(n, unit);
  return `${shown} ${n > 1 && u.plural ? u.plural : u.label}`.slice(0, MAX_DOSE);
}

/** Reads an older free-text dose ("500mg", "1 tablet", "½ tab") back into a unit and an amount, or null if it cannot. */
export function parseDose(dose: string): { unit: string; amount: string } | null {
  const m = (dose || '').trim().toLowerCase().match(/^([\d.,/\s¼½¾⅓⅔]+?)\s*([a-z]+)\.?$/);
  if (!m) return null;
  const n = parseAmount(m[1]);
  if (n === null) return null;
  const word = m[2];
  const alias: Record<string, string> = { tab: 'tablet', tabs: 'tablet', cap: 'capsule', caps: 'capsule', iu: 'unit', units: 'unit', u: 'unit', teaspoon: 'tsp', teaspoons: 'tsp', tablespoon: 'tbsp', tablespoons: 'tbsp', gm: 'g', gram: 'g', grams: 'g', milligram: 'mg', milligrams: 'mg', microgram: 'mcg', micrograms: 'mcg', mcgs: 'mcg', mgs: 'mg', mls: 'ml' };
  const unit = unitOf(alias[word] || word)?.id || MED_UNITS.find((u) => u.plural === word)?.id;
  return unit ? { unit, amount: fmtAmount(n, unit) } : null;
}

/** The name as written on a prescription: "Tab Metformin", "Inj Insulin". */
export const medTitle = (m: { name: string; kind?: string }): string => {
  const abbr = kindOf(m.kind)?.abbr;
  return abbr ? `${abbr} ${m.name}` : m.name;
};

export const MAX_NAME = 60;
export const MAX_DOSE = 40;
export const MAX_NOTE_LEN = 200;

export function activeOn(m: Med, day: string): boolean {
  if (day < m.since) return false;
  if (m.until && day > m.until) return false;
  if (m.days && m.days.length > 0 && m.days.length < 7 && !m.days.includes(weekdayOf(day))) return false;
  return true;
}

export const isCurrent = (m: Med, today: string): boolean => !m.until || (m.until >= today && m.until >= m.since);

export interface EditPatch { since?: string; effective?: string; name?: string; kind?: string; unit?: string; amount?: string; dose?: string; slots?: string[]; days?: number[]; note?: string; until?: string | null }

const sameSet = (a: (string | number)[] = [], b: (string | number)[] = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const normDays = (d?: number[]) => (d && d.length && d.length < 7 ? [...d].sort() : []);

/**
 * What saving an edit should do. A rename or a note can be changed in place. A different dose, timings or days starts a new
 * version from today and ends the old one yesterday, so the past stays exactly as it was.
 */
export function planEdit(old: Med, patch: EditPatch, today: string):
  | { kind: 'inplace'; update: Partial<Med> }
  | { kind: 'version'; closeId: string; closeUntil: string; create: Omit<Med, 'id'> } {
  const start = patch.effective || today; // the day a new dose / timing starts: today unless the person picked another
  const next = {
    name: (patch.name ?? old.name).trim().slice(0, MAX_NAME),
    dose: (patch.dose ?? old.dose).trim().slice(0, MAX_DOSE),
    kind: patch.kind ?? old.kind,
    unit: patch.unit ?? old.unit,
    amount: patch.amount ?? old.amount,
    slots: patch.slots ?? old.slots,
    days: patch.days ?? old.days,
    note: (patch.note ?? old.note ?? '').trim().slice(0, MAX_NOTE_LEN),
  };
  const timingChanged = next.dose !== old.dose || !sameSet(next.slots, old.slots) || !sameSet(normDays(next.days), normDays(old.days));
  const extra = (o: { kind?: string; unit?: string; amount?: string }) => {
    const r: { kind?: string; unit?: string; amount?: string } = {};
    if (o.kind) r.kind = o.kind;
    if (o.unit) r.unit = o.unit;
    if (o.amount) r.amount = o.amount;
    return r;
  };
  if (!timingChanged || old.since >= start) {
    const update: Partial<Med> = { name: next.name, dose: next.dose, ...extra(next), kind: next.kind || '', slots: next.slots, days: normDays(next.days), note: next.note };
    return { kind: 'inplace', update };
  }
  return {
    kind: 'version',
    closeId: old.id,
    closeUntil: addDays(start, -1),
    create: { groupId: old.groupId, personId: old.personId, name: next.name, dose: next.dose, ...extra(next), slots: next.slots, days: normDays(next.days), note: next.note, since: start },
  };
}

/** Which version of a medicine to show in the list: the one in force today, else the next one to start, else the last one that ran. */
export function pickVersion(versions: Med[], today: string): Med {
  const live = versions.filter((m) => isCurrent(m, today));
  const now = live.filter((m) => m.since <= today).sort((a, b) => b.since.localeCompare(a.since))[0];
  if (now) return now;
  const next = live.sort((a, b) => a.since.localeCompare(b.since))[0];
  if (next) return next;
  return [...versions].sort((a, b) => (b.until || b.since).localeCompare(a.until || a.since))[0];
}

/** A change already planned for a later day (a version of the same medicine that starts after this one), if any. */
export function laterVersion(versions: Med[], med: Med): Med | undefined {
  return versions.filter((m) => m.groupId === med.groupId && m.id !== med.id && m.since > med.since && (!m.until || m.until >= m.since)).sort((a, b) => a.since.localeCompare(b.since))[0];
}

/** Stopping keeps every record; the medicine just stops appearing from today. */
export const stopUntil = (today: string): string => addDays(today, -1);

// ---------------------------------------------------------------- what was taken

/** One month of ticks for one person: key -> the time of day it was marked, like "08:15". */
export type Entries = Record<string, string>;
export type MonthLogs = Record<string, Entries>; // 'YYYY-MM' -> entries

export const entryKey = (day: string, groupId: string, slot: string): string => `d${day.slice(8, 10)}_${groupId}_${slot}`;
export const monthDocId = (personId: string, month: string): string => `${personId}_${month}`;

export function parseKey(key: string): { dd: string; groupId: string; slot: string } | null {
  const m = /^d(\d{2})_([A-Za-z0-9]+)_(.+)$/.exec(key);
  return m ? { dd: m[1], groupId: m[2], slot: m[3] } : null;
}

export const takenAt = (logs: MonthLogs, day: string, groupId: string, slot: string): string | undefined =>
  logs[monthOf(day)]?.[entryKey(day, groupId, slot)];

export interface Dose { med: Med; slot: string }

/** Every dose due on a day, for the medicines that are active that day. */
export function dosesOn(meds: Med[], day: string): Dose[] {
  const out: Dose[] = [];
  for (const m of meds) {
    if (!activeOn(m, day)) continue;
    for (const slot of new Set(m.slots)) out.push({ med: m, slot });
  }
  return out;
}

export type Status = 'taken' | 'due' | 'missed' | 'later';
export const DUE_BEFORE = 60; // minutes before its usual time a dose counts as "due now"
export const MISSED_AFTER = 150; // minutes after its usual time before it counts as missed

export function statusOf(slot: string, day: string, now: Date, settings: MedSettings, taken: boolean): Status {
  if (taken) return 'taken';
  const today = dayStr(now);
  if (day < today) return 'missed';
  if (day > today) return 'later';
  const at = slotMinutes(slot, settings);
  const n = minutesOfDay(now);
  if (n > at + MISSED_AFTER) return 'missed';
  if (n >= at - DUE_BEFORE) return 'due';
  return 'later';
}

export interface SlotGroup {
  slot: SlotDef;
  minutes: number;
  items: { med: Med; status: Status; takenAt?: string }[];
  counts: Record<Status, number>;
}

/** The day laid out by time of day, in order, with each medicine's state. */
export function planDay(meds: Med[], day: string, now: Date, settings: MedSettings, logs: MonthLogs): SlotGroup[] {
  const doses = dosesOn(meds, day);
  const order = allSlots(settings.customSlots);
  const groups: SlotGroup[] = [];
  for (const slot of order) {
    const mine = doses.filter((d) => d.slot === slot.id);
    if (!mine.length) continue;
    const items = mine
      .map((d) => {
        const at = takenAt(logs, day, d.med.groupId, d.slot);
        return { med: d.med, status: statusOf(d.slot, day, now, settings, at !== undefined), takenAt: at };
      })
      .sort((a, b) => a.med.name.localeCompare(b.med.name));
    const counts: Record<Status, number> = { taken: 0, due: 0, missed: 0, later: 0 };
    for (const i of items) counts[i.status]++;
    groups.push({ slot, minutes: slotMinutes(slot.id, settings), items, counts });
  }
  // doses whose time of day no longer exists still must show up
  const known = new Set(order.map((s) => s.id));
  const strays = doses.filter((d) => !known.has(d.slot));
  if (strays.length) {
    const counts: Record<Status, number> = { taken: 0, due: 0, missed: 0, later: 0 };
    const items = strays.map((d) => {
      const at = takenAt(logs, day, d.med.groupId, d.slot);
      const status = statusOf(d.slot, day, now, settings, at !== undefined);
      counts[status]++;
      return { med: d.med, status, takenAt: at };
    });
    groups.push({ slot: { id: 'other', label: 'Other time', builtin: false }, minutes: 24 * 60, items, counts });
  }
  return groups;
}

export interface DayTotals { total: number; taken: number; due: number; missed: number; later: number }
export function totalsOf(groups: SlotGroup[]): DayTotals {
  const t: DayTotals = { total: 0, taken: 0, due: 0, missed: 0, later: 0 };
  for (const g of groups) { t.total += g.items.length; t.taken += g.counts.taken; t.due += g.counts.due; t.missed += g.counts.missed; t.later += g.counts.later; }
  return t;
}

/** The group a person should look at first: the first with something due, else the first with something pending, else none. */
export function focusSlot(groups: SlotGroup[]): string | null {
  const due = groups.find((g) => g.counts.due > 0);
  if (due) return due.slot.id;
  const missed = groups.find((g) => g.counts.missed > 0);
  if (missed) return missed.slot.id;
  const later = groups.find((g) => g.counts.later > 0);
  return later ? later.slot.id : null;
}

// ---------------------------------------------------------------- report

export interface ReportRow { day: string; groupId: string; name: string; dose: string; slot: string; slotLabel: string; status: Status | 'extra'; at?: string }
export interface MedSummary { groupId: string; name: string; dose: string; scheduled: number; taken: number; missed: number; pending: number; percent: number | null }
export interface Report { from: string; to: string; through: string; rows: ReportRow[]; perMed: MedSummary[]; totals: { scheduled: number; taken: number; missed: number; pending: number; percent: number | null } }

const pct = (taken: number, missed: number): number | null => (taken + missed > 0 ? Math.round((taken / (taken + missed)) * 100) : null);

/** What each medicine's schedule was on a day, and what was taken, between two dates. History uses the version in force on that day. */
export function buildReport(meds: Med[], logs: MonthLogs, from: string, to: string, now: Date, settings: MedSettings): Report {
  const rows: ReportRow[] = [];
  const latest = new Map<string, Med>();
  for (const m of meds) {
    const cur = latest.get(m.groupId);
    if (!cur || m.since > cur.since) latest.set(m.groupId, m);
  }
  const today = dayStr(now);
  const last = to > today ? today : to;
  for (const day of daysBetween(from, last)) {
    const shown = new Set<string>();
    for (const d of dosesOn(meds, day)) {
      const key = `${d.med.groupId}|${d.slot}`;
      if (shown.has(key)) continue;
      shown.add(key);
      const at = takenAt(logs, day, d.med.groupId, d.slot);
      rows.push({ day, groupId: d.med.groupId, name: medTitle(d.med), dose: d.med.dose, slot: d.slot, slotLabel: slotLabel(d.slot, settings.customSlots), status: statusOf(d.slot, day, now, settings, at !== undefined), at });
    }
    // marked as taken although it was not in the schedule that day (an old version, a stopped medicine): still counts
    const entries = logs[monthOf(day)] || {};
    for (const k of Object.keys(entries)) {
      const p = parseKey(k);
      if (!p || p.dd !== day.slice(8, 10) || shown.has(`${p.groupId}|${p.slot}`)) continue;
      const m = latest.get(p.groupId);
      shown.add(`${p.groupId}|${p.slot}`);
      rows.push({ day, groupId: p.groupId, name: m ? medTitle(m) : 'Removed medicine', dose: m?.dose || '', slot: p.slot, slotLabel: slotLabel(p.slot, settings.customSlots), status: 'extra', at: entries[k] });
    }
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || slotMinutes(a.slot, settings) - slotMinutes(b.slot, settings) || a.name.localeCompare(b.name));
  const per = new Map<string, MedSummary>();
  for (const r of rows) {
    let s = per.get(r.groupId);
    if (!s) { const m = latest.get(r.groupId); s = { groupId: r.groupId, name: m ? medTitle(m) : r.name, dose: m?.dose || r.dose, scheduled: 0, taken: 0, missed: 0, pending: 0, percent: null }; per.set(r.groupId, s); }
    s.scheduled++;
    if (r.status === 'taken' || r.status === 'extra') s.taken++;
    else if (r.status === 'missed') s.missed++;
    else s.pending++;
  }
  const perMed = [...per.values()].map((s) => ({ ...s, percent: pct(s.taken, s.missed) })).sort((a, b) => a.name.localeCompare(b.name));
  const totals = perMed.reduce((t, s) => ({ scheduled: t.scheduled + s.scheduled, taken: t.taken + s.taken, missed: t.missed + s.missed, pending: t.pending + s.pending, percent: null as number | null }), { scheduled: 0, taken: 0, missed: 0, pending: 0, percent: null as number | null });
  totals.percent = pct(totals.taken, totals.missed);
  return { from, to, through: last, rows, perMed, totals };
}

const q = (v: string) => `"${String(v).replace(/"/g, '""')}"`;

// ---------------------------------------------------------------- the report as a sheet

export type CellKind = 'name' | 'period' | 'med' | 'sub' | 'date' | 'day' | 'tick' | 'cross' | 'blank' | 'foot' | 'footlabel';
export interface SheetCell { v: string; kind: CellKind }
export interface Sheet {
  rows: SheetCell[][];
  merges: { r1: number; c1: number; r2: number; c2: number }[]; // 0-based, inclusive
  widths: number[];
  freezeRows: number;
  freezeCols: number;
}

export const TICK = '✓';
export const CROSS = '✗';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "05 Dec 2026": two-digit day, for the printed report. */
export const pdfDate = (s: string): string => `${s.slice(8, 10)} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;

/** Short codes for the timings in the printed report: ES, BB, AB, BL, AL, BD, AD, and three letters for the person's own. */
export function slotCodes(customSlots: CustomSlot[]): Record<string, string> {
  const codes: Record<string, string> = { empty: 'ES', before_breakfast: 'BB', after_breakfast: 'AB', before_lunch: 'BL', after_lunch: 'AL', before_dinner: 'BD', after_dinner: 'AD' };
  const used = new Set(Object.values(codes));
  for (const c of customSlots) {
    const letters = c.label.toUpperCase().replace(/[^A-Z0-9]/g, '');
    let code = letters.slice(0, 3) || 'OT';
    let n = 2;
    while (used.has(code)) code = `${(letters.slice(0, 2) || 'OT')}${n++}`;
    used.add(code); codes[c.id] = code;
  }
  return codes;
}

/** "24 Dec 2026", the same in every language so a shared sheet reads the same everywhere. */
export const sheetDate = (s: string): string => `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;

/**
 * The report laid out like a register. Row 1: the person's name (A1), the period (B1), then each medicine's name and dose spread over
 * its timings. Row 2: "Date", "Day", then the timing under each medicine (After breakfast, After dinner...). Then one row per
 * date with only a tick (taken) or a cross (missed). A dose that was not due, or is still to come, is left empty.
 */
export function reportSheet(personName: string, r: Report, settings: MedSettings): Sheet {
  const order = allSlots(settings.customSlots).map((x) => x.id);
  const rank = (slot: string) => { const i = order.indexOf(slot); return i < 0 ? order.length : i; };

  // columns: medicines by name, each with the timings it had in this period (in order of the day)
  const groups: { groupId: string; name: string; doses: string[]; slots: string[]; labels: Record<string, string> }[] = [];
  for (const m of r.perMed) {
    const mine = r.rows.filter((x) => x.groupId === m.groupId);
    const doses: string[] = [];
    for (const x of mine) if (x.dose && !doses.includes(x.dose)) doses.push(x.dose);
    const slots = [...new Set(mine.map((x) => x.slot))].sort((a, b) => rank(a) - rank(b) || slotMinutes(a, settings) - slotMinutes(b, settings));
    const labels: Record<string, string> = {};
    for (const x of mine) labels[x.slot] = x.slotLabel;
    groups.push({ groupId: m.groupId, name: m.name, doses: doses.length ? doses : [m.dose].filter(Boolean), slots, labels });
  }
  const cols = groups.flatMap((g) => g.slots.map((slot) => ({ g, slot })));
  const cell = (v: string, kind: CellKind): SheetCell => ({ v, kind });

  const row1: SheetCell[] = [cell(personName, 'name'), cell(`${sheetDate(r.from)}\nto ${sheetDate(r.to)}`, 'period')];
  const row2: SheetCell[] = [cell('Date', 'sub'), cell('Day', 'sub')];
  const merges: Sheet['merges'] = [];
  let c = 2;
  for (const g of groups) {
    const head = `${g.name}${g.doses.length ? `\n${g.doses.join(' → ')}` : ''}`;
    g.slots.forEach((slot, i) => { row1.push(cell(i === 0 ? head : '', 'med')); row2.push(cell(g.labels[slot] || slotLabel(slot, settings.customSlots), 'sub')); });
    if (g.slots.length > 1) merges.push({ r1: 0, c1: c, r2: 0, c2: c + g.slots.length - 1 });
    c += g.slots.length;
  }

  const byKey = new Map<string, ReportRow['status']>();
  for (const x of r.rows) byKey.set(`${x.day}|${x.groupId}|${x.slot}`, x.status);
  const body: SheetCell[][] = [];
  const taken = cols.map(() => 0), missed = cols.map(() => 0);
  for (const day of daysBetween(r.from, r.through < r.to ? r.through : r.to)) {
    const line: SheetCell[] = [cell(sheetDate(day), 'date'), cell(WEEK[weekdayOf(day)], 'day')];
    cols.forEach((col, i) => {
      const st = byKey.get(`${day}|${col.g.groupId}|${col.slot}`);
      if (st === 'taken' || st === 'extra') { line.push(cell(TICK, 'tick')); taken[i]++; }
      else if (st === 'missed') { line.push(cell(CROSS, 'cross')); missed[i]++; }
      else line.push(cell('', 'blank'));
    });
    body.push(line);
  }
  const foot = (label: string, n: number[]): SheetCell[] => [cell(label, 'footlabel'), cell('', 'footlabel'), ...n.map((x) => cell(String(x), 'foot'))];
  const rows = [row1, row2, ...body];
  if (body.length && cols.length) rows.push(foot('Taken', taken), foot('Missed', missed));
  const widths = [15, 14, ...cols.map(() => 15)];
  return { rows, merges, widths, freezeRows: 2, freezeCols: 2 };
}

/** The same sheet as comma-separated text (merged headers are repeated so every column still says which medicine it is). */
export function sheetCsv(sh: Sheet): string {
  const spans = new Map<number, string>();
  for (const m of sh.merges) for (let c = m.c1 + 1; c <= m.c2; c++) spans.set(c, sh.rows[m.r1][m.c1].v);
  const out = sh.rows.map((row, r) => row.map((x, c) => q(r === 0 && spans.has(c) ? spans.get(c)! : x.v)).join(','));
  return '\uFEFF' + out.join('\n') + '\n';
}

export const fmtDayLong = (s: string): string => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** A plain-text report that reads well when shared in a message or printed. */
export function reportText(personName: string, r: Report): string {
  const out: string[] = [];
  out.push(`Medicine report for ${personName}`);
  out.push(`${fmtDayLong(r.from)} to ${fmtDayLong(r.to)}`);
  out.push('');
  const t = r.totals;
  out.push(`Taken ${t.taken} of ${t.taken + t.missed} doses that were due${t.percent !== null ? ` (${t.percent}%)` : ''}. Missed ${t.missed}.`);
  out.push('');
  out.push('By medicine');
  for (const m of r.perMed) out.push(`- ${m.name}${m.dose ? ` (${m.dose})` : ''}: taken ${m.taken}, missed ${m.missed}${m.percent !== null ? `, ${m.percent}%` : ''}`);
  out.push('');
  out.push('Day by day');
  let day = '';
  for (const x of r.rows) {
    if (x.day !== day) { day = x.day; out.push(''); out.push(fmtDayLong(day)); }
    const state = x.status === 'taken' || x.status === 'extra' ? `taken${x.at ? ` at ${fmtHHMM(x.at)}` : ''}` : x.status === 'missed' ? 'MISSED' : 'pending';
    out.push(`  ${x.slotLabel}: ${x.name}${x.dose ? ` (${x.dose})` : ''} - ${state}`);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- small helpers for screens

export const PERSON_COLORS = ['sky', 'emerald', 'amber', 'rose', 'violet', 'teal', 'orange'] as const;
export const PERSON_EMOJI = ['👵', '👴', '👩', '👨', '🧑', '🧓', '👧', '👦'];

export function cleanName(s: string, max = MAX_NAME): string { return s.replace(/\s+/g, ' ').trim().slice(0, max); }

/** Names already used for medicines, to suggest while typing (most used first). */
export function suggestMedNames(meds: Med[], typed: string, limit = 6): string[] {
  const t = typed.trim().toLowerCase();
  const count = new Map<string, { name: string; n: number }>();
  for (const m of meds) { const k = m.name.toLowerCase(); const c = count.get(k); if (c) c.n++; else count.set(k, { name: m.name, n: 1 }); }
  return [...count.values()].filter((c) => (!t || c.name.toLowerCase().includes(t)) && c.name.toLowerCase() !== t).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, limit).map((c) => c.name);
}

/** True when any current medicine of any person still uses this custom time of day (so it must not be removed). */
export const slotInUse = (meds: Med[], slotId: string, today: string): boolean => meds.some((m) => isCurrent(m, today) && m.slots.includes(slotId));
