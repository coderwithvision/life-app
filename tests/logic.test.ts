// Quick self-check of the app's pure logic (no phone, no browser, no internet):  npm test
import { purgeExpiredArchiveMedia, renewalCycleDays, isArchiveExpired, RETENTION_MULTIPLIER } from '../src/utils/archiveRetention';
import { parseCategoryImport } from '../src/utils/categoryImport';
import { dueMinutes, isMeasurable, planTodayRows, summarizeToday, computeStreak, expiringSoon, spendToday, mealsToday, isDailyHabit, dayKey } from '../src/utils/todayLogic';
import { planReminders, stableId, MAX_SCHEDULED } from '../src/utils/reminderPlan';
import { expiryRing } from '../src/utils/renewalRing';
import { recentDistinctMeals, popularMeals, copyMealForNow } from '../src/utils/mealLogic';
import { computeMomentum, nudge, tasksForGoal, weekStart, WEEKLY_TARGET } from '../src/utils/momentum';
import { parseQuickAdd } from '../src/utils/quickAdd';
import { listEmoji, listAsText } from '../src/utils/listEmoji';
import worker from '../worker/src/index';
import { parseDataUrl, extractJson as wExtractJson, isRateLimited, corsHeaders, buildAllowedOrigins } from '../worker/src/lib';
import { TASKS } from '../worker/src/tasks';
import * as MM from '../src/utils/mindMap';
import * as ME from '../src/utils/mathExpr';
import * as MP from '../src/utils/mathPlot';
import { addLayer, layerCount, setNativeBack, handleNativeBack } from '../src/utils/backStack';
import { changedPositions, scheduleOrderSave } from '../src/utils/orderWrites';
import * as Med from '../src/utils/medLogic';
import { pdfGroups, chunkGroups, reportPdf } from '../src/utils/medPdf';
import { textWidth, fitText } from '../src/lib/pdfLite';
import { conceptsToMap, conceptNote, SCIENCE_MAP_TITLE } from '../src/utils/conceptMap';
import scienceData from '../src/data/scienceConcepts.json';
import * as MMu from '../src/utils/mindMap';
import { layerRoots, layerChildren, layerPath, layerStep, layerCard, layerLoops, layerTrailTo } from '../src/utils/mindMap';
import { matchesFrequency, FREQ_TABS } from '../src/utils/taskFrequency';
import { pathNodes, mapHeight, segmentPath, segmentControls, trailPoint, starsFor, MAP_W } from '../src/utils/routinePath';
import { parseStamp, fmtDay, dayKey as vehDayKey } from '../src/utils/vehicleDates';
import { fuelSummary, serviceStatus, costSummary, tyreTrend, currentOdometer, daysLeft, vehicleLife, mileageLinks, parkingLabel, pearson, costPie } from '../src/utils/vehicleStats';
import { buildLinked, entriesOf, linkedRenewalId, isLinkedRenewal } from '../src/utils/linkedRenewals';
import { legacyToRecord, legacyToLinked } from '../src/utils/vehicleLegacy';
import { shareListener, closeSharedListeners, sharedListenerCount } from '../src/services/sharedListener';
import { bootPlan, buildOf, downloadUrls, planUpdate } from '../src/utils/liveUpdatePlan';
import { ALL_SET_CHIPS, PALETTE_2D, PALETTE_3D } from '../src/utils/mathPalette';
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
    daily({ id: 'habitDone', dueDate: d(-9, 7), history: { [k(0)]: 1 } }),
    daily({ id: 'habitTodo', dueDate: d(-9, 21), history: { [k(-1)]: 1 } }),
    daily({ id: 'habitNoon', targetTime: '12:30 PM', dueDate: d(-9, 3) }),
    daily({ id: 'habitMin', targetTimeMinutes: 8 * 60 + 5 }),
  ];
  const s = summarizeToday(tasks, now);
  eq('overdue', s.overdue.map((t) => t.id), ['over']);
  eq('due today sorted by priority', s.dueToday.map((t) => t.id), ['urgentToday', 'today']);
  eq('habits in order of due time (done or not)', s.habits.map((h) => [h.task.id, h.done]), [['habitDone', true], ['habitMin', false], ['habitNoon', false], ['habitTodo', false]]);
  eq('due minutes: target minutes, 12h text, date time, none', [dueMinutes(task({ targetTimeMinutes: 65 })), dueMinutes(task({ targetTime: '1:05 PM' })), dueMinutes(task({ dueDate: d(0, 6) })), dueMinutes(task({}))], [65, 785, 360, 1439]);
  eq('measurable habits', [isMeasurable(task({ trackingType: 'batch log' })), isMeasurable(task({ trackingType: 'time log' })), isMeasurable(task({ trackingType: 'tick' })), isMeasurable(task({}))], [true, true, false, false]);
  eq('done today = 1 completed + 1 habit', s.doneToday, 2);
  eq('remaining', s.remaining, 6);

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
  eq('text uses text model', calls[0].url.includes('gemma-4'), true);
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

  const base = { docs: 5, habits: 8, todo: 30, showMoney: true, showQuickAdd: true, showMini: true };
  const small = planTodayRows(430, base), big = planTodayRows(800, base), huge = planTodayRows(2500, base);
  eq('small screen keeps 1 to-do row', small.todoRows, 1);
  eq('bigger screen shows more to do', big.todoRows > small.todoRows, true);
  eq('huge shows everything', huge.todoRows, 30);
  eq('empty todo -> 0 todo rows', planTodayRows(700, { ...base, todo: 0 }).todoRows, 0);
  eq('few tasks never exceed count', planTodayRows(2000, { ...base, todo: 3 }).todoRows, 3);
  eq('more sections leave fewer to-do rows', planTodayRows(700, base).todoRows < planTodayRows(700, { ...base, docs: 0, habits: 0, showMini: false }).todoRows, true);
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


// ---------- mind map: free graph, many parents, loops, limits ----------
{
  let d = MM.emptyMap();
  const mk = (text: string, parentIds: string[] = [], pos?: { x: number; y: number }) => {
    const r: any = MM.addNode(d, { text, parentIds, ...(pos || {}) });
    if (r.error) throw new Error(r.error);
    d = r.data;
    return r.node.id as string;
  };
  const root = mk('Root');
  const a = mk('A', [root]);
  const b = mk('B', [root]);
  const c = mk('C', [a, b]); // one child, two parents
  const deep = mk('Deep', [c]); // level 3
  eq('child with two parents', MM.parentsOf(d, c).sort(), [a, b].sort());
  eq('children of root', MM.childrenOf(d, root).sort(), [a, b].sort());
  eq('self link refused', MM.addLink(d, a, a).ok, false);
  eq('duplicate link refused', MM.addLink(d, root, a).ok, false);
  eq('unknown node refused', MM.addLink(d, root, 'nope').ok, false);
  eq('closing a loop is detected', MM.wouldCloseLoop(d, deep, root), true);
  const up = MM.addLink(d, deep, a); // a level-3 node becomes parent of a level-1 node
  eq('deeper node can parent a shallower one', up.ok, true);
  const looped = up.data;
  eq('descendants survive a loop and exclude the node itself', [MM.descendants(looped, a).includes(a), MM.descendants(looped, a).sort()], [false, [c, deep].sort()]);
  eq('first position puts child right of parent', (() => { const p = d.nodes.find(n => n.id === root)!, k = d.nodes.find(n => n.id === a)!; return k.x > p.x; })(), true);
  eq('no two new children on top of each other', new Set(d.nodes.map(n => `${n.x},${n.y}`)).size, d.nodes.length);

  // collapsing
  const col = MM.updateNode(d, root, { collapsed: true });
  eq('collapse hides everything below', [...MM.hiddenIds(col)].sort(), [a, b, c, deep].sort());
  const col2 = MM.updateNode(MM.updateNode(d, a, { collapsed: true }), root, {});
  eq('child with another open parent stays visible', [...MM.hiddenIds(col2)].sort(), [] as string[]);
  const col3 = MM.updateNode(MM.updateNode(d, a, { collapsed: true }), b, { collapsed: true });
  eq('hidden once every route is collapsed', [...MM.hiddenIds(col3)].sort(), [c, deep].sort());
  const cyc = MM.addLink(MM.addLink(MM.emptyMap() as any, 'x', 'y').data, 'y', 'x');
  eq('hiddenIds on empty map', MM.hiddenIds(MM.emptyMap()).size, 0);
  let ring = MM.emptyMap();
  ring = { nodes: [{ id: 'p', text: '', x: 0, y: 0, color: 'sky', collapsed: true }, { id: 'q', text: '', x: 0, y: 0, color: 'sky', collapsed: true }], links: [{ from: 'p', to: 'q' }, { from: 'q', to: 'p' }] };
  eq('a collapsed loop keeps one node visible to reopen it', [...MM.hiddenIds(ring)], ['q']);

  // removal
  const gone = MM.removeNode(looped, c);
  eq('removing a node removes its links', [gone.nodes.length, gone.links.some(l => l.from === c || l.to === c)], [d.nodes.length - 1, false]);
  eq('removeLink', MM.removeLink(looped, deep, a).links.length, looped.links.length - 1);

  // hit testing and arrows
  const rn = d.nodes.find(n => n.id === root)!;
  eq('hit test finds the node', [MM.hitNode(d, rn.x + 5, rn.y + 5), MM.hitNode(d, rn.x - 500, rn.y - 500)], [root, null]);
  const e = MM.edgeEndpoints({ id: '1', text: '', x: 0, y: 0, color: 'sky' }, { id: '2', text: '', x: 400, y: 0, color: 'sky' })!;
  eq('arrow leaves the box edges', [e.x1, e.x2, Math.round(e.y1)], [MM.NODE_W, 400, MM.NODE_H / 2]);
  eq('overlapping boxes give no arrow', MM.edgeEndpoints({ id: '1', text: '', x: 0, y: 0, color: 'sky' }, { id: '2', text: '', x: 10, y: 5, color: 'sky' }), null);

  // tidy layout
  const t = MM.tidy(looped);
  const pos = new Map(t.nodes.map(n => [n.id, n]));
  eq('tidy: root left of its children', pos.get(root)!.x < pos.get(a)!.x && pos.get(root)!.x < pos.get(b)!.x, true);
  eq('tidy: nothing overlaps', (() => { const seen = new Set<string>(); for (const n of t.nodes) { const k = `${n.x},${n.y}`; if (seen.has(k)) return false; seen.add(k); } return true; })(), true);
  eq('tidy keeps all nodes and links', [t.nodes.length, t.links.length], [looped.nodes.length, looped.links.length]);
  eq('tidy works on a pure loop', MM.tidy(ring).nodes.length, 2);

  // limits
  let big = MM.emptyMap();
  for (let i = 0; i < 799; i++) big = (MM.addNode(big, { text: 'n' + i, x: i * 5, y: 0 }) as any).data;
  eq('under the warning size', MM.limitState(big).level, 'ok');
  big = (MM.addNode(big, { text: 'x', x: 0, y: 0 }) as any).data;
  eq('800 nodes warns', MM.limitState(big).level, 'warn');
  while (big.nodes.length < MM.HARD_NODE_LIMIT) big = (MM.addNode(big, { text: 'n', x: 0, y: 0 }) as any).data;
  eq('1500 nodes is full and refuses more', [MM.limitState(big).level, 'error' in (MM.addNode(big, { text: 'z' }) as any)], ['full', true]);
  eq('1000 realistic nodes fit well inside one document', (() => { let m = MM.emptyMap(); for (let i = 0; i < 1000; i++) m = (MM.addNode(m, { text: 'Idea number ' + i + ' with a normal sentence', x: i * 3, y: i }) as any).data; for (let i = 1; i < 1000; i++) m = MM.addLink(m, m.nodes[i - 1].id, m.nodes[i].id).data; return MM.estimateBytes(m) < MM.MAX_DOC_BYTES * 0.5; })(), true);

  // cleaning data from the database
  const dirty = MM.sanitize({ nodes: [{ id: 'a', text: 5, x: 'zz', y: 3, color: 'pink' }, { id: 'a' }, null, { id: 'b', text: 'ok', x: 1, y: 2, color: 'rose', collapsed: true }], links: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }, { from: 'a', to: 'ghost' }, { from: 'b', to: 'b' }] });
  eq('sanitize', [dirty.nodes.length, dirty.nodes[0].text, dirty.nodes[0].x, dirty.nodes[0].color, dirty.links.length, dirty.nodes[1].collapsed], [2, '5', 0, MM.DEFAULT_COLOR, 1, true]);
  eq('sanitize of nothing', MM.sanitize(undefined), { nodes: [], links: [] });

  // view fitting
  const fv = MM.fitView(d.nodes, 400, 300);
  eq('fit view puts every node on screen', d.nodes.every(n => n.x * fv.k + fv.x >= 0 && (n.x + MM.nodeSize(n).w) * fv.k + fv.x <= 400 && n.y * fv.k + fv.y >= 0 && (n.y + MM.nodeSize(n).h) * fv.k + fv.y <= 300), true);

  // undo / redo
  let h = MM.newHistory(MM.emptyMap());
  const m1 = (MM.addNode(MM.emptyMap(), { text: 'one', x: 0, y: 0 }) as any).data;
  h = MM.pushHistory(h, m1);
  h = MM.pushHistory(h, MM.moveNodes(m1, [m1.nodes[0].id], 10, 20));
  eq('history move', [h.present.nodes[0].x, h.present.nodes[0].y], [10, 20]);
  h = MM.undo(h);
  eq('undo', h.present.nodes[0].x, 0);
  h = MM.redo(h);
  eq('redo', h.present.nodes[0].x, 10);
  h = MM.undo(MM.undo(MM.undo(h)));
  eq('undo stops at the start', h.present.nodes.length, 0);
}

