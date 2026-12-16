import { Task, TaskType } from '../types';

/** The frequency bar of the Tasks tab, reused by Routines so both pages group tasks the same way. */
export type FreqTab = 'all' | 'one-time' | 'count' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'custom';

export const FREQ_TABS: { id: FreqTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'one-time', label: 'One-time' },
  { id: 'count', label: 'Measurable' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'half-yearly', label: 'Half-yearly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'custom', label: 'Custom' },
];

export const isDailyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
  const rec = t.recurrence;
  if (rec.type === 'interval') {
    if (rec.unit === 'days' && (rec.interval || 1) < 7) return true;
    if (rec.unit === 'weeks' && (rec.interval || 1) < 1) return true;
  }
  if (rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1) return true;
  return false;
};

const isWeeklyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence || isDailyTask(t)) return false;
  const rec = t.recurrence;
  return rec.type === 'weekly' || (rec.type === 'interval' && rec.unit === 'weeks') || (rec.type === 'interval' && rec.unit === 'days' && rec.interval === 7);
};

const isMonthlyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence || isDailyTask(t) || isWeeklyTask(t)) return false;
  const rec = t.recurrence;
  return (rec.type === 'interval' && rec.unit === 'months' && rec.interval === 1) || rec.type === 'end-of-month' || rec.type === 'monthly-relative';
};

const isQuarterlyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence || isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t)) return false;
  const rec = t.recurrence;
  return rec.type === 'interval' && (
    (rec.unit === 'months' && rec.interval === 3) ||
    (rec.unit === 'years' && rec.interval === 0.25) ||
    (rec.unit === 'days' && (rec.interval === 90 || rec.interval === 91))
  );
};

const isHalfYearlyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence || isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t) || isQuarterlyTask(t)) return false;
  const rec = t.recurrence;
  return rec.type === 'interval' && (
    (rec.unit === 'months' && rec.interval === 6) ||
    (rec.unit === 'years' && rec.interval === 0.5) ||
    (rec.unit === 'days' && (rec.interval === 180 || rec.interval === 182))
  );
};

const isYearlyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence || isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t) || isQuarterlyTask(t) || isHalfYearlyTask(t)) return false;
  const rec = t.recurrence;
  return rec.type === 'interval' && (
    (rec.unit === 'years' && (rec.interval === 1 || !rec.interval)) ||
    (rec.unit === 'months' && rec.interval === 12) ||
    (rec.unit === 'days' && (rec.interval === 365 || rec.interval === 366))
  );
};

/** Same rules as the Tasks tab's frequency bar. */
export function matchesFrequency(t: Task, tab: FreqTab): boolean {
  if (tab === 'count') return t.trackingType === 'batch log' || t.trackingType === 'time log';
  if (tab === 'all') return true;
  if (tab === 'one-time') return t.type === TaskType.ONE_TIME;
  if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
  if (tab === 'daily') return isDailyTask(t);
  if (tab === 'weekly') return isWeeklyTask(t);
  if (tab === 'monthly') return isMonthlyTask(t);
  if (tab === 'quarterly') return isQuarterlyTask(t);
  if (tab === 'half-yearly') return isHalfYearlyTask(t);
  if (tab === 'yearly') return isYearlyTask(t);
  // custom: recurring but none of the named frequencies
  return !(isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t) || isQuarterlyTask(t) || isHalfYearlyTask(t) || isYearlyTask(t));
}
