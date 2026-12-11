/**
 * One date format for everything vehicle-related.
 *
 * New entries store an ISO timestamp (2026-12-11T09:30:00.000Z). Older entries hold whatever the phone's locale
 * printed ("11/12/2026, 3:00:12 pm"), a sheet date ("2022-03-22 14:05:00") or a plain day; parseStamp reads all of them.
 */
import { parseSheetDate } from './sheetMigration';

export function parseStamp(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') { const d = new Date(v); return isNaN(d.getTime()) ? null : d; }
  if (typeof v === 'object' && typeof (v as any).toDate === 'function') {
    try { const d = (v as any).toDate(); return d instanceof Date && !isNaN(d.getTime()) ? d : null; } catch { return null; }
  }
  const s = String(v).trim();
  if (!s) return null;
  // ISO with a zone (or Z): the platform parser is exact
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) { const d = new Date(s); return isNaN(d.getTime()) ? null : d; }
  const m = parseSheetDate(s);
  if (m) {
    let [hh, mm, ss] = m.time.split(':').map(Number);
    const ampm = /\b(am|pm)\b/i.exec(s);
    if (ampm && m.hasTime) {
      const pm = ampm[1].toLowerCase() === 'pm';
      if (pm && hh < 12) hh += 12;
      if (!pm && hh === 12) hh = 0;
    }
    const [y, mo, d] = m.date.split('-').map(Number);
    return new Date(y, mo - 1, d, hh || 0, mm || 0, ss || 0);
  }
  // month-first fallback ("12/31/2026, 3:00:00 PM")
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i.exec(s);
  if (us) {
    let hh = +(us[4] || 0);
    if (us[7]) { const pm = us[7].toLowerCase() === 'pm'; if (pm && hh < 12) hh += 12; if (!pm && hh === 12) hh = 0; }
    const d = new Date(+us[3], +us[1] - 1, +us[2], hh, +(us[5] || 0), +(us[6] || 0));
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export const toIso = (d: Date = new Date()): string => d.toISOString();

/** Milliseconds for sorting; entries with an unreadable date sort first. */
export const stampMs = (v: unknown): number => parseStamp(v)?.getTime() ?? 0;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 11 Dec 2026 */
export function fmtDay(v: unknown): string {
  const d = parseStamp(v);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '–';
}

/** yyyy-MM-dd in local time (what a date input shows) */
export function dayKey(v: unknown): string {
  const d = parseStamp(v);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A date-input value (yyyy-MM-dd) plus the current clock time, as an ISO timestamp. */
export function isoFromDay(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).toISOString();
}