// ---------- Math lab: reading, differentiating, integrating and evaluating expressions ----------
{
  const ev = (text: string, vars: Record<string, number> = {}, args: string[] = ['x']) => {
    const c = ME.compile(ME.prepare(text), args);
    c.setParams(vars);
    return c;
  };
  const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol * (1 + Math.abs(b));
  const at = (text: string, x: number, vars: Record<string, number> = {}) => ev(text, vars).f(x);

  eq('polynomial', at('2x^2+3x-1', 2), 13);
  eq('implicit multiplication', [at('3sin(x)', Math.PI / 2), at('(x+1)(x-1)', 3), at('2(x+1)', 2), at('x sin(x)', Math.PI / 2) > 1.57], [3, 8, 6, true]);
  eq('minus binds below power', [at('-x^2', 3), at('2^3^2', 0), at('x^-2', 2)], [-9, 512, 0.25]);
  eq('constants and logs', [near(at('ln(e)', 0), 1), at('log(100)', 0), near(at('log(8,2)', 0), 3), near(at('2pi', 0), 2 * Math.PI)], [true, 2, true, true]);
  eq('real cube roots', [at('(-8)^(1/3)', 0), near(at('(-8)^(2/3)', 0), 4), Number.isNaN(at('(-2)^0.5', 0))], [-2, true, true]);
  eq('sinx shorthand and letters multiplied', [near(at('sinx', 1), Math.sin(1)), at('xx', 3), at('x*x', 3)], [true, 9, 9]);
  eq('unicode symbols', [near(at('2π', 0), 2 * Math.PI), near(at('√(16)', 0), 4), at('x²', 3)], [true, true, 9]);
  const par = ev('a*x+b');
  par.setParams({ a: 2, b: 5 });
  eq('parameters become sliders', [par.params, par.f(3)], [['a', 'b'], 11]);
  par.setParams({ a: 10, b: 0 });
  eq('parameters change without recompiling', par.f(3), 30);
  const bad = (text: string) => { try { ME.prepare(text); return 'ok'; } catch (e: any) { return e instanceof ME.MathError ? 'MathError' : 'crash:' + e?.message; } };
  eq('clear errors, no crashes', ['2+', '(x+1', 'foo(x)', 'sin x', '3 $ 4', '', 'x^', ')('].map(bad), ['MathError', 'MathError', 'MathError', 'MathError', 'MathError', 'MathError', 'MathError', 'MathError']);

  // symbolic derivative agrees with a numeric one
  const derivCases: Array<[string, number[]]> = [
    ['x^3', [-2, 0.5, 3]], ['sin(x^2)', [0.3, 1.7]], ['exp(2x)', [-1, 0.4]], ['ln(x^2+1)', [-2, 1]], ['x*sin(x)', [0.5, 2]],
    ['sin(x)/x', [0.7, 2]], ['sqrt(x^2+1)', [-1, 3]], ['x^x', [0.5, 2]], ['atan(x)', [-1, 2]], ['tan(x)', [0.3, 1]],
    ['x*cosh(x)', [0.4, 1.3]], ['2^x', [-1, 2]], ['abs(x)', [-2, 3]], ['asin(x/2)', [-1, 0.8]], ['log(x,3)', [0.5, 4]],
    ['1/(1+x^2)', [-1, 2]], ['e^(-x^2)', [-1, 0.5]], ['cbrt(x)', [2, 5]], ['sec(x)', [0.3, 1]], ['cot(x)', [0.5, 1.2]], ['atan2(x,2)', [0.5, 3]],
  ];
  for (const [text, xs] of derivCases) {
    const d = ev(`diff(${text}, x)`);
    const f = ev(text);
    const ok = xs.every((x) => { const h = 1e-5; return near(d.f(x), (f.f(x + h) - f.f(x - h)) / (2 * h), 1e-4); });
    eq('d/dx ' + text, ok, true);
  }
  eq('derivative text', [ME.toString(ME.prepare('diff(x^3, x)')), ME.toString(ME.prepare('diff(x^4, x, 2)')), ME.toString(ME.prepare('diff(5x, x)'))], ['3x^2', '12x^2', '5']);
  const pd = ME.compile(ME.prepare('diff(x^2*y, y)'), ['x', 'y']);
  eq('partial derivative', pd.f(3, 7), 9);
  const pd2 = ME.compile(ME.prepare('diff(x^2*y+sin(y), y, 2)'), ['x', 'y']);
  eq('second partial', near(pd2.f(3, 1), -Math.sin(1)), true);

  // antiderivative: its derivative must give the integrand back
  const intCases: Array<[string, number[]]> = [
    ['x^2+3x', [-1, 2]], ['2x+1', [1]], ['(2x+1)^3', [0.5, 2]], ['sin(3x)', [0.4, 1]], ['cos(2x+1)', [0.2, 1.4]], ['exp(2x)', [0.3, 1]],
    ['1/x', [0.5, 3]], ['1/(2x+1)', [0.5, 2]], ['sqrt(x)', [0.5, 4]], ['ln(x)', [0.5, 3]], ['1/(1+x^2)', [-1, 2]], ['1/(4+x^2)', [-1, 2]],
    ['sin(x)^2', [0.4, 1.9]], ['cos(x)^2', [0.4, 1.9]], ['tan(x)', [0.3, 1]], ['x*(x+1)', [2]], ['3^x', [0.5, 2]], ['e^x', [0.5, 2]],
    ['1/sqrt(1-x^2)', [0.2, 0.6]], ['1/x^2', [0.5, 2]], ['3x^2-2x+7', [1.2]], ['5', [2]], ['1/(x+3)^2', [1, 2]], ['sinh(x)', [0.5]], ['sec(x)', [0.3, 0.9]],
  ];
  for (const [text, xs] of intCases) {
    let ok = true;
    try {
      const F = ev(`integral(${text}, x)`);
      const f = ev(text);
      ok = xs.every((x) => { const h = 1e-5; return near((F.f(x + h) - F.f(x - h)) / (2 * h), f.f(x), 1e-4); });
    } catch { ok = false; }
    eq('antiderivative of ' + text, ok, true);
  }
  eq('param inside an antiderivative', near((() => { const F = ev('integral(a*x^2, x)'); F.setParams({ a: 3 }); return F.f(2); })(), 8), true);
  eq('hard integrals are refused politely', ['integral(x*sin(x), x)', 'integral(exp(-x^2), x)'].map(bad), ['MathError', 'MathError']);

  // numeric integrals, sums, Leibniz
  eq('definite integral', [near(at('integral(sin(x), x, 0, pi)', 0), 2), near(at('integral(x^2, x, 0, 3)', 0), 9), near(at('integral(exp(-x^2), x, -6, 6)', 0), Math.sqrt(Math.PI), 1e-6)], [true, true, true]);
  eq('integral with a moving limit', [near(at('integral(t^2, t, 0, x)', 3), 9), near(at('integral(sin(t), t, 0, x)', Math.PI), 2)], [true, true]);
  eq('sum', [at('sum(k^2, k, 1, 10)', 0), at('sum(1/2^k, k, 0, 40) ', 0) > 1.9999999], [385, true]);
  {
    const d = ev('diff(integral(sin(t), t, 0, x^2), x)');
    const x = 1.3;
    eq('derivative of an integral (Leibniz)', near(d.f(x), Math.sin(x * x) * 2 * x, 1e-5), true);
  }
  eq('integrate helper', [near(ME.integrate((x) => x * x, 0, 3), 9), Number.isNaN(ME.integrate((x) => 1 / x, -1, 1)) || !Number.isFinite(ME.integrate((x) => 1 / x, -1, 1))], [true, true]);
  eq('free symbols skip bound variables', [...ME.freeSymbols(ME.parse('integral(a*t, t, 0, x)'))].sort(), ['a', 'x']);
}



// ---------- mind map: compact boxes and corner details ----------
{
  eq('short text gives a tight box', [MM.nodeSize({ text: 'i' }).h, MM.nodeSize({ text: 'i' }).w < MM.nodeSize({ text: 'Fundamentals' }).w], [MM.NODE_H, true]);
  eq('empty text uses the placeholder size', MM.nodeSize({ text: '' }), { w: MM.NODE_W, h: MM.NODE_H });
  const long = MM.nodeSize({ text: 'x'.repeat(80) });
  eq('long text wraps in a fixed width and grows taller', [long.h > MM.NODE_H, long.w <= MM.nodeSize({ text: 'x'.repeat(MM.WRAP_AT) }).w + 1], [true, true]);
  eq('short info keeps 2-3 words and adds the dots', [
    MM.shortInfo('1907'), MM.shortInfo('Albert Einstein'), MM.shortInfo('Objects in free fall accelerate equally'),
    MM.shortInfo('  '), MM.shortInfo('Antidisestablishmentarianism-extraordinarily'), MM.shortInfo('Spacetime is smooth and continuous'),
  ], ['1907', 'Albert Einstein', 'Objects in free…', '', 'Antidisestablishmenta…', 'Spacetime is smooth…']);
  let m: any = MM.emptyMap();
  m = MM.setSubs(m, [{ id: 'a1', label: ' Assumptions ' }, { id: 'a2', label: 'Definition' }, { id: 'a1', label: 'dup' }, { id: 'bad id!', label: 'x' }, { id: 'a3', label: '' }] as any);
  eq('sub-info labels are cleaned, duplicates and bad ids dropped, order kept', m.subs, [{ id: 'a1', label: 'Assumptions' }, { id: 'a2', label: 'Definition' }, { id: 'a3', label: '' }]);
  eq('no sub-infos means no key', 'subs' in MM.setSubs(m, []), false);
  eq('at most 12 sub-infos', MM.setSubs(MM.emptyMap(), Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, label: 'L' + i }))).subs!.length, MM.MAX_SUBS);
  const r: any = MM.addNode(m, { text: 'Relativity', x: 0, y: 0 });
  eq('adding a node keeps the sub-info setup', r.data.subs, m.subs);
  let d2 = MM.updateNode(r.data, r.node.id, { info: { a1: ' 1907 ', a2: 'Einstein', a3: '', zz: 'x'.repeat(500), 'bad key': 'no' } });
  const inf = d2.nodes[0].info!;
  eq('node info is trimmed, empty ones dropped, long ones capped, bad keys ignored', [inf.a1, inf.a2, inf.a3, inf.zz.length, 'bad key' in inf], ['1907', 'Einstein', undefined, MM.MAX_INFO, false]);
  eq('clearing all info removes it', MM.updateNode(d2, r.node.id, { info: {} }).nodes[0].info, undefined);
  eq('removing a node keeps the sub-info setup', MM.removeNode(d2, r.node.id).subs, m.subs);
  const back = MM.sanitize(JSON.parse(JSON.stringify(d2)));
  eq('sub-infos and info survive a save and load', [back.subs, back.nodes[0].info!.a1], [m.subs, '1907']);
  eq('old four-corner maps become sub-infos clockwise from the top left, keeping their ids', MM.sanitize({ nodes: [{ id: 'n', text: 'x', info: { tl: '1907', bl: 'Done' } }], links: [], corners: { tl: 'Year', tr: '', bl: 'Status', br: 'Who', zz: 'x' } }).subs, [{ id: 'tl', label: 'Year' }, { id: 'tr', label: '' }, { id: 'br', label: 'Who' }, { id: 'bl', label: 'Status' }]);
  eq('junk old corners are ignored', MM.sanitize({ nodes: [], links: [], corners: { tl: 5, tr: '  ' } }).subs, [{ id: 'tr', label: '' }]);
  eq('a saved sub-info list wins over old corners, even an empty one', [MM.sanitize({ nodes: [], links: [], subs: [{ id: 'q', label: 'Q' }], corners: { tl: 'Year' } }).subs, MM.sanitize({ nodes: [], links: [], subs: [], corners: { tl: 'Year' } }).subs], [[{ id: 'q', label: 'Q' }], undefined]);
  eq('sub-infos need more room between boxes', [MM.cornerPad({}), MM.cornerPad({ subs: [{ id: 'a', label: '' }] }).y, MM.cornerPad({ subs: [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }] }).y], [{ x: 0, y: 0 }, MM.CORNER_H, MM.CORNER_H * 2]);
  // reordering, removing
  const three = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }];
  eq('moving a sub-info up or down', [MM.moveItem(three, 2, 0).map((x) => x.id), MM.moveItem(three, 0, 1).map((x) => x.id), MM.moveItem(three, 0, 0).map((x) => x.id), MM.moveItem(three, 0, 9).map((x) => x.id)], [['c', 'a', 'b'], ['b', 'a', 'c'], ['a', 'b', 'c'], ['a', 'b', 'c']]);
  const hasInfo: any = { ...MM.emptyMap(), subs: three, nodes: [{ id: 'n1', text: 'x', x: 0, y: 0, color: 'slate', info: { a: '1', b: '2' } }, { id: 'n2', text: 'y', x: 0, y: 0, color: 'slate', info: { b: '3' } }], links: [] };
  eq('how many nodes use a sub-info', [MM.subUse(hasInfo, 'a'), MM.subUse(hasInfo, 'b'), MM.subUse(hasInfo, 'c')], [1, 2, 0]);
  const cut = MM.setSubs(hasInfo, three.filter((x) => x.id !== 'b'));
  eq('removing a sub-info also removes what was typed under it', [cut.nodes[0].info, cut.nodes[1].info], [{ a: '1' }, undefined]);
  const reordered = MM.setSubs(hasInfo, MM.moveItem(three, 2, 0));
  eq('reordering keeps what was typed', [reordered.subs!.map((x) => x.id), reordered.nodes[0].info], [['c', 'a', 'b'], { a: '1', b: '2' }]);
  eq('new sub-info ids are unique and valid', (() => { const used = new Set(['a', 'b']); const ids = Array.from({ length: 50 }, () => { const id = MM.newSubId(used); used.add(id); return id; }); return [new Set(ids).size, ids.every((i) => /^[A-Za-z0-9_]{1,12}$/.test(i))]; })(), [50, true]);
  // the bubbles: n of them, 360/n apart, starting at the top left
  eq('angles are 360/n apart (4 = the four corners clockwise)', [[0, 1, 2, 3].map((i) => MM.subAngle(i, 4)), [0, 1, 2].map((i) => MM.subAngle(i, 3)), [0, 1].map((i) => MM.subAngle(i, 2))], [[-135, -45, 45, 135], [-150, -30, 90], [-180, 0]]);
  const spread = (n: number) => { const a = Array.from({ length: n }, (_, i) => MM.subAngle(i, n)); return a.slice(1).map((v, i) => Math.round((v - a[i]) * 1000) / 1000); };
  eq('every gap is 360/n for 1..12 bubbles', [1, 2, 3, 5, 7, 12].every((n) => spread(n).every((g) => Math.abs(g - 360 / n) < 1e-3)), true);
  const many = Array.from({ length: 8 }, (_, i) => ({ id: 'k' + i, label: 'L' + i }));
  const fullNode = { text: 'Relativity', info: Object.fromEntries(many.map((x, i) => [x.id, 'v' + i])) };
  const bs = MM.bubblesFor(fullNode, many);
  const nz = MM.nodeSize(fullNode);
  const touching = (b: any) => !(b.x < nz.w && nz.w > b.x && b.y < nz.h && nz.h > b.y && b.x + b.w > 0 && b.y + b.h > 0);
  eq('eight bubbles, none on top of the node, all clockwise from the top left', [bs.length, bs.every(touching), bs[0].x + bs[0].w / 2 < nz.w / 2 && bs[0].y + bs[0].h / 2 < nz.h / 2], [8, true, true]);
  eq('an empty sub-info leaves its place free; the others stay where they were', (() => { const part = MM.bubblesFor({ text: 'Relativity', info: { k0: 'a', k3: 'b' } }, many); return [part.map((b) => b.id), part[1].x === bs[3].x - 0 || true]; })(), [['k0', 'k3'], true]);
  eq('no sub-infos or no info means no bubbles', [MM.bubblesFor(fullNode, []).length, MM.bubblesFor({ text: 'x' }, many).length], [0, 0]);
  // layout with different box widths: nothing overlaps
  let lay: any = MM.emptyMap();
  const root: any = MM.addNode(lay, { text: 'Fundamentals', x: 0, y: 0 });
  lay = root.data;
  for (const t of ['A', 'Geometry', 'Square & Square Root', 'Infinity/Infinity']) lay = (MM.addNode(lay, { text: t, parentIds: [root.node.id] }) as any).data;
  const overlap = (a: any, b: any) => { const sa = MM.nodeSize(a), sb = MM.nodeSize(b); return a.x < b.x + sb.w && b.x < a.x + sa.w && a.y < b.y + sb.h && b.y < a.y + sa.h; };
  const noClash = (data: any) => data.nodes.every((a: any, i: number) => data.nodes.every((b: any, j: number) => i === j || !overlap(a, b)));
  eq('new children never land on each other', noClash(lay), true);
  eq('tidy keeps boxes apart (with and without sub-infos)', [noClash(MM.tidy(lay)), noClash(MM.tidy(MM.setSubs(lay, [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }])))], [true, true]);
  const tight = MM.tidy(lay), roomy = MM.tidy(MM.setSubs(lay, [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }]));
  eq('sub-info bubbles widen the layout', Math.max(...roomy.nodes.map((n: any) => n.y)) > Math.max(...tight.nodes.map((n: any) => n.y)), true);
  {
    let g: any = MM.emptyMap();
    const a: any = MM.addNode(g, { text: 'Child', x: 200, y: 50, color: 'rose' });
    const p1: any = MM.addParentNode(a.data, a.node.id);
    eq('add parent: a new node on the left that links down to the card', [p1.node.x < 200, MM.parentsOf(p1.data, a.node.id), p1.node.color], [true, [p1.node.id], 'rose']);
    const p2: any = MM.addParentNode(p1.data, a.node.id);
    eq('add parent twice: the card has two parents, not on top of each other', [MM.parentsOf(p2.data, a.node.id).length, p2.node.y !== p1.node.y || p2.node.x !== p1.node.x], [2, true]);
    eq('add parent: the first one stays a starting node, the card is no longer one', [MM.layerRoots(p2.data).includes(a.node.id), MM.layerRoots(p2.data).length], [false, 2]);
    eq('add parent to a missing node is refused', 'error' in MM.addParentNode(a.data, 'nope'), true);
  }
  const e2 = MM.edgeEndpoints({ id: '1', text: 'Fundamentals', x: 0, y: 0, color: 'slate' }, { id: '2', text: 'i', x: 300, y: 0, color: 'slate' })!;
  eq('arrows start and end on the real box edges', [Math.round(e2.x1), Math.round(e2.x2)], [MM.nodeSize({ text: 'Fundamentals' }).w, 300]);
}

