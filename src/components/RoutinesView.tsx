import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { 
  Clock, 
  Plus, 
  CheckCircle2, 
  Sparkles, 
  ArrowUp, 
  ArrowDown, 
  CalendarDays, 
  Edit3, 
  Play, 
  RotateCcw,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  ListTodo,
  Star,
  Trophy,
  Zap,
  Flame,
  Award,
  Search
} from 'lucide-react';
import { format, isSameDay, startOfDay, endOfDay, endOfMonth } from 'date-fns';
import { Routine, Task, Tag, TaskType } from '../types';
import { taskService } from '../services/dataService';
import { success, tap } from '../utils/haptics';
import { dayKey, isDailyHabit } from '../utils/todayLogic';
import { FREQ_TABS, matchesFrequency, type FreqTab } from '../utils/taskFrequency';
import { MAP_W, pathNodes, mapHeight, segmentPath, starsFor } from '../utils/routinePath';
import { useBackLayer } from '../utils/backNav';

/** Done today? A daily habit counts through its history (the same record Today and Tasks > Daily use); anything else through its status. */
const doneToday = (t: Task, now = new Date()): boolean =>
  t.status === 'completed' || (isDailyHabit(t) && Number(t.history?.[dayKey(now)] || 0) > 0);

const ROUTINE_COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6'];

interface RoutinesViewProps {
  routines: Routine[];
  tasks: Task[];
  tags: Tag[];
  userId: string;
  onOpenNewRoutineModal: () => void;
  onEditRoutine: (routine: Routine) => void;
}

// Helper to convert "HH:mm" to minutes from midnight
function timeToMinutes(timeStr?: string): number {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

// Helper to convert minutes from midnight to 12-hour AM/PM string
function minutesTo12Hour(mins: number): string {
  const totalMins = (mins % 1440 + 1440) % 1440;
  const h24 = Math.floor(totalMins / 60);
  const m = Math.floor(totalMins % 60);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mStr = m < 10 ? `0${m}` : `${m}`;
  return `${h12}:${mStr} ${period}`;
}

// Helper to extract numeric target time in minutes for ascending sort
function getTaskTargetMinutes(task: Task): number {
  if (task.targetTimeMinutes !== undefined && !isNaN(task.targetTimeMinutes)) {
    return task.targetTimeMinutes;
  }
  if (task.targetTime) {
    const match = task.targetTime.match(/(\d+):(\d+)\s*(AM|PM)?/i);
    if (match) {
      let hrs = parseInt(match[1], 10);
      const mins = parseInt(match[2], 10);
      const ampm = match[3]?.toUpperCase();
      if (ampm === 'PM' && hrs < 12) hrs += 12;
      if (ampm === 'AM' && hrs === 12) hrs = 0;
      return hrs * 60 + mins;
    }
  }
  if (task.dueDate) {
    let d: Date | null = null;
    if (task.dueDate.toDate && typeof task.dueDate.toDate === 'function') d = task.dueDate.toDate();
    else if (task.dueDate instanceof Date) d = task.dueDate;
    else if (task.dueDate?.seconds) d = new Date(task.dueDate.seconds * 1000);
    else d = new Date(task.dueDate);
    if (d && !isNaN(d.getTime())) {
      return d.getHours() * 60 + d.getMinutes();
    }
  }
  if (task.routineOrder !== undefined) {
    return task.routineOrder * 10;
  }
  return 99999;
}

// Helper to determine if a task is due TODAY (pending OR completed today)
function isTaskDueToday(task: Task, today = new Date()): boolean {
  if (task.deleted) return false;

  const todayEnd = endOfDay(today);

  // If completed, check if it was completed TODAY so it stays visible as striked-off
  if (task.status === 'completed') {
    if (!task.completedAt) return false;
    let compDate: Date | null = null;
    if (task.completedAt.toDate && typeof task.completedAt.toDate === 'function') compDate = task.completedAt.toDate();
    else if (task.completedAt instanceof Date) compDate = task.completedAt;
    else if (task.completedAt?.seconds) compDate = new Date(task.completedAt.seconds * 1000);
    else compDate = new Date(task.completedAt);

    if (compDate && !isNaN(compDate.getTime())) {
      return isSameDay(today, compDate);
    }
    return false;
  }

  // Check recurring configuration
  if (task.type === TaskType.RECURRING && task.recurrence) {
    const rec = task.recurrence;
    if (rec.type === 'interval') {
      const interval = rec.interval || 1;
      const unit = rec.unit || 'days';
      if (unit === 'days' && interval === 1) return true; // Daily recurring
    }

    if (rec.type === 'weekly' && rec.weekDays && rec.weekDays.length > 0) {
      const dayMap = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];
      const todayDayStr = dayMap[today.getDay()];
      if (rec.weekDays.includes(todayDayStr)) return true;
      return false; // Not due on this weekday
    }

    if (rec.type === 'end-of-month') {
      const lastDay = endOfMonth(today);
      if (isSameDay(today, lastDay)) return true;
    }
  }

  // Check due date if explicitly set
  if (task.dueDate) {
    let d: Date | null = null;
    if (task.dueDate.toDate && typeof task.dueDate.toDate === 'function') d = task.dueDate.toDate();
    else if (task.dueDate instanceof Date) d = task.dueDate;
    else if (task.dueDate?.seconds) d = new Date(task.dueDate.seconds * 1000);
    else d = new Date(task.dueDate);

    if (d && !isNaN(d.getTime())) {
      return d <= todayEnd;
    }
  }

  // Default: pending one-time tasks without a due date belong to active focus
  if (task.type === TaskType.ONE_TIME && !task.dueDate) {
    return true;
  }

  return false;
}

