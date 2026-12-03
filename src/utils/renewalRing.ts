/** Numbers behind a document's countdown ring (no UI). */
import { startOfDay } from './todayLogic';

export type RingTone = 'expired' | 'urgent' | 'soon' | 'ok' | 'long' | 'none';

export interface RingInfo {
  daysLeft: number | null;
  /** 0..1 of the validity period still remaining (1 = brand new, 0 = expired). */
  fraction: number;
  tone: RingTone;
  /** Big text inside the ring, e.g. "12", "5mo", "2.4y", "!" */
  main: string;
  /** Small text under it, e.g. "days", "left", "expired" */
  sub: string;
}

const parse = (s?: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
};

export function expiryRing(expiryDate?: string, issueDate?: string, now: Date = new Date()): RingInfo {
  const exp = parse(expiryDate);
  if (!exp) return { daysLeft: null, fraction: 0, tone: 'none', main: '–', sub: 'no date' };
  const today = startOfDay(now);
  const daysLeft = Math.round((exp.getTime() - today.getTime()) / 86400000);
  const issue = parse(issueDate);
  const total = issue && exp > issue ? Math.round((exp.getTime() - issue.getTime()) / 86400000) : 365;
  const fraction = Math.max(0, Math.min(1, daysLeft / Math.max(total, 1)));

  if (daysLeft < 0) return { daysLeft, fraction: 0, tone: 'expired', main: '!', sub: 'expired' };
  const tone: RingTone = daysLeft <= 90 ? 'urgent' : daysLeft <= 365 ? 'soon' : daysLeft <= 1095 ? 'ok' : 'long';
  if (daysLeft <= 99) return { daysLeft, fraction, tone, main: String(daysLeft), sub: daysLeft === 1 ? 'day' : 'days' };
  if (daysLeft <= 365) return { daysLeft, fraction, tone, main: `${Math.round(daysLeft / 30.4)}mo`, sub: 'left' };
  return { daysLeft, fraction, tone, main: `${(daysLeft / 365.25).toFixed(1)}y`, sub: 'left' };
}

export const TONE_COLORS: Record<RingTone, { ring: string; track: string; text: string; chip: string }> = {
  expired: { ring: '#e11d48', track: '#ffe4e6', text: '#be123c', chip: 'bg-rose-100 text-rose-700' },
  urgent: { ring: '#f43f5e', track: '#ffe4e6', text: '#be123c', chip: 'bg-rose-50 text-rose-700' },
  soon: { ring: '#f59e0b', track: '#fef3c7', text: '#b45309', chip: 'bg-amber-50 text-amber-700' },
  ok: { ring: '#10b981', track: '#d1fae5', text: '#047857', chip: 'bg-emerald-50 text-emerald-700' },
  long: { ring: '#0ea5e9', track: '#e0f2fe', text: '#0369a1', chip: 'bg-sky-50 text-sky-700' },
  none: { ring: '#94a3b8', track: '#e2e8f0', text: '#64748b', chip: 'bg-slate-100 text-slate-600' },
};
