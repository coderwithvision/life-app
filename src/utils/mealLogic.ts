import type { Meal } from '../types';
import { toDate } from './todayLogic';

/** Last distinct meals (by name, newest first), for one-tap re-logging. */
export function recentDistinctMeals(meals: Meal[], limit = 6): Meal[] {
  const sorted = [...meals].sort((a, b) => (toDate(b.dateTime)?.getTime() ?? 0) - (toDate(a.dateTime)?.getTime() ?? 0));
  const seen = new Set<string>();
  const out: Meal[] = [];
  for (const m of sorted) {
    const key = (m.mealName || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}

/** Copy of a meal to log again right now (same nutrition values, new time, no id/owner/created fields). */
export function copyMealForNow(meal: Meal, now: Date = new Date()): Omit<Meal, 'id' | 'createdAt' | 'userId'> {
  const { id: _id, createdAt: _c, userId: _u, ...rest } = meal as any;
  return { ...rest, dateTime: now };
}

export interface PopularMeal { meal: Meal; count: number }

/** Most-logged meals by name (case/space-insensitive), most popular first; ties go to the more recently eaten. */
export function popularMeals(meals: Meal[], limit = 10): PopularMeal[] {
  const groups = new Map<string, { meal: Meal; count: number; last: number }>();
  for (const m of meals) {
    const key = (m.mealName || '').trim().toLowerCase();
    if (!key) continue;
    const t = toDate(m.dateTime)?.getTime() ?? 0;
    const g = groups.get(key);
    if (!g) groups.set(key, { meal: m, count: 1, last: t });
    else {
      g.count += 1;
      if (t > g.last) { g.last = t; g.meal = m; } // use the latest entry's values
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, limit)
    .map(({ meal, count }) => ({ meal, count }));
}
