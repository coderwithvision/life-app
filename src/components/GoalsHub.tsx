import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, ChevronUp, Flame, Plus, Snowflake, Target, TrendingUp, Layers } from 'lucide-react';
import type { Goal, Project, Task } from '../types';
import { WEEKLY_TARGET, computeMomentum, nudge, tasksForGoal, tasksForProject, type Momentum } from '../utils/momentum';
import { tap } from '../utils/haptics';

interface Props {
  goals: Goal[];
  projects: Project[];
  tasks: Task[];
  onOpen: (type: 'goal' | 'project', id: string) => void;
  onAddStep: (prefill: { goalId?: string; projectId?: string }) => void;
}

const TONE: Record<Momentum['status'], { ring: string; track: string; chip: string; label: string }> = {
  hot: { ring: '#10b981', track: '#d1fae5', chip: 'bg-emerald-50 text-emerald-700', label: 'On pace' },
  warm: { ring: '#f59e0b', track: '#fef3c7', chip: 'bg-amber-50 text-amber-700', label: 'Building' },
  cold: { ring: '#94a3b8', track: '#e2e8f0', chip: 'bg-slate-100 text-slate-600', label: 'Needs a step' },
  new: { ring: '#0ea5e9', track: '#e0f2fe', chip: 'bg-sky-50 text-sky-700', label: 'New' },
};

function PaceRing({ m, size = 56 }: { m: Momentum; size?: number }) {
  const tone = TONE[m.status];
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.track} strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.ring} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - m.pace) }} transition={{ duration: 0.8, ease: 'easeOut' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        {m.status === 'hot' ? <Flame className="w-5 h-5 text-emerald-500" /> : m.status === 'cold' ? <Snowflake className="w-5 h-5 text-slate-400" /> : (
          <>
            <span className="text-[15px] font-black text-slate-800">{m.thisWeek}</span>
            <span className="text-[11px] font-bold text-slate-400">/{WEEKLY_TARGET}</span>
          </>
        )}
      </div>
    </div>
  );
}

function WeekBars({ m }: { m: Momentum }) {
  const max = Math.max(1, ...m.weeks);
  return (
    <div className="flex items-end gap-1 h-8" aria-label="Contributions per week, last 8 weeks">
      {m.weeks.map((v, i) => (
        <motion.div
          key={i}
          initial={{ height: 2 }}
          animate={{ height: Math.max(3, (v / max) * 32) }}
          transition={{ delay: i * 0.04, duration: 0.4 }}
          className={`w-2.5 rounded-sm ${i === m.weeks.length - 1 ? (v >= WEEKLY_TARGET ? 'bg-emerald-500' : 'bg-sky-500') : v > 0 ? 'bg-slate-300' : 'bg-slate-100'}`}
        />
      ))}
    </div>
  );
}

function ProjectRow({ p, tasks, onOpen, onAddStep }: { p: Project; tasks: Task[]; onOpen: () => void; onAddStep: () => void }) {
  const m = computeMomentum(tasksForProject(tasks, p.id));
  const done = m.doneTasks;
  const total = m.doneTasks + m.openTasks;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-3 py-2">
      <button onClick={onOpen} className="flex-1 min-w-0 text-left">
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-slate-300 shrink-0" />
          <span className="text-[13px] font-bold text-slate-700 truncate">{p.title}</span>
          <span className="text-[12px] font-semibold text-slate-400 shrink-0">{done}/{total}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 mt-1.5 overflow-hidden">
          <motion.div className="h-full rounded-full bg-sky-400" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} />
        </div>
      </button>
      <button onClick={onAddStep} aria-label={`Add a step to ${p.title}`} className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center active:scale-90 transition">
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );
}

