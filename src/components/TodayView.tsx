import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackLayer } from '../utils/backNav';
import { AlertCircle, Check, ChevronDown, ChevronUp, CreditCard, Flame, Fuel, Gauge, MapPin, Plus, Utensils, Wallet } from 'lucide-react';
import { taskService } from '../services/dataService';
import { renewalsService } from '../services/renewalsService';
import { caloriesService } from '../services/caloriesService';
import {
  dayKey,
  dueMinutes,
  expiringSoon,
  greeting,
  isMeasurable,
  mealsToday,
  planTodayRows,
  spendToday,
  summarizeToday,
} from '../utils/todayLogic';
import QuickAddBar from './QuickAddBar';
import VehicleQuickSheet, { useVehicles, type VehicleEntryKind } from './VehicleQuickSheet';
import { setIntent } from '../utils/todayIntent';
import { success, tap } from '../utils/haptics';
import type { AppFeature, Meal, Renewal, Task, Transaction, UserSettings } from '../types';

const CALORIE_TARGET = 2000;

interface Props {
  userId: string;
  tasks: Task[];
  transactions: Transaction[];
  settings: UserSettings;
  features: AppFeature[];
  tagNames: string[];
  onOpenTab: (tab: 'tasks' | 'expenses' | 'renewals' | 'calories' | 'analytics' | 'vehicle') => void;
  onAddTask: () => void;
  onEditTask: (task: Task) => void;
  onAddExpense: () => void;
  /** Life areas for the little pie: what was logged today (or in the last 7 days when today is still empty). */
  areas: { label: string; data: { name: string; value: number; color: string; icon?: string }[] };
  renderIcon: (name: string, color: string, size: number) => React.ReactNode;
}

function Ring({ done, total, light = false }: { done: number; total: number; light?: boolean }) {
  const size = 56;
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = total === 0 ? 1 : Math.min(1, done / total);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={light ? 'rgba(255,255,255,.28)' : '#e2e8f0'} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          stroke={light ? '#ffffff' : pct >= 1 ? '#10b981' : '#0ea5e9'}
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset .6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={`text-base font-black ${light ? 'text-white' : 'text-slate-900'}`}>{done}</span>
        <span className={`text-[10px] font-semibold ${light ? 'text-white/75' : 'text-slate-400'}`}>of {total}</span>
      </div>
    </div>
  );
}

const TAG_TONES = [
  'bg-sky-50 text-sky-700', 'bg-violet-50 text-violet-700', 'bg-amber-50 text-amber-700',
  'bg-rose-50 text-rose-700', 'bg-teal-50 text-teal-700', 'bg-indigo-50 text-indigo-700',
];
const toneFor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return TAG_TONES[h % TAG_TONES.length];
};

/** Greeting card colours follow the time of day. */
function dayTheme(hour: number) {
  if (hour < 5) return { grad: 'from-indigo-900 via-slate-800 to-slate-900', emoji: '🌙', line: 'Burning the midnight oil?' };
  if (hour < 12) return { grad: 'from-amber-400 via-orange-400 to-rose-400', emoji: '☀️', line: 'A fresh day, make it count.' };
  if (hour < 17) return { grad: 'from-sky-500 via-blue-500 to-indigo-500', emoji: '🌤️', line: 'Keep the momentum going.' };
  if (hour < 21) return { grad: 'from-orange-500 via-rose-500 to-purple-600', emoji: '🌇', line: 'Wrap up strong.' };
  return { grad: 'from-indigo-700 via-purple-700 to-slate-800', emoji: '🌙', line: 'Wind down, you did well.' };
}

const Card = ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
  <div
    onClick={onClick}
    className={`relative bg-white border border-slate-100 rounded-2xl shadow-sm p-3 ${onClick ? 'active:scale-[0.99] transition-transform cursor-pointer' : ''}`}
  >
    {children}
  </div>
);

const SectionTitle = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="flex items-center justify-between mb-1 min-h-[22px]">
    <h2 className="text-[14px] font-extrabold text-slate-800">{children}</h2>
    {action}
  </div>
);