// Preset Candy-Crush theme colors for milestone levels
const CANDY_THEMES = [
  {
    bgGradient: 'from-pink-600 via-rose-500 to-purple-600',
    border: 'border-pink-400',
    glow: 'shadow-[0_0_15px_rgba(236,72,153,0.4)]',
    badgeBg: 'bg-pink-950/80 text-pink-300 border-pink-700/60',
    accentColor: 'text-pink-400',
    buttonGradient: 'from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700',
    icon: Flame
  },
  {
    bgGradient: 'from-amber-500 via-orange-500 to-yellow-500',
    border: 'border-amber-400',
    glow: 'shadow-[0_0_15px_rgba(245,158,11,0.4)]',
    badgeBg: 'bg-amber-950/80 text-amber-300 border-amber-700/60',
    accentColor: 'text-amber-400',
    buttonGradient: 'from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700',
    icon: Star
  },
  {
    bgGradient: 'from-indigo-600 via-purple-600 to-violet-600',
    border: 'border-indigo-400',
    glow: 'shadow-[0_0_15px_rgba(99,102,241,0.4)]',
    badgeBg: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/60',
    accentColor: 'text-indigo-400',
    buttonGradient: 'from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700',
    icon: Zap
  },
  {
    bgGradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    border: 'border-emerald-400',
    glow: 'shadow-[0_0_15px_rgba(16,185,129,0.4)]',
    badgeBg: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
    accentColor: 'text-emerald-400',
    buttonGradient: 'from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700',
    icon: Award
  },
  {
    bgGradient: 'from-cyan-500 via-blue-600 to-indigo-600',
    border: 'border-cyan-400',
    glow: 'shadow-[0_0_15px_rgba(6,182,212,0.4)]',
    badgeBg: 'bg-cyan-950/80 text-cyan-300 border-cyan-700/60',
    accentColor: 'text-cyan-400',
    buttonGradient: 'from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700',
    icon: Trophy
  }
];


/** A day in one picture: dawn and a sun at the top, clouds and hills through the middle, dusk, moon and stars at the bottom. */
const rnd = (i: number, salt: number) => { const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v); };

const Backdrop: React.FC<{ h: number }> = React.memo(({ h }) => {
  const clouds = Array.from({ length: Math.max(3, Math.round(h / 230)) }, (_, i) => ({
    x: 30 + rnd(i, 1) * 300, y: 70 + (i / Math.max(1, Math.round(h / 230))) * h * 0.42 + rnd(i, 2) * 40, s: 0.7 + rnd(i, 3) * 0.7, d: 16 + rnd(i, 4) * 14,
  }));
  const hills = Array.from({ length: Math.max(4, Math.round(h / 150)) }, (_, i) => {
    const f = 0.12 + (i / Math.max(4, Math.round(h / 150))) * 0.62;
    const left = i % 2 === 0;
    return { x: left ? -10 + rnd(i, 5) * 30 : 370 - rnd(i, 5) * 30, y: f * h, rx: 70 + rnd(i, 6) * 40, ry: 26 + rnd(i, 7) * 18, hue: 150 + f * 150, f };
  });
  const stars = Array.from({ length: Math.round(h / 12) }, (_, i) => ({ x: rnd(i, 8) * 360, y: h * (0.62 + rnd(i, 9) * 0.38), r: 0.7 + rnd(i, 10) * 1.4, d: 1.6 + rnd(i, 11) * 2.4 }));
  const birds = [0, 1, 2].map(i => ({ x: 60 + i * 34, y: 52 + (i % 2) * 14 + i * 6 }));
  return (
    <g>
      <defs>
        <linearGradient id="rv-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fed7aa" /><stop offset=".14" stopColor="#bae6fd" /><stop offset=".38" stopColor="#bfdbfe" />
          <stop offset=".58" stopColor="#c4b5fd" /><stop offset=".78" stopColor="#6d28d9" /><stop offset="1" stopColor="#1e1b4b" />
        </linearGradient>
        <radialGradient id="rv-sun"><stop offset="0" stopColor="#fff7ad" /><stop offset=".45" stopColor="#fde047" stopOpacity=".9" /><stop offset="1" stopColor="#fb923c" stopOpacity="0" /></radialGradient>
        <mask id="rv-moon"><rect width="360" height={h} fill="#fff" /><circle cx="292" cy={h - 150} r="17" fill="#000" /></mask>
      </defs>
      <rect width="360" height={h} fill="url(#rv-sky)" />
      <circle cx="292" cy="62" r="64" fill="url(#rv-sun)" />
      <circle cx="292" cy="62" r="22" fill="#fef08a" />

      {birds.map((b, i) => (
        <path key={`b${i}`} d={`M ${b.x} ${b.y} q 5 -6 10 0 q 5 -6 10 0`} fill="none" stroke="#475569" strokeWidth="1.6" strokeLinecap="round" opacity=".6">
          <animateTransform attributeName="transform" type="translate" values="0 0; 22 -5; 0 0" dur={`${7 + i}s`} repeatCount="indefinite" />
        </path>
      ))}

      {clouds.map((c, i) => (
        <g key={`c${i}`} transform={`translate(${c.x} ${c.y}) scale(${c.s})`} opacity=".85">
          <g>
            <ellipse cx="0" cy="0" rx="30" ry="11" fill="#fff" /><ellipse cx="-14" cy="-8" rx="15" ry="11" fill="#fff" /><ellipse cx="9" cy="-11" rx="17" ry="13" fill="#fff" />
            <animateTransform attributeName="transform" type="translate" values="-14 0; 14 0; -14 0" dur={`${c.d}s`} repeatCount="indefinite" />
          </g>
        </g>
      ))}

      {hills.map((hl, i) => (
        <g key={`h${i}`}>
          <ellipse cx={hl.x} cy={hl.y} rx={hl.rx} ry={hl.ry} fill={`hsl(${hl.hue} 45% ${hl.f > 0.55 ? 30 : 62}%)`} opacity=".75" />
          {[0, 1, 2].map(k => {
            const tx = hl.x + (hl.x < 180 ? 1 : -1) * (30 + k * 22), ty = hl.y - hl.ry * (0.55 - k * 0.1) ;
            return <path key={k} d={`M ${tx} ${ty - 16} l 7 16 h -14 z M ${tx} ${ty - 24} l 6 14 h -12 z`} fill={`hsl(${hl.hue + 10} 50% ${hl.f > 0.55 ? 22 : 40}%)`} opacity=".85" />;
          })}
        </g>
      ))}

      {stars.map((st, i) => (
        <circle key={`s${i}`} cx={st.x} cy={st.y} r={st.r} fill="#fff">
          <animate attributeName="opacity" values=".2;1;.2" dur={`${st.d}s`} begin={`${(i % 7) * 0.4}s`} repeatCount="indefinite" />
        </circle>
      ))}
      <circle cx="285" cy={h - 150} r="19" fill="#fef9c3" mask="url(#rv-moon)" />
    </g>
  );
});

