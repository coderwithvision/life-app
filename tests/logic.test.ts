// Quick self-check of the app's pure logic (no phone, no browser, no internet):  npm test
import { purgeExpiredArchiveMedia, renewalCycleDays, isArchiveExpired, RETENTION_MULTIPLIER } from '../src/utils/archiveRetention';
import { parseCategoryImport } from '../src/utils/categoryImport';
import { planTodayRows, summarizeToday, computeStreak, expiringSoon, spendToday, mealsToday, isDailyHabit, dayKey } from '../src/utils/todayLogic';
import { planReminders, stableId, MAX_SCHEDULED } from '../src/utils/reminderPlan';
import { expiryRing } from '../src/utils/renewalRing';
import { recentDistinctMeals, popularMeals, copyMealForNow } from '../src/utils/mealLogic';
import { computeMomentum, nudge, tasksForGoal, weekStart, WEEKLY_TARGET } from '../src/utils/momentum';
import { parseQuickAdd } from '../src/utils/quickAdd';
import { listEmoji, listAsText } from '../src/utils/listEmoji';
import worker from '../worker/src/index';
import { parseDataUrl, extractJson as wExtractJson, isRateLimited, corsHeaders, buildAllowedOrigins } from '../worker/src/lib';
import { TASKS } from '../worker/src/tasks';
import { buildPlan, parseSheetDate, parseSheetNumber, matchVehicleId } from '../src/utils/sheetMigration';

declare const process: any;
declare const Buffer: any;

let failed = 0;
let passed = 0;
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  ok ? passed++ : failed++;
  if (!ok) console.log('FAIL', name, JSON.stringify({ got: a, want: b }));
};

// ---------- auto-delete of archived renewal scans ----------
{
  const D = 86400000;
  const now = Date.parse('2026-11-30T00:00:00Z');
  const mk = (prevExp: string, newExp: string, ageDays: number, img = 'data:image/png;base64,AAAA') => ({
    id: 'x', renewalDate: '2020-01-01', previousExpiryDate: prevExp, newExpiryDate: newExp,
    frontImageUrl: img, backImageUrl: img, pdfUrl: '', pdfFileName: 'a.pdf', renewalCost: 100, renewalNotes: 'n',
    archivedAt: new Date(now - ageDays * D).toISOString(),
  });
  const r = (hist: any[]) => ({ issueDate: '', expiryDate: '', renewalHistory: hist }) as any;
  eq('yearly cycle', renewalCycleDays(mk('2023-01-01', '2024-01-01', 0) as any, {} as any), 365);
  eq('multiplier', RETENTION_MULTIPLIER, 5);
  eq('yearly keep @1800d', purgeExpiredArchiveMedia(r([mk('2023-01-01', '2024-01-01', 1800)]), now).changed, false);
  const p = purgeExpiredArchiveMedia(r([mk('2023-01-01', '2024-01-01', 1900)]), now);
  eq('yearly purge @1900d', p.changed, true);
  eq('images removed', [p.history[0].frontImageUrl, p.history[0].backImageUrl], [undefined, undefined]);
  eq('text kept', [p.history[0].renewalCost, p.history[0].renewalNotes, p.history[0].pdfFileName], [100, 'n', 'a.pdf']);
  eq('monthly purge @200d', purgeExpiredArchiveMedia(r([mk('2026-01-01', '2026-02-01', 200)]), now).changed, true);
  eq('monthly keep @100d', purgeExpiredArchiveMedia(r([mk('2026-01-01', '2026-02-01', 100)]), now).changed, false);
  eq('5y card keep @3650d', purgeExpiredArchiveMedia(r([mk('2021-01-01', '2026-01-01', 3650)]), now).changed, false);
  eq('idempotent', purgeExpiredArchiveMedia(r(p.history), now).changed, false);
  eq('bad dates never deleted', isArchiveExpired({ ...mk('2023-01-01', '2024-01-01', 0), archivedAt: 'x', renewalDate: 'x' } as any, {} as any, now), false);
}

// ---------- category import ----------
{
  const r = (t: string, ex: string[] = []) => parseCategoryImport(t, ex);
  eq('lines', r('Finance\nHome').map((x) => x.name), ['Finance', 'Home']);
  eq('comma list', r('Travel, Hobbies, Learning').map((x) => x.name), ['Travel', 'Hobbies', 'Learning']);
  eq('structured', r('Health, #F43F5E, Heart').map((x) => [x.name, x.color, x.icon]), [['Health', '#f43f5e', 'Heart']]);
  eq('tab columns', r('Home\t#f59e0b\tHome').map((x) => [x.name, x.color, x.icon]), [['Home', '#f59e0b', 'Home']]);
  eq('header skipped', r('Name, Color, Icon\nPets, #111111, Dog').map((x) => x.name), ['Pets']);
  eq('dup existing', r('finance\nNew', ['Finance']).map((x) => x.status), ['duplicate', 'new']);
  eq('dup in list', r('Pets\npets').map((x) => x.status), ['new', 'duplicate-in-list']);
  eq('bullets', r('- Pets\n1. Cars\n* Books').map((x) => x.name), ['Pets', 'Cars', 'Books']);
  eq('empty', r('  \n\n'), []);
}