const MoreChip = ({ hidden, expanded, onClick }: { hidden: number; expanded: boolean; onClick: () => void }) => (
  <button
    onClick={(e) => { e.stopPropagation(); onClick(); }}
    className="flex items-center gap-0.5 text-[12px] font-bold text-slate-600 bg-slate-100 active:bg-slate-200 rounded-full pl-2.5 pr-1.5 py-1"
  >
    {expanded ? <>Less <ChevronUp className="w-3.5 h-3.5" /></> : <>+{hidden} more <ChevronDown className="w-3.5 h-3.5" /></>}
  </button>
);


/** Small donut of the life areas (like the Growth page, no legend): the biggest areas as little icons beside it. */
function AreasMini({ areas, renderIcon, onClick }: { areas: Props['areas']; renderIcon: Props['renderIcon']; onClick: () => void }) {
  const size = 52;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = areas.data.reduce((a, d) => a + d.value, 0) || 1;
  let offset = 0;
  return (
    <Card onClick={onClick}>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12px] font-bold text-indigo-600">Life areas</span>
        <span className="text-[11px] font-semibold text-slate-400">{areas.label}</span>
      </div>
      <div className="flex items-center gap-2.5">
        <svg width={size} height={size} className="-rotate-90 shrink-0" aria-hidden>
          {areas.data.map((d) => {
            const len = (d.value / total) * c;
            const el = (
              <circle key={d.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={stroke}
                strokeDasharray={`${Math.max(0, len - 1.5)} ${c}`} strokeDashoffset={-offset} />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="flex flex-wrap gap-1 min-w-0">
          {areas.data.slice(0, 4).map((d) => (
            <span key={d.name} title={d.name} className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${d.color}22` }}>
              {renderIcon(d.icon || 'Tag', d.color, 13)}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}

export default function TodayView({ userId, tasks, transactions, settings, features, tagNames, onOpenTab, onAddTask, onEditTask, onAddExpense, areas, renderIcon }: Props) {
  const now = new Date();
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState({ docs: false, habits: false, todo: false });
  const toggle = (k: 'docs' | 'habits' | 'todo') => setExpanded(e => ({ ...e, [k]: !e[k] }));
  const showVehicle = features.includes('vehicle');
  const { vehicles, current: vehicle, setVehicleId } = useVehicles(userId, showVehicle);
  const [vehicleSheet, setVehicleSheet] = useState<VehicleEntryKind | null>(null);
  useBackLayer(vehicleSheet !== null, () => setVehicleSheet(null));
  const showAreas = features.includes('tasks') && areas.data.length > 0;
  const showMini = showAreas || showVehicle;

  useEffect(() => {
    if (!userId || !features.includes('renewals')) return;
    return renewalsService.subscribeRenewals(userId, setRenewals);
  }, [userId, features]);

  useEffect(() => {
    if (!userId || !features.includes('calories')) return;
    return caloriesService.subscribeMeals(userId, setMeals);
  }, [userId, features]);

  const summary = useMemo(() => summarizeToday(tasks, new Date()), [tasks]);
  const expiring = useMemo(() => expiringSoon(renewals, new Date(), 30), [renewals]);
  const money = useMemo(() => spendToday(transactions, new Date()), [transactions]);
  const food = useMemo(() => mealsToday(meals, new Date()), [meals]);

  const total = summary.doneToday + summary.remaining;
  const todo = [...summary.overdue, ...summary.dueToday];
  const symbol = settings.currencySymbol || '';
  const fmt = (n: number) => `${symbol}${Math.round(n).toLocaleString()}`;
  const showMoney = features.includes('finance') || features.includes('calories');
  const showDocs = features.includes('renewals') && expiring.length > 0;
  const showTasks = features.includes('tasks');

  // ---- fit to the screen: measure the free height, then decide how many rows to show ----
  const wrapRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(560);
  const [trim, setTrim] = useState(0);
  const limitRef = useRef(0);

  useLayoutEffect(() => {
    const measure = () => {
      const el = wrapRef.current;
      if (!el) return;
      const root = el.closest('.min-h-screen') as HTMLElement | null;
      const padBottom = root ? parseFloat(getComputedStyle(root).paddingBottom) || 0 : 80;
      const nav = document.querySelector('[data-bottom-nav]') as HTMLElement | null;
      const navTop = nav ? nav.getBoundingClientRect().top : window.innerHeight;
      const limit = Math.min(window.innerHeight - padBottom, navTop) - 14;
      const top = el.getBoundingClientRect().top + window.scrollY;
      limitRef.current = limit + window.scrollY;
      setAvailable(Math.max(220, Math.round(limit - top + window.scrollY)));
      setTrim(0);
    };
    measure();
    window.addEventListener('resize', measure);
    const mo = new MutationObserver(measure); // the ad banner toggles a class/style on <html>
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    const t1 = setTimeout(measure, 600);
    const t2 = setTimeout(measure, 2500);
    return () => { window.removeEventListener('resize', measure); mo.disconnect(); clearTimeout(t1); clearTimeout(t2); };
  }, []);

  const fit = planTodayRows(available - trim, {
    docs: showDocs ? expiring.length : 0,
    habits: summary.habits.length,
    todo: showTasks ? todo.length : 0,
    showMoney,
    showQuickAdd: showTasks,
    showMini,
  });
  const todoShown = expanded.todo ? todo.length : fit.todoRows;
  const anyExpanded = expanded.docs || expanded.habits || expanded.todo;

  // Safety net: if the real layout is taller than estimated, shave rows until it fits.
  useLayoutEffect(() => {
    if (anyExpanded) return;
    const el = wrapRef.current;
    if (!el) return;
    const bottom = el.getBoundingClientRect().bottom + window.scrollY;
    const over = bottom - limitRef.current;
    if (over > 2 && trim < 320 && fit.todoRows > 1) setTrim(t => t + Math.min(over, 60));
  });

  const complete = async (task: Task) => {
    setBusyId(task.id);
    try {
      await taskService.completeTask(task.id, task);
      success();
    } finally {
      setBusyId(null);
    }
  };

  const toggleHabit = async (task: Task, done: boolean) => {
    if (isMeasurable(task) || (task.trackingType || 'tick') !== 'tick') return onEditTask(task); // counts / time: tap the + on the chip, or open the task here
    setBusyId(task.id);
    try {
      await taskService.updateTaskHistory(task.id, dayKey(new Date()), done ? 0 : 1, task);
      done ? tap() : success();
    } finally {
      setBusyId(null);
    }
  };

  /** The little + on a measurable habit: one more (or five more minutes) for today. */
  const bump = async (task: Task, value: number) => {
    setBusyId(task.id);
    try {
      await taskService.updateTaskHistory(task.id, dayKey(new Date()), value + (task.trackingType === 'time log' ? 5 : 1), task);
      tap();
    } finally {
      setBusyId(null);
    }
  };

  const openRenew = (id: string) => { setIntent({ kind: 'renew', id }); onOpenTab('renewals'); };
  const openAddDocument = () => { setIntent({ kind: 'add-renewal' }); onOpenTab('renewals'); };
  const openAddMeal = () => { setIntent({ kind: 'add-meal' }); onOpenTab('calories'); };
  const clock = (t: Task) => {
    const m = dueMinutes(t);
    if (m >= 23 * 60 + 59) return '';
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };

  const allClear = total > 0 && summary.remaining === 0;
  const theme = dayTheme(now.getHours());

  return (
    <div ref={wrapRef} className="space-y-2">
      {/* 1. Greeting + progress */}
      <div className={`relative overflow-hidden rounded-2xl shadow-sm p-3 text-white bg-gradient-to-br ${allClear ? 'from-emerald-500 via-teal-500 to-sky-500' : theme.grad}`}>
        <span className="absolute -right-1 -top-3 text-[64px] opacity-20 select-none pointer-events-none rotate-12">{allClear ? '🎉' : theme.emoji}</span>
        {allClear && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
            <style>{`@keyframes lifeConfetti{0%{transform:translateY(-8px) rotate(0);opacity:0}15%{opacity:1}100%{transform:translateY(90px) rotate(260deg);opacity:0}}`}</style>
            {[8, 18, 30, 44, 58, 70, 82, 92].map((left, i) => (
              <span key={left} className="absolute top-0 w-1.5 h-2.5 rounded-sm"
                style={{ left: `${left}%`, background: ['#fde68a', '#ffffff', '#c7d2fe', '#fbcfe8'][i % 4], animation: `lifeConfetti ${1.6 + (i % 3) * 0.4}s ease-out ${i * 0.12}s 2 both` }} />
            ))}
          </div>
        )}
        <div className="relative flex items-center gap-3">
          <Ring done={summary.doneToday} total={total} light />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-semibold text-white/80">
              {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <h1 className="text-lg font-black leading-tight">{greeting(now)} {allClear ? '🎉' : theme.emoji}</h1>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <p className="text-[13px] text-white/90 truncate">
                {total === 0 ? theme.line : allClear ? 'All done. Nice work!' : `${summary.remaining} left today.`}
              </p>
              {summary.streak > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/25 text-white text-[12px] font-bold">
                  <Flame className="w-3.5 h-3.5" /> {summary.streak}-day streak
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Quick add */}
      {showTasks && <QuickAddBar tagNames={tagNames} onOpenFullForm={onAddTask} />}

      {/* 3. Spent today + eaten today (the + opens the add form) */}
      {showMoney && (
        <div className="grid grid-cols-2 gap-2">
          {features.includes('finance') ? (
            <Card onClick={() => onOpenTab('expenses')}>
              <button aria-label="Add expense" onClick={(e) => { e.stopPropagation(); onAddExpense(); }}
                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-violet-50 text-violet-600 flex items-center justify-center active:bg-violet-100">
                <Plus className="w-4 h-4" strokeWidth={3} />
              </button>
              <div className="flex items-center gap-1.5 text-violet-600 text-[12px] font-bold mb-0.5">
                <span className="w-6 h-6 rounded-lg bg-violet-50 flex items-center justify-center"><Wallet className="w-3.5 h-3.5" /></span> Spent today
              </div>
              <div className="text-xl font-black text-slate-900 leading-tight">{symbol ? fmt(money.today) : '\u00a0'}</div>
              <div className="text-[12px] text-slate-400">{symbol ? `${fmt(money.month)} this month` : '\u00a0'}</div>
            </Card>
          ) : <span />}
          {features.includes('calories') ? (
            <Card onClick={() => onOpenTab('calories')}>
              <button aria-label="Add meal" onClick={(e) => { e.stopPropagation(); openAddMeal(); }}
                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center active:bg-emerald-100">
                <Plus className="w-4 h-4" strokeWidth={3} />
              </button>
              <div className="flex items-center gap-1.5 text-emerald-600 text-[12px] font-bold mb-0.5">
                <span className="w-6 h-6 rounded-lg bg-emerald-50 flex items-center justify-center"><Utensils className="w-3.5 h-3.5" /></span> Eaten today
              </div>
              <div className="text-xl font-black text-slate-900 leading-tight">
                {Math.round(food.kcal)} <span className="text-[12px] font-semibold text-slate-400">kcal</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${food.kcal > CALORIE_TARGET ? 'bg-orange-400' : 'bg-emerald-400'}`}
                  style={{ width: `${Math.min(100, (food.kcal / CALORIE_TARGET) * 100)}%` }}
                />
              </div>
              <div className="text-[12px] text-slate-400 mt-0.5 truncate">
                {food.count === 0 ? 'Nothing logged yet' : `P ${Math.round(food.protein)} · C ${Math.round(food.carbs)} · F ${Math.round(food.fat)} g`}
              </div>
            </Card>
          ) : <span />}
        </div>
      )}

      {/* 3b. Life areas (small pie, no legend) + vehicle quick entries */}
      {showMini && (
        <div className={`grid gap-2 ${showAreas && showVehicle ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {showAreas && <AreasMini areas={areas} renderIcon={renderIcon} onClick={() => onOpenTab('analytics')} />}
          {showVehicle && (
            <Card>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-[12px] font-bold text-sky-600 shrink-0">Vehicle</span>
                {vehicles.length > 0 ? (
                  <select value={vehicle?.id || ''} onChange={(e) => setVehicleId(e.target.value)} aria-label="Vehicle"
                    className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-bold text-slate-700 py-1 px-1.5 truncate">
                    {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicleName}</option>)}
                  </select>
                ) : (
                  <button onClick={() => onOpenTab('vehicle')} className="text-[12px] font-bold text-sky-600">Add a vehicle</button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([['fuel', 'Fuel', Fuel], ['tyre', 'Tyre', Gauge], ['parking', 'Park', MapPin]] as const).map(([id, label, Icon]) => (
                  <button key={id} disabled={vehicles.length === 0} onClick={() => setVehicleSheet(id)}
                    className="relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-sky-50 text-sky-700 active:bg-sky-100 disabled:opacity-40">
                    <Icon className="w-4 h-4" />
                    <span className="text-[11px] font-bold leading-none">{label}</span>
                    <Plus className="absolute top-0.5 right-0.5 w-3 h-3 text-sky-500" strokeWidth={3} />
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 4. Documents to renew: one scrolling row; the + starts the renewal */}
      {showDocs && (
        <Card>
          <SectionTitle
            action={
              <div className="flex items-center gap-1.5">
                <button onClick={openAddDocument} className="flex items-center gap-0.5 text-[12px] font-bold text-sky-600 px-1"><Plus className="w-4 h-4" strokeWidth={3} /> Add</button>
                <button onClick={() => onOpenTab('renewals')} className="text-[12px] font-bold text-sky-600 px-1">Open</button>
              </div>
            }
          >
            Documents to renew <span className="font-semibold text-slate-400">{expiring.length}</span>
          </SectionTitle>
          <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1">
            {expiring.map(({ item, daysLeft }) => {
              const tone = daysLeft < 0 ? 'text-rose-600 bg-rose-50' : daysLeft <= 7 ? 'text-orange-600 bg-orange-50' : 'text-amber-600 bg-amber-50';
              return (
                <div key={item.id} className="shrink-0 flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-full border border-slate-200 bg-white">
                  <button onClick={() => onOpenTab('renewals')} className="flex items-center gap-1.5">
                    {daysLeft < 0 ? <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" /> : <CreditCard className="w-4 h-4 text-slate-400 shrink-0" />}
                    <span className="text-[13px] font-semibold text-slate-800 whitespace-nowrap">{item.title}</span>
                    <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${tone}`}>
                      {daysLeft < 0 ? `${-daysLeft}d ago` : daysLeft === 0 ? 'Today' : `${daysLeft}d`}
                    </span>
                  </button>
                  <button aria-label={`Renew ${item.title}`} onClick={() => openRenew(item.id)}
                    className="w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0 active:scale-90">
                    <Plus className="w-3.5 h-3.5" strokeWidth={3} />
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* 5. Daily habits in order of due time; measurable ones carry a small + */}
      {summary.habits.length > 0 && (
        <Card>
          <SectionTitle
            action={
              summary.habits.length > 3 || summary.habits.some((h) => h.done) ? (
                <button onClick={() => toggle('habits')} className="text-[12px] font-bold text-sky-600 px-1 flex items-center gap-0.5">
                  {expanded.habits ? <>Less <ChevronUp className="w-4 h-4" /></> : <>All {summary.habits.length} <ChevronDown className="w-4 h-4" /></>}
                </button>
              ) : undefined
            }
          >
            Daily habits{' '}
            <span className="font-semibold text-slate-400">
              {summary.habits.filter((h) => h.done).length}/{summary.habits.length}
            </span>
          </SectionTitle>
          {!expanded.habits && summary.habits.every((h) => h.done) && (
            <p className="text-[13px] font-semibold text-emerald-600 py-1.5">All habits done for today 🎉</p>
          )}
          <div className={expanded.habits ? 'flex flex-wrap gap-2' : 'flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1'}>
            {(expanded.habits ? summary.habits : summary.habits.filter((h) => !h.done)).map(({ task, done, value }) => {
              const measurable = isMeasurable(task);
              const time = clock(task);
              const shown = task.trackingType === 'time log' ? `${value}m` : String(value);
              return (
                <div
                  key={task.id}
                  className={`shrink-0 flex items-center rounded-full text-[13px] font-semibold border transition-all ${
                    done ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm' : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <button
                    disabled={busyId === task.id}
                    onClick={() => toggleHabit(task, done)}
                    className={`flex items-center gap-1.5 pl-2.5 ${measurable ? 'pr-1.5' : 'pr-3'} py-1.5 rounded-full active:scale-95`}
                  >
                    {!measurable && (
                      <span className={`w-4 h-4 rounded-full flex items-center justify-center ${done ? 'bg-white/30 text-white' : 'border border-slate-300'}`}>
                        {done && <Check className="w-3 h-3" strokeWidth={4} />}
                      </span>
                    )}
                    {time && <span className={`text-[11px] font-bold ${done ? 'text-white/80' : 'text-slate-400'}`}>{time}</span>}
                    <span className="max-w-[8rem] truncate">{task.title}</span>
                    {measurable && <span className={`text-[12px] font-black px-1.5 rounded-full ${done ? 'bg-white/25' : 'bg-slate-100 text-slate-700'}`}>{shown}</span>}
                  </button>
                  {measurable && (
                    <button
                      aria-label={`Add to ${task.title}`}
                      disabled={busyId === task.id}
                      onClick={() => bump(task, value)}
                      className={`w-7 h-7 mr-0.5 rounded-full flex items-center justify-center active:scale-90 ${done ? 'bg-white/30 text-white' : 'bg-slate-900 text-white'}`}
                    >
                      <Plus className="w-4 h-4" strokeWidth={3} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* 6. To do */}
      {showTasks && (
        <Card>
          <SectionTitle
            action={
              <div className="flex items-center gap-1.5">
                {todo.length > fit.todoRows && <MoreChip hidden={todo.length - fit.todoRows} expanded={expanded.todo} onClick={() => toggle('todo')} />}
                <button onClick={onAddTask} className="flex items-center gap-1 text-[12px] font-bold text-sky-600 px-1">
                  <Plus className="w-4 h-4" /> Add
                </button>
              </div>
            }
          >
            To do{todo.length > 0 && <span className="font-semibold text-slate-400"> {todo.length}</span>}
          </SectionTitle>

          {todo.length === 0 ? (
            <p className="text-[13px] text-slate-400 py-1">No tasks due. Enjoy the free time, or add one.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {todo.slice(0, todoShown).map((t) => {
                const isOverdue = summary.overdue.includes(t);
                return (
                  <li key={t.id} className="flex items-center gap-3 py-1.5">
                    <button
                      aria-label="Mark done"
                      disabled={busyId === t.id}
                      onClick={() => complete(t)}
                      className="w-8 h-8 shrink-0 rounded-full border-2 border-slate-200 flex items-center justify-center text-transparent active:text-emerald-500 active:border-emerald-400 active:bg-emerald-50 transition-colors"
                    >
                      <Check className="w-4 h-4" strokeWidth={3} />
                    </button>
                    <button onClick={() => onEditTask(t)} className="flex-1 min-w-0 text-left text-[14px] font-semibold text-slate-800 truncate">
                      {t.title}
                    </button>
                    {isOverdue ? (
                      <span className="text-[12px] font-bold text-rose-500 shrink-0">Overdue</span>
                    ) : t.tags && t.tags[0] ? (
                      <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full shrink-0 max-w-[6.5rem] truncate ${toneFor(t.tags[0])}`}>{t.tags[0]}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {vehicleSheet && vehicle && (
        <VehicleQuickSheet
          userId={userId}
          symbol={symbol}
          vehicles={vehicles}
          vehicleId={vehicle.id}
          onPick={setVehicleId}
          initial={vehicleSheet}
          onClose={() => setVehicleSheet(null)}
        />
      )}
    </div>
  );
}
