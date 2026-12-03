/**
 * Decides which phone reminders should exist. Pure logic (no plugin, no database), so it can be tested.
 *   - Documents (renewals, incl. vehicle papers): 30, 7, 1 days before and on the expiry day, at 9:00.
 *   - Tasks with a due date/time: at the due time (date-only tasks at 9:00). Daily habits are skipped to avoid noise.
 */
import type { Task, Renewal } from '../types';
import { isDailyHabit, toDate } from './todayLogic';

export interface PlannedReminder {
  /** Stable key, e.g. "ren:abc:7" or "task:xyz". */
  key: string;
  /** Stable 31-bit id derived from the key (what the OS needs). */
  id: number;
  title: string;
  body: string;
  at: Date;
}

export const RENEWAL_OFFSETS_DAYS = [30, 7, 1, 0];
export const MAX_SCHEDULED = 60; // iOS keeps at most 64 pending notifications
export const HORIZON_DAYS = 90;
export const REMINDER_HOUR = 9;

export function stableId(key: string): number {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return (h % 2147483646) + 1;
}

const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function planReminders(input: { tasks: Task[]; renewals: Renewal[]; now?: Date }): PlannedReminder[] {
  const now = input.now ?? new Date();
  const horizon = now.getTime() + HORIZON_DAYS * 86400000;
  const out: PlannedReminder[] = [];
  const add = (key: string, title: string, body: string, at: Date) => {
    if (at.getTime() <= now.getTime() || at.getTime() > horizon) return;
    out.push({ key, id: stableId(key), title, body, at });
  };

  for (const r of input.renewals) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.expiryDate || '');
    if (!m) continue;
    const expiry = new Date(+m[1], +m[2] - 1, +m[3]);
    for (const off of RENEWAL_OFFSETS_DAYS) {
      const at = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate() - off, REMINDER_HOUR, 0);
      const body =
        off === 0 ? `Expires today (${fmtDate(expiry)}).`
        : off === 1 ? `Expires tomorrow (${fmtDate(expiry)}).`
        : `Expires in ${off} days (${fmtDate(expiry)}).`;
      add(`ren:${r.id}:${off}`, `Renew: ${r.title}`, body, at);
    }
  }

  for (const t of input.tasks) {
    if (t.deleted || t.status === 'completed') continue;
    if (isDailyHabit(t)) continue;
    const due = toDate(t.dueDate);
    if (!due) continue;
    const at = new Date(due);
    if (at.getHours() === 0 && at.getMinutes() === 0) at.setHours(REMINDER_HOUR, 0, 0, 0);
    add(`task:${t.id}`, t.title, 'Due now', at);
  }

  out.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out.slice(0, MAX_SCHEDULED);
}