// ---------- Today screen logic ----------
{
  const now = new Date(2026, 11, 2, 14, 0, 0); // 2 Dec 2026, 14:00
  const d = (offsetDays: number, h = 9) => new Date(2026, 11, 2 + offsetDays, h, 0, 0);
  const k = (offsetDays: number) => dayKey(d(offsetDays));
  const task = (o: any) => ({ id: o.id || 'x', title: 't', type: 'one-time', priority: '0', tags: [], duration: 5, status: 'pending', userId: 'u', createdAt: null, ...o }) as any;
  const daily = (o: any = {}) => task({ type: 'recurring', recurrence: { type: 'interval', unit: 'days', interval: 1 }, ...o });

  eq('habit: daily', isDailyHabit(daily()), true);
  eq('habit: monthly is not', isDailyHabit(task({ type: 'recurring', recurrence: { type: 'interval', unit: 'months', interval: 1 } })), false);
  eq('habit: 2+ weekdays', isDailyHabit(task({ type: 'recurring', recurrence: { type: 'weekly', weekDays: [1, 3] } })), true);

  const tasks = [
    task({ id: 'over', dueDate: d(-2), priority: '1' }),
    task({ id: 'today', dueDate: d(0, 18) }),
    task({ id: 'urgentToday', dueDate: d(0, 20), priority: '2' }),
    task({ id: 'future', dueDate: d(3) }),
    task({ id: 'nodate' }),
    task({ id: 'deleted', dueDate: d(-1), deleted: true }),
    task({ id: 'doneToday', status: 'completed', completedAt: d(0, 8) }),
    task({ id: 'doneOld', status: 'completed', completedAt: d(-5) }),
    daily({ id: 'habitDone', history: { [k(0)]: 1 } }),
    daily({ id: 'habitTodo', history: { [k(-1)]: 1 } }),
  ];
  const s = summarizeToday(tasks, now);
  eq('overdue', s.overdue.map((t) => t.id), ['over']);
  eq('due today sorted by priority', s.dueToday.map((t) => t.id), ['urgentToday', 'today']);
  eq('habits (todo first)', s.habits.map((h) => [h.task.id, h.done]), [['habitTodo', false], ['habitDone', true]]);
  eq('done today = 1 completed + 1 habit', s.doneToday, 2);
  eq('remaining', s.remaining, 4);

  eq('streak 3 days ending today', computeStreak([task({ status: 'completed', completedAt: d(0) }), task({ status: 'completed', completedAt: d(-1) }), task({ status: 'completed', completedAt: d(-2) }), task({ status: 'completed', completedAt: d(-4) })], now), 3);
  eq('streak survives an empty today', computeStreak([task({ status: 'completed', completedAt: d(-1) }), task({ status: 'completed', completedAt: d(-2) })], now), 2);
  eq('streak broken', computeStreak([task({ status: 'completed', completedAt: d(-2) })], now), 0);
  eq('streak counts habit ticks', computeStreak([daily({ history: { [k(0)]: 1, [k(-1)]: 3, [k(-2)]: 0 } })], now), 2);
  eq('empty streak', computeStreak([], now), 0);

  const ren = [{ expiryDate: '2026-12-05', id: 'a' }, { expiryDate: '2026-11-30', id: 'b' }, { expiryDate: '2027-03-01', id: 'c' }, { expiryDate: '2026-12-31', id: 'd' }, { expiryDate: '', id: 'e' }, { expiryDate: 'bad', id: 'f' }];
  const ex = expiringSoon(ren, now, 30);
  eq('expiring ids (soonest first)', ex.map((e) => e.item.id), ['b', 'a', 'd']);
  eq('days left', ex.map((e) => e.daysLeft), [-2, 3, 29]);

  const txs = [
    { type: 'expense', amount: 100, date: d(0, 10) }, { type: 'expense', amount: 50, date: d(-1) }, { type: 'income', amount: 999, date: d(0) },
    { type: 'expense', amount: 7, date: new Date(2026, 10, 30) },
  ] as any;
  eq('spend', spendToday(txs, now), { today: 100, month: 150 });

  const meals = [{ calories: 300, protein: 10, carbs: 40, fat: 5, dateTime: d(0, 8) }, { calories: 500, protein: 20, dateTime: d(0, 13) }, { calories: 999, dateTime: d(-1) }] as any;
  eq('meals today', mealsToday(meals, now), { kcal: 800, protein: 30, carbs: 40, fat: 5, count: 2 });
}