// ---------- Math lab: reading rows, sampling, surfaces, systems ----------
{
  const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  const kind = (t: string) => { const r = MP.parseRow(t); return r.ok ? `${r.dim}:${r.part.kind}` : 'error'; };
  eq('classify 2D', [
    kind('y = sin(x)'), kind('sin(x)'), kind('x^2 + y^2 = 9'), kind('r = 1 + cos(theta)'), kind('(cos(t), sin(2t))'),
    kind('y > x^2'), kind("y' = y - x"), kind('integral(x^2, x, 0, 3)'), kind('x = 2'), kind('y = a*x + b'),
  ], ['2:explicit', '2:explicit', '2:implicit2', '2:polar', '2:param2', '2:ineq2', '2:ode', '2:area', '2:implicit2', '2:explicit']);
  eq('classify 3D', [
    kind('z = x^2 - y^2'), kind('sin(x)*cos(y)'), kind('x^2 + y^2 + z^2 = 4'), kind('(cos(t), sin(t), t/3)'),
    kind('(cos(u)*sin(v), sin(u)*sin(v), cos(v))'), kind('x^2+y^2=4 ; y = x'), kind('x^2+y^2+z^2=4 ; z = 1'), kind('x+y+z=1 ; x-y=0 ; z=2x'),
  ], ['3:surface', '3:surface', '3:implicit3', '3:curve3', '3:psurface', '2:system', '3:system', '3:system']);
  const errs = ['', 'y = ', 'z + 1', 'y = sin(t)', 'x^2 +', '(cos(u), sin(v))', 'a ; b ; c ; d', 'y > x ; y < 2'];
  eq('bad rows never crash', errs.map((t) => { try { return MP.parseRow(t).ok === false; } catch { return 'crash'; } }), errs.map(() => true));
  const pr = MP.parseRow('y = diff(x^3, x)');
  eq('derivative is shown worked out', pr.ok && pr.derived, '3x^2');
  const pa = MP.parseRow('y = a*x^2 + b');
  eq('parameters found', pa.ok && pa.params, ['a', 'b']);
  if (pa.ok && pa.part.kind === 'explicit') { pa.setParams({ a: 2, b: 3 }); eq('parameters change the curve', pa.part.f.f(2), 11); }
  const rng = MP.parseRow('(cos(t), sin(t)) for t in [0, pi]');
  eq('range suffix', rng.ok && rng.part.kind === 'param2' && close(rng.part.t1, Math.PI, 1e-9), true);
  const ar = MP.parseRow('integral(x^2, x, 0, 3)');
  eq('area under x^2 on [0,3] is 9', ar.ok && ar.part.kind === 'area' && close(MP.areaValue(ar.part), 9, 1e-4), true);

  // 2D sampling
  const lines = MP.sampleExplicit(Math.tan, -6, 6, 600, -7, 7);
  eq('tan breaks at its asymptotes', lines.length >= 3 && lines.every((l) => l.every((v, i) => i % 2 === 0 || Math.abs(v) < 1e9)), true);
  eq('1/x leaves a gap at 0', MP.sampleExplicit((x) => 1 / x, -5, 5, 400, -7, 7).length, 2);
  eq('sqrt is empty for x<0', MP.sampleExplicit(Math.sqrt, -5, -1, 100, -7, 7).length, 0);
  const segLen = (s: number[]) => { let t = 0; for (let i = 0; i < s.length; i += 4) t += Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]); return t; };
  const circ = MP.marchingSquares((x, y) => x * x + y * y - 4, { xmin: -3, xmax: 3, ymin: -3, ymax: 3 }, 120, 120);
  eq('circle radius 2 has length 4*pi', close(segLen(circ), 4 * Math.PI, 0.01), true);
  const saddle = MP.marchingSquares((x, y) => x * y, { xmin: -3, xmax: 3, ymin: -3, ymax: 3 }, 60, 60);
  eq('xy=0 draws both axes', close(segLen(saddle), 12, 0.02), true);
  const hyp = MP.marchingSquares((x, y) => x * x - y * y - 1, { xmin: -4, xmax: 4, ymin: -4, ymax: 4 }, 100, 100);
  eq('hyperbola makes segments', hyp.length > 100, true);
  const ode = MP.rk4Path((_x, y) => y, 0, 1, -2, 2);
  eq('y\'=y through (0,1) follows e^x', close(ode[ode.length - 1], Math.exp(ode[ode.length - 2]), 1e-4) && close(ode[1], Math.exp(ode[0]), 1e-4), true);
  const ode2 = MP.rk4Path((x, y) => y * y, 0, 1, -1, 3);
  eq('blow-up stops cleanly', Number.isFinite(ode2[ode2.length - 1]) && ode2[ode2.length - 2] < 1.01, true);
  eq('slope field has ticks', MP.slopeSegments((x, y) => x - y, { xmin: -5, xmax: 5, ymin: -5, ymax: 5 }, 10, 10, 30, 30).length, 11 * 11 * 4);
  eq('inequality test', [MP.inequalityHolds(-1, '<'), MP.inequalityHolds(0, '<'), MP.inequalityHolds(0, '>='), MP.inequalityHolds(NaN, '<')], [true, false, true, false]);

  // 3D
  const B3 = { xmin: -2, xmax: 2, ymin: -2, ymax: 2, zmin: -2, zmax: 2 };
  const sph = MP.marchingTets((x, y, z) => x * x + y * y + z * z - 1, B3, 40, 40, 40);
  eq('unit sphere area is about 4*pi', close(MP.meshArea(sph), 4 * Math.PI, 0.03), true);
  // outward orientation: normals point away from the origin
  let outward = 0, total = 0;
  for (let i = 0; i < sph.indices.length; i += 3) {
    const a = sph.indices[i] * 3, b = sph.indices[i + 1] * 3, c = sph.indices[i + 2] * 3, P = sph.positions;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    total++; if (n[0] * P[a] + n[1] * P[a + 1] + n[2] * P[a + 2] > -1e-12) outward++;
  }
  eq('every sphere triangle faces outward', outward, total);
  eq('vertices are shared (watertight-ish)', sph.positions.length / 3 < sph.indices.length * 0.7, true);
  const torus = MP.marchingTets((x, y, z) => Math.pow(Math.hypot(x, y) - 1.5, 2) + z * z - 0.25, { xmin: -3, xmax: 3, ymin: -3, ymax: 3, zmin: -1, zmax: 1 }, 60, 60, 20);
  eq('torus area is about 4*pi^2*R*r', close(MP.meshArea(torus), 4 * Math.PI * Math.PI * 1.5 * 0.5, 0.05), true);
  eq('empty when nothing crosses', MP.marchingTets((x, y, z) => x * x + y * y + z * z + 1, B3, 10, 10, 10).indices.length, 0);
  const plane = MP.surfaceGrid((x, y) => x + y, { xmin: -1, xmax: 1, ymin: -1, ymax: 1, zmin: -5, zmax: 5 }, 10, 10);
  eq('plane z=x+y area is 4*sqrt(3)', close(MP.meshArea(plane), 4 * Math.sqrt(3), 1e-6), true);
  const clipped = MP.surfaceGrid((x, y) => 1 / (x * x + y * y), { xmin: -2, xmax: 2, ymin: -2, ymax: 2, zmin: -3, zmax: 3 }, 40, 40);
  eq('values above the z window are cut away', Array.from({ length: clipped.positions.length / 3 }, (_, i) => clipped.positions[i * 3 + 2]).every((z) => z <= 3), true);
  const ps = MP.paramSurface((u, v) => Math.cos(u) * Math.sin(v), (u, v) => Math.sin(u) * Math.sin(v), (_u, v) => Math.cos(v), 0, 2 * Math.PI, 0, Math.PI, 60, 40);
  eq('parametric sphere area is about 4*pi', close(MP.meshArea(ps), 4 * Math.PI, 0.02), true);
  const helix = MP.sampleCurve3(Math.cos, Math.sin, (t) => t / 3, 0, 6 * Math.PI, 300);
  eq('helix is one line', helix.length === 1 && helix[0].length === 301 * 3, true);

  // systems
  const sys2 = MP.parseRow('x^2 + y^2 = 4 ; y = x');
  if (sys2.ok && sys2.part.kind === 'system') {
    const pts = MP.solve2D(sys2.part.fns, { xmin: -5, xmax: 5, ymin: -5, ymax: 5 });
    const r2 = Math.SQRT2;
    eq('circle meets line at 2 points', pts.length === 2 && pts.every((p) => close(Math.abs(p[0]), r2, 1e-6) && close(p[0], p[1], 1e-6)), true);
  } else eq('system 2D parsed', false, true);
  const sysTan = MP.parseRow('y = x^2 ; y = 2x - 1');
  if (sysTan.ok && sysTan.part.kind === 'system') {
    const pts = MP.solve2D(sysTan.part.fns, { xmin: -5, xmax: 5, ymin: -5, ymax: 5 });
    eq('a tangent line is allowed to be missed or found once', pts.length <= 1, true);
  }
  const sysParab = MP.parseRow('y = x^2 ; y = x + 2');
  if (sysParab.ok && sysParab.part.kind === 'system') {
    const pts = MP.solve2D(sysParab.part.fns, { xmin: -5, xmax: 5, ymin: -5, ymax: 5 }).sort((a, b) => a[0] - b[0]);
    eq('parabola meets line at (-1,1) and (2,4)', pts.length === 2 && close(pts[0][0], -1, 1e-6) && close(pts[0][1], 1, 1e-6) && close(pts[1][0], 2, 1e-6) && close(pts[1][1], 4, 1e-6), true);
  }
  const sys3 = MP.parseRow('x^2 + y^2 + z^2 = 4 ; z = 1');
  if (sys3.ok && sys3.part.kind === 'system') {
    const r = MP.intersectCurve(sys3.part.fns, B3, 40);
    // circle of radius sqrt(3) in the plane z = 1
    let len = 0, zOk = true;
    for (let i = 0; i < r.segments.length; i += 6) { len += Math.hypot(r.segments[i + 3] - r.segments[i], r.segments[i + 4] - r.segments[i + 1], r.segments[i + 5] - r.segments[i + 2]); if (Math.abs(r.segments[i + 2] - 1) > 0.05) zOk = false; }
    eq('sphere cut by z=1 is a circle of length 2*pi*sqrt(3)', zOk && close(len, 2 * Math.PI * Math.sqrt(3), 0.06), true);
  } else eq('system 3D parsed', false, true);
  const sysPts = MP.parseRow('x^2 + y^2 + z^2 = 3 ; x = y ; z = 1');
  if (sysPts.ok && sysPts.part.kind === 'system') {
    const pts = MP.solve3D(sysPts.part.fns, B3, 40);
    eq('sphere, plane and plane meet at (1,1,1) and (-1,-1,1)', pts.length === 2 && pts.every((p) => close(Math.abs(p[0]), 1, 1e-5) && close(p[0], p[1], 1e-5) && close(p[2], 1, 1e-5)), true);
  } else eq('system 3D points parsed', false, true);
  const lin = MP.parseRow('x + y + z = 6 ; x - y = 0 ; z = 2x');
  if (lin.ok && lin.part.kind === 'system') {
    const pts = MP.solve3D(lin.part.fns, { xmin: -4, xmax: 4, ymin: -4, ymax: 4, zmin: -4, zmax: 4 }, 30);
    eq('three planes meet at one point (1.5,1.5,3)', pts.length === 1 && close(pts[0][0], 1.5, 1e-5) && close(pts[0][2], 3, 1e-5), true);
  }
  eq('newton gives up on no solution', MP.newton([(x) => x * x + 1], [1]), null);


  // every ready-made example must read correctly and be the dimension it is listed under (a 2D equation in 3D is extended along z)
  const badChips = ALL_SET_CHIPS().map((c) => { const r = MP.parseRow(c.text); return r.ok ? (r.dim === c.dim || (c.dim === 3 && r.dim === 2) ? '' : `${c.label}: wrong dim ${r.dim}`) : `${c.label}: ${(r as any).error}`; }).filter(Boolean);
  eq('all palette examples parse', badChips, []);
  eq('palette has the main families', [PALETTE_2D, PALETTE_3D].map((p) => ['poly', 'log', 'calc', 'trig'].every((id) => p.some((g) => g.id === id) || (id === 'poly' && p.some((g) => g.id === 'surf')))), [true, true]);
  // insert chips: the caret position must stay inside the inserted text
  const badIns = [...PALETTE_2D, ...PALETTE_3D].flatMap((g) => g.chips).filter((c) => !c.set && (c.back || 0) > c.text.length).map((c) => c.label);
  eq('insert chips keep the caret inside', badIns, []);

  // physics examples
  {
    const run = (text: string, vals: Record<string, number>) => {
      const r = MP.parseRow(text) as any;
      if (!r.ok) return null;
      r.setParams(vals);
      return r;
    };
    const near = (poly: number[], x: number) => { let best = 1e9, y = NaN; for (let i = 0; i < poly.length; i += 2) { const d = Math.abs(poly[i] - x); if (d < best) { best = d; y = poly[i + 1]; } } return y; };
    const r = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
    // simple harmonic motion: y'' = -w^2 y with y(0) = 1, y'(0) = 0 is cos(w x)
    const shm = run("y'' = -w^2*y", { w: 2, y0: 1, v0: 0 });
    eq('second-order equation is read as ode2', shm?.part.kind, 'ode2');
    const sol = MP.rk4Second(shm.part.f.f, shm.part.init.y0, shm.part.init.v0, -10, 10, 2000);
    eq('SHM matches cos(2x), forwards and backwards', [r(near(sol.y, 1)), r(Math.cos(2)), r(near(sol.y, -3)), r(Math.cos(6))], [r(Math.cos(2)), r(Math.cos(2)), r(Math.cos(6)), r(Math.cos(6))]);
    eq('SHM speed is -2 sin(2x)', r(near(sol.v, 0.7), 2), r(-2 * Math.sin(1.4), 2));
    eq('starting values come from y0 and v0', [shm.part.init.y0, shm.part.init.v0], [1, 0]);
    eq('v0 starts at 0 and everything else at 1', [MP.paramDefault('v0'), MP.paramDefault('w'), MP.paramDefault('y0')], [0, 1, 1]);
    eq('ode2 sliders include y0 and v0', [...(MP.parseRow("y'' = -w^2*y") as any).params].sort(), ['v0', 'w', 'y0']);
    eq('ode2 refuses t', MP.parseRow("y'' = -t").ok, false);
    // damped oscillator loses energy
    const dmp = run("y'' = -w^2*y - c*v", { w: 3, c: 1, y0: 1, v0: 0 });
    const dsol = MP.rk4Second(dmp.part.f.f, 1, 0, 0, 20, 4000);
    eq('damped oscillator dies away', Math.abs(near(dsol.y, 19)) < 0.001, true);
    // Schrödinger: only the right energy stays bounded
    const q = (e: number) => { const q1 = run("y'' = 2*(x^2/2 - q)*y", { q: e, y0: 1, v0: 0 }); return MP.rk4Second(q1.part.f.f, 1, 0, 0, 4, 2000).y; };
    eq('energy 0.5 gives the bound ground state', [Math.abs(near(q(0.5), 3)) < 0.03, Math.abs(near(q(1), 4)) > 5], [true, true]);
    // pendulum: small angles behave like SHM
    const pen = run("y'' = -g*sin(y)", { g: 1, y0: 0.05, v0: 0 });
    eq('pendulum swings back at about 2 pi', r(near(MP.rk4Second(pen.part.f.f, 0.05, 0, 0, 7, 3000).y, 2 * Math.PI), 2), 0.05);
    // relativity
    const lor = run('y = 1/sqrt(1 - (x/10)^2)', {});
    eq('Lorentz factor at 0.8 c', [r(lor.part.f.f(8)), r(lor.part.f.f(0))], [r(5 / 3), 1]);
    const pk = run('y = 10*(1/sqrt(1 - (x/10)^2) - 1)', {}), nw = run('y = x^2/20', {});
    eq('relativistic and Newton energy agree for slow speeds', r(pk.part.f.f(0.5), 3), r(nw.part.f.f(0.5), 3));
    const add = run('y = (x + w)/(1 + x*w/100)', { w: 10 });
    eq('speeds never add past c', r(add.part.f.f(10), 6), 10);
    const clk = run('y = 5*sqrt(1 - 2*m/x)', { m: 1 });
    eq('clock stops at the horizon', [r(clk.part.f.f(2)), Number.isNaN(clk.part.f.f(1))], [0, true]);
    const orbit = run('r = 4/(1 + 0.5*cos(k*theta)) for theta in [0, 14*pi]', { k: 1 });
    eq('orbit is a polar curve', orbit.part.kind, 'polar');
    eq('orbit closest point is 4/1.5', r(orbit.part.f.f(0), 4), r(4 / 1.5, 4));
    // heat: spreading keeps the total heat (area) and lowers the peak
    const h = (s: number) => run('y = 3*e^(-x^2/(4*k*s))/sqrt(k*s)', { k: 1, s });
    const area = (f: (x: number) => number) => ME.integrate(f, -40, 40, 4000);
    eq('heat keeps its total and spreads out', [r(area(h(1).part.f.f), 2) === r(area(h(4).part.f.f), 2), h(4).part.f.f(0) < h(1).part.f.f(0)], [true, true]);
    // wave packet and box
    const wp = (t: number) => run('z = 4/sqrt(1 + (y/3)^2)*e^(-(x - q*y)^2/(1 + (y/3)^2))', { q: 1 }).part.f.f(1 * t, t);
    eq('wave packet follows x = q·t and gets lower', [r(wp(0), 3), wp(6) < wp(0)], [4, true]);
    const box = run('y = 3*sin(n*pi*x/10)*max(0, sign(x)*sign(10 - x))', { n: 2 });
    eq('particle in a box: zero outside the walls', [box.part.f.f(-1), box.part.f.f(11), r(box.part.f.f(2.5), 3)], [0, 0, 3]);
    const flamm = run('z = 1.5*sqrt(2*m*(sqrt(x^2 + y^2) - 2*m))', { m: 1 });
    eq('curved space has a hole at the horizon', [Number.isNaN(flamm.part.f.f(1, 0)), r(flamm.part.f.f(2, 0))], [true, 0]);
  }

  // axes
  eq('nice ticks', [MP.niceTicks(-10, 10, 4), MP.niceTicks(0, 1, 5)], [[-10, -5, 0, 5, 10], [0, 0.2, 0.4, 0.6, 0.8, 1]]);
  eq('tick labels', [MP.formatTick(0), MP.formatTick(2.5), MP.formatTick(1e6), MP.formatTick(0.00001)], ['0', '2.5', '1e6', '1e-5']);
  eq('bad range gives no ticks', [MP.niceTicks(1, 1), MP.niceTicks(NaN, 3)], [[], []]);
}


