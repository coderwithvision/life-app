import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronUp, CreditCard, Flame, Plus, Utensils, Wallet } from 'lucide-react';
import { taskService } from '../services/dataService';
import { renewalsService } from '../services/renewalsService';
import { caloriesService } from '../services/caloriesService';
import {
  dayKey,
  expiringSoon,
  greeting,
  mealsToday,
  planTodayRows,
  spendToday,
  summarizeToday,
} from '../utils/todayLogic';
import QuickAddBar from './QuickAddBar';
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
  onOpenTab: (tab: 'tasks' | 'expenses' | 'renewals' | 'calories') => void;
  onAddTask: () => void;
  onEditTask: (task: Task) => void;
}

function Ring({ done, total, light = false }: { done: number; total: number; light?: boolean }) {
  const size = 72;
  const stroke = 8;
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
        <span className={`text-lg font-black ${light ? 'text-white' : 'text-slate-900'}`}>{done}</span>
        <span className={`text-[12px] font-semibold mt-0.5 ${light ? 'text-white/75' : 'text-slate-400'}`}>of {total}</span>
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
    className={`relative bg-white border border-slate-100 rounded-2xl shadow-sm p-3.5 ${onClick ? 'active:scale-[0.99] transition-transform cursor-pointer' : ''}`}
  >
    {children}
  </div>
);

const SectionTitle = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="flex items-center justify-between mb-1.5 min-h-[24px]">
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

export default function TodayView({ userId, tasks, transactions, settings, features, tagNames, onOpenTab, onAddTask, onEditTask }: Props) {
  const now = new Date();
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState({ docs: false, habits: false, todo: false });
  const toggle = (k: 'docs' | 'habits' | 'todo') => setExpanded(e => ({ ...e, [k]: !e[k] }));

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
  });
  const docsShown = expanded.docs ? expiring.length : fit.docsRows;
  const todoShown = expanded.todo ? todo.length : fit.todoRows;
  const anyExpanded = expanded.docs || expanded.habits || expanded.todo;

  // Safety net: if the real layout is taller than estimated, shave rows until it fits.
  useLayoutEffect(() => {
    if (anyExpanded) return;
    const el = wrapRef.current;
    if (!el) return;
    const bottom = el.getBoundingClientRect().bottom + window.scrollY;
    const over = bottom - limitRef.current;
    if (over > 2 && trim < 320 && (fit.docsRows > 1 || fit.todoRows > 1)) setTrim(t => t + Math.min(over, 60));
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
    const tracking = task.trackingType || 'tick';
    if (tracking !== 'tick') return onEditTask(task); // counts / time need a number: open the task
    setBusyId(task.id);
    try {
      await taskService.updateTaskHistory(task.id, dayKey(new Date()), done ? 0 : 1, task);
      done ? tap() : success();
    } finally {
      setBusyId(null);
    }
  };

  const allClear = total > 0 && summary.remaining === 0;
  const theme = dayTheme(now.getHours());

  return (
    <div ref={wrapRef} className="space-y-3">
      {/* 1. Greeting + progress */}
      <div className={`relative overflow-hidden rounded-2xl shadow-sm p-3.5 text-white bg-gradient-to-br ${allClear ? 'from-emerald-500 via-teal-500 to-sky-500' : theme.grad}`}>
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
        <div className="relative flex items-center gap-3.5">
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

      {/* 3. Spent today + eaten today */}
      {showMoney && (
        <div className="grid grid-cols-2 gap-3">
          {features.includes('finance') ? (
            <Card onClick={() => onOpenTab('expenses')}>
              <div className="flex items-center gap-1.5 text-violet-600 text-[12px] font-bold mb-0.5">
                <span className="w-6 h-6 rounded-lg bg-violet-50 flex items-center justify-center"><Wallet className="w-3.5 h-3.5" /></span> Spent today
              </div>
              <div className="text-xl font-black text-slate-900 leading-tight">{fmt(money.today)}</div>
              <div className="text-[12px] text-slate-400">{fmt(money.month)} this month</div>
            </Card>
          ) : <span />}
          {features.includes('calories') ? (
            <Card onClick={() => onOpenTab('calories')}>
              <div className="flex items-center gap-1.5 text-emerald-600 text-[12px] font-bold mb-0.5">
                <span className="w-6 h-6 rounded-lg bg-emerald-50 flex items-center justify-center"><Utensils className="w-3.5 h-3.5" /></span> Eaten today
              </div>
              <div className="text-xl font-black text-slate-900 leading-tight">
                {Math.round(food.kcal)} <span className="text-[12px] font-semibold text-slate-400">kcal</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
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

      {/* 4. Documents to renew */}
      {showDocs && (
        <Card>
          <SectionTitle
            action={
              <div className="flex items-center gap-1.5">
                {expiring.length > fit.docsRows && <MoreChip hidden={expiring.length - fit.docsRows} expanded={expanded.docs} onClick={() => toggle('docs')} />}
                <button onClick={() => onOpenTab('renewals')} className="text-[12px] font-bold text-sky-600 px-1">Open</button>
              </div>
            }
          >
            Documents to renew
          </SectionTitle>
          <ul className="space-y-1.5">
            {expiring.slice(0, docsShown).map(({ item, daysLeft }) => {
              const tone = daysLeft < 0 ? 'text-rose-600 bg-rose-50' : daysLeft <= 7 ? 'text-orange-600 bg-orange-50' : 'text-amber-600 bg-amber-50';
              return (
                <li key={item.id} onClick={() => onOpenTab('renewals')} className="flex items-center gap-3 py-0.5 cursor-pointer">
                  <span className="w-8 h-8 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                    {daysLeft < 0 ? <AlertCircle className="w-4 h-4 text-rose-500" /> : <CreditCard className="w-4 h-4" />}
                  </span>
                  <span className="flex-1 min-w-0 text-[14px] font-semibold text-slate-800 truncate">{item.title}</span>
                  <span className={`text-[12px] font-bold px-2 py-1 rounded-full ${tone}`}>
                    {daysLeft < 0 ? `${-daysLeft}d ago` : daysLeft === 0 ? 'Today' : `${daysLeft}d`}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* 5. Daily habits: one scrolling row, or all wrapped when expanded */}
      {summary.habits.length > 0 && (
        <Card>
          <SectionTitle
            action={
              summary.habits.length > 3 ? (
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
          <div className={expanded.habits ? 'flex flex-wrap gap-2' : 'flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1'}>
            {summary.habits.map(({ task, done }) => (
              <button
                key={task.id}
                disabled={busyId === task.id}
                onClick={() => toggleHabit(task, done)}
                className={`shrink-0 flex items-center gap-1.5 pl-2.5 pr-3 py-2 rounded-full text-[13px] font-semibold border transition-all active:scale-95 ${
                  done ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm' : 'bg-white border-slate-200 text-slate-600 active:bg-slate-50'
                }`}
              >
                <span className={`w-4 h-4 rounded-full flex items-center justify-center ${done ? 'bg-white/30 text-white' : 'border border-slate-300'}`}>
                  {done && <Check className="w-3 h-3" strokeWidth={4} />}
                </span>
                <span className="max-w-[10rem] truncate">{task.title}</span>
              </button>
            ))}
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
    </div>
  );
}