export default function GoalsHub({ goals, projects, tasks, onOpen, onAddStep }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => goals.map(g => {
    const gt = tasksForGoal(tasks, projects, g.id);
    return { goal: g, m: computeMomentum(gt), projs: projects.filter(p => p.goalId === g.id) };
  }), [goals, projects, tasks]);

  const loose = projects.filter(p => !p.goalId);
  const stepsThisWeek = rows.reduce((a, r) => a + r.m.thisWeek, 0);
  const onPace = rows.filter(r => r.m.status === 'hot').length;
  const bestStreak = rows.reduce((a, r) => Math.max(a, r.m.streakWeeks), 0);
  const needsLove = rows.filter(r => r.m.status === 'cold' && r.m.totalTasks > 0).sort((a, b) => (b.m.daysSince ?? 999) - (a.m.daysSince ?? 999))[0];

  if (goals.length === 0 && projects.length === 0) {
    return (
      <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-5 text-center">
        <Target className="w-8 h-8 text-sky-400 mx-auto" />
        <p className="text-[15px] font-black text-slate-800 mt-2">Set your first life goal</p>
        <p className="text-[13px] text-slate-500 mt-1">Goals and projects show your weekly momentum here. Create one below in "Life Goals", then link tasks to it.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Weekly pulse */}
      <div className="bg-gradient-to-br from-slate-900 to-sky-900 text-white rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-1.5 text-sky-200 text-[12px] font-bold">
          <TrendingUp className="w-4 h-4" /> This week
        </div>
        <div className="flex items-end justify-between mt-1">
          <div>
            <p className="text-3xl font-black leading-none">{stepsThisWeek}</p>
            <p className="text-[13px] text-sky-100/80 mt-1">step{stepsThisWeek === 1 ? '' : 's'} towards your goals</p>
          </div>
          <div className="flex gap-2 text-center">
            <div className="bg-white/10 rounded-xl px-3 py-1.5">
              <p className="text-lg font-black leading-none">{onPace}<span className="text-[13px] text-sky-200">/{goals.length}</span></p>
              <p className="text-[11px] text-sky-200 font-semibold mt-0.5">on pace</p>
            </div>
            <div className="bg-white/10 rounded-xl px-3 py-1.5">
              <p className="text-lg font-black leading-none">{bestStreak}<span className="text-[13px] text-sky-200">w</span></p>
              <p className="text-[11px] text-sky-200 font-semibold mt-0.5">best streak</p>
            </div>
          </div>
        </div>
        {needsLove && (
          <button
            onClick={() => { tap(); onAddStep({ goalId: needsLove.goal.id }); }}
            className="mt-3 w-full text-left bg-white/10 active:bg-white/20 rounded-xl px-3 py-2 text-[13px] flex items-center gap-2"
          >
            <Snowflake className="w-4 h-4 text-sky-200 shrink-0" />
            <span className="flex-1 min-w-0 truncate"><b>{needsLove.goal.title}</b> is waiting. {nudge(needsLove.m)}</span>
            <Plus className="w-4 h-4 shrink-0" />
          </button>
        )}
      </div>

      {/* Goals */}
      {rows.map(({ goal, m, projs }) => {
        const tone = TONE[m.status];
        const isOpen = !!open[goal.id];
        return (
          <div key={goal.id} className="bg-white border border-slate-100 rounded-2xl shadow-sm p-3.5">
            <div className="flex items-center gap-3">
              <PaceRing m={m} />
              <button onClick={() => onOpen('goal', goal.id)} className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-2">
                  <h4 className="text-[15px] font-black text-slate-900 truncate">{goal.title}</h4>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${tone.chip}`}>{tone.label}</span>
                </div>
                <p className="text-[12px] text-slate-500 mt-0.5 leading-snug">{nudge(m)}</p>
              </button>
              <button
                onClick={() => { tap(); onAddStep({ goalId: goal.id }); }}
                aria-label={`Add a step to ${goal.title}`}
                className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0 active:scale-90 transition"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-end justify-between mt-3">
              <WeekBars m={m} />
              <div className="text-right text-[12px] text-slate-400 font-semibold">
                {m.streakWeeks > 0 && <span className="inline-flex items-center gap-1 text-orange-500 font-bold mr-2"><Flame className="w-3.5 h-3.5" />{m.streakWeeks}w</span>}
                {m.doneTasks} done · {m.openTasks} open
              </div>
            </div>

            {projs.length > 0 && (
              <>
                <button onClick={() => setOpen(o => ({ ...o, [goal.id]: !o[goal.id] }))} className="mt-2 flex items-center gap-1 text-[12px] font-bold text-sky-600">
                  {projs.length} project{projs.length === 1 ? '' : 's'} {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {isOpen && (
                  <div className="mt-1 divide-y divide-slate-100">
                    {projs.map(p => (
                      <ProjectRow key={p.id} p={p} tasks={tasks} onOpen={() => onOpen('project', p.id)} onAddStep={() => { tap(); onAddStep({ goalId: goal.id, projectId: p.id }); }} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}

      {loose.length > 0 && (
        <div className="bg-white border border-slate-100 rounded-2xl shadow-sm p-3.5">
          <p className="text-[12px] font-extrabold text-slate-500 mb-1">Projects without a goal</p>
          <div className="divide-y divide-slate-100">
            {loose.map(p => (
              <ProjectRow key={p.id} p={p} tasks={tasks} onOpen={() => onOpen('project', p.id)} onAddStep={() => { tap(); onAddStep({ projectId: p.id }); }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