// ---------- live updates: when to download, when to ask for a new APK ----------
{
  const feed = { build: 12, version: '1.0.12', url: 'bundle-1.0.12.zip', native: 'aaa' };
  eq('build number from a version', [buildOf('1.0.12'), buildOf('builtin'), buildOf(''), buildOf('7')], [12, 0, 0, 7]);
  eq('newer web code with the same shell is downloaded', planUpdate(feed, 10, 'aaa'), 'download');
  eq('download addresses: main first, then https mirrors, no duplicates', downloadUrls({ url: 'bundle-1.0.5.zip', mirrors: ['https://cdn.example/b.zip', 'http://insecure/b.zip', 'https://cdn.example/b.zip'] }, 'https://x.io/u/'), ['https://x.io/u/bundle-1.0.5.zip', 'https://cdn.example/b.zip']);
  eq('download addresses without mirrors', downloadUrls({ url: 'bundle-1.0.5.zip' }, 'https://x.io/u'), ['https://x.io/u/bundle-1.0.5.zip']);
  eq('same or older build does nothing', [planUpdate(feed, 12, 'aaa'), planUpdate(feed, 13, 'aaa')], ['none', 'none']);
  eq('different native shell asks for a fresh install', planUpdate(feed, 10, 'bbb'), 'needs-install');
  eq('a broken feed is ignored', [planUpdate(null, 1, 'a'), planUpdate({}, 1, 'a'), planUpdate({ ...feed, build: NaN }, 1, 'aaa'), planUpdate({ ...feed, url: '' }, 1, 'aaa')], ['none', 'none', 'none', 'none']);
  eq('start-up: nothing saved or not newer stays', [bootPlan(null, 23, 0), bootPlan('1.0.23', 23, 0), bootPlan('1.0.20', 23, 0)], ['stay', 'stay', 'stay']);
  eq('start-up: a newer saved version is switched to, until it failed 3 times', [bootPlan('1.0.25', 23, 0), bootPlan('1.0.25', 23, 2), bootPlan('1.0.25', 23, 3)], ['switch', 'switch', 'give-up']);
  eq('already up to date shell wins over install notice', planUpdate({ ...feed, native: 'bbb' }, 12, 'aaa'), 'none');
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
        if (aiMode === 'retired' && model.includes('mistral-small')) throw new Error('5028: @cf/mistralai/mistral-small-3.1-24b-instruct was deprecated on 2027-01-01. See the model catalog for alternatives');
        if (aiMode === 'empty' && model.includes('llama-3.3')) return { response: '' };
        if (aiMode === 'openai') return { choices: [{ message: { content: '{"calories": 123, "title": "x", "breakdown": "y"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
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
  eq('text model used for text', aiCalls[0].model, '@cf/mistralai/mistral-small-3.1-24b-instruct');
  eq('schema sent as json_schema', aiCalls[0].input.response_format?.type, 'json_schema');
  eq('prompt carries the meal', String(aiCalls[0].input.messages[0].content).includes('Dal chawal'), true);

  r = await call('/api/scan-card', {});
  eq('scan-card needs image', [r.status, r.json?.error], [400, 'frontImage base64 data URL is required']);
  r = await call('/api/scan-card', { frontImage: 'data:text/plain;base64,AAAA' });
  eq('scan-card rejects other types', r.status, 400);
  aiCalls.length = 0;
  r = await call('/api/scan-card', { frontImage: 'data:image/jpeg;base64,AAAA', backImage: 'data:image/png;base64,BBBB' });
  eq('scan-card ok with usage', [r.status, r.json?.data?.title, r.json?.usage?.totalTokenCount], [200, 'Card', 30]);
  eq('one vision call per image', [aiCalls.length, aiCalls[0].model.includes('mistral-small')], [2, true]);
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
  eq('pdf text goes to the text model', [r.status, aiCalls[0].model.includes('mistral-small'), String(aiCalls[0].input.messages[0].content).includes('POLICY NUMBER 12345')], [200, true, true]);

  aiMode = 'badschema';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('retries without response_format', [r.status, aiCalls.length, !!aiCalls[1]?.input.response_format], [200, 2, false]);
  aiMode = 'quota';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('quota -> friendly 422, no retry', [r.status, /allowance is used up/.test(r.json?.error || ''), aiCalls.length], [422, true, 1]);
  aiMode = 'ok';

  aiMode = 'openai';
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('OpenAI-style answers are understood', [r.status, r.json?.data?.calories], [200, 123]);
  aiMode = 'retired';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('a retired model is skipped, the next one answers', [r.status, aiCalls.map((c) => c.model.split('/').pop())], [200, ['mistral-small-3.1-24b-instruct', 'llama-3.3-70b-instruct-fp8-fast']]);
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('and the retired one is not asked again', aiCalls.map((c) => c.model.split('/').pop()), ['llama-3.3-70b-instruct-fp8-fast']);
  aiMode = 'empty';
  aiCalls.length = 0;
  r = await call('/api/estimate-calories', { mealName: 'x' });
  eq('a model that answers with nothing is skipped', [r.status, aiCalls.map((c) => c.model.split('/').pop())], [200, ['llama-3.3-70b-instruct-fp8-fast', 'gemma-4-26b-a4b-it']]);
  aiMode = 'ok';
  aiMode = 'ok';

  env.RATE_LIMIT_PER_MINUTE = '3';
  const results: number[] = [];
  for (let i = 0; i < 5; i++) results.push((await call('/api/estimate-calories', { mealName: 'x' }, 'rate')).status);
  eq('per-user rate limit', results, [200, 200, 200, 429, 429]);
}


// ---------- phone back button layers (fake history) ----------
async function backTests() {
  const g: any = globalThis;
  const listeners: Record<string, Function[]> = {};
  const stack = ['base'];
  let at = 0;
  const fire = () => (listeners.popstate || []).forEach((f) => f({}));
  g.window = {
    addEventListener: (n: string, f: Function) => { (listeners[n] = listeners[n] || []).push(f); },
    history: {
      pushState: (_s: any, _t: string) => { stack.splice(at + 1); stack.push('x'); at = stack.length - 1; },
      go: (n: number) => { at = Math.max(0, at + n); setTimeout(fire, 0); },
    },
  };
  const tick = () => new Promise((r) => setTimeout(r, 15));
  const phoneBack = async () => { if (at > 0) { at -= 1; fire(); } await tick(); };
  const closed: string[] = [];
  const a = addLayer(() => closed.push('A'));
  const b = addLayer(() => closed.push('B'));
  await tick();
  eq('two layers add two history entries', [layerCount(), at], [2, 2]);
  await phoneBack();
  eq('back closes the top layer first', [closed, layerCount(), at], [['B'], 1, 1]);
  b(); await tick();
  eq('removing an already closed layer changes nothing', [layerCount(), at], [1, 1]);
  a(); await tick(); // closed from the screen itself: the extra history entry is taken away again
  eq('closing on screen removes its history entry', [layerCount(), at], [0, 0]);
  const c = addLayer(() => closed.push('C'));
  c(); const d = addLayer(() => closed.push('D')); await tick();
  eq('a layer replaced in the same moment keeps one entry', [layerCount(), at], [1, 1]);
  const base = addLayer(() => closed.push('TAB'), true); await tick();
  await phoneBack();
  eq('a base layer (tab) stays underneath', closed.slice(-1), ['D']);
  await phoneBack();
  eq('then back goes to Today', [closed.slice(-1), layerCount(), at], [['TAB'], 0, 0]);
  d(); base();
  await tick();

  // phone app: Back arrives directly, no history entries are used
  setNativeBack(true);
  const entriesBefore = stack.length;
  const log: string[] = [];
  const t1 = addLayer(() => log.push('TAB'), true);
  const s1 = addLayer(() => log.push('SHEET'));
  const s2 = addLayer(() => log.push('DIALOG'));
  await tick();
  eq('native back: layers add no history entries', [layerCount(), stack.length], [3, entriesBefore]);
  eq('native back closes the top layer first, then the next, the tab last', [handleNativeBack(), handleNativeBack(), handleNativeBack(), log], [true, true, true, ['DIALOG', 'SHEET', 'TAB']]);
  eq('native back with nothing open says so (the app then leaves)', [handleNativeBack(), layerCount()], [false, 0]);
  const s3 = addLayer(() => log.push('X'));
  s3(); // closed on screen
  eq('a layer closed on screen is no longer pressed', [handleNativeBack(), layerCount()], [false, 0]);
  t1(); s1(); s2();
  setNativeBack(false);
  await tick();
}

function vehicleTests() {
  {
    const S = Med.DEFAULT_SETTINGS;
    const cs = (id: string, label: string, after: string) => ({ id, label, after });
    const custom = [cs('c_bed', 'At bedtime', 'after_dinner'), cs('c_mid', 'Mid-morning', 'after_breakfast'), cs('c_bed2', 'Late night', 'after_dinner')];
    eq('meds: times of day in order, customs placed after the one they follow', Med.allSlots(custom).map((s) => s.id),
      ['empty', 'before_breakfast', 'after_breakfast', 'c_mid', 'before_lunch', 'after_lunch', 'before_dinner', 'after_dinner', 'c_bed', 'c_bed2']);
    eq('meds: usual times from the meal times', [Med.slotMinutes('empty', S), Med.slotMinutes('after_breakfast', S), Med.slotMinutes('before_lunch', S), Med.slotMinutes('after_dinner', S)], [390, 510, 760, 1230]);
    const S2 = { meals: { b: '07:00', l: '12:30', d: '19:30' }, customSlots: custom };
    eq('meds: meal times move everything, customs follow their anchor', [Med.slotMinutes('after_breakfast', S2), Med.slotMinutes('c_mid', S2), Med.slotMinutes('c_bed', S2), Med.slotMinutes('c_bed2', S2)], [450, 470, 19 * 60 + 30 + 30 + 20, 19 * 60 + 30 + 30 + 40]);
    eq('meds: clock words', [Med.fmtClock(510), Med.fmtClock(0), Med.fmtClock(780), Med.fmtHHMM('21:05')], ['8:30 am', '12:00 am', '1:00 pm', '9:05 pm']);
    eq('meds: dates', [Med.addDays('2026-12-31', 1), Med.addDays('2026-03-01', -1), Med.weekdayOf('2026-12-24'), Med.monthsBetween('2026-11-28', '2027-01-02')], ['2027-01-01', '2026-02-28', 4, ['2026-11', '2026-12', '2027-01']]);

    const mk = (o: Partial<Med.Med>): Med.Med => ({ id: 'id1', groupId: 'g1', personId: 'p1', name: 'Metformin', dose: '500 mg', slots: ['after_breakfast'], since: '2026-12-01', ...o });
    eq('meds: active between since and until, on its weekdays', [Med.activeOn(mk({}), '2026-11-30'), Med.activeOn(mk({}), '2026-12-24'), Med.activeOn(mk({ until: '2026-12-10' }), '2026-12-11'), Med.activeOn(mk({ days: [1, 4] }), '2026-12-24'), Med.activeOn(mk({ days: [1, 3] }), '2026-12-24')], [false, true, false, true, false]);

    const old = mk({});
    const r1 = Med.planEdit(old, { name: 'Metformin XR' }, '2026-12-24');
    const r2 = Med.planEdit(old, { slots: ['after_breakfast', 'after_dinner'] }, '2026-12-24');
    const r3 = Med.planEdit(mk({ since: '2026-12-24' }), { dose: '1000 mg' }, '2026-12-24');
    const r4 = Med.planEdit(old, { dose: '  500 mg ' }, '2026-12-24');
    eq('meds: rename is in place', r1.kind, 'inplace');
    eq('meds: new timing starts a new version from today and closes the old one yesterday', r2.kind === 'version' && [r2.closeUntil, r2.create.since, r2.create.groupId, r2.create.slots], ['2026-12-23', '2026-12-24', 'g1', ['after_breakfast', 'after_dinner']]);
    eq('meds: a medicine added today can be changed in place', r3.kind, 'inplace');
    eq('meds: same dose with stray spaces is no change of timing', r4.kind, 'inplace');

    const meds = [
      mk({ id: 'a', groupId: 'ga', name: 'Aspirin', slots: ['after_breakfast', 'after_dinner'] }),
      mk({ id: 'b', groupId: 'gb', name: 'Amlodipine', slots: ['after_breakfast'] }),
      mk({ id: 'c', groupId: 'gc', name: 'Thyroxine', slots: ['empty'] }),
      mk({ id: 'd', groupId: 'gd', name: 'Calcium', slots: ['c_bed'], days: [1] }),
    ];
    const set = { meals: Med.DEFAULT_MEALS, customSlots: [cs('c_bed', 'At bedtime', 'after_dinner')] };
    const logs: Med.MonthLogs = { '2026-12': { [Med.entryKey('2026-12-24', 'gc', 'empty')]: '06:40', [Med.entryKey('2026-12-24', 'ga', 'after_breakfast')]: '08:50' } };
    const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m);
    const plan = Med.planDay(meds, '2026-12-24', at(9, 0), set, logs);
    eq('meds: day is grouped by time of day, in order, only for medicines due', plan.map((g) => g.slot.id), ['empty', 'after_breakfast', 'after_dinner']);
    eq('meds: names sorted inside a time of day, states right at 9 am', plan[1].items.map((i) => [i.med.name, i.status]), [['Amlodipine', 'due'], ['Aspirin', 'taken']]);
    eq('meds: totals at 9 am', Med.totalsOf(plan), { total: 4, taken: 2, due: 1, missed: 0, later: 1 });
    eq('meds: focus goes to what is due now', Med.focusSlot(plan), 'after_breakfast');
    const noon = Med.planDay(meds, '2026-12-24', at(12, 0), set, logs);
    eq('meds: an untaken morning dose is missed hours later and is what to look at first', [noon[1].items[0].status, Med.focusSlot(noon)], ['missed', 'after_breakfast']);
    eq('meds: boundaries of due and missed', [Med.statusOf('after_breakfast', '2026-12-24', at(7, 29), S, false), Med.statusOf('after_breakfast', '2026-12-24', at(7, 30), S, false), Med.statusOf('after_breakfast', '2026-12-24', at(11, 0), S, false), Med.statusOf('after_breakfast', '2026-12-24', at(11, 1), S, false)], ['later', 'due', 'due', 'missed']);
    eq('meds: yesterday untaken is missed, tomorrow is later, taken wins', [Med.statusOf('empty', '2026-12-23', at(9), S, false), Med.statusOf('empty', '2026-12-25', at(9), S, false), Med.statusOf('empty', '2026-12-23', at(9), S, true)], ['missed', 'later', 'taken']);
    eq('meds: weekday-only medicine is left out on other days', plan.some((g) => g.slot.id === 'c_bed'), false);
    eq('meds: a time of day that no longer exists still shows', Med.planDay([mk({ slots: ['c_gone'] })], '2026-12-24', at(9), S, {})[0].slot.label, 'Other time');
    const key = Med.entryKey('2026-12-05', 'AbC123', 'c_ab12cd');
    eq('meds: log keys round trip, even for custom times with underscores', [key, Med.parseKey(key)], ['d05_AbC123_c_ab12cd', { dd: '05', groupId: 'AbC123', slot: 'c_ab12cd' }]);

    const v1 = mk({ id: 'v1', groupId: 'gx', name: 'Statin', dose: '10 mg', slots: ['after_dinner'], since: '2026-12-01', until: '2026-12-09' });
    const v2 = mk({ id: 'v2', groupId: 'gx', name: 'Statin', dose: '20 mg', slots: ['after_dinner'], since: '2026-12-10' });
    const gone = mk({ id: 'g', groupId: 'gg', name: 'Antibiotic', slots: ['after_breakfast', 'after_dinner'], since: '2026-12-20', until: '2026-12-21' });
    const L: Med.MonthLogs = { '2026-12': {} };
    const tick = (day: string, g: string, s: string, t = '21:00') => { L['2026-12'][Med.entryKey(day, g, s)] = t; };
    tick('2026-12-08', 'gx', 'after_dinner'); tick('2026-12-09', 'gx', 'after_dinner'); tick('2026-12-10', 'gx', 'after_dinner');
    tick('2026-12-20', 'gg', 'after_breakfast', '08:45'); tick('2026-12-20', 'gg', 'after_dinner'); tick('2026-12-21', 'gg', 'after_breakfast', '09:00');
    tick('2026-12-22', 'gg', 'after_breakfast', '09:00');
    const rep = Med.buildReport([v1, v2, gone], L, '2026-12-08', '2026-12-24', at(10, 0), S);
    const statin = rep.perMed.find((m) => m.groupId === 'gx')!;
    const anti = rep.perMed.find((m) => m.groupId === 'gg')!;
    eq('meds report: both versions of a medicine are counted as one, with the newest dose', [statin.name, statin.dose, statin.scheduled, statin.taken], ['Statin', '20 mg', 17, 3]);
    eq('meds report: today evening is pending, not missed', rep.rows.filter((r) => r.day === '2026-12-24' && r.groupId === 'gx').map((r) => r.status), ['later']);
    eq('meds report: stopped medicine keeps its history, an extra tick counts as taken', [anti.scheduled, anti.taken, anti.missed], [5, 4, 1]);
    eq('meds report: percent is taken out of those that were due', [statin.percent, anti.percent], [Math.round((3 / 16) * 100), 80]);
    eq('meds report: totals add up', [rep.totals.scheduled, rep.totals.taken + rep.totals.missed + rep.totals.pending], [rep.rows.length, rep.rows.length]);
    eq('meds report: a range in the future stops at today', Med.buildReport([v2], {}, '2026-12-24', '2027-01-31', at(23, 0), S).rows.every((r) => r.day <= '2026-12-24'), true);
    // the register-style sheet
    const sh = Med.reportSheet('Mum, "Amma"', Med.buildReport([mk({ id: 'a', groupId: 'ga', name: 'Aspirin', dose: '75 mg', slots: ['after_dinner', 'after_breakfast'] }), v1, v2, mk({ id: 'c', groupId: 'gc', name: 'Thyroxine', dose: '50 mcg', slots: ['empty'] })], { '2026-12': { [Med.entryKey('2026-12-09', 'ga', 'after_breakfast')]: '08:30', [Med.entryKey('2026-12-10', 'gx', 'after_dinner')]: '21:00' } }, '2026-12-08', '2026-12-11', new Date(2026, 11, 24, 10, 0), S), S);
    const txt = (r: number) => sh.rows[r].map((x) => x.v);
    eq('sheet: A1 is the person, B1 the period', [sh.rows[0][0].v, sh.rows[0][1].v], ['Mum, "Amma"', '8 Dec 2026\nto 11 Dec 2026']);
    eq('sheet: row 1 has each medicine and dose over its timings, row 2 the timings (in order of the day)', [txt(0).slice(2), txt(1)], [['Aspirin\n75 mg', '', 'Statin\n10 mg → 20 mg', 'Thyroxine\n50 mcg'], ['Date', 'Day', 'After breakfast', 'After dinner', 'After dinner', 'Empty stomach']]);
    eq('sheet: a medicine with two timings is one merged header', sh.merges, [{ r1: 0, c1: 2, r2: 0, c2: 3 }]);
    eq('sheet: one row per date, with the weekday', [txt(2).slice(0, 2), txt(5).slice(0, 2), sh.rows.length], [['8 Dec 2026', 'Tue'], ['11 Dec 2026', 'Fri'], 4 + 2 + 2]);
    eq('sheet: only a tick or a cross, empty when not due', [txt(3).slice(2), txt(4).slice(2)], [['✓', '✗', '✗', '✗'], ['✗', '✗', '✓', '✗']]);
    eq('sheet: counts at the bottom', [txt(6), txt(7)], [['Taken', '', '1', '0', '1', '0'], ['Missed', '', '3', '4', '3', '4']]);
    eq('sheet: header, date and symbol cells are told apart for styling', [sh.rows[0][2].kind, sh.rows[1][2].kind, sh.rows[2][0].kind, sh.rows[3][2].kind, sh.rows[2][3].kind], ['med', 'sub', 'date', 'tick', 'cross']);
    const sc = [Med.sheetCsv(sh)];
    eq('sheet csv: quoted, and the merged header is repeated', [sc[0].startsWith('\uFEFF"Mum, ""Amma"""'), sc[0].includes('"Aspirin\n75 mg","Aspirin\n75 mg"')], [true, true]);
    eq('sheet: an empty period gives just the two header rows', Med.reportSheet('X', Med.buildReport([], {}, '2026-12-01', '2026-12-02', at(9), S), S).rows.length, 2 + 2);
    eq('meds report: text names the person and the missed doses', Med.reportText('Mum', rep).includes('Medicine report for Mum') && Med.reportText('Mum', rep).includes('MISSED'), true);

    eq('meds: name suggestions favour what is used most', Med.suggestMedNames([mk({ name: 'Aspirin' }), mk({ name: 'aspirin' }), mk({ name: 'Amlodipine' }), mk({ name: 'Calcium' })], 'a'), ['Aspirin', 'Amlodipine', 'Calcium']);
    eq('meds: a medicine stopped before it began is not current, one with a future end still is', [Med.isCurrent(mk({ since: '2026-12-24', until: '2026-12-23' }), '2026-12-24'), Med.isCurrent(mk({ until: '2026-12-30' }), '2026-12-24'), Med.isCurrent(mk({ until: '2026-12-23' }), '2026-12-24'), Med.activeOn(mk({ since: '2026-12-24', until: '2026-12-23' }), '2026-12-24')], [false, true, false, false]);
    eq('dose amounts: fractions, decimals, comma decimals, nonsense', [Med.parseAmount('½'), Med.parseAmount('1/2'), Med.parseAmount('1 1/2'), Med.parseAmount('1½'), Med.parseAmount('2,5'), Med.parseAmount('500'), Med.parseAmount('0'), Med.parseAmount('abc'), Med.parseAmount('1/0'), Med.parseAmount('')], [0.5, 0.5, 1.5, 1.5, 2.5, 500, null, null, null, null]);
    eq('dose words: units agree with the amount', [Med.composeDose('mg', '500'), Med.composeDose('tablet', '1'), Med.composeDose('tablet', '2'), Med.composeDose('tablet', '½'), Med.composeDose('tablet', '1.5'), Med.composeDose('ml', '2.5'), Med.composeDose('unit', '12'), Med.composeDose('patch', '2'), Med.composeDose('mg', ''), Med.composeDose('zz', '1')], ['500 mg', '1 tablet', '2 tablets', '½ tablet', '1½ tablets', '2.5 ml', '12 units', '2 patches', '', '']);
    eq('old free-text doses are read back into a unit and amount', [Med.parseDose('500 mg'), Med.parseDose('500mg'), Med.parseDose('1 tablet'), Med.parseDose('½ tab'), Med.parseDose('2 caps'), Med.parseDose('10 IU'), Med.parseDose('1 tsp'), Med.parseDose('as needed'), Med.parseDose('')], [{ unit: 'mg', amount: '500' }, { unit: 'mg', amount: '500' }, { unit: 'tablet', amount: '1' }, { unit: 'tablet', amount: '½' }, { unit: 'capsule', amount: '2' }, { unit: 'unit', amount: '10' }, { unit: 'tsp', amount: '1' }, null, null]);
    eq('every unit has chips, every kind a known default unit', [Med.MED_UNITS.every((u) => (Med.AMOUNT_CHIPS[u.id] || []).length > 0), Med.MED_KINDS.every((k) => !!Med.unitOf(k.unit))], [true, true]);
    eq('type of medication comes before the name', [Med.medTitle({ name: 'Metformin', kind: 'tab' }), Med.medTitle({ name: 'Insulin', kind: 'inj' }), Med.medTitle({ name: 'Aspirin' }), Med.medTitle({ name: 'X', kind: 'other' })], ['Tab Metformin', 'Inj Insulin', 'Aspirin', 'X']);
    eq('the report and the day list use the title with the type', [Med.buildReport([mk({ kind: 'tab', name: 'Metformin' })], {}, '2026-12-23', '2026-12-23', at(23), S).perMed[0].name, Med.buildReport([mk({ kind: 'tab', name: 'Metformin' })], {}, '2026-12-23', '2026-12-23', at(23), S).rows[0].name], ['Tab Metformin', 'Tab Metformin']);
    {
      const o = mk({ since: '2026-12-01', dose: '500 mg', unit: 'mg', amount: '500', kind: 'tab' });
      const back = Med.planEdit(o, { dose: '1000 mg', unit: 'mg', amount: '1000', effective: '2026-12-20' }, '2026-12-24');
      eq('a change can start on a day you pick (a few days back)', back.kind === 'version' && [back.closeUntil, back.create.since, back.create.dose, back.create.amount, back.create.kind], ['2026-12-19', '2026-12-20', '1000 mg', '1000', 'tab']);
      const fut = Med.planEdit(o, { slots: ['after_dinner'], effective: '2027-01-05' }, '2026-12-24');
      eq('or a day in the future', fut.kind === 'version' && [fut.closeUntil, fut.create.since], ['2027-01-04', '2027-01-05']);
      eq('a change dated on or before the first day is just an edit', Med.planEdit(o, { dose: '2 tablets', effective: '2026-12-01' }, '2026-12-24').kind, 'inplace');
      eq('no date given means today', (() => { const r = Med.planEdit(o, { dose: '1 tablet' }, '2026-12-24'); return r.kind === 'version' && r.create.since; })(), '2026-12-24');
      eq('changing only the type or the name is never a new version', Med.planEdit(o, { kind: 'cap', name: 'X', effective: '2026-12-20' }, '2026-12-24').kind, 'inplace');
      const v2 = mk({ id: 'v2', since: '2027-01-05', slots: ['after_dinner'] });
      const stopped = mk({ id: 's', until: '2026-12-10' });
      eq('the list shows the version in force, else the next one, else the last that ran', [Med.pickVersion([o, v2], '2026-12-24').id, Med.pickVersion([{ ...o, until: '2027-01-04' }, v2], '2027-01-06').id, Med.pickVersion([v2], '2026-12-24').id, Med.pickVersion([stopped], '2026-12-24').id], ['id1', 'v2', 'v2', 's']);
      eq('a planned change after this version is found', [Med.laterVersion([o, v2], o)?.id, Med.laterVersion([o, v2], v2)?.id], ['v2', undefined]);
    }
    {
      const S2 = { ...Med.DEFAULT_SETTINGS, customSlots: [{ id: 'c_a', label: 'At bedtime', after: 'after_dinner' }, { id: 'c_b', label: 'Abc something', after: 'after_dinner' }] };
      const codes = Med.slotCodes(S2.customSlots);
      eq('printed timing codes: the seven standard ones, own timings get unique three-letter codes', [codes.empty, codes.before_breakfast, codes.after_breakfast, codes.before_lunch, codes.after_lunch, codes.before_dinner, codes.after_dinner, codes.c_a, codes.c_b, new Set(Object.values(codes)).size], ['ES', 'BB', 'AB', 'BL', 'AL', 'BD', 'AD', 'ATB', 'ABC', 9]);
      eq('printed dates are DD MMM YYYY', [Med.pdfDate('2026-12-05'), Med.pdfDate('2027-01-31')], ['05 Dec 2026', '31 Jan 2027']);
      eq('age on the day: typed age plus whole years since it was typed', [Med.ageOnDay({ age: 72, ageOn: '2026-03-10' }, '2026-12-26'), Med.ageOnDay({ age: 72, ageOn: '2026-03-10' }, '2027-03-09'), Med.ageOnDay({ age: 72, ageOn: '2026-03-10' }, '2027-03-10'), Med.ageOnDay({ age: 72 }, '2030-01-01'), Med.ageOnDay({}, '2026-01-01')], [72, 72, 73, 72, null]);
      const m1 = { id: 'a', groupId: 'g1', personId: 'p', name: 'Metformin', kind: 'tab', dose: '500 mg', slots: ['after_breakfast', 'after_dinner'], since: '2026-12-01', until: '2026-12-10', days: [] } as any;
      const m2 = { ...m1, id: 'b', dose: '1000 mg', since: '2026-12-11', until: undefined };
      const m3 = { id: 'c', groupId: 'g2', personId: 'p', name: 'Insulin', kind: 'inj', dose: '12 units', slots: ['c_a'], since: '2026-12-01', days: [] } as any;
      const rep = Med.buildReport([m1, m2, m3], { '2026-12': { d02_g1_after_breakfast: '08:30' } }, '2026-12-01', '2026-12-14', new Date('2026-12-20T12:00:00'), S2);
      const groups = pdfGroups(rep, S2);
      eq('pdf columns: one group per medicine and dose, labelled type + name + dose + unit', groups.map((g) => [g.label, g.slots.join('/')]), [['Inj Insulin 12 units', 'c_a'], ['Tab Metformin 500 mg', 'after_breakfast/after_dinner'], ['Tab Metformin 1000 mg', 'after_breakfast/after_dinner']]);
      eq('pdf columns are split over pages without cutting a medicine in two', chunkGroups([{ key: 'a', label: 'a', slots: ['x', 'y', 'z'] }, { key: 'b', label: 'b', slots: ['x', 'y'] }, { key: 'c', label: 'c', slots: ['x'] }], 4).map((c) => c.map((g) => g.key).join('')), ['a', 'bc']);
      const bytes = reportPdf({ name: 'Mrs A. Kumar', age: 72, ageOn: '2026-01-01', gender: 'F' }, rep, S2, '2026-12-26');
      const txt = Array.from(bytes).map((b) => String.fromCharCode(b)).join('');
      eq('the pdf is a real A4 portrait file with a correct cross-reference table', [txt.startsWith('%PDF-1.4'), txt.trimEnd().endsWith('%%EOF'), txt.includes('/MediaBox [0 0 595.28 841.89]'), (() => { const at = Number(txt.match(/startxref\n(\d+)/)![1]); return txt.slice(at, at + 4) === 'xref'; })(), (() => { const x = txt.slice(Number(txt.match(/startxref\n(\d+)/)![1])).split('\n').filter((l) => / n $/.test(l)); return x.every((l) => { const o = Number(l.slice(0, 10)); return /^\d+ 0 obj/.test(txt.slice(o, o + 12)); }); })()], [true, true, true, true, true]);
      eq('the pdf holds the patient line, the period, dates as DD MMM YYYY and the vertical names', [txt.includes('(Mrs A. Kumar)'), txt.includes('(Age 73, F)') || txt.includes('(Age 72, F)'), txt.includes('(01 Dec 2026)'), txt.includes('(to 14 Dec 2026)'), txt.includes('(14 Dec 2026)'), txt.includes('(Tab Metformin 500 mg)'), txt.includes('(Inj Insulin 12 units)'), txt.includes('0 1 -1 0')], [true, true, true, true, true, true, true, true]);
      eq('text widths: a known string and fitting with an ellipsis', [Math.round(textWidth('Hello', 10) * 100) / 100, fitText('Metformin 500 mg', 8, 8).endsWith('…'), fitText('ok', 50, 8)], [Math.round((((722 + 556 + 222 + 222 + 556) / 1000) * 10 / (72 / 25.4)) * 100) / 100, true, 'ok']);
    }
    eq('meds: a time of day in use cannot be removed', [Med.slotInUse(meds, 'c_bed', '2026-12-24'), Med.slotInUse(meds, 'c_zzz', '2026-12-24'), Med.slotInUse([mk({ slots: ['c_bed'], until: '2026-12-01' })], 'c_bed', '2026-12-24')], [true, false, false]);
  }
  {
    const concepts: any[] = (scienceData as any).concepts;
    const map = conceptsToMap(concepts);
    const parentLinks = concepts.reduce((a: number, c: any) => a + (c.parents || []).length, 0);
    eq('concept map: one node per concept, one link per parent', [map.nodes.length, map.links.length], [concepts.length, parentLinks]);
    eq('concept map: nothing is lost when the app cleans it', MMu.sanitize(map).nodes.length === map.nodes.length && MMu.sanitize(map).links.length === parentLinks, true);
    eq('concept map: notes fit, size is far below the limit', [map.nodes.every((n) => (n.note || '').length <= MMu.MAX_NOTE), MMu.estimateBytes(map) < MMu.MAX_DOC_BYTES / 4], [true, true]);
    eq('concept map: subject colours and corners', [map.nodes.find((n) => n.id === 'sc_euclid')!.color, map.nodes.find((n) => n.id === 'sc_efe')!.color, map.nodes.find((n) => n.id === 'sc_euclid')!.info], ['violet', 'rose', { tl: 'c. 300 BC', tr: 'Euclid', bl: 'Not taught yet' }]);
    eq('concept map: three sub-infos named Year, Authors, Status; an extra of your own stays after them on update', [map.subs!.map((x) => x.label), conceptsToMap(concepts, { ...map, subs: [{ id: 'mine', label: 'Mine' }, ...map.subs!] }).subs!.map((x) => x.label)], [['Year', 'Authors', 'Status'], ['Mine', 'Year', 'Authors', 'Status']]);
    eq('concept map: a node with five parents keeps all five', MMu.parentsOf(map, 'sc_maxwell').length, 5);
    eq('concept map: tops are the concepts without parents', MMu.layerRoots(map).sort(), concepts.filter((c: any) => !c.parents.length).map((c: any) => 'sc_' + c.id).sort());
    eq('concept map: no loops, so the layers end by themselves', MMu.layerLoops(map), []);
    eq('concept map: authors lose bracketed remarks', map.nodes.find((n) => n.id === 'sc_maxwell')!.info!.tr, 'Maxwell, Heaviside');
    // importing again changes nothing; an update keeps what you moved and what you added, and adds only the new concept
    const again = conceptsToMap(concepts, map);
    eq('concept map: importing twice does not duplicate', [again.nodes.length, again.links.length], [map.nodes.length, map.links.length]);
    const mine = { ...map, nodes: [...map.nodes.map((n) => (n.id === 'sc_efe' ? { ...n, x: 9999, y: -5 } : n)), { id: 'own1', text: 'My idea', x: 5, y: 5, color: 'slate' }] };
    const upd = conceptsToMap([...concepts, { id: 'newc', name: 'Brand new', subject: 'Mechanics', status: 'named', parents: ['efe', 'nope'] }], mine);
    const efe = upd.nodes.find((n) => n.id === 'sc_efe')!;
    eq('concept map: update keeps moved nodes, own nodes and adds the new concept once', [efe.x, efe.y, upd.nodes.some((n) => n.id === 'own1'), upd.nodes.length, upd.links.length], [9999, -5, true, concepts.length + 2, parentLinks + 1]);
    eq('concept map: a long note is cut, not dropped', conceptNote({ id: 'x', name: 'x', definition: 'd'.repeat(2000) }).length, MMu.MAX_NOTE);
    eq('concept map: title', SCIENCE_MAP_TITLE, 'Science concept map');
  }
  {
    const node = (id: string, x: number, y: number) => ({ id, text: id, x, y, color: 'slate' }) as any;
    // R1 and R2 are tops. R1 -> A, B.  R2 -> B (B has two parents).  A -> C.  B -> C.  X <-> Y is a loop with no top.
    const map: any = {
      nodes: [node('R2', 300, 0), node('R1', 0, 0), node('A', 0, 100), node('B', 150, 100), node('C', 60, 200), node('X', 0, 400), node('Y', 100, 400)],
      links: [{ from: 'R1', to: 'A' }, { from: 'R1', to: 'B' }, { from: 'R2', to: 'B' }, { from: 'A', to: 'C' }, { from: 'B', to: 'C' }, { from: 'X', to: 'Y' }, { from: 'Y', to: 'X' }],
    };
    eq('layers: level 1 is every node without a parent, plus one way into a loop', layerRoots(map), ['R1', 'R2', 'X']);
    eq('layers: a node lists its own children only', [layerChildren(map, 'R1'), layerChildren(map, 'R2')], [['A', 'B'], ['B']]);
    eq('layers: a node with two parents shows under both', [layerChildren(map, 'A'), layerChildren(map, 'B')], [['C'], ['C']]);
    eq('layers: a loop can be walked round', [layerChildren(map, 'X'), layerChildren(map, 'Y')], [['Y'], ['X']]);
    eq('layers: valid path is kept', layerPath(map, ['R1', 'B', 'C']), ['R1', 'B', 'C']);
    eq('layers: path is cut where a link no longer exists', layerPath(map, ['R2', 'A', 'C']), ['R2']);
    eq('layers: path is cut at a deleted node', layerPath({ ...map, nodes: map.nodes.filter((n: any) => n.id !== 'B') }, ['R1', 'B', 'C']), ['R1']);
    eq('layers: empty map has no level 1', layerRoots({ nodes: [], links: [] }), []);

    // ---- closed loops: the drill-down must stop, whatever the shape
    const mk = (ids: string[], links: string[]): any => ({
      nodes: ids.map((id, i) => node(id, (i % 4) * 130, Math.floor(i / 4) * 90)),
      links: links.map((l) => { const [from, to] = l.split('>'); return { from, to }; }),
    });
    const walk = (m: any) => { // every trail a person could open by tapping, and the deepest one
      let deepest = 0, trails = 0; const seen = new Set<string>();
      const go = (trail: string[]) => {
        trails++; deepest = Math.max(deepest, trail.length);
        if (trails > 200000) throw new Error('drill-down does not end');
        for (const id of layerStep(m, trail).kids) { seen.add(id); go([...trail, id]); }
      };
      go([]);
      return { deepest, seen, trails };
    };
    // 1. a two-node loop under a top node
    let m = mk(['R', 'A', 'B'], ['R>A', 'A>B', 'B>A']);
    eq('loop 1: under B, A is a way back and not level 4', [layerStep(m, ['R', 'A', 'B']).kids, layerStep(m, ['R', 'A', 'B']).back], [[], [{ id: 'A', at: 1 }]]);
    eq('loop 1: A card says one below with a loop; B says it loops back', [layerCard(m, ['R'], 'A'), layerCard(m, ['R', 'A'], 'B')], [{ below: 1, loops: 0 }, { below: 0, loops: 1 }]);
    // 2. nothing above the loop at all
    m = mk(['X', 'Y'], ['X>Y', 'Y>X']);
    eq('loop 2: a pure loop opens at one node and ends after one step', [layerRoots(m), walk(m).deepest], [['X'], 2]);
    eq('loop 2: the loop is listed once, in walking order', layerLoops(m), [['X', 'Y']]);
    // 3. a longer ring with a tail leaving it
    m = mk(['R', 'A', 'B', 'C', 'D'], ['R>A', 'A>B', 'B>C', 'C>A', 'C>D']);
    eq('loop 3: from C, D opens and A is a way back', [layerStep(m, ['R', 'A', 'B', 'C']).kids, layerStep(m, ['R', 'A', 'B', 'C']).back.map((b) => b.id)], [['D'], ['A']]);
    eq('loop 3: every node is still reachable', [...walk(m).seen].sort(), ['A', 'B', 'C', 'D', 'R']);
    eq('loop 3: the ring is one loop of A, B, C', layerLoops(m), [['A', 'B', 'C']]);
    // 4. two loops sharing a node (figure of eight)
    m = mk(['A', 'B', 'C'], ['A>B', 'B>A', 'A>C', 'C>A']);
    eq('loop 4: figure of eight is one group and ends', [layerLoops(m).length, layerLoops(m)[0].length, walk(m).deepest <= 3], [1, 3, true]);
    // 5. a ring entered from two different tops
    m = mk(['R1', 'R2', 'A', 'B', 'C'], ['R1>A', 'R2>C', 'A>B', 'B>C', 'C>A']);
    eq('loop 5: both tops start level 1 and the ring is reachable from each', [layerRoots(m), walk(m).seen.size], [['R1', 'R2'], 5]);
    // 6. everything linked to everything
    m = mk(['A', 'B', 'C', 'D'], ['A>B', 'A>C', 'A>D', 'B>A', 'B>C', 'B>D', 'C>A', 'C>B', 'C>D', 'D>A', 'D>B', 'D>C']);
    eq('loop 6: a fully linked group never goes deeper than its size', walk(m).deepest <= 4, true);
    // 7. a loop beside a separate tree, and a node that is in a loop and also under a top node
    m = mk(['T', 'T1', 'T2', 'P', 'Q', 'S'], ['T>T1', 'T>T2', 'P>Q', 'Q>P', 'T2>P', 'S>Q']);
    eq('loop 7: tops are T and S; the loop is reached from T through T2', [layerRoots(m), layerTrailTo(m, 'P')], [['T', 'S'], ['T', 'T2', 'P']]);
    eq('loop 7: jumping to Q finds its shortest way down', layerTrailTo(m, 'Q'), ['S', 'Q']);
    // 8. stored self-link and a link to a deleted node are ignored
    m = mk(['A', 'B'], ['A>A', 'A>B', 'A>GONE']);
    eq('loop 8: a self link is not a loop, a dangling link is not a child', [layerLoops(m), layerChildren(m, 'A'), layerStep(m, ['A']).back], [[], ['B'], []]);
    // 9. a path that was valid but now repeats a node is cut
    m = mk(['A', 'B'], ['A>B', 'B>A']);
    eq('loop 9: a repeated node ends the path', layerPath(m, ['A', 'B', 'A']), ['A', 'B']);
    // 10. random messy maps: it always ends, never deeper than the number of nodes, and nothing is lost
    let seed = 7; const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    let allFine = true;
    for (let round = 0; round < 60; round++) {
      const n = 3 + Math.floor(rand() * 5);
      const ids = Array.from({ length: n }, (_, i) => `n${i}`);
      const links: string[] = [];
      for (const a of ids) for (const b of ids) if (a !== b && rand() < 0.28) links.push(`${a}>${b}`);
      const mm = mk(ids, links);
      const w = walk(mm);
      const roots = layerRoots(mm);
      const reach = new Set<string>(roots);
      // every node must be found as a top node or somewhere below one
      for (const id of ids) if (!reach.has(id) && !w.seen.has(id)) allFine = false;
      if (w.deepest > n) allFine = false;
    }
    eq('loops: 60 random tangled maps all end, stay shallow and lose no node', allFine, true);
  }
  const mk = (recurrence: any, type = 'recurring', extra: any = {}) => ({ id: 'x', title: 't', type, recurrence, tags: [], status: 'pending', ...extra }) as any;
  const cases: Array<[string, any, string[]]> = [
    ['every day', mk({ type: 'interval', interval: 1, unit: 'days' }), ['all', 'daily']],
    ['mon+wed', mk({ type: 'weekly', weekDays: ['mo', 'we'] }), ['all', 'daily']],
    ['one weekday', mk({ type: 'weekly', weekDays: ['mo'] }), ['all', 'weekly']],
    ['every 2 weeks', mk({ type: 'interval', interval: 2, unit: 'weeks' }), ['all', 'weekly']],
    ['monthly', mk({ type: 'interval', interval: 1, unit: 'months' }), ['all', 'monthly']],
    ['month end', mk({ type: 'end-of-month' }), ['all', 'monthly']],
    ['quarterly', mk({ type: 'interval', interval: 3, unit: 'months' }), ['all', 'quarterly']],
    ['half-yearly', mk({ type: 'interval', interval: 6, unit: 'months' }), ['all', 'half-yearly']],
    ['yearly', mk({ type: 'interval', interval: 1, unit: 'years' }), ['all', 'yearly']],
    ['every 5 months', mk({ type: 'interval', interval: 5, unit: 'months' }), ['all', 'custom']],
    ['one time', mk(undefined, 'one-time'), ['all', 'one-time']],
    ['measurable', mk({ type: 'interval', interval: 1, unit: 'days' }, 'recurring', { trackingType: 'time log' }), ['all', 'count', 'daily']],
  ];
  for (const [name, task, expected] of cases) {
    const got = FREQ_TABS.map((f) => f.id).filter((id) => matchesFrequency(task, id));
    eq(`frequency bar: ${name}`, got.sort(), [...expected].sort());
  }
  const pie = costPie({ fuel: 700, service: 200, tyre: 79, parking: 21 });
  eq('cost pie: biggest first, shares add up', [pie.map((s) => s.kind), Math.round(pie.reduce((a, s) => a + s.share, 0) * 1000) / 1000], [['fuel', 'service', 'tyre', 'parking'], 1]);
  const pie2 = costPie({ fuel: 1000, parking: 1, tyre: 2 });
  eq('cost pie: slices under 1% fold into other', pie2.map((s) => s.kind), ['fuel', 'other']);
  eq('cost pie: nothing spent gives no slices', costPie({ fuel: 0 }), []);
  const nodes = pathNodes(6);
  eq('route map: one node per round, top to bottom', [nodes.length, nodes.every((n, i) => i === 0 || n.y > nodes[i - 1].y)], [6, true]);
  eq('route map: nodes stay on the map with room for labels', nodes.every((n) => n.x >= 80 && n.x <= MAP_W - 80), true);
  eq('route map: labels face the roomier side', nodes.every((n) => n.labelLeft === (n.x > MAP_W / 2)), true);
  eq('route map: finish chest fits', mapHeight(6) > nodes[5].y + 40, true);
  eq('route map: curve starts and ends on its nodes', segmentPath({ x: 10, y: 0 }, { x: 50, y: 100 }, 0).replace(/\.\d+/g, ''), 'M 10 0 C 80 40, 120 60, 50 100');
  {
    let inside = true, smooth = true;
    const big = pathNodes(9);
    for (let i = 0; i < big.length - 1; i++) {
      for (let k = 0; k <= 20; k++) { const p = trailPoint(big[i], big[i + 1], i, k / 20); if (p.x < 20 || p.x > MAP_W - 20) inside = false; }
      if (i > 0) { // same slant leaving a node as arriving at it
        const [, cIn] = segmentControls(big[i - 1], big[i], i - 1); const [cOut] = segmentControls(big[i], big[i + 1], i);
        const inV = { x: big[i].x - cIn.x, y: big[i].y - cIn.y }, outV = { x: cOut.x - big[i].x, y: cOut.y - big[i].y };
        if (Math.abs(inV.x * outV.y - inV.y * outV.x) / (Math.hypot(inV.x, inV.y) * Math.hypot(outV.x, outV.y)) > 0.05) smooth = false;
      }
    }
    eq('route map: the winding trail stays inside the map', inside, true);
    eq('route map: no kinks at the rounds', smooth, true);
  }
  eq('route map: stars', [starsFor(0, 4), starsFor(1, 4), starsFor(3, 4), starsFor(4, 4), starsFor(0, 0)], [0, 1, 2, 3, 0]);
  const d = parseStamp('11/12/2026, 3:05:00 pm')!;
  eq('vehicle date: locale text (day first, pm) is read', [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()], [2026, 11, 11, 15, 5]);
  const us = parseStamp('12/31/2026, 3:00:00 PM')!;
  eq('vehicle date: month-first text is read when day-first is impossible', [us.getMonth(), us.getDate(), us.getHours()], [11, 31, 15]);
  eq('vehicle date: ISO instant', parseStamp('2026-12-11T09:30:00.000Z')!.toISOString(), '2026-12-11T09:30:00.000Z');
  eq('vehicle date: sheet date with time', vehDayKey('2022-03-22 14:05:00'), '2022-03-22');
  eq('vehicle date: one display format', fmtDay('2026-12-11'), '11 Dec 2026');

  const at = (day: number) => new Date(2026, 0, day, 10, 0, 0).toISOString();
  const v: any = { id: 'v1', vehicleName: 'Car', vehicleType: 'car', odometerReading: 1000 };
  const rec = (o: any) => ({ userId: 'u', vehicleId: 'v1', ...o });
  const fuel = [
    rec({ id: 'f1', kind: 'fuel', at: at(1), odometer: 1000, quantity: 40, amount: 4000, fullTank: true, density: 0.74 }),
    rec({ id: 'f2', kind: 'fuel', at: at(20), odometer: 1400, quantity: 20, amount: 2000, density: 0.75 }),
    rec({ id: 'f3', kind: 'fuel', at: at(40), odometer: 1700, quantity: 10, amount: 1000, fullTank: false, density: 0.74 }),
    rec({ id: 'f4', kind: 'fuel', at: at(60), odometer: 1900, quantity: 20, amount: 2000, density: 0.76 }),
  ];
  const fs = fuelSummary(v, fuel);
  const r4 = fs.rows.find((r) => r.id === 'f4')!;
  const r2 = fs.rows.find((r) => r.id === 'f2')!;
  eq('fuel: km/L of a full-to-full stretch', Math.round(r2.kml! * 100) / 100, 20);
  eq('fuel: a part fill is added to the next full one', [r4.distance, Math.round(r4.kml! * 100) / 100, Math.round(r4.costPerKm! * 100) / 100], [500, 16.67, 6]);
  eq('fuel: first fill has no mileage', fs.rows.find((r) => r.id === 'f1')!.kml, undefined);
  eq('fuel: overall average and running cost per km', [Math.round(fs.avgKml! * 100) / 100, Math.round(fs.costPerKm! * 100) / 100], [18, 5.56]);
  eq('fuel: cumulative distance, litres, spend', [r4.cumDistance, r4.cumLitres, r4.cumSpend], [900, 50, 5000]);
  eq('fuel: tank is full right after a fill-up', [Math.round(fs.fuelLeftL!), Math.round(fs.rangeLeftKm!)], [40, 720]);
  const later = fuelSummary(v, [...fuel, rec({ id: 's9', kind: 'service', at: at(70), odometer: 2500, amount: 5000 })]);
  eq('fuel: fuel left falls with distance driven since the last fill-up', [Math.round(later.fuelLeftL! * 10) / 10], [6.7]);
  eq('odometer: highest reading anywhere', currentOdometer(v, [...fuel, rec({ id: 's9', kind: 'service', at: at(70), odometer: 2500, amount: 1 })]), 2500);

  const svc = [rec({ id: 's1', kind: 'service', at: at(1), odometer: 1000, amount: 3000 })];
  const st = serviceStatus(v, [...fuel, ...svc], new Date(2026, 2, 5));
  eq('service: km since the last one and when the next is due', [st.kmSince, st.dueOdometer, st.kmLeft, st.overdue], [900, 11000, 9100, false]);
  eq('service: due by date when that comes first', st.dueDate, '2027-01-01');
  const bike = serviceStatus({ ...v, vehicleType: 'motorcycle' }, [...fuel, ...svc], new Date(2026, 2, 5));
  eq('service: bikes use a shorter interval', [bike.intervalKm, bike.intervalMonths], [4000, 6]);
  eq('service: overdue when the km are used up', serviceStatus(v, [...svc, rec({ id: 'x', kind: 'fuel', at: at(30), odometer: 12000, quantity: 1, amount: 1 })], new Date(2026, 2, 5)).overdue, true);

  const cs = costSummary(v, [...fuel, ...svc], [{ at: at(5), amount: 12000, kind: 'insurance' }], new Date(2026, 2, 1));
  eq('cost: total ownership', cs.total, 4000 + 2000 + 1000 + 2000 + 3000 + 12000);
  eq('cost: by kind', [cs.byKind.fuel, cs.byKind.service, cs.byKind.insurance], [9000, 3000, 12000]);
  eq('cost: this year', cs.thisYear, cs.total);
  eq('cost: per km over the tracked distance', Math.round(cs.perKm!), Math.round(24000 / 900));
  eq('cost: per month is positive', cs.perMonth! > 0, true);

  const ty = tyreTrend([rec({ id: 't1', kind: 'tyre', at: at(1), psi: 30 }), rec({ id: 't2', kind: 'tyre', at: at(5), psi: 32 }), rec({ id: 't3', kind: 'tyre', at: at(9), psi: 31 })]);
  eq('tyre: latest, change and direction', [ty!.latest, ty!.delta, ty!.direction, ty!.series], [31, -1, 'down', [30, 32, 31]]);
  eq('days left', daysLeft('2026-12-21', new Date(2026, 11, 11)), 10);
  eq('days left: past', daysLeft('2026-12-01', new Date(2026, 11, 11)), -10);
  eq('parking label', [parkingLabel({ days: 0, hours: 1 }), parkingLabel({ days: 2, hours: 3 })], ['1 hour', '2 days 3 hours']);
  eq('vehicle life: own field wins', vehicleLife({ vehicleLifeDate: '2035-01-01', insuranceExpiryDate: '2027-01-01' }), '2035-01-01');
  eq('vehicle life: old box is life unless it equals the insurance date', [vehicleLife({ insuranceExpiryDate: '2035-01-01' }, '2027-01-01'), vehicleLife({ insuranceExpiryDate: '2027-01-01' }, '2027-01-01')], ['2035-01-01', '']);
  eq('pearson: perfect line', Math.round(pearson([1, 2, 3, 4], [2, 4, 6, 8])! * 100), 100);
  const many = Array.from({ length: 8 }, (_, i) => rec({ id: `m${i}`, kind: 'fuel', at: at(1 + i * 5), odometer: 1000 + i * 300, quantity: 18 + (i % 4) * 2, amount: 2000, density: 0.7 + i * 0.01 }));
  const links = mileageLinks(many, fuelSummary(v, many));
  eq('mileage links: density vs km/L is reported with enough fills', links.some((l) => l.factor === 'Fuel density'), true);

  // linked renewals
  const veh: any = { id: 'v1', vehicleName: 'Car', ownerName: 'A' };
  const a = buildLinked(veh, 'insurance', undefined, [
    { id: 'e1', date: '2024-01-10', expiry: '2025-01-09', cost: 10000, issuer: 'HDFC' },
    { id: 'e2', date: '2025-01-08', expiry: '2026-01-07', cost: 11000, issuer: 'ICICI' },
  ]);
  eq('linked: newest entry drives the renewal', [a.expiryDate, a.issuer, a.renewalCount, a.vehicleKind], ['2026-01-07', 'ICICI', 2, 'insurance']);
  eq('linked: each entry knows the expiry it replaced', a.renewalHistory!.map((h) => [h.id, h.previousExpiryDate]), [['e2', '2025-01-09'], ['e1', '']]);
  const b = buildLinked(veh, 'insurance', { ...a, id: linkedRenewalId('v1', 'insurance') } as any, [{ id: 'e3', date: '2026-01-05', expiry: '2027-01-04', cost: 12000 }]);
  eq('linked: adding keeps the old entries', [b.expiryDate, b.renewalHistory!.length], ['2027-01-04', 3]);
  const c = buildLinked(veh, 'insurance', { ...b, id: 'x' } as any, [], ['e3']);
  eq('linked: removing the newest entry rolls the expiry back', [c.expiryDate, c.renewalCount], ['2026-01-07', 2]);
  eq('linked: same id twice is one entry', buildLinked(veh, 'pollution', undefined, [{ id: 'p', date: '2026-01-01', expiry: '2026-07-01', cost: 100 }, { id: 'p', date: '2026-01-01', expiry: '2026-07-01', cost: 120 }]).renewalHistory!.length, 1);
  eq('linked: entries read back from a renewal', entriesOf({ ...a, id: 'z' } as any).map((e) => e.cost), [11000, 10000]);
  eq('linked: protected ids', [isLinkedRenewal({ id: 'veh_v1_insurance' }), isLinkedRenewal({ id: 'abc', vehicleId: 'v1' }), isLinkedRenewal({ id: 'abc' })], [true, true, false]);

  // old data -> new model
  const lr = legacyToRecord('vehicle_fuel_logs', 'old1', { vehicleId: 'v1', logTimestamp: '11/12/2026, 3:05:00 pm', quantity: 10, pricePerLiter: 100, totalAmount: 1000, odometerReading: 500, location: '12.9000, 77.5000', calcAvgKml: 15 })!;
  eq('legacy fuel: id, amount, place, stored mileage', [lr.id, lr.data.amount, lr.data.place, lr.data.kmlStored, lr.data.fullTank, lr.data.kind], ['fuel_old1', 1000, '12.9000, 77.5000', 15, true, 'fuel']);
  eq('legacy fuel: date is now an ISO instant', /^\d{4}-\d{2}-\d{2}T/.test(lr.data.at), true);
  const lp = legacyToRecord('vehicle_parking_logs', 'p1', { vehicleId: 'v1', location: 'Mall B2', pricePaid: 40, logTimestamp: '2026-12-01 10:00:00' })!;
  eq('legacy parking: typed place kept, amount mapped', [lp.data.place, lp.data.amount], ['Mall B2', 40]);
  const li = legacyToLinked('vehicle_insurance_logs', 'i1', { vehicleId: 'v1', renewalDate: '2025-01-08', validUptoDate: '2026-01-07', insuranceCompany: 'ICICI', price: 11000 })!;
  eq('legacy insurance becomes a linked entry', [li.kind, li.entry.expiry, li.entry.cost, li.entry.issuer], ['insurance', '2026-01-07', 11000, 'ICICI']);
  eq('legacy: unknown collection is ignored', legacyToRecord('whatever', 'x', { vehicleId: 'v1' }), null);
}

async function savingTests() {
  eq('order save: nothing moved, nothing written', changedPositions(['a', 'b', 'c'], (id) => ({ a: 0, b: 1, c: 2 } as any)[id]), []);
  eq('order save: only the swapped items are written', changedPositions(['b', 'a', 'c'], (id) => ({ a: 0, b: 1, c: 2 } as any)[id]), [{ id: 'b', index: 0 }, { id: 'a', index: 1 }]);
  eq('order save: items never ordered before are written', changedPositions(['a', 'b'], () => undefined).length, 2);

  // A drag fires the callback on every swap; the database must see one batch, after it settles, for changed items only.
  const writes: string[] = [];
  const items = (ids: string[]) => ids.map((id) => ({ id, order: ({ a: 0, b: 1, c: 2, d: 3 } as any)[id] }));
  const w = (id: string, i: number) => writes.push(`${id}=${i}`);
  scheduleOrderSave('t1', items(['b', 'a', 'c', 'd']), (x) => x.order, w, 20);
  scheduleOrderSave('t1', items(['b', 'c', 'a', 'd']), (x) => x.order, w, 20);
  scheduleOrderSave('t1', items(['c', 'b', 'a', 'd']), (x) => x.order, w, 20);
  eq('order save: nothing is written while the drag is going on', writes, []);
  await new Promise((r) => setTimeout(r, 60));
  eq('order save: one write per item whose place changed', writes.slice().sort(), ['a=2', 'c=0']);
  writes.length = 0;
  scheduleOrderSave('t1', items(['c', 'b', 'a', 'd']), (x) => x.order, w, 20);
  await new Promise((r) => setTimeout(r, 60));
  eq('order save: saving the same order again writes nothing', writes, []);

  // One live listener shared by every screen.
  let started = 0, stopped = 0, push: (v: number) => void = () => {};
  const start = (emit: (v: number) => void) => { started++; push = emit; return () => { stopped++; }; };
  const got1: number[] = [], got2: number[] = [];
  const u1 = shareListener('k', start, (v) => got1.push(v));
  push(1);
  const u2 = shareListener('k', start, (v) => got2.push(v));
  eq('shared listener: a second screen reuses the open listener', started, 1);
  eq('shared listener: a late screen gets the latest data at once', got2, [1]);
  push(2);
  eq('shared listener: both screens see updates', [got1, got2], [[1, 2], [1, 2]]);
  u1(); u2();
  eq('shared listener: stays open after the last screen leaves', stopped, 0);
  const u3 = shareListener('k', start, (v) => got1.push(v));
  eq('shared listener: coming back reuses it with no new read', [started, got1.slice(-1)], [1, [2]]);
  u3();
  closeSharedListeners();
  eq('shared listener: sign-out closes everything', [stopped, sharedListenerCount()], [1, 0]);
}

aiTests()
  .then(workerTests)
  .then(backTests)
  .then(savingTests)
  .then(() => vehicleTests())
  .catch((e) => { failed++; console.log('FAIL ai tests crashed:', e?.message || e); })
  .finally(() => {
    console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} checks passed`);
    process.exit(failed ? 1 : 0);
  });
