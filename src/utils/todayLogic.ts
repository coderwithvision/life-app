/**
 * Pure logic behind the Today screen (no React, no database), so it can be tested on its own.
 */
import { TaskType, TaskPriority } from '../types';
import type { Task, Transaction, Meal } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Firestore Timestamp / {seconds} / Date / string -> Date (or null). */
export function toDate(d: any): Date | null {
  if (!d) return null;
  let date: Date;
  if (typeof d.toDate === 'function') date = d.toDate();
  else if (typeof d === 'object' && typeof d.seconds === 'number') date = new Date(d.seconds * 1000);
  else if (typeof d === 'object' && typeof d._seconds === 'number') date = new Date(d._seconds * 1000);
  else if (d instanceof Date) date = d;
  else date = new Date(d);
  return isNaN(date.getTime()) ? null : date;
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

/** yyyy-MM-dd in local time (same key format the task history uses). */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** A recurring task that is ticked off day by day (several times a week or more) rather than completed once. */
export function isDailyHabit(t: Task): boolean {
  if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
  const rec: any = t.recurrence;
  if (rec.type === 'interval') {
    if (rec.unit === 'days' && (rec.interval || 1) < 7) return true;
    if (rec.unit === 'weeks' && (rec.interval || 1) < 1) return true;
  }
  if (rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1) return true;
  return false;
}

const prio = (t: Task) => Number(t.priority ?? TaskPriority.MEDIUM) || 0;

export interface HabitStatus {
  task: Task;
  done: boolean;
  value: number;
}

export interface TodaySummary {
  overdue: Task[];
  dueToday: Task[];
  habits: HabitStatus[];
  /** one-off/periodic tasks completed today + habits ticked today */
  doneToday: number;
  /** things still to do today: overdue + due today + habits not yet done */
  remaining: number;
  streak: number;
}

export function summarizeToday(tasks: Task[], now: Date = new Date()): TodaySummary {
  const start = startOfDay(now).getTime();
  const end = endOfDay(now).getTime();
  const todayKey = dayKey(now);

  const overdue: Task[] = [];
  const dueToday: Task[] = [];
  const habits: HabitStatus[] = [];
  let doneToday = 0;

  for (const t of tasks) {
    if (t.deleted) continue;

    const completedAt = toDate(t.completedAt);
    if (t.status === 'completed') {
      if (completedAt && completedAt.getTime() >= start && completedAt.getTime() <= end) doneToday++;
      continue;
    }

    if (isDailyHabit(t)) {
      const value = Number(t.history?.[todayKey] || 0);
      const done = value > 0;
      habits.push({ task: t, done, value });
      if (done) doneToday++;
      continue;
    }

    const due = toDate(t.dueDate);
    if (!due) continue;
    if (due.getTime() < start) overdue.push(t);
    else if (due.getTime() <= end) dueToday.push(t);
  }

  const byUrgency = (a: Task, b: Task) =>
    prio(b) - prio(a) || (toDate(a.dueDate)?.getTime() ?? 0) - (toDate(b.dueDate)?.getTime() ?? 0);
  overdue.sort(byUrgency);
  dueToday.sort(byUrgency);
  habits.sort((a, b) => Number(a.done) - Number(b.done) || prio(b.task) - prio(a.task));

  return {
    overdue,
    dueToday,
    habits,
    doneToday,
    remaining: overdue.length + dueToday.length + habits.filter((h) => !h.done).length,
    streak: computeStreak(tasks, now),
  };
}

/** Consecutive days (ending today, or yesterday if nothing is done yet today) with any task completed or habit ticked. */
export function computeStreak(tasks: Task[], now: Date = new Date()): number {
  const active = new Set<string>();
  for (const t of tasks) {
    if (t.deleted) continue;
    const c = toDate(t.completedAt);
    if (t.status === 'completed' && c) active.add(dayKey(c));
    if (t.history) {
      for (const [k, v] of Object.entries(t.history)) if (Number(v) > 0) active.add(k);
    }
  }
  let cursor = startOfDay(now);
  if (!active.has(dayKey(cursor))) cursor = new Date(cursor.getTime() - DAY_MS);
  let streak = 0;
  while (active.has(dayKey(cursor))) {
    streak++;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }
  return streak;
}

export interface ExpiringItem<T> {
  item: T;
  daysLeft: number; // negative = already expired
}

/** Renewals (anything with an expiryDate "YYYY-MM-DD") expiring within `windowDays`, or already expired. */
export function expiringSoon<T extends { expiryDate?: string }>(items: T[], now: Date = new Date(), windowDays = 30): ExpiringItem<T>[] {
  const today = startOfDay(now).getTime();
  const out: ExpiringItem<T>[] = [];
  for (const item of items) {
    if (!item.expiryDate) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.expiryDate);
    if (!m) continue;
    const exp = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const daysLeft = Math.round((exp - today) / DAY_MS);
    if (daysLeft <= windowDays) out.push({ item, daysLeft });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function spendToday(txs: Transaction[], now: Date = new Date()): { today: number; month: number } {
  const start = startOfDay(now).getTime();
  const end = endOfDay(now).getTime();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let today = 0;
  let month = 0;
  for (const t of txs) {
    if (t.type !== 'expense') continue;
    const d = toDate(t.date);
    if (!d) continue;
    const ms = d.getTime();
    if (ms >= monthStart && ms <= end) month += Number(t.amount) || 0;
    if (ms >= start && ms <= end) today += Number(t.amount) || 0;
  }
  return { today, month };
}

export function mealsToday(meals: Meal[], now: Date = new Date()) {
  const start = startOfDay(now).getTime();
  const end = endOfDay(now).getTime();
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0, count: 0 };
  for (const m of meals) {
    const d = toDate((m as any).dateTime) || toDate((m as any).createdAt);
    if (!d || d.getTime() < start || d.getTime() > end) continue;
    out.kcal += Number(m.calories) || 0;
    out.protein += Number(m.protein) || 0;
    out.carbs += Number(m.carbs) || 0;
    out.fat += Number(m.fat) || 0;
    out.count++;
  }
  return out;
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  return h < 5 ? 'Still up?' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 21 ? 'Good evening' : 'Good night';
}


/** Approximate heights (px) used to fit the Today screen without scrolling. */
export const TODAY_H = {
  gap: 12,
  greeting: 104,
  quickAdd: 58,
  money: 92,
  sectionChrome: 60, // card padding + title row (the "+N more" chip sits in the title row)
  todoRow: 46,
  docRow: 44,
  habitRow: 44, // habits are one horizontally-scrolling row when collapsed
  emptyTodo: 40,
};

export interface TodayFit { docsRows: number; todoRows: number }

/**
 * How many rows of "documents to renew" and "to do" fit in `available` px.
 * Order on screen: greeting, quick add, money/food, documents, habits, to do.
 * Every section that exists keeps at least one row; documents aim for 2 rows, to do gets the rest.
 */
export function planTodayRows(available: number, c: { docs: number; habits: number; todo: number; showMoney: boolean; showQuickAdd: boolean }): TodayFit {
  const H = TODAY_H;
  let used = H.greeting + (c.showQuickAdd ? H.gap + H.quickAdd : 0) + (c.showMoney ? H.gap + H.money : 0);
  const hasDocs = c.docs > 0;
  const hasHabits = c.habits > 0;
  used += hasDocs ? H.gap + H.sectionChrome + H.docRow : 0;
  used += hasHabits ? H.gap + H.sectionChrome + H.habitRow : 0;
  used += H.gap + H.sectionChrome + (c.todo > 0 ? H.todoRow : H.emptyTodo);
  let rem = available - used;

  let docsRows = hasDocs ? 1 : 0;
  let todoRows = c.todo > 0 ? 1 : 0;

  const grow = (cur: number, max: number, rowH: number, target: number) => {
    while (cur < Math.min(max, target) && rem >= rowH) { cur += 1; rem -= rowH; }
    return cur;
  };
  if (hasDocs) docsRows = grow(docsRows, c.docs, H.docRow, 2);
  todoRows = grow(todoRows, c.todo, H.todoRow, Infinity);
  if (hasDocs) docsRows = grow(docsRows, c.docs, H.docRow, Infinity);
  return { docsRows, todoRows };
}
