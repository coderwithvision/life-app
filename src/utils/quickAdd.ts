/**
 * Quick-add: turns one plain phrase into a task. Runs on the phone, no AI and no network.
 *
 *   "Pay rent monthly on 1st #Finance high 15m"
 *   "Call mom tomorrow 6pm"
 *   "Gym every mon wed fri 1h #Health"
 *   "Submit report in 3 days urgent"
 */
import { TaskType, TaskPriority, RecurrenceType } from '../types';
import type { RecurrenceConfig } from '../types';

export interface QuickTask {
  title: string;
  type: TaskType;
  priority: TaskPriority;
  duration: number; // minutes
  dueDate: Date | null;
  tags: string[];
  recurrence: RecurrenceConfig | null;
  recurrenceType: RecurrenceType | undefined;
  /** Short human labels of what was understood, shown as chips under the bar. */
  understood: string[];
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_CODE = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const dayIndex = (w: string): number => {
  const k = w.toLowerCase().slice(0, 3);
  return DAYS.indexOf(k);
};
const WEEKDAY_RE = '(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?';
const MONTH_RE = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';

const atNoon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0, 0);

function nextWeekday(from: Date, idx: number, forceNext = false): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let diff = (idx - d.getDay() + 7) % 7;
  if (diff === 0 && forceNext) diff = 7;
  d.setDate(d.getDate() + diff);
  return d;
}

function nextDayOfMonth(from: Date, dom: number): Date {
  let y = from.getFullYear();
  let m = from.getMonth();
  let d = new Date(y, m, dom);
  if (d.getMonth() !== m || d < new Date(y, m, from.getDate())) {
    m += 1;
    if (m > 11) { m = 0; y += 1; }
    d = new Date(y, m, dom);
  }
  return d;
}