// ---------- Cloudflare AI request/response handling (fetch is faked) ----------
async function aiTests() {
  process.env.CLOUDFLARE_ACCOUNT_ID = 'acc';
  process.env.CLOUDFLARE_API_TOKEN = 'tok';
  const { getAiClient, mergeResults, extractJson } = await import('../aiProvider');
  const calls: any[] = [];
  let mode = 'ok';
  (globalThis as any).fetch = async (url: string, init: any) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (url.includes('tomarkdown')) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ data: 'POLICY NUMBER 12345 expires 2027-01-31 ...........' }] }) };
    if (mode === 'quota') return { ok: false, status: 429, json: async () => ({ success: false, errors: [{ message: 'daily neuron limit' }] }) };
    const n = calls.filter((c) => !c.url.includes('markdown')).length;
    const resp = n % 2 ? { title: 'Front', issuer: '', customFields: [{ key: 'a', value: '1' }] } : { title: 'Back', issuer: 'HDFC', customFields: [{ key: 'a', value: '1' }, { key: 'b', value: '2' }] };
    return { ok: true, status: 200, json: async () => ({ success: true, result: { response: resp, usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } } }) };
  };
  const schema = { type: 'OBJECT', properties: { title: { type: 'STRING' } } };
  const ai = getAiClient();

  let res = await ai.models.generateContent({ contents: 'hello', config: { responseSchema: schema } });
  eq('text uses text model', calls[0].url.includes('llama-3.1-8b'), true);
  eq('usage mapped', res.usageMetadata.totalTokenCount, 120);

  calls.length = 0;
  res = await ai.models.generateContent({
    contents: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'AAA' } }, { inlineData: { mimeType: 'image/png', data: 'BBB' } }, { text: 'scan' }] },
    config: { responseSchema: schema },
  });
  const m = JSON.parse(res.text);
  eq('two images -> two calls', calls.length, 2);
  eq('merged', [m.title, m.issuer, m.customFields.length], ['Front', 'HDFC', 2]);

  calls.length = 0;
  await ai.models.generateContent({
    contents: { parts: [{ inlineData: { mimeType: 'application/pdf', data: Buffer.from('%PDF').toString('base64') } }, { text: 'scan' }] },
    config: { responseSchema: schema },
  });
  eq('pdf -> markdown -> text model', [calls[0].url.includes('tomarkdown'), calls[1].body.messages[0].content.includes('POLICY NUMBER')], [true, true]);

  mode = 'quota';
  try { await ai.models.generateContent({ contents: 'x', config: { responseSchema: schema } }); eq('quota error thrown', 'no', 'yes'); }
  catch (e: any) { eq('quota message', /allowance/.test(e.message), true); }

  eq('extractJson fenced', extractJson('x ```json\n{"a":1}\n```'), { a: 1 });
  eq('mergeResults', mergeResults([{ a: 'x', b: '' }, { a: 'y', b: 'z' }]), { a: 'x', b: 'z' });
}