const RoutinesViewComponent: React.FC<RoutinesViewProps> = ({
  routines,
  tasks,
  tags,
  userId,
  onOpenNewRoutineModal,
  onEditRoutine
}) => {
  // Store expanded routine IDs (allows expanding multiple or toggling in place)
  const [expandedRoutineIds, setExpandedRoutineIds] = useState<string[]>([]);
  const [isUpdatingSchedule, setIsUpdatingSchedule] = useState<Record<string, boolean>>({});
  const [scheduleFeedback, setScheduleFeedback] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 'today' = what is due today (the default); any other value lists that frequency's tasks, due today or not.
  const [freq, setFreq] = useState<'today' | FreqTab>('today');
  const [scheduleOpen, setScheduleOpen] = useState<Record<string, boolean>>({});
  const [orderedTasksMap, setOrderedTasksMap] = useState<Record<string, Task[]>>({});

  const today = useMemo(() => new Date(), []);
  const todayFormatted = useMemo(() => format(today, 'EEEE, MMM d'), [today]);

  const dueMs = (t: Task) => { const d: any = t.dueDate; if (!d) return Infinity; const v = d.toDate ? d.toDate() : d.seconds ? new Date(d.seconds * 1000) : new Date(d); return isNaN(v.getTime()) ? Infinity : startOfDay(v).getTime(); };

  // A task belongs to the page when it is due today ("Today"), or - for a frequency - when it is that frequency and still open
  // (or finished today, so ticking it does not make it vanish).
  const inScope = useCallback((t: Task, tab: 'today' | FreqTab): boolean => {
    if (t.deleted || !t.routineId) return false;
    if (tab === 'today') return isTaskDueToday(t, today);
    return matchesFrequency(t, tab) && (t.status !== 'completed' || isTaskDueToday(t, today));
  }, [today]);

  const sortScope = (list: Task[], tab: 'today' | FreqTab) =>
    list.sort((a, b) => tab === 'today'
      ? getTaskTargetMinutes(a) - getTaskTargetMinutes(b)
      : (dueMs(a) - dueMs(b)) || (getTaskTargetMinutes(a) - getTaskTargetMinutes(b)));

  // Each routine's tasks for the chosen frequency.
  const routineTodayTasksMap = useMemo(() => {
    const map: Record<string, Task[]> = {};
    routines.forEach(routine => {
      map[routine.id] = sortScope(tasks.filter(t => t.routineId === routine.id && inScope(t, freq)), freq);
    });
    return map;
  }, [routines, tasks, freq, inScope]);

  // How many routines each tab of the bar would show.
  const freqCounts = useMemo(() => {
    const out: Record<string, number> = {};
    (['today', ...FREQ_TABS.map(f => f.id)] as const).forEach(tab => {
      const used = new Set<string>();
      tasks.forEach(t => { if (t.routineId && inScope(t, tab as any)) used.add(t.routineId); });
      out[tab] = routines.filter(r => used.has(r.id)).length;
    });
    return out;
  }, [routines, tasks, inScope]);

  // Only routines with at least one task in the chosen scope
  const activeTodayRoutines = useMemo(() => {
    return routines
      .filter(routine => {
        const todayTasks = routineTodayTasksMap[routine.id] || [];
        if (todayTasks.length === 0) return false;
        if (searchQuery && !routine.title.toLowerCase().includes(searchQuery.toLowerCase())) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.startTime && b.startTime) {
          return timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
        }
        if (a.startTime) return -1;
        if (b.startTime) return 1;
        return (a.order ?? 0) - (b.order ?? 0);
      });
  }, [routines, routineTodayTasksMap, searchQuery]);

  const toggleRoutineExpand = useCallback((routineId: string) => {
    setExpandedRoutineIds(prev => 
      prev.includes(routineId) ? prev.filter(id => id !== routineId) : [...prev, routineId]
    );
  }, []);

  // OPTIMISTIC LOCAL STATE TOGGLE (0ms response time for instant mobile UI feel!)
  const handleToggleTaskComplete = useCallback(async (task: Task) => {
    const now = new Date();
    const habit = isDailyHabit(task) && task.status !== 'completed';
    const isCompleted = doneToday(task, now);
    const nextStatus = isCompleted ? 'pending' : 'completed';
    const key = dayKey(now);

    // 1. Instantly update local state without waiting for Firestore network roundtrip!
    setOrderedTasksMap(prev => {
      const routineId = task.routineId || '';
      const currentList = prev[routineId] || routineTodayTasksMap[routineId] || [];
      return {
        ...prev,
        [routineId]: currentList.map(t =>
          t.id !== task.id ? t
            : habit ? { ...t, history: { ...(t.history || {}), [key]: isCompleted ? 0 : 1 } }
            : { ...t, status: nextStatus, completedAt: isCompleted ? null : now }
        )
      };
    });

    // 2. Perform Firestore write in the background
    try {
      if (habit) {
        // A daily habit is ticked in its day-by-day history, so Today, Tasks > Daily and this page all agree.
        await taskService.updateTaskHistory(task.id, key, isCompleted ? 0 : 1, task);
      } else if (isCompleted) {
        await taskService.updateTask(task.id, {
          status: 'pending',
          completedAt: null
        });
      } else {
        await taskService.completeTask(task.id, task);
      }
    } catch (err) {
      console.error("Failed to toggle task completion status:", err);
    }
  }, [routineTodayTasksMap]);

  const handleMoveTask = useCallback((routineId: string, routineTasks: Task[], fromIndex: number, toIndex: number) => {
    if (fromIndex < 0 || toIndex < 0 || toIndex >= routineTasks.length) return;
    const newTasks = [...routineTasks];
    const [moved] = newTasks.splice(fromIndex, 1);
    newTasks.splice(toIndex, 0, moved);

    setOrderedTasksMap(prev => ({
      ...prev,
      [routineId]: newTasks
    }));
  }, []);

  const handleAutoSchedule = useCallback(async (routine: Routine, routineTasks: Task[]) => {
    setIsUpdatingSchedule(prev => ({ ...prev, [routine.id]: true }));
    setScheduleFeedback(prev => ({ ...prev, [routine.id]: '' }));

    try {
      if (routineTasks.length === 0) {
        setScheduleFeedback(prev => ({ ...prev, [routine.id]: "No tasks due today found linked to this routine." }));
        return;
      }

      // The order on screen is the order you arranged (arrows), so that is the order the times are handed out in.
      const sortedTasks = [...routineTasks];

      const startMins = routine.startTime ? timeToMinutes(routine.startTime) : 360;
      const endMins = routine.endTime ? timeToMinutes(routine.endTime) : (startMins + 60);
      
      let totalDuration = endMins - startMins;
      if (totalDuration <= 0) totalDuration += 1440;

      const count = sortedTasks.length;
      const intervalMinutes = totalDuration / count;

      const updatedTasks: Task[] = [];

      for (let i = 0; i < count; i++) {
        const task = sortedTasks[i];
        const calcMins = Math.round(startMins + (i + 1) * intervalMinutes);
        const formattedTarget = minutesTo12Hour(calcMins);

        // Only tasks whose schedule really changes are written.
        if (task.targetTime !== formattedTarget || task.targetTimeMinutes !== calcMins || task.routineOrder !== i) {
          await taskService.updateTask(task.id, {
            targetTime: formattedTarget,
            targetTimeMinutes: calcMins,
            routineOrder: i
          });
        }

        updatedTasks.push({
          ...task,
          targetTime: formattedTarget,
          targetTimeMinutes: calcMins,
          routineOrder: i
        });
      }

      setOrderedTasksMap(prev => ({
        ...prev,
        [routine.id]: updatedTasks
      }));

      const stepStr = intervalMinutes >= 1 
        ? `${intervalMinutes.toFixed(1)} min` 
        : `${Math.round(intervalMinutes * 60)} sec`;

      setScheduleFeedback(prev => ({
        ...prev,
        [routine.id]: `Auto-scheduled ${count} tasks at ${stepStr} intervals (${minutesTo12Hour(startMins)} — ${minutesTo12Hour(endMins)})!`
      }));
    } catch (err: any) {
      console.error(err);
      setScheduleFeedback(prev => ({ ...prev, [routine.id]: "Failed to auto schedule tasks. Please try again." }));
    } finally {
      setIsUpdatingSchedule(prev => ({ ...prev, [routine.id]: false }));
    }
  }, []);

  const handleUpdateSchedule = useCallback(async (routine: Routine, routineTasks: Task[]) => {
    setIsUpdatingSchedule(prev => ({ ...prev, [routine.id]: true }));
    setScheduleFeedback(prev => ({ ...prev, [routine.id]: '' }));

    try {
      if (routineTasks.length === 0) {
        setScheduleFeedback(prev => ({ ...prev, [routine.id]: "No tasks to update." }));
        return;
      }

      const startMins = routine.startTime ? timeToMinutes(routine.startTime) : 360;
      const endMins = routine.endTime ? timeToMinutes(routine.endTime) : (startMins + 60);
      
      let totalDuration = endMins - startMins;
      if (totalDuration <= 0) totalDuration += 1440;

      const count = routineTasks.length;
      const intervalMinutes = totalDuration / count;

      const updatedTasks: Task[] = [];

      for (let i = 0; i < count; i++) {
        const task = routineTasks[i];
        const calcMins = Math.round(startMins + (i + 1) * intervalMinutes);
        const formattedTarget = minutesTo12Hour(calcMins);

        // Only tasks whose schedule really changes are written.
        if (task.targetTime !== formattedTarget || task.targetTimeMinutes !== calcMins || task.routineOrder !== i) {
          await taskService.updateTask(task.id, {
            targetTime: formattedTarget,
            targetTimeMinutes: calcMins,
            routineOrder: i
          });
        }

        updatedTasks.push({
          ...task,
          targetTime: formattedTarget,
          targetTimeMinutes: calcMins,
          routineOrder: i
        });
      }

      setOrderedTasksMap(prev => ({
        ...prev,
        [routine.id]: updatedTasks
      }));

      setScheduleFeedback(prev => ({
        ...prev,
        [routine.id]: `Updated target times for all ${count} tasks in ascending order!`
      }));
    } catch (err: any) {
      console.error(err);
      setScheduleFeedback(prev => ({ ...prev, [routine.id]: "Failed to update schedule. Please try again." }));
    } finally {
      setIsUpdatingSchedule(prev => ({ ...prev, [routine.id]: false }));
    }
  }, []);

  // ---------- view model ----------
  const nowDate = new Date();
  const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
  const tasksOf = (routine: Routine): Task[] => {
    // Manual order (after a move or optimistic tick) wins; otherwise earliest first.
    // Keep the manual order, but always show the newest data of each task (ticks made on other screens).
    return orderedTasksMap[routine.id] ? orderedTasksMap[routine.id].map(t => tasks.find(x => x.id === t.id) || t) : [...(routineTodayTasksMap[routine.id] || [])];
  };
  const stats = activeTodayRoutines.map((r, i) => {
    const list = tasksOf(r);
    const done = list.filter(t => doneToday(t)).length;
    return { routine: r, list, done, total: list.length, color: ROUTINE_COLORS[i % ROUTINE_COLORS.length] };
  });
  const totalAll = stats.reduce((a, x) => a + x.total, 0);
  const doneAll = stats.reduce((a, x) => a + x.done, 0);
  const pendingAll = stats
    .flatMap(x => x.list.filter(t => !doneToday(t)).map(t => ({ t, x })))
    .sort((p, q) => getTaskTargetMinutes(p.t) - getTaskTargetMinutes(q.t));
  const nextUp = pendingAll.find(p => getTaskTargetMinutes(p.t) >= nowMins - 15) || pendingAll[0] || null;
  const inWindow = stats.find(x => x.routine.startTime && x.routine.endTime &&
    nowMins >= timeToMinutes(x.routine.startTime) && nowMins <= timeToMinutes(x.routine.endTime) && x.done < x.total);
  // The sheet keeps its content while it slides away (mountedId lags selectedId by the length of the animation).
  const [mountedId, setMountedId] = useState<string | null>(null);
  const [sheetShown, setSheetShown] = useState(false);
  const [dragY, setDragY] = useState<number | null>(null); // finger pulling the sheet down
  const dragStart = useRef<number | null>(null);
  const selected = stats.find(x => x.routine.id === mountedId) || null;
  const current = inWindow || stats.find(x => x.done < x.total) || null;
  const nodes = pathNodes(stats.length + 1); // the last one is the finish chest
  const finish = nodes[nodes.length - 1];
  const mapH = mapHeight(stats.length + 1);
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const scrolledFor = useRef('');
  const showSchedule = selected ? !!scheduleOpen[selected.routine.id] : false;

  const freqLabel = freq === 'today' ? 'Today' : (FREQ_TABS.find(f => f.id === freq)?.label || '');
  const ringSize = 64, ringR = 27, ringC = 2 * Math.PI * ringR;
  const allPct = totalAll === 0 ? 0 : doneAll / totalAll;

  useBackLayer(!!selectedId, () => setSelectedId(null));
  useEffect(() => {
    if (selectedId) {
      setMountedId(selectedId);
      const f = requestAnimationFrame(() => requestAnimationFrame(() => setSheetShown(true)));
      return () => cancelAnimationFrame(f);
    }
    setSheetShown(false);
    const t = setTimeout(() => setMountedId(null), 320);
    return () => clearTimeout(t);
  }, [selectedId]);
  // Bring the round you are on into view, once per day-list.
  useEffect(() => {
    const key = current?.routine.id || '';
    if (!key || scrolledFor.current === key) return;
    scrolledFor.current = key;
    const t = setTimeout(() => currentRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
    return () => clearTimeout(t);
  }, [current?.routine.id]);

  const complete = (task: Task) => { if (!doneToday(task)) success(); else tap(); handleToggleTaskComplete(task); };

  return (
    <div className="w-full max-w-2xl mx-auto space-y-3 pb-4">
      {/* Header: today's progress */}
      <div className="bg-gradient-to-br from-indigo-600 to-fuchsia-600 text-white rounded-2xl p-4 shadow-sm flex items-center gap-4">
        <div className="relative shrink-0" style={{ width: ringSize, height: ringSize }}>
          <svg width={ringSize} height={ringSize} className="-rotate-90">
            <circle cx={ringSize / 2} cy={ringSize / 2} r={ringR} fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="7" />
            <circle cx={ringSize / 2} cy={ringSize / 2} r={ringR} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round"
              strokeDasharray={ringC} strokeDashoffset={ringC * (1 - allPct)} style={{ transition: 'stroke-dashoffset .6s ease' }} />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[15px] font-black">{doneAll}/{totalAll}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[12px] font-bold text-white/70">{freq === 'today' ? todayFormatted : `${freqLabel} · ${todayFormatted}`}</p>
          <h2 className="text-lg font-black leading-tight">
            {totalAll === 0 ? (freq === 'today' ? 'No routines today' : `No ${freqLabel.toLowerCase()} routines`) : doneAll === totalAll ? 'All routines done!' : `${totalAll - doneAll} step${totalAll - doneAll === 1 ? '' : 's'} to go`}
          </h2>
          <p className="text-[13px] text-white/80 truncate">{stats.length} routine{stats.length === 1 ? '' : 's'} active</p>
        </div>
        <button onClick={onOpenNewRoutineModal} aria-label="New routine" className="w-10 h-10 rounded-xl bg-white text-indigo-700 flex items-center justify-center active:scale-90 transition shrink-0">
          <Plus className="w-5 h-5" />
        </button>
      </div>


      {/* Frequency bar: same groups as the Tasks tab */}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 py-0.5 select-none" role="tablist" aria-label="Routine frequency">
        {([{ id: 'today' as const, label: 'Today' }, ...FREQ_TABS] as { id: 'today' | FreqTab; label: string }[]).map(f => {
          const on = freq === f.id;
          const n = freqCounts[f.id] || 0;
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={on}
              onClick={() => { if (freq === f.id) return; tap(); setOrderedTasksMap({}); setSelectedId(null); setFreq(f.id); }}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-bold border transition-colors ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 active:bg-slate-50'}`}
            >
              {f.label}
              <span className={`min-w-[18px] px-1 rounded-full text-[10.5px] font-black text-center ${on ? 'bg-white/20 text-white' : n > 0 ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-400'}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {stats.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center">
          <Trophy className="w-9 h-9 text-amber-400 mx-auto" />
          <p className="text-[15px] font-black text-slate-800 mt-2">{freq === 'today' ? 'Nothing scheduled today' : `No ${freqLabel.toLowerCase()} routines`}</p>
          <p className="text-[13px] text-slate-400 mt-1 max-w-xs mx-auto">{freq === 'today' ? 'Routines appear here on the days their tasks are due.' : 'Put a task of this frequency into a routine and it shows up here.'}</p>
          <button onClick={onOpenNewRoutineModal} className="mt-3 bg-slate-900 text-white font-bold text-[14px] rounded-xl px-4 py-2.5">New routine</button>
        </div>
      ) : (
        <>
          {/* Next up */}
          {freq === 'today' && nextUp && (
            <div className="bg-white border border-slate-100 rounded-2xl shadow-sm p-3.5 flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><Zap className="w-5 h-5" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-bold text-amber-600">Next up{nextUp.t.targetTime ? ` · ${nextUp.t.targetTime}` : ''}</p>
                <p className="text-[15px] font-black text-slate-900 truncate">{nextUp.t.title}</p>
                <p className="text-[12px] text-slate-400 truncate">{nextUp.x.routine.title} · {nextUp.t.duration || 1} min</p>
              </div>
              <button onClick={() => complete(nextUp.t)} className="px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-[13px] font-bold flex items-center gap-1 active:scale-95 transition">
                <Check className="w-4 h-4" /> Done
              </button>
            </div>
          )}

          {/* Level map: each routine is a round on a winding path, in order of time of day */}
          <div className="relative rounded-3xl overflow-hidden shadow-sm border border-indigo-200/60">
            <div className="relative w-full" style={{ aspectRatio: `${MAP_W} / ${mapH}` }}>
              <svg viewBox={`0 0 ${MAP_W} ${mapH}`} className="absolute inset-0 w-full h-full" aria-hidden preserveAspectRatio="none">
                <Backdrop h={mapH} />
                {/* the trail */}
                {nodes.slice(0, -1).map((n, i) => (
                  <path key={`t${i}`} d={segmentPath(n, nodes[i + 1], i)} fill="none" stroke="#fff" strokeWidth="22" strokeLinecap="round" opacity=".9" />
                ))}
                {nodes.slice(0, -1).map((n, i) => (
                  <path key={`p${i}`} d={segmentPath(n, nodes[i + 1], i)} fill="none"
                    stroke={stats[i] && stats[i].total > 0 && stats[i].done === stats[i].total ? '#34d399' : '#c7d2fe'}
                    strokeWidth="9" strokeLinecap="round" strokeDasharray={stats[i] && stats[i].done === stats[i].total ? undefined : '2 14'} />
                ))}
              </svg>

              {stats.map((x, i) => {
                const n = nodes[i];
                const all = x.total > 0 && x.done === x.total;
                const isCurrent = current?.routine.id === x.routine.id;
                const stars = starsFor(x.done, x.total);
                const pct = x.total === 0 ? 0 : x.done / x.total;
                return (
                  <React.Fragment key={x.routine.id}>
                    <div className="absolute" style={{ left: `${(n.x / MAP_W) * 100}%`, top: `${(n.y / mapH) * 100}%`, transform: 'translate(-50%, -50%)' }}>
                      {isCurrent && <span className="absolute inset-0 rounded-full animate-ping opacity-40" style={{ background: x.color }} />}
                      {isCurrent && (
                        <span className="absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-white text-[11px] font-black text-slate-800 shadow animate-bounce whitespace-nowrap">
                          {x.done === 0 ? 'START' : 'KEEP GOING'}
                        </span>
                      )}
                      <button
                        ref={isCurrent ? currentRef : undefined}
                        onClick={() => { tap(); setSelectedId(x.routine.id); }}
                        aria-label={`${x.routine.title}, ${x.done} of ${x.total} done`}
                        className="relative w-[68px] h-[68px] rounded-full flex items-center justify-center active:scale-90 transition-transform"
                        style={{
                          background: all ? 'linear-gradient(145deg,#fde68a,#f59e0b)' : `linear-gradient(145deg, ${x.color}cc, ${x.color})`,
                          boxShadow: `0 6px 0 ${all ? '#b45309' : 'rgba(30,27,75,.35)'}, 0 10px 18px rgba(30,27,75,.25)`,
                          border: '4px solid #fff',
                        }}
                      >
                        <svg className="absolute -inset-[7px] -rotate-90" width="82" height="82" viewBox="0 0 82 82" aria-hidden>
                          <circle cx="41" cy="41" r="38" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="4" />
                          <circle cx="41" cy="41" r="38" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"
                            strokeDasharray={2 * Math.PI * 38} strokeDashoffset={2 * Math.PI * 38 * (1 - pct)} style={{ transition: 'stroke-dashoffset .6s ease' }} />
                        </svg>
                        {all ? <Trophy className="w-7 h-7 text-white drop-shadow" /> : <span className="text-[26px] font-black text-white drop-shadow leading-none">{i + 1}</span>}
                      </button>
                      <div className="absolute left-1/2 -translate-x-1/2 top-[76px] flex gap-0.5">
                        {[0, 1, 2].map(k => <Star key={k} className={`w-4 h-4 ${k < stars ? 'text-amber-400 fill-amber-400' : 'text-white/80 fill-white/60'}`} strokeWidth={1.5} />)}
                      </div>
                    </div>

                    <button
                      onClick={() => { tap(); setSelectedId(x.routine.id); }}
                      className="absolute text-left bg-white/85 backdrop-blur rounded-2xl px-2.5 py-1.5 shadow-sm max-w-[38%] active:scale-95 transition-transform"
                      style={{
                        top: `${(n.y / mapH) * 100}%`, transform: 'translateY(-50%)',
                        ...(n.labelLeft ? { right: `${((MAP_W - n.x + 46) / MAP_W) * 100}%` } : { left: `${((n.x + 46) / MAP_W) * 100}%` }),
                      }}
                    >
                      <span className="block text-[13px] font-black text-slate-900 leading-tight truncate">{x.routine.title}</span>
                      <span className="block text-[11px] font-semibold text-slate-500 truncate">
                        {x.routine.startTime ? minutesTo12Hour(timeToMinutes(x.routine.startTime)) + ' · ' : ''}{x.done}/{x.total}
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}

              {/* finish chest */}
              <div className="absolute" style={{ left: `${(finish.x / MAP_W) * 100}%`, top: `${(finish.y / mapH) * 100}%`, transform: 'translate(-50%, -50%)' }}>
                <div className={`w-[68px] h-[68px] rounded-2xl flex items-center justify-center border-4 border-white ${doneAll === totalAll && totalAll > 0 ? 'bg-gradient-to-br from-amber-300 to-orange-500 animate-bounce' : 'bg-white/60 grayscale'}`}
                  style={{ boxShadow: '0 6px 0 rgba(30,27,75,.3)' }}>
                  <Award className={`w-8 h-8 ${doneAll === totalAll && totalAll > 0 ? 'text-white' : 'text-slate-400'}`} />
                </div>
                <p className="text-center text-[11px] font-black text-white drop-shadow mt-2 whitespace-nowrap">{doneAll === totalAll && totalAll > 0 ? 'Day cleared!' : 'Finish'}</p>
              </div>
            </div>
          </div>
        </>
      )}
      {/* A round opened: its tasks, to tick or review */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
          <div className={`absolute inset-0 bg-slate-950/50 transition-opacity duration-300 ${sheetShown ? 'opacity-100' : 'opacity-0'}`} onClick={() => setSelectedId(null)} />
          <div
            className={`relative w-full max-w-2xl bg-white rounded-t-3xl shadow-2xl max-h-[82vh] flex flex-col ease-out ${dragY === null ? 'transition-transform duration-300' : ''} ${sheetShown ? 'translate-y-0' : 'translate-y-full'}`}
            style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
          >
              <div
                className="px-4 pt-1 pb-2 shrink-0"
                onTouchStart={(e) => { dragStart.current = e.touches[0].clientY; }}
                onTouchMove={(e) => {
                  if (dragStart.current === null) return;
                  const dy = e.touches[0].clientY - dragStart.current;
                  if (dy > 6) setDragY(dy - 6);
                }}
                onTouchEnd={() => {
                  const dy = dragY || 0;
                  dragStart.current = null;
                  setDragY(null);
                  if (dy > 80) setSelectedId(null);
                }}
                onTouchCancel={() => { dragStart.current = null; setDragY(null); }}
              >
                <button type="button" aria-label="Close" onClick={() => setSelectedId(null)} className="block w-full pt-2 pb-3" style={{ touchAction: 'none' }}>
                  <span className="block w-12 h-1.5 rounded-full bg-slate-300 mx-auto" />
                </button>
                <div className="flex items-center gap-2">
                  <span className="w-10 h-10 rounded-full flex items-center justify-center text-white font-black shrink-0" style={{ background: selected.color }}>
                    {stats.findIndex(x => x.routine.id === selected.routine.id) + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[16px] font-black text-slate-900 truncate">{selected.routine.title}</h3>
                    <p className="text-[12px] text-slate-400 font-semibold flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {selected.routine.startTime
                        ? `${minutesTo12Hour(timeToMinutes(selected.routine.startTime))}${selected.routine.endTime ? ` – ${minutesTo12Hour(timeToMinutes(selected.routine.endTime))}` : ''}`
                        : 'No time window set'} · {selected.done}/{selected.total} done
                    </p>
                  </div>
                  <button onClick={() => setScheduleOpen(o => ({ ...o, [selected.routine.id]: !o[selected.routine.id] }))}
                    className={`px-2.5 py-1.5 rounded-lg text-[12px] font-bold flex items-center gap-1 ${showSchedule ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>
                    <Sparkles className="w-3.5 h-3.5" /> Schedule
                  </button>
                  <button onClick={() => { const r = selected.routine; setSelectedId(null); onEditRoutine(r); }} aria-label="Edit routine" className="p-2 rounded-lg bg-slate-100 text-slate-600"><Edit3 className="w-4 h-4" /></button>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 mt-3 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${selected.total ? (selected.done / selected.total) * 100 : 0}%`, background: selected.color, transition: 'width .4s ease' }} />
                </div>
              </div>

              <div className="px-4 pb-5 overflow-y-auto overscroll-contain">
                {showSchedule && (
                  <div className="mb-2 bg-indigo-50/60 border border-indigo-100 rounded-xl p-2.5">
                    <p className="text-[12px] text-slate-500">Spread target times evenly across the routine window.</p>
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => handleAutoSchedule(selected.routine, selected.list)} disabled={isUpdatingSchedule[selected.routine.id] || selected.list.length === 0}
                        className="flex-1 py-2 rounded-lg bg-indigo-600 text-white text-[13px] font-bold disabled:opacity-40 flex items-center justify-center gap-1.5"><Play className="w-3.5 h-3.5 fill-current" /> Auto schedule</button>
                      <button onClick={() => handleUpdateSchedule(selected.routine, selected.list)} disabled={isUpdatingSchedule[selected.routine.id] || selected.list.length === 0}
                        className="flex-1 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-[13px] font-bold disabled:opacity-40 flex items-center justify-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" /> Re-space</button>
                    </div>
                    {scheduleFeedback[selected.routine.id] && <p className="text-[12px] text-indigo-700 mt-2 flex items-start gap-1.5"><Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />{scheduleFeedback[selected.routine.id]}</p>}
                  </div>
                )}

                <ol className="relative ml-1">
                  <span className="absolute left-[15px] top-2 bottom-2 w-0.5 bg-slate-100" />
                  {selected.list.map((task, i) => {
                    const done = doneToday(task);
                    const at = getTaskTargetMinutes(task);
                    const late = !done && task.targetTime && at < nowMins - 15;
                    return (
                      <li key={task.id} className="relative flex items-center gap-3 py-1.5">
                        <button onClick={() => complete(task)} aria-label={done ? 'Mark as not done' : 'Mark done'}
                          className={`relative z-10 w-8 h-8 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${done ? 'bg-emerald-500 border-emerald-500 text-white scale-95' : late ? 'bg-amber-50 border-amber-300 text-transparent' : 'bg-white border-slate-200 text-transparent active:border-emerald-400'}`}>
                          <Check className="w-4 h-4" strokeWidth={3.5} />
                        </button>
                        <div className="flex-1 min-w-0">
                          <p className={`text-[14px] font-semibold truncate ${done ? 'line-through text-slate-300' : 'text-slate-800'}`}>{task.title}</p>
                          <p className="text-[12px] text-slate-400 font-medium">{freq !== 'today' && task.dueDate ? `${format(new Date((task.dueDate as any).toDate ? (task.dueDate as any).toDate() : (task.dueDate as any).seconds ? (task.dueDate as any).seconds * 1000 : task.dueDate), 'd MMM')} · ` : ''}{task.targetTime || 'No time'} · {task.duration || 1} min{late ? ' · running late' : ''}</p>
                        </div>
                        <div className="flex flex-col shrink-0">
                          <button onClick={() => handleMoveTask(selected.routine.id, selected.list, i, i - 1)} disabled={i === 0} aria-label="Move up" className="p-0.5 text-slate-300 disabled:opacity-20 active:text-slate-600"><ArrowUp className="w-3.5 h-3.5" /></button>
                          <button onClick={() => handleMoveTask(selected.routine.id, selected.list, i, i + 1)} disabled={i === selected.list.length - 1} aria-label="Move down" className="p-0.5 text-slate-300 disabled:opacity-20 active:text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const RoutinesView = React.memo(RoutinesViewComponent);
export default RoutinesView;