export function parseQuickAdd(input: string, knownTags: string[] = [], now: Date = new Date()): QuickTask | null {
  let text = ` ${input.trim().replace(/\s+/g, ' ')} `;
  if (text.trim().length === 0) return null;
  const understood: string[] = [];

  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = text.match(re);
    if (m) text = text.replace(re, ' ');
    return m;
  };

  // ---- #categories ----
  const tags: string[] = [];
  text = text.replace(/\s#([\w-]+)/g, (_m, name: string) => {
    const known = knownTags.find(t => t.toLowerCase() === name.toLowerCase());
    tags.push(known || name.charAt(0).toUpperCase() + name.slice(1));
    return ' ';
  });
  tags.forEach(t => understood.push(`#${t}`));

  // ---- priority ----
  let priority = TaskPriority.MEDIUM;
  if (take(/\s(?:urgent|asap|!!!|!!)(?=\s)/i)) { priority = TaskPriority.URGENT; understood.push('Urgent'); }
  else if (take(/\s(?:high|important|!)(?=\s)/i)) { priority = TaskPriority.HIGH; understood.push('High priority'); }
  else if (take(/\s(?:low|minor)(?=\s)/i)) { priority = TaskPriority.LOW; understood.push('Low priority'); }

  // ---- duration ----
  let duration = 15;
  let durationFound = false;
  const dm = take(/\s(?=\d)(?:(\d+(?:\.\d+)?)\s?h(?:ours?|rs?)?)?\s?(?:(\d+)\s?m(?:in(?:ute)?s?)?)?(?=\s)/i);
  if (dm && (dm[1] || dm[2])) {
    duration = Math.round((dm[1] ? parseFloat(dm[1]) * 60 : 0) + (dm[2] ? parseInt(dm[2], 10) : 0));
    durationFound = true;
  }
  if (durationFound) understood.push(duration >= 60 && duration % 60 === 0 ? `${duration / 60}h` : duration > 60 ? `${Math.floor(duration / 60)}h ${duration % 60}m` : `${duration}m`);

  // ---- time of day ----
  let hour: number | null = null;
  let minute = 0;
  const tm = take(/\s(?:at\s)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?=\s)/i) || take(/\sat\s(\d{1,2})(?::(\d{2}))?(?=\s)/i) || take(/\s([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i);
  if (tm) {
    let h = parseInt(tm[1], 10);
    const mm = tm[2] ? parseInt(tm[2], 10) : 0;
    const ap = (tm[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h <= 23) { hour = h; minute = mm; }
  }

  // ---- recurrence ----
  let recurrence: RecurrenceConfig | null = null;
  let anchor: Date | null = null; // date implied by the recurrence rule

  let m: RegExpMatchArray | null;
  if ((m = take(new RegExp(`\\severy\\s((?:${WEEKDAY_RE}(?:\\s?(?:,|and|&)?\\s?)?)+)(?=\\s)`, 'i')))) {
    const days = Array.from(new Set((m[1].match(new RegExp(WEEKDAY_RE, 'gi')) || []).map(dayIndex).filter(i => i >= 0)));
    recurrence = { type: 'weekly', weekDays: days.map(i => DAY_CODE[i]), interval: 1, unit: 'weeks' } as RecurrenceConfig;
    // earliest upcoming of the chosen days
    anchor = days.map(i => nextWeekday(now, i)).sort((a, b) => a.getTime() - b.getTime())[0];
    understood.push(`Every ${days.map(i => DAYS[i]).join(', ')}`);
  } else if ((m = take(/\severy\s(\d+)\s?(day|week|month|year)s?(?=\s)/i))) {
    recurrence = { type: 'interval', interval: parseInt(m[1], 10), unit: (m[2].toLowerCase() + 's') as any };
    understood.push(`Every ${m[1]} ${m[2].toLowerCase()}s`);
  } else if ((m = take(/\s(?:every\s?day|daily)(?=\s)/i))) {
    recurrence = { type: 'interval', interval: 1, unit: 'days' };
    understood.push('Every day');
  } else if ((m = take(/\s(?:every\s?week|weekly)(?=\s)/i))) {
    recurrence = { type: 'interval', interval: 1, unit: 'weeks' };
    understood.push('Every week');
  } else if ((m = take(/\s(?:every\s?month|monthly)(?=\s)/i))) {
    recurrence = { type: 'interval', interval: 1, unit: 'months' };
    understood.push('Every month');
  } else if ((m = take(/\s(?:every\s?year|yearly|annually|annual)(?=\s)/i))) {
    recurrence = { type: 'interval', interval: 1, unit: 'years' };
    understood.push('Every year');
  }

  // ---- date ----
  let date: Date | null = null;
  if ((m = take(/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/))) {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
  } else if (take(/\s(?:today|tonight)(?=\s)/i)) {
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (take(/\s(?:tomorrow|tmrw|tmr)(?=\s)/i)) {
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  } else if ((m = take(/\sin\s(\d+)\s?(day|week|month)s?(?=\s)/i))) {
    const n = parseInt(m[1], 10);
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (/day/i.test(m[2])) date.setDate(date.getDate() + n);
    else if (/week/i.test(m[2])) date.setDate(date.getDate() + 7 * n);
    else date.setMonth(date.getMonth() + n);
  } else if ((m = take(new RegExp(`\\s(next\\s)?(?:on\\s)?(${WEEKDAY_RE})(?=\\s)`, 'i')))) {
    date = nextWeekday(now, dayIndex(m[2]), !!m[1]);
  } else if ((m = take(new RegExp(`\\s(?:on\\s)?(\\d{1,2})(?:st|nd|rd|th)?\\s(${MONTH_RE})(?=\\s)`, 'i')))) {
    date = new Date(now.getFullYear(), MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)), +m[1]);
    if (date < new Date(now.getFullYear(), now.getMonth(), now.getDate())) date.setFullYear(date.getFullYear() + 1);
  } else if ((m = take(new RegExp(`\\s(?:on\\s)?(${MONTH_RE})\\s(\\d{1,2})(?:st|nd|rd|th)?(?=\\s)`, 'i')))) {
    date = new Date(now.getFullYear(), MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)), +m[2]);
    if (date < new Date(now.getFullYear(), now.getMonth(), now.getDate())) date.setFullYear(date.getFullYear() + 1);
  } else if ((m = take(/\s(?:on\s(?:the\s)?)?(\d{1,2})(?:st|nd|rd|th)(?=\s)/i))) {
    const dom = parseInt(m[1], 10);
    if (dom >= 1 && dom <= 31) date = nextDayOfMonth(now, dom);
  }
  if (!date && anchor) date = anchor;
  if (!date && recurrence) date = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let dueDate: Date | null = null;
  if (date) {
    dueDate = hour !== null
      ? new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute)
      : atNoon(date);
    const dstr = dueDate.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    understood.unshift(hour !== null ? `${dstr}, ${dueDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : dstr);
  } else if (hour !== null) {
    // time without a date means today
    dueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
    understood.unshift(`Today, ${dueDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`);
  }

  // ---- title: whatever is left ----
  const title = text.replace(/\b(?:on|at|by|every|in|the)\s*$/i, '').replace(/\s+/g, ' ').trim();
  if (!title) return null;

  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    type: recurrence ? TaskType.RECURRING : TaskType.ONE_TIME,
    priority,
    duration,
    dueDate,
    tags,
    recurrence,
    recurrenceType: recurrence ? RecurrenceType.STRICT : undefined,
    understood,
  };
}
