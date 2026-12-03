/**
 * "Momentum" for goals and projects: how regularly you contribute, from the tasks linked to them.
 * Pure logic (no React / database), so it can be tested.
 */
import type { Task, Project } from '../types';
import { toDate, startOfDay } from './todayLogic';

export const WEEKLY_TARGET = 3; // contributions per week that count as "on pace"
export const WEEKS_SHOWN = 8;

export type MomentumStatus = 'new' | 'hot' | 'warm' | 'cold';

export interface Momentum {
  totalTasks: number;
  openTasks: number;
  doneTasks: number; // finished one-time tasks
  thisWeek: number;
  lastWeek: number;
  /** contributions per week, oldest -> current week */
  weeks: number[];
  streakWeeks: number;
  lastAt: Date | null;
  daysSince: number | null;
  status: MomentumStatus;
  /** 0..1 progress towards this week's target */
  pace: number;
}

const DAY = 86400000;

/** Monday 00:00 of the week containing d. */
export function weekStart(d: Date): Date {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // Mon=0
  s.setDate(s.getDate() - dow);
  return s;
}

const parseKey = (k: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};

/** Every day a task was worked on (history ticks, or the finish date of a completed task). */
export function contributionDates(task: Task): Date[] {
  const out: Date[] = [];
  let hasHistory = false;
  for (const [k, v] of Object.entries(task.history || {})) {
    if ((v as number) > 0) {
      const d = parseKey(k);
      if (d) { out.push(d); hasHistory = true; }
    }
  }
  if (task.status === 'completed' && !hasHistory) {
    const c = toDate(task.completedAt);
    if (c) out.push(startOfDay(c));
  }
  return out;
}

export function tasksForGoal(tasks: Task[], projects: Project[], goalId: string): Task[] {
  const projectIds = new Set(projects.filter(p => p.goalId === goalId).map(p => p.id));
  return tasks.filter(t => !t.deleted && (t.goalId === goalId || (t.projectId && projectIds.has(t.projectId))));
}

export function tasksForProject(tasks: Task[], projectId: string): Task[] {
  return tasks.filter(t => !t.deleted && t.projectId === projectId);
}

export function computeMomentum(tasks: Task[], now: Date = new Date()): Momentum {
  const live = tasks.filter(t => !t.deleted);
  const thisMonday = weekStart(now).getTime();
  const weeks = new Array(WEEKS_SHOWN).fill(0) as number[];
  let lastAt: Date | null = null;
  for (const t of live) {
    for (const d of contributionDates(t)) {
      const idx = WEEKS_SHOWN - 1 - Math.round((thisMonday - weekStart(d).getTime()) / (7 * DAY));
      if (idx >= 0 && idx < WEEKS_SHOWN) weeks[idx] += 1;
      if (!lastAt || d > lastAt) lastAt = d;
    }
  }
  const thisWeek = weeks[WEEKS_SHOWN - 1];
  const lastWeek = weeks[WEEKS_SHOWN - 2];
  // streak: consecutive weeks with a contribution; the current week may still be empty (grace)
  let i = WEEKS_SHOWN - 1;
  if (weeks[i] === 0) i -= 1;
  let streakWeeks = 0;
  while (i >= 0 && weeks[i] > 0) { streakWeeks += 1; i -= 1; }

  const today = startOfDay(now).getTime();
  const daysSince = lastAt ? Math.max(0, Math.round((today - lastAt.getTime()) / DAY)) : null;
  const status: MomentumStatus =
    live.length === 0 ? 'new' : thisWeek >= WEEKLY_TARGET ? 'hot' : thisWeek >= 1 ? 'warm' : 'cold';

  return {
    totalTasks: live.length,
    openTasks: live.filter(t => t.status === 'pending').length,
    doneTasks: live.filter(t => t.status === 'completed' && t.type !== 'recurring').length,
    thisWeek, lastWeek, weeks, streakWeeks, lastAt, daysSince, status,
    pace: Math.min(1, thisWeek / WEEKLY_TARGET),
  };
}

/** One friendly line that nudges the next contribution. */
export function nudge(m: Momentum): string {
  switch (m.status) {
    case 'new': return 'No steps yet. Add the first one to get moving.';
    case 'hot': return m.streakWeeks >= 2 ? `On pace, ${m.streakWeeks} weeks in a row. Keep it going.` : 'On pace this week. Nice!';
    case 'warm': {
      const left = WEEKLY_TARGET - m.thisWeek;
      return `${m.thisWeek} step${m.thisWeek === 1 ? '' : 's'} this week. ${left} more to hit your pace.`;
    }
    default:
      if (m.daysSince === null) return 'No progress logged yet. One small step starts it.';
      if (m.daysSince <= 1) return 'Nothing yet this week. A small step today keeps it alive.';
      return `Quiet for ${m.daysSince} days. One small step restarts it.`;
  }
}