// ---- quick-add phrase parser ----
{
  const NOW = new Date(2026, 11, 2, 10, 0); // Wed 2 Dec 2026
  const ymd = (d: Date | null) => d && `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const q = (s: string, tags: string[] = []) => parseQuickAdd(s, tags, NOW)!;
  let r = q('Pay rent monthly on 1st #finance high 15m', ['Finance']);
  eq('rent: title', r.title, 'Pay rent');
  eq('rent: tag matched to existing', r.tags, ['Finance']);
  eq('rent: monthly', [r.type, r.recurrence?.unit, r.recurrence?.interval], ['recurring', 'months', 1]);
  eq('rent: priority high', r.priority, '1');
  eq('rent: due next 1st', ymd(r.dueDate), '2027-1-1');
  eq('rent: 15m', r.duration, 15);

  r = q('Call mom tomorrow 6pm');
  eq('call: title', r.title, 'Call mom');
  eq('call: tomorrow 18:00', [ymd(r.dueDate), r.dueDate!.getHours()], ['2026-12-3', 18]);
  eq('call: one-time', r.type, 'one-time');

  r = q('Gym every mon wed fri 1h #health');
  eq('gym: weekly days', [r.recurrence?.type, r.recurrence?.weekDays], ['weekly', ['mo', 'we', 'fr']]);
  eq('gym: 1h, tag, title', [r.duration, r.tags, r.title], [60, ['Health'], 'Gym']);
  eq('gym: first due Fri? no, Wed is today', ymd(r.dueDate), '2026-12-2');

  r = q('Submit report in 3 days urgent');
  eq('report: +3 days', [ymd(r.dueDate), r.priority, r.title], ['2026-12-5', '2', 'Submit report']);

  r = q('Dentist 15 jan at 4:30pm');
  eq('dentist: date+time', [ymd(r.dueDate), r.dueDate!.getHours(), r.dueDate!.getMinutes(), r.title], ['2027-1-15', 16, 30, 'Dentist']);

  r = q('Read book daily 1h30m');
  eq('read: daily + 90m', [r.recurrence?.unit, r.duration], ['days', 90]);

  r = q('Water plants every 3 days');
  eq('every 3 days', [r.recurrence?.interval, r.recurrence?.unit], [3, 'days']);

  r = q('Buy milk');
  eq('plain task', [r.title, r.type, ymd(r.dueDate), r.priority, r.duration], ['Buy milk', 'one-time', null, '0', 15]);

  r = q('Team meeting next monday');
  eq('next monday', ymd(r.dueDate), '2026-12-7');
  eq('empty -> null', parseQuickAdd('   ', [], NOW), null);
  eq('only modifiers -> null', parseQuickAdd('tomorrow high', [], NOW), null);
}

// ---- reminder plan ----
{
  const NOW = new Date(2026, 11, 2, 10, 0);
  const mk = (o: any) => ({ id: 'x', title: 'T', type: 'one-time', priority: '0', tags: [], duration: 5, status: 'pending', userId: 'u', createdAt: null, ...o }) as any;
  const ren = (id: string, exp: string) => ({ id, title: 'Passport', expiryDate: exp }) as any;
  let plan = planReminders({ tasks: [], renewals: [ren('p', '2026-12-20')], now: NOW });
  eq('renewal 20 Dec: offsets in future only (7,1,0; 30 passed)', plan.map(p => p.key), ['ren:p:7', 'ren:p:1', 'ren:p:0']);
  eq('renewal fires 9:00', [plan[0].at.getDate(), plan[0].at.getHours()], [13, 9]);
  eq('stable ids', [stableId('a') === stableId('a'), stableId('a') !== stableId('b'), stableId('zz') > 0 && stableId('zz') < 2147483647], [true, true, true]);
  plan = planReminders({ tasks: [], renewals: [ren('far', '2027-12-01'), ren('bad', 'soon'), ren('past', '2026-01-01')], now: NOW });
  eq('beyond horizon / invalid / past ignored', plan.length, 0);

  const future = new Date(2026, 11, 3, 15, 30);
  const midnight = new Date(2026, 11, 4, 0, 0);
  plan = planReminders({ tasks: [
    mk({ id: 'a', title: 'Call', dueDate: future }),
    mk({ id: 'b', title: 'Midnight', dueDate: midnight }),
    mk({ id: 'c', title: 'Done', dueDate: future, status: 'completed' }),
    mk({ id: 'd', title: 'Deleted', dueDate: future, deleted: true }),
    mk({ id: 'e', title: 'Old', dueDate: new Date(2026, 11, 1, 9) }),
    mk({ id: 'f', title: 'NoDue' }),
    mk({ id: 'g', title: 'Habit', dueDate: future, type: 'recurring', recurrence: { type: 'interval', interval: 1, unit: 'days' } }),
  ], renewals: [], now: NOW });
  eq('task reminders', plan.map(p => p.key), ['task:a', 'task:b']);
  eq('midnight due -> 9:00', plan[1].at.getHours(), 9);

  const many = Array.from({ length: 100 }, (_, i) => mk({ id: 't' + i, dueDate: new Date(2026, 11, 3, 10, i % 60) }));
  eq('capped', planReminders({ tasks: many, renewals: [], now: NOW }).length, MAX_SCHEDULED);
}

// ---- renewal countdown ring ----
{
  const NOW = new Date(2026, 11, 2, 15, 0);
  let r = expiryRing('2026-12-12', '2026-06-12', NOW);
  eq('10 days', [r.daysLeft, r.main, r.sub, r.tone], [10, '10', 'days', 'urgent']);
  eq('fraction = 10/183', Math.round(r.fraction * 1000), Math.round((10 / 183) * 1000));
  r = expiryRing('2026-12-03', undefined, NOW);
  eq('tomorrow singular', [r.main, r.sub], ['1', 'day']);
  r = expiryRing('2026-12-02', undefined, NOW);
  eq('today = 0 days, urgent', [r.daysLeft, r.main, r.tone], [0, '0', 'urgent']);
  r = expiryRing('2026-11-30', undefined, NOW);
  eq('expired', [r.daysLeft, r.main, r.tone, r.fraction], [-2, '!', 'expired', 0]);
  r = expiryRing('2027-05-02', undefined, NOW);
  eq('5 months soon', [r.main, r.tone], ['5mo', 'soon']);
  r = expiryRing('2029-06-02', undefined, NOW);
  eq('2.5 years ok', [r.main, r.tone], ['2.5y', 'ok']);
  r = expiryRing('2034-12-02', undefined, NOW);
  eq('8 years long, fraction capped', [r.tone, r.fraction], ['long', 1]);
  eq('bad / missing date', [expiryRing('', undefined, NOW).tone, expiryRing('abc', undefined, NOW).main], ['none', '–']);
}

// ---- meals: eat again ----
{
  const meal = (id: string, name: string, h: number, kcal = 100) => ({ id, mealName: name, calories: kcal, protein: 5, userId: 'u', createdAt: 'x', dateTime: new Date(2026, 11, 1, h) }) as any;
  const list = [meal('1', 'Oats', 8), meal('2', 'Rice & dal', 13), meal('3', 'oats ', 20), meal('4', 'Tea', 16), meal('5', '', 17)];
  const r = recentDistinctMeals(list, 6);
  eq('distinct, newest first, blanks dropped', r.map(m => m.id), ['3', '4', '2']);
  eq('limit', recentDistinctMeals(list, 2).length, 2);
  const now = new Date(2026, 11, 2, 9);
  const c: any = copyMealForNow(list[1], now);
  eq('copy keeps nutrition, drops ids, new time', [c.mealName, c.calories, c.protein, 'id' in c, 'userId' in c, 'createdAt' in c, c.dateTime === now], ['Rice & dal', 100, 5, false, false, false, true]);
}

// ---- popular meals + Today fit ----
{
  const meal = (id: string, name: string, day: number) => ({ id, mealName: name, calories: 100, dateTime: new Date(2026, 10, day) }) as any;
  const list = [meal('1', 'Oats', 1), meal('2', 'Dal', 2), meal('3', 'oats', 3), meal('4', 'Dal ', 4), meal('5', 'Tea', 5), meal('6', 'Oats', 6), meal('7', '', 7)];
  const p = popularMeals(list, 10);
  eq('popular order by count, tie -> recent', p.map(x => [x.meal.mealName.trim().toLowerCase(), x.count]), [['oats', 3], ['dal', 2], ['tea', 1]]);
  eq('popular uses latest entry', p[0].meal.id, '6');
  eq('popular limit', popularMeals(list, 2).length, 2);

  const base = { docs: 5, habits: 8, todo: 30, showMoney: true, showQuickAdd: true };
  const small = planTodayRows(430, base), big = planTodayRows(800, base), huge = planTodayRows(2500, base);
  eq('small screen keeps 1 row each', [small.docsRows, small.todoRows], [1, 1]);
  eq('bigger screen shows more todo', big.todoRows > small.todoRows && big.docsRows === 2, true);
  eq('huge shows everything', [huge.docsRows, huge.todoRows], [5, 30]);
  eq('no docs -> 0 doc rows', planTodayRows(700, { ...base, docs: 0 }).docsRows, 0);
  eq('empty todo -> 0 todo rows', planTodayRows(700, { ...base, todo: 0 }).todoRows, 0);
  eq('few tasks never exceed count', planTodayRows(2000, { ...base, todo: 3 }).todoRows, 3);
}

// ---- goal / project momentum ----
{
  const NOW = new Date(2026, 11, 2, 10, 0); // Wed 2 Dec 2026 (week starts Mon 30 Nov)
  const mk = (o: any) => ({ id: 'x', title: 'T', type: 'one-time', priority: '0', tags: [], duration: 5, status: 'pending', userId: 'u', createdAt: null, ...o }) as any;
  eq('week starts Monday', [weekStart(NOW).getDate(), weekStart(NOW).getMonth()], [30, 10]);
  eq('Sunday belongs to the week before', weekStart(new Date(2026, 11, 6)).getDate(), 30);

  let m = computeMomentum([], NOW);
  eq('no tasks -> new', [m.status, m.totalTasks, m.streakWeeks, nudge(m).startsWith('No steps')], ['new', 0, 0, true]);

  const hist = (days: string[]) => Object.fromEntries(days.map(d => [d, 1]));
  m = computeMomentum([
    mk({ id: 'a', type: 'recurring', history: hist(['2026-12-01', '2026-12-02', '2026-11-25', '2026-11-18']) }),
    mk({ id: 'b', status: 'completed', completedAt: new Date(2026, 11, 2, 8) }),
    mk({ id: 'c', status: 'pending' }),
    mk({ id: 'd', deleted: true, status: 'completed', completedAt: new Date(2026, 11, 2) }),
  ], NOW);
  eq('this week counts history + completion, ignores deleted', m.thisWeek, 3);
  eq('hot at target', [m.status, m.pace, WEEKLY_TARGET], ['hot', 1, 3]);
  eq('last two weeks', [m.weeks[6], m.weeks[5]], [1, 1]);
  eq('3-week streak', m.streakWeeks, 3);
  eq('open/done', [m.openTasks, m.doneTasks, m.totalTasks], [2, 1, 3]);

  m = computeMomentum([mk({ type: 'recurring', history: hist(['2026-11-20']) })], NOW);
  eq('cold with a gap', [m.status, m.thisWeek, m.daysSince, m.streakWeeks], ['cold', 0, 12, 0]);
  eq('cold nudge mentions days', /12 days/.test(nudge(m)), true);

  m = computeMomentum([mk({ type: 'recurring', history: hist(['2026-11-27']) })], NOW);
  eq('streak grace: empty current week keeps last week streak', m.streakWeeks, 1);

  m = computeMomentum([mk({ type: 'recurring', history: hist(['2026-12-01']) })], NOW);
  eq('warm', [m.status, nudge(m).includes('2 more')], ['warm', true]);

  const goalTasks = tasksForGoal([mk({ id: '1', goalId: 'g' }), mk({ id: '2', projectId: 'p' }), mk({ id: '3' }), mk({ id: '4', goalId: 'g', deleted: true })], [{ id: 'p', goalId: 'g' } as any], 'g');
  eq('goal tasks include project tasks, exclude deleted', goalTasks.map(t => t.id), ['1', '2']);
}

// ---------- AppSheet / Google Sheet vehicle migration (rows copied from the real sheet) ----------
{
  eq('date dd/MM/yyyy HH:mm:ss', parseSheetDate('06/10/2020 08:30:00')?.ts, '2020-10-06 08:30:00');
  eq('date d/M/yyyy', parseSheetDate('25/2/2023')?.date, '2023-02-25');
  eq('date long month', parseSheetDate('22 March 2022')?.date, '2022-03-22');
  eq('date iso', parseSheetDate('2024-07-26')?.date, '2024-07-26');
  eq('date real Date cell', parseSheetDate(new Date(2024, 7, 19, 16, 31, 59))?.ts, '2024-08-19 16:32:00');
  eq('date bad', [parseSheetDate('31/02/2024'), parseSheetDate('abc'), parseSheetDate('')], [null, null, null]);
  eq('number leading', [parseSheetNumber('2000 (6months)'), parseSheetNumber('1,234.5'), parseSheetNumber(''), parseSheetNumber(7)], [2000, 1234.5, 0, 7]);

  const plan = buildPlan({
    VehicleMaster: [
      { 'Timestamp': '17/11/2021 14:51:12', 'Vehicle Name': 'Classic 350', 'Vehicle Type': 'Bike', 'Registration Number': '22BH2484A', 'Chassis Number': 'ME3J3C5FAN2035786', 'Engine Number': 'J3A5FAN2544822', 'Date of Registration': '22 March 2022', 'Registration Valid Upto': '21 March 2037', 'Purchase Amount': '214743', 'Fuel Tank Capacity (L)': '13' },
      { 'Vehicle Name': 'Activa 3G', 'Vehicle Type': 'Scooty', 'Registration Number': 'DL11SL0709', 'Date of Registration': '3 April 2015', 'Purchase Amount': '', 'Fuel Tank Capacity (L)': '5' },
      { 'Vehicle Name': 'Toyota Glanza V CVT', 'Vehicle Type': 'Car', 'Registration Number': 'DL12CS4341', 'Date of Registration': '27 May 2020' },
    ],
    FuelEconomy: [
      { 'Entry No': '3.1', 'Timestamp': '06/10/2020 08:30:00', 'Location': '28.717269, 77.139463', 'Vehicle Name': 'Toyota Glanza V CVT', 'Trip Meter Reading (km)': '5790', 'Avg (km/L)': '19.5', 'Rate (INR/L)': '81.12', 'Amount (INR)': '2400', 'Quantity (L)': '29.59', 'Distance (km)': '0' },
      { 'Entry No': '3.2', 'Timestamp': '14/10/2020 08:30:00', 'Vehicle Name': 'Toyota Glanza V CVT', 'Trip Meter Reading (km)': '6321', 'Rate (INR/L)': '81.12', 'Amount (INR)': '2350', 'Quantity (L)': '28.97', 'Calc Avg (km/L)': '18.32930618' },
      { 'Entry No': '', 'Timestamp': '', 'Vehicle Name': 'Toyota Glanza V CVT', 'Quantity (L)': '' },
    ],
    ServiceCost: [
      { 'Timestamp': '20/08/2024 17:05:08', 'Service Location': '28.647910, 77.326761', 'Vehicle Name': 'Classic 350', 'Trip Meter Reading (km)': '2000 (6months)', 'Service Amount': '349.94', 'Service Date': '03/09/2022', 'Service Description': '' },
    ],
    RTOCost: [
      { 'Vehicle Name': 'Classic 350', 'Trip Meter Reading (km)': '11747', 'RTO Amount': '2864', 'RTO Date': '22/03/2024', 'RTO Valid Upto': '21/03/2026', 'RTO Office and Address': 'RTO Online' },
    ],
    InsuranceCost: [
      { 'Vehicle Name': 'Classic 350', 'Trip Meter Reading (km)': '2.4', 'Insurance Amount': '19848', 'Insurance Date': '22/02/2022', 'Insurance Valid Upto': '26/02/2023', 'Insuring Agency and Address': 'Oriental, 1 Yr OD, 5 Yr TP' },
      { 'Vehicle Name': 'Classic 350', 'Insurance Amount': '21000', 'Insurance Date': '26/02/2023', 'Insurance Valid Upto': '25/02/2024', 'Insuring Agency and Address': 'Oriental' },
    ],
    RSACost: [{ 'Vehicle Name': 'Meteor 350', 'RSA Amount': '1499', 'Purchase Date': '23/07/2023', 'RSA Valid Upto': '13/07/2026', 'RSA Agency and Address': 'Royal Enfield' }],
    AccessoriesCost: [{ 'Vehicle Name': 'Classic 350', 'Purchase Amount': '3500', 'Purchase Date': '20/04/2022', 'Accessory Description': 'Leg Guard', 'Purchased from': 'Delhi' }],
    TyrePressure: [{ 'Timestamp': '02/08/2023 12:15:41', 'Vehicle Name': 'Meteor 350', 'Tyre Pressure': '', 'Charge': '50', 'Date': '23/07/2023' }],
    Parking: [{ 'Location': '28.629393, 77.212400', 'Vehicle Name': 'Meteor 350', 'Charge': '20', 'Date': '14/10/2025' }],
    PollutionCheck: [{ 'PUC Location': '28.647906, 77.326846', 'Vehicle Name': 'Classic 350', 'PUC Amount': '80', 'PUC Date': '26/07/2024', 'PUC Valid Upto': '25/07/2025' }],
    PieMaster: [{ 'Vehicle Name': 'Meteor 350', 'Head': 'Road Tax', 'Value': '2850' }],
  });

  eq('3 vehicles mapped', plan.vehicles.map(v => [v.vehicleName, v.vehicleType, v.registrationNumber, v.makeYear]), [['Classic 350', 'motorcycle', '22BH2484A', 2022], ['Activa 3G', 'scooter', 'DL11SL0709', 2015], ['Toyota Glanza V CVT', 'car', 'DL12CS4341', 2020]]);
  eq('vehicle extras', [plan.vehicles[0].vinNumber, plan.vehicles[0].fuelTankCapacityL, plan.vehicles[0].purchaseAmount], ['ME3J3C5FAN2035786', 13, 214743]);
  eq('blank price stays undefined', plan.vehicles[1].purchaseAmount, undefined);
  const fuel = plan.logs.filter(l => l.collection === 'vehicle_fuel_logs');
  eq('fuel rows kept, empty row skipped', [fuel.length, plan.skipped.filter(s => s.tab === 'FuelEconomy').length], [2, 1]);
  eq('fuel fields', [fuel[0].data.odometerReading, fuel[0].data.quantity, fuel[0].data.totalAmount, fuel[0].data.pricePerLiter, fuel[0].data.logTimestamp, fuel[0].data.refuelDate], [5790, 29.59, 2400, 81.12, '2020-10-06 08:30:00', '2020-10-06']);
  eq('max odometer per vehicle', plan.maxOdometer['toyotaglanzavcvt'], 6321);
  const svc = plan.logs.filter(l => l.collection === 'vehicle_service_logs');
  eq('service + RTO land in service logs', svc.length, 2);
  eq('service interval text kept, odometer numeric', [svc[0].data.odometerReading, svc[0].data.remarks, svc[0].data.logTimestamp], [2000, 'Service · Interval: 2000 (6months)', '2022-09-03 00:00:00']);
  eq('rto remark', svc[1].data.remarks, 'RTO / road tax — RTO Online (valid upto 2026-03-21)');
  eq('insurance expiry = latest', plan.insuranceExpiry['classic350'], '2024-02-25');
  const ins = plan.logs.filter(l => l.collection === 'vehicle_insurance_logs');
  eq('insurance fields', [ins[0].data.renewalDate, ins[0].data.validUptoDate, ins[0].data.price, ins[0].data.insuranceCompany], ['2022-02-22', '2023-02-26', 19848, 'Oriental, 1 Yr OD, 5 Yr TP']);
  eq('rsa -> roadside', plan.logs.find(l => l.collection === 'vehicle_roadside_logs')?.data.expiryDate, '2026-07-13');
  eq('accessory', plan.logs.find(l => l.collection === 'vehicle_accessory_logs')?.data, { description: 'Leg Guard', price: 3500, source: 'Delhi', purchaseDate: '2022-04-20' });
  eq('tyre with blank psi keeps the charge', plan.logs.find(l => l.collection === 'vehicle_tyre_logs')?.data, { tyrePressurePsi: 0, pricePaid: 50, logTimestamp: '2023-07-23 00:00:00' });
  eq('parking', plan.logs.find(l => l.collection === 'vehicle_parking_logs')?.data.pricePaid, 20);
  eq('pollution', plan.logs.find(l => l.collection === 'vehicle_pollution_logs')?.data.expiryDate, '2025-07-25');
  eq('PieMaster ignored (derived data)', [plan.tabsIgnored, plan.tabsFound.length], [['PieMaster'], 10]);
  eq('import keys unique', new Set(plan.logs.map(l => l.importKey)).size, plan.logs.length);

  const dup = buildPlan({ Parking: [{ 'Vehicle Name': 'A', 'Charge': '20', 'Date': '14/10/2025' }, { 'Vehicle Name': 'A', 'Charge': '20', 'Date': '14/10/2025' }] });
  eq('identical rows get distinct, stable keys', dup.logs.map(l => l.importKey.endsWith('#2')), [false, true]);
  eq('vehicle match ignores case and spaces', [matchVehicleId('classic  350', [{ id: 'v1', vehicleName: 'Classic 350' }]), matchVehicleId('Nope', [{ id: 'v1', vehicleName: 'Classic 350' }])], ['v1', null]);
}

// ---------- lists as informative logs ----------
{
  eq('emoji by keyword', [listEmoji('Grocery run'), listEmoji('Movies to watch'), listEmoji('Trip to Goa'), listEmoji('Random'), listEmoji('Gift ideas')], ['🛒', '🎬', '✈️', '📝', '🎁']);
  eq('copy text has no done marks', listAsText(' Books ', [{ content: 'Dune', order: 1 }, { content: ' ', order: 2 }, { content: 'Emma', order: 0 }]), 'Books\n- Emma\n- Dune');
  eq('empty list copies title only', listAsText('Empty', []), 'Empty');
}


// ---------- free scan service (Cloudflare Worker): auth, routing, AI call shape (fetch and AI are faked) ----------
async function workerTests() {
  eq('data url parsed', parseDataUrl('data:image/jpeg;base64,AAAA'), { mimeType: 'image/jpeg', data: 'AAAA' });
  eq('data url rejects text files', parseDataUrl('data:text/plain;base64,AAAA'), null);
  eq('pdf data url ok', parseDataUrl('data:application/pdf;base64,JVBER')?.mimeType, 'application/pdf');
  eq('json inside fences', wExtractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  const hits = new Map<string, number[]>();
  eq('rate limit trips on the 3rd call', [1, 2, 3].map(() => isRateLimited(hits, 'u', 2, 1000)), [false, false, true]);
  eq('rate limit window slides', isRateLimited(hits, 'u', 2, 1000 + 61000), false);
  const allowed = buildAllowedOrigins('https://x.example');
  eq('cors allowed vs not', [!!corsHeaders('capacitor://localhost', allowed)['Access-Control-Allow-Origin'], Object.keys(corsHeaders('https://evil.example', allowed)).length, !!corsHeaders('https://x.example', allowed)['Access-Control-Allow-Origin']], [true, 0, true]);
  eq('all five endpoints registered', Object.keys(TASKS).sort(), ['/api/analyze-nutrition', '/api/estimate-calories', '/api/scan-card', '/api/scan-inventory', '/api/scan-vehicle-rc']);
  eq('nutrition schema complete', [Object.keys(TASKS['/api/analyze-nutrition'].schema.properties).length, TASKS['/api/analyze-nutrition'].schema.properties.selenium.type, TASKS['/api/analyze-nutrition'].schema.properties.calories.type], [34, 'number', 'integer']);

  (globalThis as any).fetch = async (url: string, init: any) => {
    const token = JSON.parse(init.body).idToken;
    if (!String(url).includes('identitytoolkit')) throw new Error('unexpected fetch ' + url);
    if (token === 'good') return { ok: true, json: async () => ({ users: [{ localId: 'u1' }] }) };
    if (token === 'rate') return { ok: true, json: async () => ({ users: [{ localId: 'u2' }] }) };
    if (token === 'down') throw new Error('network');
    return { ok: false, json: async () => ({}) };
  };
  const aiCalls: any[] = [];
  let aiMode = 'ok';
  const env: any = {
    RATE_LIMIT_PER_MINUTE: '100',
    AI: {
      run: async (model: string, input: any) => {
        aiCalls.push({ model, input });
        if (aiMode === 'quota') throw new Error('4006: you have used up your daily free allocation of 10,000 neurons');
        if (aiMode === 'badschema' && input.response_format) throw new Error('response_format is not supported');
        return { response: { title: 'Card', category: 'other', expiryDate: '2030-01-31', calories: 420, breakdown: 'ok' }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
      },
    },
  };
  const call = async (path: string, body: any, token = 'good', method = 'POST', origin?: string) => {
    const headers: any = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (origin) headers.Origin = origin;
    const res = await worker.fetch(new Request('https://scan.example' + path, { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined }), env);
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* plain text */ }
    return { status: res.status, json, text, res };
  };

  eq('healthz', (await call('/healthz', null, '', 'GET')).text, 'ok');
  eq('unknown route', (await call('/nope', {}, 'good')).status, 404);
  eq('no token -> 401', (await call('/api/estimate-calories', {}, '')).status, 401);
  eq('bad token -> 401', (await call('/api/estimate-calories', {}, 'bad')).status, 401);
  eq('verifier down -> 503', (await call('/api/estimate-calories', {}, 'down')).status, 503);
  const pre = await call('/api/scan-card', null, '', 'OPTIONS', 'capacitor://localhost');
  eq('preflight', [pre.status, pre.res.headers.get('Access-Control-Allow-Origin')], [204, 'capacitor://localhost']);

  let r = await call('/api/estimate-calories', { mealName: 'Dal chawal' });
  eq('calories ok', [r.status, r.json?.success, r.json?.data?.calories, 'usage' in (r.json || {})], [200, true, 420, false]);
  eq('text model used for text', aiCalls[0].model, '@cf/meta/llama-3.1-8b-instruct-fp8');
  eq('schema sent as json_schema', aiCalls[0].input.response_format?.type, 'json_schema');
  eq('prompt carries the meal', String(aiCalls[0].input.messages[0].content).includes('Dal chawal'), true);

  r = await call('/api/scan-card', {});
  eq('scan-card needs image', [r.status, r.json?.error], [400, 'frontImage base64 data URL is required']);
  r = await call('/api/scan-card', { frontImage: 'data:text/plain;base64,AAAA' });
  eq('scan-card rejects other types', r.status, 400);
  aiCalls.length = 0;
  r = await call('/api/scan-card', { frontImage: 'data:image/jpeg;base64,AAAA', backImage: 'data:image/png;base64,BBBB' });
  eq('scan-card ok with usage', [r.status, r.json?.data?.title, r.json?.usage?.totalTokenCount], [200, 'Card', 30]);
  eq('one vision call per image', [aiCalls.length, aiCalls[0].model.includes('vision')], [2, true]);
  eq('image passed as data url', aiCalls[0].input.messages[0].content[1].image_url.url, 'data:image/jpeg;base64,AAAA');

  r = await call('/api/scan-vehicle-rc', { documentImage: 'data:image/png;base64,AAAA' });
  eq('rc ok', r.status, 200);
  r = await call('/api/scan-inventory', { image: 'data:image/png;base64,AAAA' });
  eq('inventory ok', r.status, 200);
  r = await call('/api/analyze-nutrition', { description: '2 rotis and dal' });
  eq('nutrition ok', r.status, 200);
  r = await call('/api/analyze-nutrition', { description: '' });
  eq('nutrition needs text', r.status, 400);

  // PDFs: no markdown converter on the fake binding -> friendly 422
  r = await call('/api/scan-card', { frontImage: 'data:application/pdf;base64,JVBERi0=' });
  eq('pdf without converter -> friendly 422', [r.status, /scanned PDF/.test(r.json?.error || '')], [422, true]);
  env.AI.toMarkdown = async () => [{ data: 'POLICY NUMBER 12345 expires 2027-01-31 ...........' }];
  aiCalls.length = 0;
  r = await call('/api/scan-card', { frontImage: 'data:application/pdf;base64,JVBERi0=' });
  eq('pdf text goes to the text model', [r.status, aiCalls[0].model.includes('llama-3.1-8b'), String(aiCalls[0].input.messages[0].content).includes('POLICY NUMBER 12345')], [200, true, true]);

  aiMode = 'badschema';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('retries without response_format', [r.status, aiCalls.length, !!aiCalls[1]?.input.response_format], [200, 2, false]);
  aiMode = 'quota';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('quota -> friendly 422, no retry', [r.status, /allowance is used up/.test(r.json?.error || ''), aiCalls.length], [422, true, 1]);
  aiMode = 'ok';

  env.RATE_LIMIT_PER_MINUTE = '3';
  const results: number[] = [];
  for (let i = 0; i < 5; i++) results.push((await call('/api/estimate-calories', { mealName: 'x' }, 'rate')).status);
  eq('per-user rate limit', results, [200, 200, 200, 429, 429]);
}

aiTests()
  .then(workerTests)
  .catch((e) => { failed++; console.log('FAIL ai tests crashed:', e?.message || e); })
  .finally(() => {
    console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} checks passed`);
    process.exit(failed ? 1 : 0);
  });
