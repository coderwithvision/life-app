import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import * as LucideIcons from 'lucide-react';
import { 
  Plus, 
  Minus,
  Activity, 
  Clock, 
  Tag as TagIcon, 
  CheckCircle2, 
  Circle,
  TrendingUp,
  CreditCard,
  Target,
  Layers,
  Repeat,
  Infinity as InfinityIcon,
  ChevronRight,
  TrendingDown,
  Settings as SettingsIcon,
  Filter,
  ArrowUpDown,
  Search,
  Calendar,
  List as ListIcon,
  ListTodo,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Trash2,
  Archive,
  Menu,
  MoreVertical,
  LogOut,
  Copy,
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Zap,
  AlertCircle,
  ArrowLeft,
  HelpCircle,
  User,
  Heart,
  Briefcase,
  Wallet,
  Users,
  Gamepad2,
  Book,
  Code,
  Coffee,
  Dumbbell,
  Music,
  Camera,
  Plane,
  ShoppingCart,
  Home,
  Star,
  Flame,
  Shield,
  FileSpreadsheet,
  Car,
  Sliders,
  Package,
  Calculator,
  Sparkles
} from 'lucide-react';
import TodayView from './components/TodayView';
import { useBackLayer } from './utils/backNav';
import QuickAddBar from './components/QuickAddBar';
import ReminderSync from './components/ReminderSync';
import GoalsHub from './components/GoalsHub';
import ListsPage from './components/ListsPage';
import OnboardingTour, { tourSeen } from './components/OnboardingTour';
import { CurrencyProvider } from './lib/currency';
import { remindersEnabled, setRemindersEnabled, remindersSupported, ensurePermission } from './services/reminderService';
import { toDate as toDateSafe } from './utils/todayLogic';
import { success as hapticSuccess, thud as hapticThud } from './utils/haptics';
import MoreView from './components/MoreView';
import MindMapView from './components/MindMapView';
import MedicineTab from './components/MedicineTab';
// The maths screen pulls in a 3D library, so it is only loaded when opened.
const MathLab = lazy(() => import('./components/MathLab'));
import { signOut } from 'firebase/auth';
import UpdateStatus from './components/UpdateStatus';
import UsageMeter from './components/UsageMeter';
import { auth } from './firebase';
import { appSignOut } from './lib/nativeAuth';
import { DeleteAccountModal } from './components/DeleteAccountModal';
import Auth from './components/Auth';
import { 
  getStoredUserSession, 
  saveUserSession, 
  clearUserSession, 
  AUTH_EVENT_UPDATED, 
  AUTH_EVENT_CLEARED 
} from './utils/authSession';
import { VaultView } from './components/VaultView';
import { OnboardingFeatureModal } from './components/OnboardingFeatureModal';
import { RenewalsTab } from './components/RenewalsTab';
import { CalorieTab } from './components/CalorieTab';
import { VehicleTab } from './components/VehicleTab';
import { InventoryTab } from './components/InventoryTab';
import { BatteryTab } from './components/BatteryTab';
import { RoutinesView } from './components/RoutinesView';
import { CreditValueTab } from './components/CreditValueTab';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AdBanner } from './components/AdBanner';
import { CURRENCIES, COLOR_GROUPS, ICON_GROUPS, ALL_ICONS } from './constants/options';

import { Logo } from './components/Logo';
import { taskService, financeService, metaService, settingsService, listService, routineService } from './services/dataService';
import { Task, TaskType, Project, Goal, Routine, Transaction, Tag, OperationType, RecurrenceType, TaskPriority, UserSettings, UserList, ListItem, TrackingType, RecurrenceConfig, TaskSubTab, TimestampedNote, AppFeature } from './types';
import { motion, AnimatePresence, Reorder, useDragControls } from 'motion/react';
import { format, subDays, isWithinInterval, startOfDay, endOfDay, subWeeks, subMonths, subYears, isSameDay, startOfWeek, addDays, eachDayOfInterval, startOfMonth, startOfYear, endOfMonth, endOfYear } from 'date-fns';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Legend, 
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
import { seedOnce } from './services/seedService';
import { migrateVehicleData } from './services/vehicleService';
import { scheduleOrderSave } from './utils/orderWrites';
import { closeSharedListeners } from './services/sharedListener';
import { importPredefinedTasks, PREDEFINED_TASKS_COMPACT } from './data/predefinedTasks';

const DynamicIcon = ({ name, className, size = 16, color }: { name: string, className?: string, size?: number, color?: string }) => {
  const Icon = (LucideIcons as any)[name] || LucideIcons.Tag;
  return <Icon className={className} size={size} style={{ color }} />;
};

const suggestIcon = (name: string, existingTags: Tag[] = []): string => {
  const n = name.trim().toLowerCase();
  if (!n) return 'Tag';
  
  let suggested = 'Tag';
  
  // Specific direct exact mappings for common areas to ensure absolute uniqueness
  if (n === 'personal' || n === 'personal self' || n === 'my task' || n === 'my tasks') {
    suggested = 'User';
  } else if (n === 'self' || n === 'growth' || n === 'development' || n === 'me' || n === 'myself') {
    suggested = 'Compass';
  } else if (n === 'kids' || n === 'kid' || n === 'child' || n === 'children' || n === 'baby') {
    suggested = 'Baby';
  } else if (n === 'family' || n.includes('household') || n === 'relative' || n === 'relatives') {
    suggested = 'Home';
  } else if (n.includes('work') || n.includes('job') || n.includes('office')) {
    suggested = 'Briefcase';
  } else if (n.includes('money') || n.includes('finance') || n.includes('bank') || n.includes('budget')) {
    suggested = 'Wallet';
  } else if (n.includes('gym') || n.includes('fit') || n.includes('sport') || n.includes('exercise') || n.includes('run') || n.includes('workout') || n.includes('lift')) {
    suggested = 'Dumbbell';
  } else if (n.includes('health') || n.includes('doctor') || n.includes('clinic') || n.includes('medical') || n.includes('hospital')) {
    suggested = 'Activity';
  } else if (n.includes('meditation') || n.includes('yoga') || n.includes('mindfulness') || n.includes('wellbeing') || n.includes('wellness') || n.includes('calm') || n.includes('serene')) {
    suggested = 'Smile';
  } else if (n.includes('compliance') || n.includes('legal') || n.includes('policy') || n.includes('rules') || n.includes('regulatory') || n.includes('audit')) {
    suggested = 'ShieldCheck';
  } else if (n.includes('maintenance') || n.includes('repair') || n.includes('fix') || n.includes('wrench') || n.includes('construct') || n.includes('build')) {
    suggested = 'Wrench';
  } else if (n.includes('admin') || n.includes('operation') || n.includes('file') || n.includes('document')) {
    suggested = 'Sliders';
  } else if (n.includes('learn') || n.includes('study') || n.includes('book') || n.includes('read') || n.includes('school')) {
    suggested = 'Book';
  } else if (n.includes('code') || n.includes('dev') || n.includes('tech') || n.includes('program') || n.includes('software')) {
    suggested = 'Code';
  } else if (n.includes('travel') || n.includes('trip') || n.includes('flight') || n.includes('vacation')) {
    suggested = 'Plane';
  } else if (n.includes('shop') || n.includes('buy') || n.includes('grocery') || n.includes('store')) {
    suggested = 'ShoppingCart';
  } else if (n.includes('play') || n.includes('game') || n.includes('fun') || n.includes('leisure') || n.includes('hobby')) {
    suggested = 'Gamepad2';
  } else if (n.includes('art') || n.includes('photo') || n.includes('design') || n.includes('creative') || n.includes('craft')) {
    suggested = 'Camera';
  } else if (n.includes('music') || n.includes('song') || n.includes('audio') || n.includes('listening')) {
    suggested = 'Music';
  } else if (n.includes('coffee') || n.includes('tea') || n.includes('cafe')) {
    suggested = 'Coffee';
  } else if (n.includes('food') || n.includes('cook') || n.includes('eat') || n.includes('meal')) {
    suggested = 'Utensils';
  } else if (n.includes('hygiene') || n.includes('wash') || n.includes('shower') || n.includes('bath') || n.includes('clean')) {
    suggested = 'Sparkles';
  } else if (n.includes('car') || n.includes('drive') || n.includes('vehicle')) {
    suggested = 'Car';
  } else if (n.includes('routine') || n.includes('habit') || n.includes('daily') || n.includes('repeat')) {
    suggested = 'RefreshCw';
  } else if (n.includes('goal') || n.includes('metric') || n.includes('target') || n.includes('objective')) {
    suggested = 'Target';
  } else if (n.includes('project') || n.includes('plan') || n.includes('schedule') || n.includes('organize')) {
    suggested = 'CheckSquare';
  } else if (n.includes('urgent') || n.includes('high') || n.includes('critical') || n.includes('priority')) {
    suggested = 'AlertCircle';
  } else {
    // Beautiful, highly distinct fallbacks using custom hashing on the area/tag name
    const BEAUTIFUL_DIVERSE_ICONS = [
      'Activity', 'Sparkles', 'Zap', 'Compass', 'MapPin', 'Flame', 'TrendingUp', 'Heart', 'Atom', 'Anchor',
      'Award', 'Bookmark', 'Bell', 'Calendar', 'Camera', 'Car', 'Cloud', 'Cpu', 'Database', 'FileText',
      'Folder', 'Gift', 'GlassWater', 'Globe', 'Home', 'Inbox', 'Key', 'Layers', 'Layout', 'LifeBuoy',
      'Lightbulb', 'Link', 'Lock', 'Mail', 'MessageSquare', 'Mic', 'Monitor', 'Navigation', 'Package',
      'PenTool', 'Phone', 'Play', 'Printer', 'RefreshCw', 'Scissors', 'Search', 'Send', 'Share2',
      'ShoppingBag', 'Smile', 'Star', 'Sun', 'Target', 'Terminal', 'ThumbsUp', 'Trash2', 'Tv',
      'Umbrella', 'User', 'Video', 'Volume2', 'Wifi', 'Dumbbell', 'Briefcase', 'Wallet', 'Book',
      'Gamepad2', 'CheckSquare', 'Utensils', 'Coffee', 'Wrench', 'ShieldCheck', 'Sliders', 'Palette', 'CheckCircle2'
    ];
    let hash = 0;
    for (let i = 0; i < n.length; i++) {
       hash = (hash << 5) - hash + n.charCodeAt(i);
       hash |= 0;
    }
    const idx = Math.abs(hash) % BEAUTIFUL_DIVERSE_ICONS.length;
    suggested = BEAUTIFUL_DIVERSE_ICONS[idx];
  }

  // Ensure unique icon by resolving collisions with existing tags!
  if (existingTags && existingTags.length > 0) {
    const activeIcons = new Set(existingTags.map(t => t.icon).filter(Boolean));
    if (activeIcons.has(suggested)) {
      // Find the first icon from the beautiful diverse set that is not currently taken.
      const BEAUTIFUL_DIVERSE_ICONS = [
        'Activity', 'Sparkles', 'Zap', 'Compass', 'MapPin', 'Flame', 'TrendingUp', 'Heart', 'Atom', 'Anchor',
        'Award', 'Bookmark', 'Bell', 'Calendar', 'Camera', 'Car', 'Cloud', 'Cpu', 'Database', 'FileText',
        'Folder', 'Gift', 'GlassWater', 'Globe', 'Home', 'Inbox', 'Key', 'Layers', 'Layout', 'LifeBuoy',
        'Lightbulb', 'Link', 'Lock', 'Mail', 'MessageSquare', 'Mic', 'Monitor', 'Navigation', 'Package',
        'PenTool', 'Phone', 'Play', 'Printer', 'RefreshCw', 'Scissors', 'Search', 'Send', 'Share2',
        'ShoppingBag', 'Smile', 'Star', 'Sun', 'Target', 'Terminal', 'ThumbsUp', 'Trash2', 'Tv',
        'Umbrella', 'User', 'Video', 'Volume2', 'Wifi', 'Dumbbell', 'Briefcase', 'Wallet', 'Book',
        'Gamepad2', 'CheckSquare', 'Utensils', 'Coffee', 'Wrench', 'ShieldCheck', 'Sliders', 'Palette', 'CheckCircle2'
      ];
      const available = BEAUTIFUL_DIVERSE_ICONS.find(icon => !activeIcons.has(icon));
      if (available) {
        suggested = available;
      }
    }
  }

  return suggested;
};

const suggestColor = (name: string, existingTags: Tag[] = []): string => {
  const n = name.trim().toLowerCase();
  if (!n) return '#64748b';
  
  let suggested = '#64748b';
  
  if (n === 'personal' || n === 'personal self' || n === 'my task' || n === 'my tasks') {
    suggested = '#8b5cf6'; // Purple
  } else if (n === 'self' || n === 'growth' || n === 'development' || n === 'me' || n === 'myself') {
    suggested = '#06b6d4'; // Cyan
  } else if (n === 'kids' || n === 'kid' || n === 'child' || n.includes('baby')) {
    suggested = '#d946ef'; // Fuchsia
  } else if (n === 'family' || n.includes('household')) {
    suggested = '#f59e0b'; // Amber / Yellowish Orange
  } else if (n.includes('health') || n.includes('fit') || n.includes('gym') || n.includes('exercise') || n.includes('sport') || n.includes('run') || n.includes('workout') || n.includes('lift') || n.includes('meditation') || n.includes('wellness')) {
    suggested = '#10b981'; // Emerald
  } else if (n.includes('work') || n.includes('job') || n.includes('office') || n.includes('career') || n.includes('tech') || n.includes('code') || n.includes('dev') || n.includes('program') || n.includes('engineering') || n.includes('software')) {
    suggested = '#3b82f6'; // Blue
  } else if (n.includes('money') || n.includes('finance') || n.includes('budget') || n.includes('pay') || n.includes('bill') || n.includes('expense') || n.includes('wealth') || n.includes('invest') || n.includes('save') || n.includes('bank')) {
    suggested = '#eab308'; // Darker gold/yellow
  } else if (n.includes('study') || n.includes('learn') || n.includes('school') || n.includes('book') || n.includes('class') || n.includes('course') || n.includes('education') || n.includes('research')) {
    suggested = '#6366f1'; // Indigo
  } else if (n.includes('routine') || n.includes('habit') || n.includes('daily') || n.includes('loop') || n.includes('cycle') || n.includes('repeat')) {
    suggested = '#64748b'; // Slate
  } else if (n.includes('social') || n.includes('friend') || n.includes('meet') || n.includes('party') || n.includes('gathering')) {
    suggested = '#ec4899'; // Pink
  } else if (n.includes('home') || n.includes('house') || n.includes('living') || n.includes('rent') || n.includes('appartment') || n.includes('repair')) {
    suggested = '#f97316'; // Orange
  } else if (n.includes('food') || n.includes('cook') || n.includes('eat') || n.includes('dining') || n.includes('coffee') || n.includes('restaurant') || n.includes('kitchen') || n.includes('meal')) {
    suggested = '#0d9488'; // Teal
  } else if (n.includes('travel') || n.includes('trip') || n.includes('flight') || n.includes('vacation') || n.includes('holiday') || n.includes('adventure')) {
    suggested = '#0ea5e9'; // Sky
  } else if (n.includes('play') || n.includes('game') || n.includes('fun') || n.includes('leisure') || n.includes('entertainment') || n.includes('hobby')) {
    suggested = '#b512e6'; // Strong Purple
  } else if (n.includes('hygiene') || n.includes('clean') || n.includes('wash') || n.includes('shower') || n.includes('bath') || n.includes('sparkle')) {
    suggested = '#14b8a6'; // Cyan-teal
  } else if (n.includes('car') || n.includes('drive') || n.includes('vehicle') || n.includes('commute') || n.includes('ride') || n.includes('road')) {
    suggested = '#4f46e5'; // Deep Blue
  } else if (n.includes('maintenance') || n.includes('repair') || n.includes('fix') || n.includes('wrench')) {
    suggested = '#ea580c'; // Dark Orange
  } else if (n.includes('compliance') || n.includes('legal') || n.includes('policy')) {
    suggested = '#0f766e'; // Dark Teal
  } else {
    const colors = [
      '#f43f5e', '#f97316', '#f59e0b', '#10b981', '#14b8a6', 
      '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899',
      '#0d9488', '#0891b2', '#4f46e5', '#7c3aed', '#dc2626',
      '#ca8a04', '#16a34a', '#2563eb', '#9333ea', '#db2777'
    ];
    let hash = 0;
    for (let i = 0; i < n.length; i++) {
      hash = n.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % colors.length;
    suggested = colors[index];
  }

  // Resolve color collision if exists!
  if (existingTags && existingTags.length > 0) {
    const activeColors = new Set(existingTags.map(t => t.color).filter(Boolean));
    if (activeColors.has(suggested)) {
      const colors = [
        '#f43f5e', '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', 
        '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#4f46e5', 
        '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#db2777',
        '#dc2626', '#b91c1c', '#ea580c', '#c2410c', '#ca8a04', '#15803d',
        '#0d9488', '#0f766e', '#0891b2', '#0369a1', '#1d4ed8', '#1e3a8a',
        '#4338ca', '#6d28d9', '#be185d'
      ];
      const available = colors.find(col => !activeColors.has(col));
      if (available) {
        suggested = available;
      }
    }
  }

  return suggested;
};

const formatRecurrence = (task: Task) => {
  if (task.type === TaskType.ONE_TIME) return null;
  if (!task.recurrence) return task.frequency || 'Recurring';
  const { recurrence } = task;
  switch (recurrence.type) {
    case 'none': return 'No Repeat';
    case 'interval': {
      const unitChar = recurrence.unit?.charAt(0).toUpperCase() || '';
      return `${recurrence.interval}${unitChar}`;
    }
    case 'weekly': {
      const days = (recurrence.weekDays || []).map(d => d.toLowerCase());
      const weekdays = ['mo', 'tu', 'we', 'th', 'fr'];
      const weekends = ['sa', 'su'];
      
      const hasAllWeekdays = weekdays.every(d => days.includes(d));
      const hasAllWeekends = weekends.every(d => days.includes(d));
      
      if (hasAllWeekdays && days.length === 5) return 'Weekdays';
      if (hasAllWeekends && days.length === 2) return 'Weekends';
      
      return `Weekly (${recurrence.weekDays?.join(', ').toUpperCase()})`;
    }
    case 'monthly-relative': return `${recurrence.dayInstance} ${recurrence.dayOfWeek?.toUpperCase()}`;
    case 'end-of-month': return 'EOM';
    default: return 'Recurring';
  }
};

const getShortRecurrenceString = (task: Task) => {
  if (task.type !== TaskType.RECURRING) return '';
  if (!task.recurrence) return task.frequency?.substring(0, 4) || 'rec';
  const { recurrence } = task;
  switch (recurrence.type) {
    case 'none': return 'none';
    case 'interval': {
      const unitChar = recurrence.unit?.charAt(0) || 'd';
      return `${recurrence.interval}${unitChar}`;
    }
    case 'weekly': {
      const days = (recurrence.weekDays || []).map(d => d.toLowerCase());
      const weekdays = ['mo', 'tu', 'we', 'th', 'fr'];
      if (weekdays.every(d => days.includes(d)) && days.length === 5) return 'Wkdy';
      if (['sa', 'su'].every(d => days.includes(d)) && days.length === 2) return 'Wknd';
      return `W:${days.map(d => d.toUpperCase()).join('')}`;
    }
    case 'monthly-relative': {
      const idx = recurrence.dayInstance?.replace('st','').replace('nd','').replace('rd','').replace('th','') || '1';
      return `${idx}${recurrence.dayOfWeek?.substring(0, 2).toUpperCase()}`;
    }
    case 'end-of-month': return 'EOM';
    default: return 'rec';
  }
};

const formatTotalDuration = (mins: number): string => {
  if (mins <= 0) return '0m';
  if (mins < 60) {
    return `${mins}m`;
  }
  const hours = mins / 60;
  if (hours < 24) {
    const roundedHours = Math.round(hours * 10) / 10;
    return `${roundedHours}h`;
  }
  const days = Math.floor(hours / 24);
  const remainingHours = Math.round(hours % 24);
  if (remainingHours > 0) {
    return `${days}d ${remainingHours}h`;
  }
  return `${days}d`;
};

const getFrequencyLevel = (task: Task): string => {
  if (task.type === TaskType.ONE_TIME || !task.recurrence) {
    return 'one-time';
  }
  const rec = task.recurrence;
  if (rec.type === 'interval') {
    const interval = rec.interval || 1;
    const unit = rec.unit || 'days';
    if (unit === 'years') {
      if (interval >= 3) return 'three-yearly';
      return 'yearly';
    }
    if (unit === 'months') {
      if (interval >= 12) return 'yearly';
      if (interval >= 6) return 'half-yearly';
      if (interval >= 3) return 'quarterly';
      return 'monthly';
    }
    if (unit === 'weeks') {
      if (interval >= 4) return 'monthly';
      if (interval >= 2) return 'fortnightly';
      return 'weekly';
    }
    if (unit === 'days') {
      if (interval >= 365) return 'yearly';
      if (interval >= 180) return 'half-yearly';
      if (interval >= 90) return 'quarterly';
      if (interval >= 28) return 'monthly';
      if (interval >= 14) return 'fortnightly';
      if (interval >= 7) return 'weekly';
      return 'daily';
    }
  }
  if (rec.type === 'weekly') {
    return 'weekly';
  }
  if (rec.type === 'end-of-month' || rec.type === 'monthly-relative') {
    return 'monthly';
  }
  return 'weekly'; // Fallback
};

const canonicalFrequencies = [
  'one-time',
  'daily',
  'weekly',
  'fortnightly',
  'monthly',
  'quarterly',
  'half-yearly',
  'yearly',
  'three-yearly'
];

const calculateImportance = (
  task: Task,
  allTasks?: Task[]
): { score: number; label: string; bg: string; text: string; border: string; iconColor: string } => {
  // 1. Priority Impact
  // 5 levels of priority: Negligible (-2) to Urgent (2)
  // Contributes: Negligible -> 0, Low -> 1, Medium -> 2, High -> 3, Urgent -> 4
  const pVal = parseInt(task.priority, 10);
  let priorityScore = Math.max(0, pVal + 2);

  // 2. Pending Overdue Time Impact
  // "If task is not due beyond due date, it should contribute zero score to importance, if task is due, it should contribute 1 score."
  let dueScore = 0;
  if (task.dueDate && task.status === 'pending') {
    const dueDate = safeDate(task.dueDate);
    if (dueDate) {
      const now = new Date();
      if (now > dueDate) {
        dueScore = 1;
      }
    }
  }

  // 3. Recurrence Frequency Factor
  const activeTasks = Array.isArray(allTasks) ? allTasks.filter(t => t.status === 'pending' && !t.deleted) : [];
  const taskFreq = getFrequencyLevel(task);
  const activeFreqs = Array.from(new Set([
    ...activeTasks.map(t => getFrequencyLevel(t)),
    taskFreq
  ]));

  const sortedActiveFreqs = canonicalFrequencies.filter(f => activeFreqs.includes(f));
  const frequencyIndex = sortedActiveFreqs.indexOf(taskFreq);
  const frequencyScore = frequencyIndex >= 0 ? frequencyIndex : 0;

  // Let's compute the raw score (completely dynamic, not restricted to 1-10 scale)
  const finalScore = priorityScore + dueScore + frequencyScore;
  const maxPossibleValue = 4 + 1 + Math.max(0, sortedActiveFreqs.length - 1);

  // Determine Level Label based on ratio of finalScore to maxPossibleValue
  const ratio = maxPossibleValue > 0 ? (finalScore / maxPossibleValue) : 0;

  if (ratio >= 0.75) {
    return {
      score: finalScore,
      label: 'Critical',
      bg: 'bg-rose-50/70',
      text: 'text-rose-700',
      border: 'border-rose-200/50',
      iconColor: '#e11d48'
    };
  } else if (ratio >= 0.50) {
    return {
      score: finalScore,
      label: 'High',
      bg: 'bg-amber-50/60',
      text: 'text-amber-700',
      border: 'border-amber-200/50',
      iconColor: '#d97706'
    };
  } else if (ratio >= 0.25) {
    return {
      score: finalScore,
      label: 'Medium',
      bg: 'bg-sky-50/60',
      text: 'text-sky-700',
      border: 'border-sky-200/50',
      iconColor: '#0284c7'
    };
  } else {
    return {
      score: finalScore,
      label: 'Low',
      bg: 'bg-slate-50/60',
      text: 'text-slate-500',
      border: 'border-slate-200/50',
      iconColor: '#475569'
    };
  }
};

const getPriorityLogoDetails = (priorityVal: string) => {
  const pVal = parseInt(priorityVal, 10);
  switch (pVal) {
    case -2:
      return { Icon: LucideIcons.ChevronsDown, label: 'Negligible', color: 'text-cyan-600 bg-cyan-50/50 border-cyan-150', iconColor: '#0891b2' };
    case -1:
      return { Icon: LucideIcons.ChevronDown, label: 'Low', color: 'text-emerald-600 bg-emerald-50/55 border-emerald-150', iconColor: '#059669' };
    case 0:
      return { Icon: LucideIcons.Minus, label: 'Medium', color: 'text-blue-600 bg-blue-50/50 border-blue-150', iconColor: '#2563eb' };
    case 1:
      return { Icon: LucideIcons.ChevronUp, label: 'High', color: 'text-orange-600 bg-orange-50/55 border-orange-150', iconColor: '#ea580c' };
    case 2:
      return { Icon: LucideIcons.Zap, label: 'Urgent', color: 'text-rose-600 bg-rose-50/55 border-rose-150', iconColor: '#e11d48' };
    default:
      return { Icon: LucideIcons.Minus, label: 'Medium', color: 'text-blue-600 bg-blue-50/50 border-blue-150', iconColor: '#2563eb' };
  }
};

const safeDate = (d: any): Date | null => {
  if (!d) return null;
  let date: Date;
  if (d.toDate && typeof d.toDate === 'function') date = d.toDate();
  else if (d && typeof d === 'object' && typeof d.seconds === 'number') date = new Date(d.seconds * 1000);
  else if (d && typeof d === 'object' && typeof d._seconds === 'number') date = new Date(d._seconds * 1000);
  else if (d instanceof Date) date = d;
  else date = new Date(d);
  
  if (isNaN(date.getTime())) return null;
  return date;
};

const getTaskStats = (task: Task, start: Date, end: Date) => {
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return { actualMinutes: 0, actualHits: 0, plannedMinutes: 0 };
  
  const historyEntries = Object.entries(task.history || {});
  let actualMinutes = 0;
  let actualHits = 0;

  historyEntries.forEach(([dateStr, val]) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const logDate = new Date(y, m - 1, d);
    if (isNaN(logDate.getTime())) return;
    
    if (isWithinInterval(logDate, { start, end })) {
      if (task.trackingType === 'time log') {
        actualMinutes += val;
        if (val > 0) actualHits += 1;
      } else if (task.trackingType === 'batch log') {
        actualMinutes += val * (task.duration || 0);
        if (val > 0) actualHits += 1;
      } else {
        if (val > 0) {
          actualHits += 1;
          actualMinutes += (task.duration || 0);
        }
      }
    }
  });

  if (task.status === 'completed' && task.completedAt) {
    const compDate = safeDate(task.completedAt);
    if (compDate && isWithinInterval(compDate, { start, end })) {
      if (actualHits === 0) {
        actualMinutes += (task.duration || 0);
        actualHits += 1;
      }
    }
  }

  // Calculate Planned Effort (Capacity)
  const entriesInPeriod = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

  let plannedMinutes = 0;
  if (task.type === TaskType.RECURRING && task.recurrence) {
    const rec = task.recurrence;
    if (rec.type === 'weekly') {
      const daysPerWeek = rec.weekDays?.length || 1;
      plannedMinutes = (daysPerWeek / 7) * (task.duration || 0) * entriesInPeriod;
    } else if (rec.type === 'interval') {
      const interval = rec.interval || 1;
      const unit = rec.unit || 'days';
      let occurrencesPerDay = 0;
      if (unit === 'days') occurrencesPerDay = 1 / interval;
      else if (unit === 'weeks') occurrencesPerDay = 1 / (interval * 7);
      else if (unit === 'months') occurrencesPerDay = 1 / (interval * 30.41);
      else if (unit === 'years') occurrencesPerDay = 1 / (interval * 365.25);
      
      plannedMinutes = occurrencesPerDay * (task.duration || 0) * entriesInPeriod;
    } else {
      // monthly-relative or end-of-month (approximate as 1 per month)
      plannedMinutes = (task.duration || 0) * (entriesInPeriod / 30.41);
    }
  } else if (task.type === TaskType.ONE_TIME) {
    plannedMinutes = (task.duration || 0);
  }

  return { actualMinutes, actualHits, plannedMinutes };
};

const calculateCompletionIndex = (task: Task, allTasks: Task[]): number | null => {
  if (task.type !== TaskType.RECURRING || !task.recurrence) return null;

  const now = new Date();
  const createdDate = safeDate(task.createdAt) || new Date();
  
  const rec = task.recurrence;
  
  // Dynamically determine past evaluation window depending on recurrence frequency
  let evaluationWindowDays = 30;
  if (rec.type === 'monthly-relative' || rec.type === 'end-of-month') {
    evaluationWindowDays = 120; // 4 months for monthly to capture at least 3-4 completed occurrences
  } else if (rec.type === 'interval') {
    const interval = rec.interval || 1;
    const unit = rec.unit || 'days';
    if (unit === 'days') {
      if (interval >= 30) {
        evaluationWindowDays = interval * 4; // 4 occurrences
      } else if (interval >= 10) {
        evaluationWindowDays = 90;
      }
    } else if (unit === 'weeks') {
      if (interval >= 4) {
        evaluationWindowDays = interval * 7 * 4;
      } else if (interval >= 2) {
        evaluationWindowDays = 90;
      }
    } else if (unit === 'months') {
      evaluationWindowDays = interval * 30.41 * 4; // 4 occurrences
    } else if (unit === 'years') {
      evaluationWindowDays = interval * 365.25 * 3; // 3 occurrences
    }
  }

  // Calculate window start date
  const windowStart = new Date(now.getTime() - evaluationWindowDays * 24 * 60 * 60 * 1000);
  const periodStart = createdDate > windowStart ? createdDate : windowStart;
  const periodEnd = now;

  // Let's count how many days are in this period
  const totalDays = Math.max(1, Math.ceil((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)));

  // 1. Calculate how many occurrences were expected (planned) in this period
  let expectedOccurrences = 0;
  if (rec.type === 'weekly') {
    const daysPerWeek = rec.weekDays?.length || 1;
    expectedOccurrences = (daysPerWeek / 7) * totalDays;
  } else if (rec.type === 'interval') {
    const interval = rec.interval || 1;
    const unit = rec.unit || 'days';
    let occurrencesPerDay = 0;
    if (unit === 'days') occurrencesPerDay = 1 / interval;
    else if (unit === 'weeks') occurrencesPerDay = 1 / (interval * 7);
    else if (unit === 'months') occurrencesPerDay = 1 / (interval * 30.41);
    else if (unit === 'years') occurrencesPerDay = 1 / (interval * 365.25);
    
    expectedOccurrences = occurrencesPerDay * totalDays;
  } else {
    // monthly-relative or end-of-month
    expectedOccurrences = totalDays / 30.41;
  }

  // Round expected occurrences to at least 1 if we're inside the period
  expectedOccurrences = Math.max(1, Math.round(expectedOccurrences * 10) / 10);

  // 2. Count actual completed occurrences in this period
  let actualCompletions = 0;

  // Case A: Is a daily/logged task (uses task.history)
  const isDaily = (
    rec.type === 'interval' && rec.unit === 'days' && (rec.interval || 1) < 7 ||
    rec.type === 'interval' && rec.unit === 'weeks' && (rec.interval || 1) < 1 ||
    rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1
  );

  if (isDaily || (task.history && Object.keys(task.history).length > 0)) {
    // Count history logs in this period
    const historyEntries = Object.entries(task.history || {});
    historyEntries.forEach(([dateStr, val]) => {
      if (val > 0) {
        const [y, m, d] = dateStr.split('-').map(Number);
        const logDate = new Date(y, m - 1, d);
        if (!isNaN(logDate.getTime()) && logDate >= periodStart && logDate <= periodEnd) {
          actualCompletions++;
        }
      }
    });
  } else {
    // Case B: Standard recurring task (creates a new task document for each recurrence)
    // Find all completed tasks in this period with the same title that belong to the user
    const siblingTasks = allTasks.filter(t => 
      t.title === task.title && 
      t.type === TaskType.RECURRING && 
      !t.deleted &&
      t.status === 'completed' &&
      t.completedAt
    );

    siblingTasks.forEach(t => {
      const compDate = safeDate(t.completedAt);
      if (compDate && compDate >= periodStart && compDate <= periodEnd) {
        actualCompletions++;
      }
    });

    // Also, if the current task itself is completed in this period, count it
    if (task.status === 'completed' && task.completedAt) {
      const compDate = safeDate(task.completedAt);
      if (compDate && compDate >= periodStart && compDate <= periodEnd) {
        actualCompletions++;
      }
    }
  }

  // 3. Compute completion index percentage
  let indexVal = (actualCompletions / expectedOccurrences) * 100;
  // Cap at 100%
  if (indexVal > 100) indexVal = 100;
  return Math.round(indexVal * 100) / 100; // rounded to 2 decimal digits
};

const calculateRoutineCompletionIndex = (routineId: string | null, allTasks: Task[]): number | null => {
  const routineTasks = allTasks.filter(t => 
    (routineId ? t.routineId === routineId : !t.routineId) && 
    !t.deleted &&
    t.type === TaskType.RECURRING
  );

  if (routineTasks.length === 0) return null;

  const indices: number[] = [];
  for (const task of routineTasks) {
    const idx = calculateCompletionIndex(task, allTasks);
    if (idx !== null) {
      indices.push(idx);
    }
  }

  if (indices.length === 0) return null;

  const sum = indices.reduce((acc, val) => acc + val, 0);
  return Math.round((sum / indices.length) * 100) / 100;
};

const calculateTaskFrequency = (task: Task, allTasks: Task[]): string | null => {
  if (task.type !== TaskType.RECURRING || !task.recurrence) return null;

  const now = new Date();
  const createdDate = safeDate(task.createdAt) || new Date();
  const rec = task.recurrence;

  let evaluationWindowDays = 30;
  if (rec.type === 'monthly-relative' || rec.type === 'end-of-month') {
    evaluationWindowDays = 120;
  } else if (rec.type === 'interval') {
    const interval = rec.interval || 1;
    const unit = rec.unit || 'days';
    if (unit === 'days') {
      if (interval >= 30) evaluationWindowDays = interval * 4;
      else if (interval >= 10) evaluationWindowDays = 90;
    } else if (unit === 'weeks') {
      if (interval >= 4) evaluationWindowDays = interval * 7 * 4;
      else if (interval >= 2) evaluationWindowDays = 90;
    } else if (unit === 'months') {
      evaluationWindowDays = interval * 30.41 * 4;
    } else if (unit === 'years') {
      evaluationWindowDays = interval * 365.25 * 3;
    }
  }

  const windowStart = new Date(now.getTime() - evaluationWindowDays * 24 * 60 * 60 * 1000);
  const periodStart = createdDate > windowStart ? createdDate : windowStart;
  const periodEnd = now;
  const totalDays = Math.max(1, Math.ceil((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)));

  let actualCompletions = 0;
  let totalItems = 0;

  const isDaily = (
    rec.type === 'interval' && rec.unit === 'days' && (rec.interval || 1) < 7 ||
    rec.type === 'interval' && rec.unit === 'weeks' && (rec.interval || 1) < 1 ||
    rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1
  );

  if (isDaily || (task.history && Object.keys(task.history).length > 0)) {
    const historyEntries = Object.entries(task.history || {});
    historyEntries.forEach(([dateStr, val]) => {
      if (val > 0) {
        const [y, m, d] = dateStr.split('-').map(Number);
        const logDate = new Date(y, m - 1, d);
        if (!isNaN(logDate.getTime()) && logDate >= periodStart && logDate <= periodEnd) {
          actualCompletions++;
          totalItems += val;
        }
      }
    });
  } else {
    const siblingTasks = allTasks.filter(t => 
      t.title === task.title && 
      t.type === TaskType.RECURRING && 
      !t.deleted &&
      t.status === 'completed' &&
      t.completedAt
    );

    siblingTasks.forEach(t => {
      const compDate = safeDate(t.completedAt);
      if (compDate && compDate >= periodStart && compDate <= periodEnd) {
        actualCompletions++;
        totalItems += (t.count || 1);
      }
    });

    if (task.status === 'completed' && task.completedAt) {
      const compDate = safeDate(task.completedAt);
      if (compDate && compDate >= periodStart && compDate <= periodEnd) {
        actualCompletions++;
        totalItems += (task.count || 1);
      }
    }
  }

  if (actualCompletions === 0) {
    return `${totalDays}d`;
  }

  const isMeasurable = task.trackingType === 'batch log' || task.trackingType === 'time log' || task.count !== undefined || totalItems > actualCompletions;

  if (isMeasurable && totalItems > 0) {
    const itemsPerDay = totalItems / totalDays;
    if (itemsPerDay > 1) {
      return `${Math.round(itemsPerDay)}/d`;
    }
  }

  const avgDaysBetween = Math.round(totalDays / actualCompletions);
  return `${avgDaysBetween}d`;
};

/** Life areas for the small pie on the Today screen: what was logged today, or over the last 7 days while today is still empty. */
const todayAreaData = (tasks: Task[], tags: Tag[]) => {
  const run = (start: Date, end: Date) => tags
    .map(tag => ({
      name: tag.name,
      icon: tag.icon,
      color: tag.color,
      value: tasks.filter(t => t.tags.includes(tag.name)).reduce((acc, t) => acc + getTaskStats(t, start, end).actualHits / (t.tags.length || 1), 0),
    }))
    .filter(d => d.value > 0)
    .sort((a, b) => b.value - a.value);
  const now = new Date();
  const today = run(startOfDay(now), endOfDay(now));
  if (today.length > 0) return { label: 'Today', data: today };
  return { label: 'Last 7 days', data: run(startOfDay(subDays(now, 6)), endOfDay(now)) };
};

type Tab = 'today' | 'more' | 'tasks' | 'routines' | 'credit' | 'expenses' | 'analytics' | 'lists' | 'vault' | 'renewals' | 'calories' | 'vehicle' | 'inventory' | 'battery' | 'mindmap' | 'mathlab' | 'medicine';

// Bottom-bar groups: each group holds related modules, shown as chips under the header.
type GroupId = 'today' | 'tasks' | 'money' | 'life' | 'more';
const MODULES: Record<string, { label: string; feature: AppFeature | null }> = {
  tasks: { label: 'Tasks', feature: 'tasks' },
  routines: { label: 'Routines', feature: 'routines' },
  analytics: { label: 'Growth', feature: 'tasks' },
  expenses: { label: 'Finance', feature: 'finance' },
  credit: { label: 'Calculators', feature: 'credit' },
  renewals: { label: 'Renewals', feature: 'renewals' },
  calories: { label: 'Nutrition', feature: 'calories' },
  vehicle: { label: 'Vehicle', feature: 'vehicle' },
  inventory: { label: 'Inventory', feature: 'inventory' },
  battery: { label: 'Battery', feature: 'battery' },
  lists: { label: 'Lists', feature: 'lists' },
  mindmap: { label: 'Mind map', feature: null },
  mathlab: { label: 'Math lab', feature: null },
  medicine: { label: 'Medicines', feature: null },
};
const GROUP_MODULES: Record<'tasks' | 'money' | 'life', Tab[]> = {
  tasks: ['tasks', 'routines', 'analytics'],
  money: ['expenses', 'credit'],
  life: ['renewals', 'calories', 'vehicle', 'inventory', 'battery', 'lists', 'medicine', 'mindmap', 'mathlab'],
};
const groupOf = (tab: Tab): GroupId => {
  if (tab === 'today' || tab === 'more') return tab;
  if (tab === 'vault') return 'tasks';
  for (const g of ['tasks', 'money', 'life'] as const) if (GROUP_MODULES[g].includes(tab)) return g;
  return 'today';
};
const TAB_TITLES: Partial<Record<Tab, string>> = { today: 'Today', more: 'More', tasks: 'Tasks', routines: 'Routines', analytics: 'Growth', expenses: 'Finance', credit: 'Calculators', renewals: 'Renewals', calories: 'Nutrition', vehicle: 'Vehicle', inventory: 'Inventory', battery: 'Battery', lists: 'Lists', mindmap: 'Mind map', mathlab: 'Math lab', medicine: 'Medicines', vault: 'Tasks' };
type TimeRange = 'today' | 'yesterday' | 'week' | 'month' | 'year' | 'custom';

const tagFixTried = new Set<string>();

export default function App() {
  // Check localStorage first on load or refresh: if active session exists, bypass login screen immediately
  const [user, setUser] = useState<any>(() => auth.currentUser || getStoredUserSession());
  const [initializing, setInitializing] = useState(() => !auth.currentUser && !getStoredUserSession());
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('today');
  const [remindersOn, setRemindersOn] = useState<boolean>(() => remindersEnabled());
  const [taskPrefill, setTaskPrefill] = useState<{ goalId?: string; projectId?: string } | null>(null);
  const [showTour, setShowTour] = useState<boolean>(() => !tourSeen());
  const [lastInGroup, setLastInGroup] = useState<Partial<Record<GroupId, Tab>>>({});
  const [taskSubspace, setTaskSubspace] = useState<'tasks' | 'vault'>('tasks');
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (activeTab === 'vault') {
      setActiveTab('tasks');
      setTaskSubspace('vault');
    }
  }, [activeTab]);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [timeRange, setTimeRange] = useState<TimeRange>('week');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const completedTasks = useMemo(() => tasks.filter(t => t.status === 'completed' && !t.deleted), [tasks]);
  const deletedTasks = useMemo(() => tasks.filter(t => t.deleted === true), [tasks]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [lists, setLists] = useState<UserList[]>([]);
  // No currency until the account's own settings have loaded, so a wrong default symbol never flashes on screen.
  const [settings, setSettings] = useState<UserSettings>({ currency: '', currencySymbol: '' });

  const activeFeatures = useMemo(() => {
    if (settings.enabledFeatures && settings.enabledFeatures.length > 0) {
      const current = settings.enabledFeatures;
      const missing: AppFeature[] = [];
      if (!current.includes('routines')) missing.push('routines');
      if (!current.includes('credit')) missing.push('credit');
      if (missing.length > 0) {
        return [...current, ...missing] as AppFeature[];
      }
      return current;
    }
    return ['tasks', 'routines', 'credit', 'finance', 'lists', 'renewals', 'calories', 'vehicle', 'inventory', 'battery'] as AppFeature[];
  }, [settings.enabledFeatures]);
  
  const getPeriodDates = (range: TimeRange) => {
    const now = new Date();
    let start: Date;
    let end = endOfDay(now);

    if (range === 'today') start = startOfDay(now);
    else if (range === 'yesterday') {
      start = startOfDay(subDays(now, 1));
      end = endOfDay(subDays(now, 1));
    }
    else if (range === 'week') start = subDays(now, 6);
    else if (range === 'month') start = subDays(now, 29);
    else if (range === 'year') start = subDays(now, 364);
    else if (range === 'custom') {
      const s = safeDate(customStartDate);
      const e = safeDate(customEndDate);
      if (!s || !e) {
        start = startOfDay(subDays(now, 30));
        end = endOfDay(now);
      } else {
        start = startOfDay(s);
        end = endOfDay(e);
      }
    }
    else start = subYears(now, 10);

    return { start, end };
  };

  const periodDates = useMemo(() => getPeriodDates(timeRange), [timeRange, customStartDate, customEndDate]);
  const periodStart = periodDates.start;
  const periodEnd = periodDates.end;

  const getFilteredData = (data: any[], range: TimeRange) => {
    const { start, end } = getPeriodDates(range);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];

    return data.filter(item => {
      const date = safeDate(item.date) || safeDate(item.completedAt) || safeDate(item.createdAt) || new Date();
      if (!date || isNaN(date.getTime())) return false;
      return isWithinInterval(date, { start, end });
    });
  };

  const filteredTasks = useMemo(() => getFilteredData(tasks, timeRange), [tasks, timeRange, customStartDate, customEndDate]);
  const filteredTransactions = useMemo(() => getFilteredData(transactions, timeRange), [transactions, timeRange, customStartDate, customEndDate]);

  
  // Sorting & Filtering
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showThreeDotMenu, setShowThreeDotMenu] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [taskSortBy, setTaskSortBy] = useState<'priority-date' | 'date-only' | 'importance' | 'alphabetical' | 'custom-user' | 'time-only' | 'duration' | 'completion-index' | 'frequency' | null>('time-only');
  const [taskSubTab, setTaskSubTab] = useState<TaskSubTab>('daily');
  const [txFilterTag, setTxFilterTag] = useState<string>('');
  const [txSortBy, setTxSortBy] = useState<'date' | 'value'>('value');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'income' | 'expense'>('all');

  // Form States
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [showTxForm, setShowTxForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showListForm, setShowListForm] = useState(false);
  const [showRoutineModal, setShowRoutineModal] = useState(false);
  const [showImporter, setShowImporter] = useState(false);
  const [showTabularEditor, setShowTabularEditor] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);

  // Phone back button: close whatever is open on top, then go back to Today, then leave the app.
  useBackLayer(showTaskForm, () => setShowTaskForm(false));
  useBackLayer(showTxForm || !!editingTx, () => { setShowTxForm(false); setEditingTx(null); });
  useBackLayer(showSettings, () => setShowSettings(false));
  useBackLayer(showListForm, () => setShowListForm(false));
  useBackLayer(showRoutineModal || !!editingRoutine, () => { setShowRoutineModal(false); setEditingRoutine(null); });
  useBackLayer(showImporter, () => setShowImporter(false));
  useBackLayer(showTabularEditor, () => setShowTabularEditor(false));
  useBackLayer(!!editingTask, () => setEditingTask(null));
  useBackLayer(!!editingGoal, () => setEditingGoal(null));
  useBackLayer(!!editingProject, () => setEditingProject(null));
  useBackLayer(showDeleteAccount, () => setShowDeleteAccount(false));
  useBackLayer(showSearch, () => { setShowSearch(false); setSearchQuery(''); });
  useBackLayer(showThreeDotMenu, () => setShowThreeDotMenu(false));
  useBackLayer(activeTab !== 'today', () => setActiveTab('today'), true);

  useEffect(() => {
    const handleAuthError = (e: any) => {
      console.error('Session error detected:', e.detail);
      setAuthError('Your session has expired or is invalid. Please sign in again.');
    };
    window.addEventListener('app-auth-error', handleAuthError);
    return () => {
      window.removeEventListener('app-auth-error', handleAuthError);
    };
  }, []);

  useEffect(() => {
    // Check localStorage first
    const cachedSession = getStoredUserSession();
    if (cachedSession) {
      setUser((prev: any) => prev || cachedSession);
      setInitializing(false);
    }

    const handleSessionUpdated = (e: any) => {
      if (e?.detail) {
        setUser(e.detail);
        setInitializing(false);
        setAuthError(null);
      }
    };

    const handleSessionCleared = () => {
      closeSharedListeners();
      setUser(null);
    };

    window.addEventListener(AUTH_EVENT_UPDATED, handleSessionUpdated);
    window.addEventListener(AUTH_EVENT_CLEARED, handleSessionCleared);

    const unsub = auth.onAuthStateChanged((u) => {
      if (u) {
        // Successfully logged in: persist session in localStorage
        saveUserSession(u);
        setUser(u);
        setInitializing(false);
        setAuthError(null);
      } else {
        // Whenever the app loads or refreshes, check localStorage first
        const stored = getStoredUserSession();
        if (!stored) {
          setUser(null);
          setInitializing(false);
        } else {
          // Active session exists in localStorage: keep session active and bypass login screen
          setUser((prev: any) => prev || stored);
          setInitializing(false);
        }
      }
    });

    return () => {
      unsub();
      window.removeEventListener(AUTH_EVENT_UPDATED, handleSessionUpdated);
      window.removeEventListener(AUTH_EVENT_CLEARED, handleSessionCleared);
    };
  }, []);

  const uid = user?.uid;
  // One-time move of the old vehicle logs into the single vehicle_records collection (skipped once done).
  useEffect(() => {
    if (!uid) return;
    const t = setTimeout(() => { void migrateVehicleData(uid).catch((e) => console.warn('Vehicle data move will retry next start:', e)); }, 4000);
    return () => clearTimeout(t);
  }, [uid]);
  useEffect(() => {
    if (user && uid) {
      seedOnce(uid);
      const unsubTasks = taskService.subscribeTasks(user.uid, setTasks);
      const unsubTx = financeService.subscribeTransactions(user.uid, (txs) => {
        setTransactions(txs.filter(t => t.type === 'income' || t.type === 'expense' || (t.amount > 0)));
      });
      const unsubTags = metaService.subscribeTags(setTags, user.uid);
      const unsubLists = listService.subscribeLists(user.uid, setLists);
      const unsubRoutines = routineService.subscribeRoutines(user.uid, setRoutines);
      const unsubGoals = metaService.subscribeGoals(user.uid, setGoals);
      const unsubProjects = metaService.subscribeProjects(user.uid, setProjects);
      
      const loadData = async () => {
        try {
          const s = await settingsService.getSettings(user.uid);
          if (s.enabledFeatures) {
            const missing: AppFeature[] = [];
            if (!s.enabledFeatures.includes('routines')) missing.push('routines');
            if (!s.enabledFeatures.includes('credit')) missing.push('credit');
            if (missing.length > 0) {
              s.enabledFeatures = [...s.enabledFeatures, ...missing] as AppFeature[];
              await settingsService.updateSettings(user.uid, { enabledFeatures: s.enabledFeatures });
            }
          } else {
            s.enabledFeatures = ['tasks', 'routines', 'credit', 'finance', 'lists', 'renewals', 'calories', 'vehicle', 'inventory', 'battery'];
            await settingsService.updateSettings(user.uid, { enabledFeatures: s.enabledFeatures });
          }
          setSettings(s);
        } catch (err: any) {
          console.error('Failed to load initial data', err);
          if (err.message?.includes('permission-denied') || err.message?.includes('unauthenticated')) {
            setAuthError('Authentication failed while loading data. Please try again.');
          }
          // Could not read the account settings: fall back to the default so amounts are not left without a symbol.
          setSettings((cur) => (cur.currencySymbol ? cur : { ...cur, currency: 'USD', currencySymbol: '$' }));
        }
      };
      loadData();

      return () => {
        unsubTasks();
        unsubTx();
        unsubTags();
        unsubLists();
        unsubRoutines();
        unsubGoals();
        unsubProjects();
      };
    }
  }, [uid]);

  useEffect(() => {
    if (user && tags.length > 0) {
      const defaultTagMap: Record<string, { color: string, icon: string }> = {
        'Health': { color: '#f43f5e', icon: 'Heart' },
        'Finance': { color: '#059669', icon: 'Wallet' },
        'Career': { color: '#2563eb', icon: 'Briefcase' },
        'Work': { color: '#4f46e5', icon: 'Laptop' },
        'Entropy': { color: '#64748b', icon: 'Flame' },
        'Family': { color: '#f59e0b', icon: 'Users' },
        'Personal': { color: '#8b5cf6', icon: 'User' },
        'Social': { color: '#ec4899', icon: 'GlassWater' },
        'Network': { color: '#06b6d4', icon: 'Orbit' },
        'Leisure': { color: '#f97316', icon: 'Gamepad2' },
        'Knowledge & Skills': { color: '#84cc16', icon: 'Book' },
        'Hygiene': { color: '#0ea5e9', icon: 'Sparkles' }
      };

      tags.forEach(async (tag) => {
        // Each tag is fixed at most once per app start; before, every tag change re-ran the fix for all tags.
        if (tagFixTried.has(tag.id)) return;
        const expected = defaultTagMap[tag.name];
        const generic = !tag.icon || tag.icon === 'Tag' || tag.icon === 'tag';
        if (!(expected && (tag.icon !== expected.icon || tag.color !== expected.color)) && !generic) return;
        tagFixTried.add(tag.id);
        if (expected && (tag.icon !== expected.icon || tag.color !== expected.color)) {
          console.log(`Auto-migrating tag ${tag.name} to themed icon/color`);
          try {
            await metaService.updateTag(tag.id, { icon: expected.icon, color: expected.color });
          } catch (e) {
            console.error(`Failed to auto-migrate tag ${tag.name}`, e);
          }
        } else if (!tag.icon || tag.icon === 'Tag' || tag.icon === 'tag') {
          // If the tag has no icon or the generic fallback "Tag" icon, auto-enrich it if we can find a better recommendation
          const suggestedIc = suggestIcon(tag.name, tags);
          if (suggestedIc && suggestedIc !== 'Tag' && suggestedIc !== 'tag') {
            const suggestedCl = suggestColor(tag.name, tags);
            console.log(`Auto-enriching generic tag ${tag.name} to themed icon ${suggestedIc}`);
            try {
              await metaService.updateTag(tag.id, { icon: suggestedIc, color: suggestedCl });
            } catch (e) {
              console.error(`Failed to auto-enrich tag ${tag.name}`, e);
            }
          }
        }
      });
    }
  }, [tags, uid]);

  if (initializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo size={80} />
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
            <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
            <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce"></div>
          </div>
        </div>
      </div>
    );
  }

  if (!user || authError) {
    return (
      <div className="relative">
        <Auth />
        {authError && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-slate-900/40 backdrop-blur-sm">
            <div className="bg-white p-8 rounded-[2.5rem] shadow-2xl max-w-sm w-full text-center space-y-6 animate-in zoom-in-95 duration-300">
              <div className="w-16 h-16 bg-rose-50 text-rose-500 rounded-2xl flex items-center justify-center mx-auto">
                <AlertCircle className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">Session Conflict</h2>
                <p className="text-sm font-medium text-slate-500 leading-relaxed">
                  {authError}
                </p>
              </div>
              <button 
                onClick={() => {
                  setAuthError(null);
                  clearUserSession();
                  appSignOut().then(() => window.location.reload());
                }}
                className="w-full py-4 bg-slate-900 text-white rounded-2xl font-bold shadow-lg hover:bg-slate-800 active:scale-95 transition-all text-sm uppercase tracking-widest"
              >
                Re-Authenticate
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
  // ---- Navigation: 5 bottom tabs, modules shown as chips ----
  const activeGroup = groupOf(activeTab);
  const enabledModules = (g: 'tasks' | 'money' | 'life'): Tab[] =>
    GROUP_MODULES[g].filter(t => { const f = MODULES[t].feature; return !f || activeFeatures.includes(f); });
  const groupChips: Tab[] = activeGroup === 'tasks' || activeGroup === 'money' || activeGroup === 'life' ? enabledModules(activeGroup) : [];
  const goTab = (t: Tab) => {
    setActiveTab(t);
    setShowSearch(false);
    setSearchQuery('');
    const g = groupOf(t);
    if (g === 'tasks' || g === 'money' || g === 'life') setLastInGroup(prev => ({ ...prev, [g]: t }));
  };
  const goGroup = (g: GroupId) => {
    if (g === 'today' || g === 'more') return goTab(g);
    const mods = enabledModules(g);
    if (mods.length === 0) return;
    const remembered = lastInGroup[g];
    goTab(remembered && mods.includes(remembered) ? remembered : mods[0]);
  };
  const navGroups = ([
    { id: 'today' as GroupId, label: 'Today', icon: Home, show: true },
    { id: 'tasks' as GroupId, label: 'Tasks', icon: CheckSquare, show: enabledModules('tasks').length > 0 },
    { id: 'money' as GroupId, label: 'Money', icon: Wallet, show: enabledModules('money').length > 0 },
    { id: 'life' as GroupId, label: 'Life', icon: Heart, show: enabledModules('life').length > 0 },
    { id: 'more' as GroupId, label: 'More', icon: Menu, show: true },
  ]).filter(g => g.show);

  return (
    <div className="flex flex-col min-h-screen bg-slate-50 font-sans pb-20" style={{ paddingBottom: 'calc(5rem + var(--ad-lift, 0px))' }}>
      <main className="flex-1 max-w-6xl mx-auto w-full p-2.5 md:p-3.5 space-y-1.5">
        <header className="relative flex items-center justify-between gap-2 bg-white border border-slate-100 rounded-xl px-4 py-2.5 shadow-sm z-40">
          <h1 className="text-[17px] font-black tracking-tight text-slate-900 select-none truncate">
            {TAB_TITLES[activeTab] || activeTab}
          </h1>
          <div className="flex items-center gap-1.5">
            <PWAInstallButton />
            {activeTab !== 'today' && activeTab !== 'more' && (
              <button
                onClick={() => {
                  setShowSearch(!showSearch);
                  if (showSearch) setSearchQuery('');
                }}
                className={`p-2 rounded-lg transition-all ${
                  showSearch ? 'bg-sky-50 text-sky-600 border border-sky-200' : 'text-slate-500 hover:text-slate-950 hover:bg-slate-50'
                }`}
                title="Search"
              >
                <Search className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>
        {showDeleteAccount && (
          <DeleteAccountModal
            onClose={() => setShowDeleteAccount(false)}
            onDeleted={() => {
              setShowDeleteAccount(false);
              setUser(null);
              window.location.reload();
            }}
          />
        )}

        {/* Module chips for the open group (Tasks / Money / Life) */}
        {groupChips.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-0.5 px-0.5">
            {groupChips.map(t => (
              <button
                key={t}
                onClick={() => goTab(t)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-bold border transition-colors ${
                  (activeTab === t || (t === 'tasks' && activeTab === 'vault'))
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-500 border-slate-200 active:bg-slate-50'
                }`}
              >
                {MODULES[t].label}
              </button>
            ))}
          </div>
        )}

        {/* Dynamic Search Bar Below Header */}
        {showSearch && (
          <div className="animate-in slide-in-from-top-2 duration-200 bg-white border border-slate-100 rounded-none px-4 py-3 shadow-md flex items-center gap-3">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input 
              type="text"
              className="flex-1 bg-transparent border-none outline-none text-[12px] font-bold text-slate-800 placeholder:text-slate-300 rounded-none"
              placeholder={`Search ${(TAB_TITLES[activeTab] || activeTab).toString().toLowerCase()}...`}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              autoFocus
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="text-[9px] font-bold text-slate-400 hover:text-slate-700 bg-slate-100 px-2 py-0.5 rounded-none"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Navigation removed from top */}

        {['tasks', 'expenses', 'analytics'].includes(activeTab) && (
          <div className="flex flex-col gap-1.5">
            <div className="flex bg-white p-1 rounded-none border border-slate-100 shadow-sm overflow-x-auto scrollbar-hide">
              {(['today', 'yesterday', 'week', 'month', 'year', 'custom'] as TimeRange[]).map(range => (
                <button
                  key={range}
                  onClick={() => setTimeRange(range)}
                  className={`flex-1 py-1 px-2 rounded-none font-bold text-[10px] transition-all whitespace-nowrap ${
                    timeRange === range
                      ? 'bg-slate-900 text-white font-black'
                      : 'text-slate-500 hover:text-slate-800 bg-transparent hover:bg-slate-50'
                  }`}
                >
                  {range === 'today' ? 'Today' : range === 'yesterday' ? 'Yesterday' : range === 'week' ? 'This Week' : range === 'month' ? 'This Month' : range === 'year' ? 'This Year' : 'Custom'}
                </button>
              ))}
            </div>
            {timeRange === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 animate-in slide-in-from-left-2 p-3 bg-white rounded-none border border-slate-100 shadow-sm w-full md:w-auto">
                <div className="flex items-center gap-2">
                  <select 
                    className="bg-slate-50 border border-slate-100 rounded-none px-3 py-1.5 text-[10px] font-black uppercase outline-none focus:border-slate-900 transition-all"
                    onChange={e => {
                      const year = parseInt(e.target.value);
                      if (year) {
                        const dateObj = safeDate(customStartDate) || new Date();
                        const currentMonth = dateObj.getMonth();
                        const isFullYear = customStartDate && customEndDate && 
                                          format(startOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd') === customStartDate && 
                                          format(endOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd') === customEndDate;
                        
                        if (isFullYear || isNaN(currentMonth)) {
                          setCustomStartDate(format(startOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd'));
                          setCustomEndDate(format(endOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd'));
                        } else {
                          setCustomStartDate(format(startOfMonth(new Date(year, currentMonth)), 'yyyy-MM-dd'));
                          setCustomEndDate(format(endOfMonth(new Date(year, currentMonth)), 'yyyy-MM-dd'));
                        }
                      }
                    }}
                    value={safeDate(customStartDate)?.getFullYear() || ''}
                  >
                    <option value="">Year</option>
                    {Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 5 + i).map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                  <select 
                    className="bg-slate-50 border border-slate-100 rounded-none px-3 py-1.5 text-[10px] font-black uppercase outline-none focus:border-slate-900 transition-all"
                    onChange={e => {
                      const val = e.target.value;
                      const year = safeDate(customStartDate)?.getFullYear() || new Date().getFullYear();
                      if (val === 'full') {
                        setCustomStartDate(format(startOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd'));
                        setCustomEndDate(format(endOfYear(new Date(year, 0, 1)), 'yyyy-MM-dd'));
                      } else {
                        const month = parseInt(val);
                        setCustomStartDate(format(startOfMonth(new Date(year, month)), 'yyyy-MM-dd'));
                        setCustomEndDate(format(endOfMonth(new Date(year, month)), 'yyyy-MM-dd'));
                      }
                    }}
                    value={
                      (customStartDate && customEndDate && 
                       format(startOfYear(safeDate(customStartDate) || new Date()), 'yyyy-MM-dd') === customStartDate && 
                       format(endOfYear(safeDate(customStartDate) || new Date()), 'yyyy-MM-dd') === customEndDate) 
                       ? 'full' : (safeDate(customStartDate)?.getMonth() ?? '')
                    }
                  >
                    <option value="full">Entire Year</option>
                    {[
                      'January', 'February', 'March', 'April', 'May', 'June',
                      'July', 'August', 'September', 'October', 'November', 'December'
                    ].map((m, i) => (
                      <option key={m} value={i}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="w-px h-6 bg-slate-100 mx-1 hidden md:block" />
                <div className="flex items-center gap-2">
                  <input 
                    type="date" 
                    className="bg-white border border-slate-100 rounded-none px-3 py-1.5 text-[10px] font-bold outline-none focus:border-slate-900 transition-all"
                    value={customStartDate}
                    onChange={e => setCustomStartDate(e.target.value)}
                  />
                  <span className="text-slate-400 font-bold text-[9px] px-1">→</span>
                  <input 
                    type="date" 
                    className="bg-white border border-slate-100 rounded-none px-3 py-1.5 text-[10px] font-bold outline-none focus:border-slate-900 transition-all"
                    value={customEndDate}
                    onChange={e => setCustomEndDate(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6">
          {activeTab === 'analytics' && (
            <AnalyticsView 
              tasks={tasks} 
              transactions={filteredTransactions} 
              tags={tags} 
              goals={goals} 
              projects={projects}
              routines={routines}
              settings={settings}
              periodStart={periodStart}
              periodEnd={periodEnd}
              onEditTask={setEditingTask}
              onEditGoal={setEditingGoal}
              onEditProject={setEditingProject}
              onEditRoutine={setEditingRoutine}
              onGoalsReorder={setGoals}
              onProjectsReorder={setProjects}
              onRoutinesReorder={setRoutines}
              timeRange={timeRange}
              onAddStep={(pf) => { setTaskPrefill(pf); setShowTaskForm(true); }}
            />
          )}
          {activeTab === 'tasks' && (
            <div className="space-y-3">
              {taskSubspace === 'tasks' && <QuickAddBar tagNames={tags.map(t => t.name)} onOpenFullForm={() => setShowTaskForm(true)} />}
              {/* Tasks Subspace Switcher: Tasks Workspace vs Vault */}
              <div className="flex items-center justify-between bg-white p-1 border border-slate-200">
                <div className="flex items-center gap-1 w-full sm:w-auto">
                  <button
                    onClick={() => setTaskSubspace('tasks')}
                    className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      taskSubspace === 'tasks' 
                        ? 'bg-slate-900 text-white shadow-xs' 
                        : 'text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Tasks</span>
                    <span className={`text-[9.5px] px-1.5 py-0.2 rounded-none font-black ${taskSubspace === 'tasks' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'}`}>
                      {tasks.filter(t => t.status === 'pending' && !t.deleted).length}
                    </span>
                  </button>

                  <button
                    onClick={() => setTaskSubspace('vault')}
                    className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      taskSubspace === 'vault' 
                        ? 'bg-slate-900 text-white shadow-xs' 
                        : 'text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5 text-amber-500" />
                    <span>Vault</span>
                    <span className={`text-[9.5px] px-1.5 py-0.2 rounded-none font-black ${taskSubspace === 'vault' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'}`}>
                      {completedTasks.length + deletedTasks.length}
                    </span>
                  </button>
                </div>

                {taskSubspace === 'vault' && (
                  <button
                    onClick={() => setTaskSubspace('tasks')}
                    className="text-[11px] font-bold text-sky-600 hover:text-sky-700 hidden sm:flex items-center gap-1 px-2 py-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Tasks Workspace
                  </button>
                )}
              </div>

              {taskSubspace === 'tasks' ? (
                <TasksView 
                  tasks={tasks} 
                  tags={tags} 
                  projects={projects} 
                  routines={routines}
                  goals={goals} 
                  sortOrder={taskSortBy || (taskSubTab === 'daily' ? 'time-only' : 'custom-user')}
                  onSortChange={setTaskSortBy}
                  subTab={taskSubTab}
                  onSubTabChange={setTaskSubTab}
                  searchQuery={searchQuery}
                  onEditTask={setEditingTask}
                  onEditGoal={setEditingGoal}
                  onEditProject={setEditingProject}
                  onEditRoutine={setEditingRoutine}
                  refreshMeta={() => { /* goals, projects and routines are live lists already: nothing to re-read */ }}
                  periodStart={periodStart}
                  periodEnd={periodEnd}
                  onOpenVault={() => setTaskSubspace('vault')}
                  vaultCount={completedTasks.length + deletedTasks.length}
                />
              ) : (
                <VaultView 
                  completedTasks={completedTasks}
                  deletedTasks={deletedTasks}
                  tags={tags}
                  onEditTask={setEditingTask}
                  onDuplicateTask={async (task) => {
                    await taskService.duplicateTask(task);
                  }}
                  onRestoreCompleted={async (task) => {
                    await taskService.updateTask(task.id, { status: 'pending', completedAt: null as any });
                  }}
                  onDeleteCompleted={async (task) => {
                    await taskService.deleteTask(task.id);
                  }}
                  onRestoreDeleted={async (task) => {
                    await taskService.restoreTask(task.id);
                  }}
                  onPermanentDelete={async (task) => {
                    await taskService.permanentlyDeleteTask(task.id);
                  }}
                  onBackToTasks={() => setTaskSubspace('tasks')}
                />
              )}
            </div>
          )}
          {activeTab === 'expenses' && (
            <ExpensesView 
              transactions={filteredTransactions} 
              tags={tags} 
              projects={projects}
              goals={goals}
              settings={settings}
              timeRange={timeRange}
              activeTagFilter={txFilterTag}
              onTagFilterChange={setTxFilterTag}
              sortBy={txSortBy}
              onSortChange={setTxSortBy}
              typeFilter={txTypeFilter}
              onTypeFilterChange={setTxTypeFilter}
              onAdd={() => setShowTxForm(true)} 
              onEditTx={setEditingTx}
            />
          )}
          {activeTab === 'today' && (
            <TodayView
              userId={user.uid}
              tasks={tasks.filter(t => !t.deleted)}
              transactions={transactions}
              settings={settings}
              features={activeFeatures}
              tagNames={tags.map(t => t.name)}
              onOpenTab={goTab}
              onAddTask={() => setShowTaskForm(true)}
              onEditTask={setEditingTask}
              onAddExpense={() => setShowTxForm(true)}
              areas={todayAreaData(tasks.filter(t => !t.deleted), tags)}
              renderIcon={(name, color, size) => <DynamicIcon name={name} size={size} color={color} />}
            />
          )}
          {activeTab === 'more' && (
            <MoreView
              email={user?.email}
              onSettings={() => setShowSettings(true)}
              onReplayTour={() => setShowTour(true)}
              remindersAvailable={remindersSupported()}
              remindersOn={remindersOn}
              onToggleReminders={async (on) => {
                if (on && !(await ensurePermission())) return;
                setRemindersEnabled(on);
                setRemindersOn(on);
              }}
              onDeleteAccount={() => setShowDeleteAccount(true)}
              onLogout={() => { clearUserSession(); appSignOut(); setUser(null); }}
            />
          )}
          {activeTab === 'lists' && (
            <ListsView 
              lists={lists}
              onAdd={() => setShowListForm(true)}
            />
          )}
          {activeTab === 'routines' && (
            <RoutinesView 
              routines={routines}
              tasks={tasks}
              tags={tags}
              userId={user.uid}
              onOpenNewRoutineModal={() => setShowRoutineModal(true)}
              onEditRoutine={setEditingRoutine}
            />
          )}
          {activeTab === 'credit' && (
            <CurrencyProvider symbol={settings.currencySymbol}><CreditValueTab /></CurrencyProvider>
          )}
          {activeTab === 'renewals' && (
            <CurrencyProvider symbol={settings.currencySymbol}><RenewalsTab /></CurrencyProvider>
          )}
          {activeTab === 'calories' && (
            <CalorieTab />
          )}
          {activeTab === 'vehicle' && (
            <CurrencyProvider symbol={settings.currencySymbol}><VehicleTab /></CurrencyProvider>
          )}
          {activeTab === 'inventory' && (
            <InventoryTab />
          )}
          {activeTab === 'battery' && (
            <BatteryTab />
          )}
          {activeTab === 'medicine' && (
            <MedicineTab />
          )}
          {activeTab === 'mindmap' && (
            <MindMapView />
          )}
          {activeTab === 'mathlab' && (
            <Suspense fallback={<p className="text-[13px] text-slate-400 px-1">Loading the Math lab…</p>}>
              <MathLab />
            </Suspense>
          )}
        </div>
      </main>

      {/* Modern Embedded Bottom Navigation (Non-floating, Dynamic according to Active Features) */}
      {/* Banner ad (Android/iOS app only). Hidden on screens that show personal documents. */}
      <AdBanner hidden={showTour} />
      <div data-bottom-nav style={{ bottom: 'var(--ad-lift, 0px)' }} className="fixed left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-2px_10px_rgba(0,0,0,0.04)] pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))]">
        <div className="w-full flex items-stretch justify-around h-16 max-w-2xl mx-auto px-2">
          {navGroups.map(g => {
            const active = activeGroup === g.id;
            const Icon = g.icon;
            return (
              <button
                key={g.id}
                onClick={() => goGroup(g.id)}
                className={`flex-1 flex flex-col items-center justify-center gap-1 py-1.5 transition-all ${active ? 'text-sky-500' : 'text-slate-400 hover:text-slate-600'}`}
              >
                <Icon className={`w-6 h-6 transition-transform ${active ? 'scale-105 stroke-[2.5]' : 'stroke-[2]'}`} />
                <span className="text-[11px] tracking-wide font-bold">{g.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Add FAB for Mobile - Positioned perfectly above new embedded bottom bar */}
      {['tasks', 'expenses'].includes(activeTab) && (activeTab !== 'tasks' || taskSubspace !== 'vault') && (
        <button 
          onClick={() => {
            if (activeTab === 'expenses') setShowTxForm(true);
            else if (activeTab === 'tasks') setShowTaskForm(true);
            else if (activeTab === 'lists') setShowListForm(true);
          }}
          style={{ bottom: 'calc(5rem + var(--ad-lift, 0px))' }}
          className="fixed right-6 w-14 h-14 bg-slate-900 text-white rounded-2xl shadow-xl flex items-center justify-center z-40 active:scale-95 hover:bg-slate-850 transition-all cursor-pointer"
        >
          <Plus className="w-8 h-8" />
        </button>
      )}

      <ReminderSync userId={user.uid} tasks={tasks} enabled={remindersOn} />
      {showTour && <OnboardingTour onClose={() => setShowTour(false)} />}

      {/* Modals */}
      <AnimatePresence>
        {showSettings && (
          <SettingsModal 
            settings={settings}
            tags={tags}
            tasks={tasks}
            routines={routines}
            onSave={async (s) => {
              await settingsService.updateSettings(user.uid, s);
              setSettings(s);
              setShowSettings(false);
            }}
            onClose={() => setShowSettings(false)}
            onReplayTour={() => { setShowSettings(false); setShowTour(true); }}
          />
        )}
        {showListForm && (
          <ListForm onClose={() => setShowListForm(false)} />
        )}
        {(showTaskForm || editingTask) && (
          <TaskForm 
            task={editingTask || undefined}
            prefill={taskPrefill || undefined}
            tags={tags} 
            projects={projects} 
            routines={routines}
            goals={goals} 
            onClose={() => { setShowTaskForm(false); setEditingTask(null); setTaskPrefill(null); }} 
            refreshMeta={() => { /* goals, projects and routines are live lists already: nothing to re-read */ }}
          />
        )}
        {(showTxForm || editingTx) && (
          <TransactionForm 
            transaction={editingTx || undefined}
            tags={tags} 
            projects={projects}
            goals={goals}
            settings={settings}
            onClose={() => { setShowTxForm(false); setEditingTx(null); }} 
            refreshMeta={() => { /* goals, projects and routines are live lists already: nothing to re-read */ }}
          />
        )}
        {editingGoal && (
           <GoalForm
             goal={editingGoal}
             onClose={() => setEditingGoal(null)}
             onSave={() => { /* live list */ }}
           />
        )}
        {editingProject && (
           <ProjectEditForm
             project={editingProject}
             goals={goals}
             onClose={() => setEditingProject(null)}
             onSave={() => { /* live list */ }}
             refreshMeta={() => { /* live lists */ }}
           />
        )}
        {(showRoutineModal || editingRoutine) && (
           <RoutineModal
             routine={editingRoutine || undefined}
             onClose={() => { setShowRoutineModal(false); setEditingRoutine(null); }}
             onSave={() => { /* routines are a live list already */ }}
           />
        )}
        {settings.hasConfiguredFeatures === false && (
          <OnboardingFeatureModal
            settings={settings}
            onSave={async (enabledFeatures) => {
              const updated = { ...settings, enabledFeatures, hasConfiguredFeatures: true };
              await settingsService.updateSettings(user.uid, updated);
              setSettings(updated);
            }}
          />
        )}
      </AnimatePresence>
      <OfflineIndicator />
    </div>
  );
}

function ReorderGoalItem({ g, time, maxGoalTime, onDrillDown, activeCount, activeDuration }: { g: Goal, time: number, maxGoalTime: number, onDrillDown: (d: any) => void, activeCount: number, activeDuration: number, key?: string }) {
  const controls = useDragControls();
  return (
    <Reorder.Item key={g.id} value={g} dragListener={false} dragControls={controls} className="space-y-1.5 group/item cursor-pointer list-none">
      <div className="flex justify-between text-[14px] font-bold items-start">
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <div 
            onPointerDown={(e) => controls.start(e)}
            className="cursor-grab active:cursor-grabbing p-1.5 -ml-1.5 hover:bg-slate-100 rounded-md transition-colors touch-none mt-0.5 shrink-0"
          >
            <GripVertical className="w-4 h-4 text-slate-300 group-hover/item:text-slate-400 shrink-0" />
          </div>
          <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]" onClick={() => onDrillDown({ type: 'goal', id: g.id })}>
            <span 
              className="text-slate-700 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold"
            >
              {g.title}
            </span>
            <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
              {activeCount} active tasks{activeDuration > 0 ? ` • ${formatTotalDuration(activeDuration)}` : ''}
            </span>
          </div>
        </div>
        <span className="text-slate-400 group-hover/item:text-slate-600 transition-colors text-[14px] mt-1 text-right shrink-0">{formatDynamicTime(time)}</span>
      </div>
      <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => onDrillDown({ type: 'goal', id: g.id })}>
        <motion.div initial={{width: 0}} animate={{width: `${(time / maxGoalTime) * 100}%`}} className="h-full bg-slate-900 shadow-[0_0_8px_rgba(15,23,42,0.3)]" />
      </div>
    </Reorder.Item>
  );
}

function ReorderProjectItem({ p, time, maxProjectTime, onDrillDown, activeCount, activeDuration }: { p: Project, time: number, maxProjectTime: number, onDrillDown: (d: any) => void, activeCount: number, activeDuration: number, key?: string }) {
  const controls = useDragControls();
  return (
    <Reorder.Item key={p.id} value={p} dragListener={false} dragControls={controls} className="space-y-1.5 group/item cursor-pointer list-none">
      <div className="flex justify-between text-[14px] font-bold items-start">
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <div 
            onPointerDown={(e) => controls.start(e)}
            className="cursor-grab active:cursor-grabbing p-1.5 -ml-1.5 hover:bg-slate-100 rounded-md transition-colors touch-none mt-0.5 shrink-0"
          >
            <GripVertical className="w-4 h-4 text-slate-300 group-hover/item:text-slate-400 shrink-0" />
          </div>
          <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]" onClick={() => onDrillDown({ type: 'project', id: p.id })}>
            <span 
              className="text-slate-700 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold"
            >
              {p.title}
            </span>
            <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
              {activeCount} active tasks{activeDuration > 0 ? ` • ${formatTotalDuration(activeDuration)}` : ''}
            </span>
          </div>
        </div>
        <span className="text-slate-400 group-hover/item:text-slate-600 transition-colors text-[14px] mt-1 text-right shrink-0">{formatDynamicTime(time)}</span>
      </div>
      <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => onDrillDown({ type: 'project', id: p.id })}>
        <motion.div initial={{width: 0}} animate={{width: `${(time / maxProjectTime) * 100}%`}} className="h-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.3)]" />
      </div>
    </Reorder.Item>
  );
}

function ReorderRoutineItem({ r, time, maxRoutineTime, onDrillDown, activeCount, activeDuration, completionIndex }: { r: Routine, time: number, maxRoutineTime: number, onDrillDown: (d: any) => void, activeCount: number, activeDuration: number, completionIndex?: number | null, key?: string }) {
  const controls = useDragControls();
  return (
    <Reorder.Item key={r.id} value={r} dragListener={false} dragControls={controls} className="space-y-1.5 group/item cursor-pointer list-none">
      <div className="flex justify-between text-[14px] font-bold items-start">
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <div 
            onPointerDown={(e) => controls.start(e)}
            className="cursor-grab active:cursor-grabbing p-1.5 -ml-1.5 hover:bg-slate-100 rounded-md transition-colors touch-none mt-0.5 shrink-0"
          >
            <GripVertical className="w-4 h-4 text-slate-300 group-hover/item:text-slate-400 shrink-0" />
          </div>
          <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]" onClick={() => onDrillDown({ type: 'routine', id: r.id })}>
            <span 
              className="text-slate-700 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold flex items-center gap-1"
            >
              <span className="truncate">{r.title}</span>
              {completionIndex !== null && completionIndex !== undefined && (
                <span className="text-[12px] font-extrabold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200/50 shrink-0" title="Aggregate Completion Index">
                  ({Number(completionIndex.toFixed(2))})
                </span>
              )}
            </span>
            <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
              {activeCount} active tasks{activeDuration > 0 ? ` • ${formatTotalDuration(activeDuration)}` : ''}
            </span>
          </div>
        </div>
        <span className="text-slate-400 group-hover/item:text-slate-650 transition-colors text-[14px] mt-1 text-right shrink-0">{formatDynamicTime(time)}</span>
      </div>
      <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => onDrillDown({ type: 'routine', id: r.id })}>
        <motion.div initial={{width: 0}} animate={{width: `${(time / maxRoutineTime) * 100}%`}} className="h-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.3)]" />
      </div>
    </Reorder.Item>
  );
}

const formatDynamicTime = (mins: number) => {
  if (mins === 0) return '0m';
  if (mins < 60) {
    const rounded = Math.round(mins * 10) / 10;
    return rounded % 1 === 0 ? `${Math.round(mins)}m` : `${rounded}m`;
  }
  const hours = mins / 60;
  const roundedHours = Math.round(hours * 10) / 10;
  return roundedHours % 1 === 0 ? `${Math.round(hours)}h` : `${roundedHours}h`;
};

const formatDynamicPercent = (p: number) => {
  if (p === 0) return '0';
  const rounded = Math.round(p * 10) / 10;
  return rounded % 1 === 0 ? Math.round(p).toString() : rounded.toFixed(1);
};

const AnalyticsView = React.memo(function AnalyticsView({ tasks, transactions, tags, goals, projects, routines, settings, periodStart, periodEnd, onEditTask, onEditGoal, onEditProject, onEditRoutine, onGoalsReorder, onProjectsReorder, onRoutinesReorder, timeRange, onAddStep }: { 
  tasks: Task[], 
  transactions: Transaction[], 
  tags: Tag[], 
  goals: Goal[],
  projects: Project[],
  routines: Routine[],
  settings: UserSettings,
  periodStart: Date,
  periodEnd: Date,
  onEditTask: (task: Task) => void,
  onEditGoal: (goal: Goal) => void,
  onEditProject: (project: Project) => void,
  onEditRoutine: (routine: Routine) => void,
  onGoalsReorder: (goals: Goal[]) => void,
  onProjectsReorder: (projects: Project[]) => void,
  onRoutinesReorder: (routines: Routine[]) => void,
  timeRange: TimeRange,
  onAddStep: (prefill: { goalId?: string; projectId?: string }) => void
}) {
  const [chartType, setChartType] = useState<'achievement' | 'time'>('achievement');
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [drillDown, setDrillDown] = useState<{ type: 'goal' | 'project' | 'routine' | 'tag', id: string } | null>(null);
  useBackLayer(drillDown !== null, () => setDrillDown(null));
  const [drillSortBy, setDrillSortBy] = useState<'priority-date' | 'date-only' | 'importance' | 'alphabetical' | 'custom-user' | 'time-only' | 'duration' | 'completion-index' | 'frequency' | null>(null);
  const [drillSubTab, setDrillSubTab] = useState<TaskSubTab>('all');
  
  const formatCurrency = (val: number) => `${settings.currencySymbol}${val.toLocaleString()}`;

  const rawChartData = (chartType === 'achievement' ? tags.map(tag => {
    const taggedTasks = tasks.filter(t => t.tags.includes(tag.name));
    const totalActualHits = taggedTasks.reduce((acc, t) => {
      const tagCount = t.tags && t.tags.length > 0 ? t.tags.length : 1;
      return acc + (getTaskStats(t, periodStart, periodEnd).actualHits / tagCount);
    }, 0);
    
    return {
      name: tag.name,
      value: Math.round(totalActualHits * 100) / 100,
      color: tag.color
    };
  }) : tags.map(tag => {
    const taggedTasks = tasks.filter(t => t.tags.includes(tag.name));
    const totalActualTime = taggedTasks.reduce((acc, t) => {
      const tagCount = t.tags && t.tags.length > 0 ? t.tags.length : 1;
      return acc + (getTaskStats(t, periodStart, periodEnd).actualMinutes / tagCount);
    }, 0);

    return {
      name: tag.name,
      value: Math.round(totalActualTime * 100) / 100,
      color: tag.color
    };
  }));

  const chartData = [...rawChartData].sort((a, b) => {
    if (a.value > 0 && b.value === 0) return -1;
    if (a.value === 0 && b.value > 0) return 1;
    return b.value - a.value;
  });

  const goalEffort = goals.map(g => ({
    id: g.id,
    title: g.title,
    time: tasks.filter(t => t.goalId === g.id || (t.projectId && projects.find(p => p.id === t.projectId)?.goalId === g.id)).reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0)
  })).sort((a,b) => b.time - a.time);

  const projectEffort = projects.map(p => ({
    id: p.id,
    title: p.title,
    time: tasks.filter(t => t.projectId === p.id).reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0)
  })).sort((a,b) => b.time - a.time);

  const routineEffort = routines.map(r => ({
    id: r.id,
    title: r.title,
    time: tasks.filter(t => t.routineId === r.id).reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0)
  })).sort((a,b) => b.time - a.time);

  const unallocatedGoalTasks = tasks.filter(t => !t.goalId && (!t.projectId || !projects.find(p => p.id === t.projectId)?.goalId));
  const unallocatedGoalTime = unallocatedGoalTasks.reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0);
  const unallocatedGoalActiveTasks = unallocatedGoalTasks.filter(t => t.status === 'pending' && !t.deleted);
  const unallocatedGoalActiveDuration = unallocatedGoalActiveTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

  const unallocatedProjectTasks = tasks.filter(t => !t.projectId);
  const unallocatedProjectTime = unallocatedProjectTasks.reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0);
  const unallocatedProjectActiveTasks = unallocatedProjectTasks.filter(t => t.status === 'pending' && !t.deleted);
  const unallocatedProjectActiveDuration = unallocatedProjectActiveTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

  const unallocatedRoutineTasks = tasks.filter(t => !t.routineId);
  const unallocatedRoutineTime = unallocatedRoutineTasks.reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0);
  const unallocatedRoutineActiveTasks = unallocatedRoutineTasks.filter(t => t.status === 'pending' && !t.deleted);
  const unallocatedRoutineActiveDuration = unallocatedRoutineActiveTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

  const maxGoalTime = Math.max(...goalEffort.map(g => g.time), unallocatedGoalTime, 1);
  const maxProjectTime = Math.max(...projectEffort.map(p => p.time), unallocatedProjectTime, 1);
  const maxRoutineTime = Math.max(...routineEffort.map(r => r.time), unallocatedRoutineTime, 1);

  const [showGoalForm, setShowGoalForm] = useState(false);
  const [showAllAreas, setShowAllAreas] = useState(false);
  const [showUnusedAreas, setShowUnusedAreas] = useState(false);
  const [effortTab, setEffortTab] = useState<'goals' | 'projects' | 'routines'>('goals');
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [showRoutineForm, setShowRoutineForm] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectGoalId, setNewProjectGoalId] = useState('');
  const [newRoutineTitle, setNewRoutineTitle] = useState('');

  const handleAddGoal = async () => {
    if (!newGoalTitle.trim()) return;
    await metaService.addGoal({ title: newGoalTitle, description: '', userId: auth.currentUser!.uid });
    setNewGoalTitle('');
    setShowGoalForm(false);
  };

  const handleAddProject = async () => {
    if (!newProjectTitle.trim()) return;
    await metaService.addProject({ 
      title: newProjectTitle, 
      description: '', 
      userId: auth.currentUser!.uid, 
      goalId: newProjectGoalId || undefined 
    });
    setNewProjectTitle('');
    setNewProjectGoalId('');
    setShowProjectForm(false);
  };

  const handleAddRoutine = async () => {
    if (!newRoutineTitle.trim()) return;
    await routineService.addRoutine({
      title: newRoutineTitle,
      description: '',
      tags: []
    });
    setNewRoutineTitle('');
    setShowRoutineForm(false);
  };

  const totalValue = chartData.reduce((acc, d) => acc + d.value, 0);
  const activeData = chartData.filter(d => d.value > 0);
  const inactiveData = chartData.filter(d => d.value === 0);

  if (drillDown) {
    const isTag = drillDown.type === 'tag';
    const tagItem = isTag ? tags.find(t => t.id === drillDown.id) : null;
    const isUnallocated = drillDown.id === 'unallocated';
    const item = isUnallocated
      ? { id: 'unallocated', title: 'Unallocated' }
      : (drillDown.type === 'goal' ? goals.find(g => g.id === drillDown.id) :
         drillDown.type === 'project' ? projects.find(p => p.id === drillDown.id) :
         drillDown.type === 'routine' ? routines.find(r => r.id === drillDown.id) :
         null);

    if (!item && !tagItem) {
      setDrillDown(null);
      return null;
    }

    const drillTasks = tasks.filter(t => {
      if (drillDown.type === 'goal') {
        if (isUnallocated) {
          return !t.goalId && (!t.projectId || !projects.find(p => p.id === t.projectId)?.goalId);
        }
        const projectIdsInGoal = projects.filter(p => p.goalId === drillDown.id).map(p => p.id);
        return t.goalId === drillDown.id || (t.projectId && projectIdsInGoal.includes(t.projectId));
      }
      if (drillDown.type === 'project') {
        if (isUnallocated) return !t.projectId;
        return t.projectId === drillDown.id;
      }
      if (drillDown.type === 'routine') {
        if (isUnallocated) return !t.routineId;
        return t.routineId === drillDown.id;
      }
      if (isTag && tagItem) {
        return t.tags.includes(tagItem.name);
      }
      return false;
    });

    const drillProjects = drillDown.type === 'goal'
      ? (isUnallocated ? projects.filter(p => !p.goalId) : projects.filter(p => p.goalId === drillDown.id))
      : [];

    return (
      <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10">
        <div className="flex items-center gap-4 bg-white p-4 rounded-3xl border border-slate-200 shadow-sm">
          <button 
            onClick={() => setDrillDown(null)}
            className="p-2.5 bg-slate-900 text-white rounded-xl shadow-lg hover:scale-105 active:scale-95 transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          {isTag && tagItem && (
            <div className="w-10 h-10 rounded-xl flex items-center justify-center border" style={{ backgroundColor: `${tagItem.color}15`, borderColor: `${tagItem.color}30` }}>
              <DynamicIcon name={tagItem.icon || 'Tag'} size={20} color={tagItem.color} />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight leading-none flex items-center gap-1.5 flex-wrap">
              <span>{isTag ? tagItem?.name : (item as any).title}</span>
              {drillDown.type === 'routine' && (() => {
                const cIndex = calculateRoutineCompletionIndex(isUnallocated ? null : (item as Routine).id, tasks);
                if (cIndex === null) return null;
                return (
                  <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 shrink-0" title="Aggregate Completion Index">
                    ({Number(cIndex.toFixed(2))})
                  </span>
                );
              })()}
            </h2>
            <p className="text-[10px] font-medium text-slate-400 mt-1 capitalize">{isTag ? 'Life Area' : drillDown.type} Analysis & Tasks</p>
          </div>
          {!isTag && !isUnallocated && (
            <button 
              onClick={() => {
                if (drillDown.type === 'goal') onEditGoal(item as Goal);
                if (drillDown.type === 'project') onEditProject(item as Project);
                if (drillDown.type === 'routine') onEditRoutine(item as Routine);
              }}
              className="p-2 text-slate-400 hover:text-slate-900 transition-all"
            >
              <SettingsIcon className="w-5 h-5" />
            </button>
          )}
          {isUnallocated && (
            <span className="text-[9px] font-bold tracking-wider text-slate-350 bg-slate-100 border border-slate-200 px-2 py-1 uppercase rounded">Unallocated</span>
          )}
        </div>        {drillDown.type === 'goal' && drillProjects.length > 0 && (
          <div className="card p-6 bg-white rounded-[2.5rem] shadow-sm border border-slate-200">
            <h3 className="text-[10px] font-bold tracking-tight text-slate-450 mb-6 px-1 flex items-center gap-2">
              <Layers className="w-4 h-4" /> Linked Projects
            </h3>
            <div className="space-y-6">
              {drillProjects.map(p => {
                const projectTasks = tasks.filter(t => t.projectId === p.id);
                const stats = projectTasks.reduce((acc, t) => {
                  const s = getTaskStats(t, periodStart, periodEnd);
                  return { minutes: acc.minutes + s.actualMinutes, planned: acc.planned + s.plannedMinutes };
                }, { minutes: 0, planned: 0 });
                const time = stats.minutes;
                const maxTime = Math.max(...projects.map(pr => tasks.filter(t => t.projectId === pr.id).reduce((acc, t) => acc + getTaskStats(t, periodStart, periodEnd).actualMinutes, 0)), 1);

                const activeProjectTasks = projectTasks.filter(t => t.status === 'pending' && !t.deleted);
                const activeCount = activeProjectTasks.length;
                const activeDuration = activeProjectTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

                return (
                  <div key={p.id} className="cursor-pointer group" onClick={() => setDrillDown({ type: 'project', id: p.id })}>
                    <div className="flex justify-between text-[11px] font-bold mb-1.5 items-start">
                      <div className="flex flex-col min-w-0">
                        <span className="text-slate-900 tracking-tight">{p.title}</span>
                        <span className="text-[9px] font-semibold text-slate-400 mt-0.5">
                          {activeCount} active tasks{activeDuration > 0 ? ` • ${formatTotalDuration(activeDuration)}` : ''}
                        </span>
                      </div>
                      <span className="text-slate-400 group-hover:text-emerald-500 transition-colors shrink-0">{formatDynamicTime(time)}</span>
                    </div>
                    <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100">
                      <motion.div initial={{width: 0}} animate={{width: `${(time / maxTime) * 100}%`}} className="h-full bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.2)]" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <TasksView 
          tasks={drillTasks}
          tags={tags}
          projects={projects}
          routines={routines}
          goals={goals}
          sortOrder={drillSortBy || (drillSubTab === 'daily' ? 'time-only' : 'custom-user')}
          onSortChange={setDrillSortBy}
          subTab={drillSubTab}
          onSubTabChange={setDrillSubTab}
          onEditTask={onEditTask}
          onEditGoal={onEditGoal}
          onEditProject={onEditProject}
          onEditRoutine={onEditRoutine}
          refreshMeta={() => {}}
          periodStart={periodStart}
          periodEnd={periodEnd}
          titleOverride="Active Tasks"
        />
      </div>
    );
  }

  return (
    <div className="space-y-1.5 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-2">
      <GoalsHub
        goals={goals}
        projects={projects}
        tasks={tasks}
        onOpen={(type, id) => setDrillDown({ type, id })}
        onAddStep={onAddStep}
      />
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-[15px] font-black text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-indigo-500" /> Life areas
          </h3>
          <div className="flex bg-slate-100 p-0.5 rounded-xl">
            {([['achievement', 'Effort'], ['time', 'Time']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setChartType(id)}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-bold transition-all ${chartType === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {activeData.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-[13px] font-semibold">Nothing logged in this period yet.</div>
        ) : (
          <>
            <div className="h-[190px] w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={activeData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={88}
                    paddingAngle={2} animationDuration={700} stroke="#ffffff" strokeWidth={2} labelLine={false}
                    onClick={(e: any) => { const tag = tags.find(t => t.name === e?.name); if (tag) setDrillDown({ type: 'tag', id: tag.id }); }}>
                    {activeData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} className="cursor-pointer outline-none" />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 20px -5px rgb(0 0 0 / 0.15)', fontSize: '13px', fontWeight: 'bold' }}
                    formatter={(value: any, name: any) => [chartType === 'time' ? formatDynamicTime(value) : `${Math.round(value * 100) / 100} logs`, name]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
                <span className="text-[12px] font-bold text-slate-400">
                  {timeRange === 'today' ? 'Today' : timeRange === 'yesterday' ? 'Yesterday' : timeRange === 'week' ? 'This week' : timeRange === 'month' ? 'This month' : timeRange === 'year' ? 'This year' : 'Custom'}
                </span>
                <span className="text-xl font-black text-slate-900 leading-tight">
                  {chartType === 'time' ? formatDynamicTime(totalValue) : (Math.round(totalValue * 100) / 100).toFixed(2).replace(/\.00$/, '')}
                </span>
                <span className="text-[12px] font-semibold text-slate-400">{chartType === 'time' ? 'spent' : Math.round(totalValue * 100) / 100 === 1 ? 'log' : 'logs'}</span>
              </div>
            </div>

            {/* Ranked areas: tap to see tasks */}
            <div className="mt-2 space-y-1">
              {(showAllAreas ? activeData : activeData.slice(0, 5)).map((d, i) => {
                const tag = tags.find(t => t.name === d.name);
                const percent = totalValue > 0 ? (d.value / totalValue) * 100 : 0;
                const top = activeData[0]?.value || 1;
                const rv = Math.round(d.value * 100) / 100;
                const shown = chartType === 'time' ? formatDynamicTime(d.value) : `${rv} ${rv === 1 ? 'log' : 'logs'}`;
                return (
                  <button key={d.name} onClick={() => tag && setDrillDown({ type: 'tag', id: tag.id })}
                    className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl active:bg-slate-50 text-left">
                    <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${d.color}1f` }}>
                      <DynamicIcon name={tag?.icon || 'Tag'} size={16} color={d.color} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[14px] font-bold text-slate-800 truncate">{i === 0 && <span className="text-amber-500 mr-1">★</span>}{d.name}</span>
                        <span className="text-[13px] font-black text-slate-700 shrink-0">{shown} <span className="text-slate-400 font-semibold">· {Math.round(percent)}%</span></span>
                      </span>
                      <span className="block h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(3, (d.value / top) * 100)}%`, backgroundColor: d.color, transition: 'width .6s ease' }} />
                      </span>
                    </span>
                  </button>
                );
              })}
              {activeData.length > 5 && (
                <button onClick={() => setShowAllAreas(v => !v)} className="w-full text-[13px] font-bold text-indigo-600 py-1.5">
                  {showAllAreas ? 'Show fewer' : `Show all ${activeData.length}`}
                </button>
              )}
            </div>
          </>
        )}

        {inactiveData.length > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-100">
            <button onClick={() => setShowUnusedAreas(v => !v)} className="w-full flex items-center justify-between text-[13px] font-bold text-slate-500 py-1">
              <span>{inactiveData.length} area{inactiveData.length === 1 ? '' : 's'} with nothing yet</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${showUnusedAreas ? 'rotate-180' : ''}`} />
            </button>
            {showUnusedAreas && (
              <div className="flex flex-wrap gap-1.5 pt-1.5">
                {inactiveData.map(d => {
                  const tag = tags.find(t => t.name === d.name);
                  return (
                    <button key={d.name} onClick={() => tag && setDrillDown({ type: 'tag', id: tag.id })}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-100 rounded-full bg-slate-50 text-[12px] font-semibold text-slate-600 active:bg-white">
                      <DynamicIcon name={tag?.icon || 'Tag'} size={12} color={d.color} />
                      {d.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Where your time goes: one card, three tabs */}
      <div className="flex bg-slate-100 p-1 rounded-2xl">
        {([['goals', 'Goals', goals.length], ['projects', 'Projects', projects.length], ['routines', 'Routines', routines.length]] as const).map(([id, label, n]) => (
          <button key={id} onClick={() => setEffortTab(id)}
            className={`flex-1 py-2 rounded-xl text-[14px] font-bold transition-all ${effortTab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
            {label} <span className="text-slate-400 font-semibold">{n}</span>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <div className={`bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm relative overflow-hidden group ${effortTab === 'goals' ? '' : 'hidden'}`}>
          <div className="absolute top-0 right-0 w-32 h-32 bg-slate-50 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity -translate-y-1/2 translate-x-1/2" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <h3 className="text-[13px] font-bold tracking-tight text-slate-450 flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5" /> Life Goals
            </h3>
            <button onClick={() => setShowGoalForm(!showGoalForm)} className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all shadow-sm">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {showGoalForm && (
            <div className="flex gap-1.5 mb-2.5 animate-in slide-in-from-top-1 relative z-10">
              <input 
                className="flex-1 bg-slate-50 border-none rounded-xl px-2 py-1 text-[14px] font-bold ring-1 ring-slate-100 focus:ring-slate-900 transition-all outline-none" 
                placeholder="New Goal..." 
                value={newGoalTitle} 
                onChange={e => setNewGoalTitle(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddGoal()}
              />
              <button onClick={handleAddGoal} className="bg-slate-900 text-white px-3 rounded-xl text-[13px] font-bold">Add</button>
            </div>
          )}
          <Reorder.Group axis="y" values={goals} onReorder={(newGoals) => {
             onGoalsReorder(newGoals);
             scheduleOrderSave('goals', newGoals, (g: any) => g.order, (id, i) => metaService.updateGoal(id, { order: i } as any));
          }} className="space-y-1.5 relative z-10 list-none">
            {goals.map(g => {
              const stats = tasks.filter(t => t.goalId === g.id || (t.projectId && projects.find(p => p.id === t.projectId)?.goalId === g.id)).reduce((acc, t) => {
                const s = getTaskStats(t, periodStart, periodEnd);
                return { minutes: acc.minutes + s.actualMinutes, planned: acc.planned + s.plannedMinutes };
              }, { minutes: 0, planned: 0 });
              
              const activeTasks = tasks.filter(t => t.status === 'pending' && !t.deleted && (t.goalId === g.id || (t.projectId && projects.find(p => p.id === t.projectId)?.goalId === g.id)));
              const activeCount = activeTasks.length;
              const activeDuration = activeTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

              return <ReorderGoalItem key={g.id} g={g} time={stats.minutes} maxGoalTime={maxGoalTime} onDrillDown={setDrillDown} activeCount={activeCount} activeDuration={activeDuration} />;
            })}
            {goals.length === 0 && <p className="text-[12px] text-slate-300 font-bold text-center py-4">No goals yet</p>}
          </Reorder.Group>

          <div className="mt-2 pt-2 border-t border-dashed border-slate-150 relative z-10 space-y-1.5 group/item cursor-pointer">
            <div className="flex justify-between text-[13px] font-bold items-start" onClick={() => setDrillDown({ type: 'goal', id: 'unallocated' })}>
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <div className="p-1 -ml-1 rounded-md mt-0.5 shrink-0 text-slate-300">
                  <HelpCircle className="w-3 h-3" />
                </div>
                <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]">
                  <span className="text-slate-600 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold">
                    Unallocated Goals
                  </span>
                  <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
                    {unallocatedGoalActiveTasks.length} active tasks{unallocatedGoalActiveDuration > 0 ? ` • ${formatTotalDuration(unallocatedGoalActiveDuration)}` : ''}
                  </span>
                </div>
              </div>
              <span className="text-slate-400 group-hover/item:text-slate-600 transition-colors text-[13px] mt-1 text-right shrink-0">
                {formatDynamicTime(unallocatedGoalTime)}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => setDrillDown({ type: 'goal', id: 'unallocated' })}>
              <motion.div initial={{width: 0}} animate={{width: `${(unallocatedGoalTime / maxGoalTime) * 100}%`}} className="h-full bg-slate-400 shadow-[0_0_8px_rgba(148,163,184,0.3)]" />
            </div>
          </div>
        </div>

        <div className={`bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm relative overflow-hidden group ${effortTab === 'projects' ? '' : 'hidden'}`}>
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity -translate-y-1/2 translate-x-1/2" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <h3 className="text-[13px] font-bold tracking-tight text-slate-450 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" /> Active Projects
            </h3>
            <button onClick={() => setShowProjectForm(!showProjectForm)} className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all shadow-sm">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {showProjectForm && (
            <div className="space-y-1.5 mb-2.5 animate-in slide-in-from-top-1 relative z-10">
              <input 
                className="w-full bg-slate-50 border-none rounded-xl px-2 py-1 text-[14px] font-bold ring-1 ring-slate-100 focus:ring-slate-900 transition-all outline-none" 
                placeholder="New Project..." 
                value={newProjectTitle} 
                onChange={e => setNewProjectTitle(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddProject()}
              />
              <div className="flex gap-1.5">
                <select 
                  className="flex-1 bg-slate-50 border-none rounded-xl px-2 py-1 text-[13px] font-bold outline-none ring-1 ring-slate-100"
                  value={newProjectGoalId}
                  onChange={e => setNewProjectGoalId(e.target.value)}
                >
                  <option value="">Link Goal?</option>
                  {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
                </select>
                <button onClick={handleAddProject} className="bg-slate-900 text-white px-2.5 py-0.5 rounded-xl text-[13px] font-bold shadow-sm">Add</button>
              </div>
            </div>
          )}
          <Reorder.Group axis="y" values={projects} onReorder={(newProjects) => {
            onProjectsReorder(newProjects);
            scheduleOrderSave('projects', newProjects, (p: any) => p.order, (id, i) => metaService.updateProject(id, { order: i } as any));
          }} className="space-y-1.5 relative z-10 list-none">
            {projects.map(p => {
              const stats = tasks.filter(t => t.projectId === p.id).reduce((acc, t) => {
                const s = getTaskStats(t, periodStart, periodEnd);
                return { minutes: acc.minutes + s.actualMinutes, planned: acc.planned + s.plannedMinutes };
              }, { minutes: 0, planned: 0 });
              
              const activeTasks = tasks.filter(t => t.status === 'pending' && !t.deleted && t.projectId === p.id);
              const activeCount = activeTasks.length;
              const activeDuration = activeTasks.reduce((sum, t) => sum + (t.duration || 0), 0);

              return <ReorderProjectItem key={p.id} p={p} time={stats.minutes} maxProjectTime={maxProjectTime} onDrillDown={setDrillDown} activeCount={activeCount} activeDuration={activeDuration} />;
            })}
             {projects.length === 0 && <p className="text-[12px] text-slate-300 font-bold text-center py-4">No projects yet</p>}
          </Reorder.Group>

          <div className="mt-2 pt-2 border-t border-dashed border-slate-150 relative z-10 space-y-1.5 group/item cursor-pointer">
            <div className="flex justify-between text-[13px] font-bold items-start" onClick={() => setDrillDown({ type: 'project', id: 'unallocated' })}>
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <div className="p-1 -ml-1 rounded-md mt-0.5 shrink-0 text-slate-300">
                  <HelpCircle className="w-3 h-3" />
                </div>
                <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]">
                  <span className="text-slate-600 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold">
                    Unallocated Projects
                  </span>
                  <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
                    {unallocatedProjectActiveTasks.length} active tasks{unallocatedProjectActiveDuration > 0 ? ` • ${formatTotalDuration(unallocatedProjectActiveDuration)}` : ''}
                  </span>
                </div>
              </div>
              <span className="text-slate-400 group-hover/item:text-slate-600 transition-colors text-[13px] mt-1 text-right shrink-0">
                {formatDynamicTime(unallocatedProjectTime)}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => setDrillDown({ type: 'project', id: 'unallocated' })}>
              <motion.div initial={{width: 0}} animate={{width: `${(unallocatedProjectTime / maxProjectTime) * 100}%`}} className="h-full bg-emerald-500/70 shadow-[0_0_8px_rgba(16,185,129,0.2)]" />
            </div>
          </div>
        </div>

        <div className={`bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm relative overflow-hidden group ${effortTab === 'routines' ? '' : 'hidden'}`}>
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity -translate-y-1/2 translate-x-1/2" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <h3 className="text-[13px] font-bold tracking-tight text-slate-450 flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5" /> Routines
            </h3>
            <button onClick={() => setShowRoutineForm(!showRoutineForm)} className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all shadow-sm">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {showRoutineForm && (
            <div className="flex gap-1.5 mb-2.5 animate-in slide-in-from-top-1 relative z-10">
              <input 
                className="flex-1 bg-slate-50 border-none rounded-xl px-2 py-1 text-[14px] font-bold ring-1 ring-slate-100 focus:ring-slate-900 transition-all outline-none" 
                placeholder="New Routine..." 
                value={newRoutineTitle} 
                onChange={e => setNewRoutineTitle(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddRoutine()}
              />
              <button onClick={handleAddRoutine} className="bg-slate-900 text-white px-2.5 py-0.5 rounded-xl text-[13px] font-bold">Add</button>
            </div>
          )}
          <Reorder.Group axis="y" values={routines} onReorder={(newRoutines) => {
            onRoutinesReorder(newRoutines);
            scheduleOrderSave('routines', newRoutines, (r: any) => r.order, (id, i) => routineService.updateRoutine(id, { order: i } as any));
          }} className="space-y-1.5 relative z-10 list-none">
            {routines.map(r => {
              const stats = tasks.filter(t => t.routineId === r.id).reduce((acc, t) => {
                const s = getTaskStats(t, periodStart, periodEnd);
                return { minutes: acc.minutes + s.actualMinutes, planned: acc.planned + s.plannedMinutes };
              }, { minutes: 0, planned: 0 });
              
              const activeTasks = tasks.filter(t => t.status === 'pending' && !t.deleted && t.routineId === r.id);
              const activeCount = activeTasks.length;
              const activeDuration = activeTasks.reduce((sum, t) => sum + (t.duration || 0), 0);
              const completionIndex = calculateRoutineCompletionIndex(r.id, tasks);

              return <ReorderRoutineItem key={r.id} r={r} time={stats.minutes} maxRoutineTime={maxRoutineTime} onDrillDown={setDrillDown} activeCount={activeCount} activeDuration={activeDuration} completionIndex={completionIndex} />;
            })}
             {routines.length === 0 && <p className="text-[12px] text-slate-300 font-bold text-center py-4">No routines yet</p>}
          </Reorder.Group>

          <div className="mt-2 pt-2 border-t border-dashed border-slate-150 relative z-10 space-y-1.5 group/item cursor-pointer">
            <div className="flex justify-between text-[13px] font-bold items-start" onClick={() => setDrillDown({ type: 'routine', id: 'unallocated' })}>
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <div className="p-1 -ml-1 rounded-md mt-0.5 shrink-0 text-slate-300">
                  <HelpCircle className="w-3 h-3" />
                </div>
                <div className="flex flex-col min-w-0 md:max-w-md max-w-[190px]">
                  <span className="text-slate-600 truncate tracking-tight group-hover/item:text-slate-900 transition-colors font-bold flex items-center gap-1">
                    <span className="truncate">Unallocated Routines</span>
                    {(() => {
                      const unallocIdx = calculateRoutineCompletionIndex(null, tasks);
                      if (unallocIdx === null) return null;
                      return (
                        <span className="text-[12px] font-extrabold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200/50 shrink-0" title="Aggregate Completion Index">
                          ({Number(unallocIdx.toFixed(2))})
                        </span>
                      );
                    })()}
                  </span>
                  <span className="text-[12px] font-semibold text-slate-400 mt-0.5">
                    {unallocatedRoutineActiveTasks.length} active tasks{unallocatedRoutineActiveDuration > 0 ? ` • ${formatTotalDuration(unallocatedRoutineActiveDuration)}` : ''}
                  </span>
                </div>
              </div>
              <span className="text-slate-400 group-hover/item:text-slate-600 transition-colors text-[13px] mt-1 text-right shrink-0">
                {formatDynamicTime(unallocatedRoutineTime)}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-50 rounded-full overflow-hidden ring-1 ring-slate-100/50" onClick={() => setDrillDown({ type: 'routine', id: 'unallocated' })}>
              <motion.div initial={{width: 0}} animate={{width: `${(unallocatedRoutineTime / maxRoutineTime) * 100}%`}} className="h-full bg-blue-500/70 shadow-[0_0_8px_rgba(59,130,246,0.2)]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});


const PendingTaskItem = React.memo(({

  task,
  tags,
  subTab,
  onEditTask,
  last7Days,
  isDailyTask,
  formatDuration,
  tasks,
  isReordering = false
}: {
  task: Task;
  tags: Tag[];
  key?: string;
  subTab: string;
  onEditTask: (task: Task) => void;
  last7Days: Date[];
  isDailyTask: (t: Task) => boolean;
  formatDuration: (mins: number) => string;
  tasks?: Task[];
  isReordering?: boolean;
}) => {
  const addedDate = safeDate(task.createdAt) || new Date();
  const dueDate = safeDate(task.dueDate) || null;
  const isDaily = task.type === TaskType.RECURRING && isDailyTask(task) && (subTab === 'daily' || subTab === 'all');

  const [isCalendarOpen, setIsCalendarOpen] = React.useState(false);
  const [currentMonth, setCurrentMonth] = React.useState<Date>(new Date());
  const [editingDateKey, setEditingDateKey] = React.useState<string | null>(null);
  const [tempValue, setTempValue] = React.useState<string>("");

  const [isNotepadOpen, setIsNotepadOpen] = React.useState(false);
  const [notesVal, setNotesVal] = React.useState(task.notes || "");
  const [timestampedNotes, setTimestampedNotes] = React.useState<TimestampedNote[]>(task.timestampedNotes || []);
  const [newNoteContent, setNewNoteContent] = React.useState("");

  React.useEffect(() => {
    setNotesVal(task.notes || "");
  }, [task.notes]);

  React.useEffect(() => {
    setTimestampedNotes(task.timestampedNotes || []);
  }, [task.timestampedNotes]);

  const handleAddTimestampedNote = async () => {
    if (!newNoteContent.trim()) return;
    const newNote: TimestampedNote = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11),
      content: newNoteContent.trim(),
      createdAt: new Date().toISOString()
    };
    const updated = [newNote, ...timestampedNotes];
    setTimestampedNotes(updated);
    setNewNoteContent("");
    await taskService.updateTask(task.id, { timestampedNotes: updated });
  };

  const handleDeleteTimestampedNote = async (id: string) => {
    const updated = timestampedNotes.filter(n => n.id !== id);
    setTimestampedNotes(updated);
    await taskService.updateTask(task.id, { timestampedNotes: updated });
  };

  const [isEditingDueDate, setIsEditingDueDate] = React.useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = React.useState(false);
  const [dueEditDate, setDueEditDate] = React.useState(() => {
    const d = safeDate(task.dueDate);
    return format(d || new Date(), 'yyyy-MM-dd');
  });
  const [dueEditTime, setDueEditTime] = React.useState(() => {
    const d = safeDate(task.dueDate);
    return format(d || new Date(), 'HH:mm');
  });

  React.useEffect(() => {
    const d = safeDate(task.dueDate);
    if (d) {
      setDueEditDate(format(d, 'yyyy-MM-dd'));
      setDueEditTime(format(d, 'HH:mm'));
    }
  }, [task.dueDate]);

  const [showCompletionPrompt, setShowCompletionPrompt] = React.useState(false);
  const [completionTags, setCompletionTags] = React.useState<string[]>(task.tags || []);

  React.useEffect(() => {
    setCompletionTags(task.tags || []);
  }, [task.tags]);

  const handleCloseNotepad = async () => {
    setIsNotepadOpen(false);
    await taskService.updateTask(task.id, { 
      notes: notesVal,
      timestampedNotes: timestampedNotes
    });
  };

  React.useEffect(() => {
    if (isCalendarOpen || isNotepadOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isCalendarOpen, isNotepadOpen]);

  const generateCalendarDays = (monthDate: Date) => {
    const monthStart = startOfMonth(monthDate);
    const startOfCalendar = startOfWeek(monthStart, { weekStartsOn: 0 });
    const days: Date[] = [];
    let currentDay = startOfCalendar;
    for (let i = 0; i < 42; i++) {
      days.push(currentDay);
      currentDay = addDays(currentDay, 1);
    }
    return days;
  };

  const getPastelConfig = (dDate: Date | null) => {
    if (!dDate) {
      return {
        cardBg: 'bg-white',
        hoverBg: 'hover:bg-slate-50/70',
        dailyRowBg: 'bg-slate-50/40 hover:bg-slate-50/80',
        badgeText: 'text-slate-500 font-extrabold',
        badgeBg: 'bg-slate-100/85 border-slate-200/50',
        badgeIconColor: '#64748b'
      };
    }
    const now = new Date();
    if (dDate < now) {
      return {
        cardBg: 'bg-rose-50/70',
        hoverBg: 'hover:bg-rose-100/50',
        dailyRowBg: 'bg-rose-100/30 hover:bg-rose-100/50',
        badgeText: 'text-rose-700 font-extrabold',
        badgeBg: 'bg-rose-100/60 border-rose-200/60',
        badgeIconColor: '#be123c'
      };
    }
    const oneWeek = 7 * 24 * 60 * 60 * 1000;
    if (dDate.getTime() - now.getTime() <= oneWeek) {
      return {
        cardBg: 'bg-emerald-50/60',
        hoverBg: 'hover:bg-emerald-100/50',
        dailyRowBg: 'bg-emerald-100/20 hover:bg-emerald-100/40',
        badgeText: 'text-emerald-700 font-extrabold',
        badgeBg: 'bg-emerald-100/60 border-emerald-200/60',
        badgeIconColor: '#047857'
      };
    }
    return {
      cardBg: 'bg-blue-50/60',
      hoverBg: 'hover:bg-blue-100/50',
      dailyRowBg: 'bg-blue-100/20 hover:bg-blue-100/40',
      badgeText: 'text-blue-700 font-extrabold',
      badgeBg: 'bg-blue-100/60 border-blue-200/60',
      badgeIconColor: '#1d4ed8'
    };
  };

  const pastel = getPastelConfig(dueDate);

  const importanceInfo = calculateImportance(task, tasks);

  const metaItems = [
    {
      id: 'importance',
      node: (() => {
        const pLogo = getPriorityLogoDetails(task.priority);
        const PriIcon = pLogo.Icon;
        return (
          <div className="flex items-center gap-1 shrink-0">
            <span 
              className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 text-[9px] font-black ${importanceInfo.text} ${importanceInfo.bg} ${importanceInfo.border} shadow-2xs select-none`}
              title={`Importance Score: ${importanceInfo.score} (${importanceInfo.label})`}
            >
              {importanceInfo.score}
            </span>
            <span 
              className={`w-5 h-5 rounded-sm border flex items-center justify-center shrink-0 ${pLogo.color} shadow-2xs select-none`}
              title={`Priority: ${pLogo.label}`}
            >
              <PriIcon className="w-3.5 h-3.5" style={{ color: pLogo.iconColor }} strokeWidth={3} />
            </span>
          </div>
        );
      })()
    },
    ...(task.duration ? [{
      id: 'duration',
      node: (
        <span className="text-sky-55 font-extrabold flex items-center gap-0.5 bg-sky-50/20 px-0.5 min-[375px]:px-1 py-0.5 border border-sky-100/25 shrink-0 text-[7px] xs:text-[7.5px] sm:text-[8px]">
          <Clock className="w-2 h-2 text-sky-450" />
          {formatDuration(task.duration)}
        </span>
      )
    }] : []),
    ...(task.type === TaskType.RECURRING ? [{
      id: 'recurrence',
      node: (
        <span className="text-amber-650 font-black flex items-center gap-0.5 bg-amber-50/25 px-0.5 min-[375px]:px-1 py-0.5 border border-amber-100/25 shrink-0 text-[7px] xs:text-[7.5px] sm:text-[8px]">
          <Repeat className="w-2 h-2 text-amber-500" />
          {getShortRecurrenceString(task)}
        </span>
      )
    }] : []),
    ...(task.type === TaskType.RECURRING ? (() => {
      const completionIndex = calculateCompletionIndex(task, tasks || []);
      const frequencyVal = calculateTaskFrequency(task, tasks || []);
      if (completionIndex === null && frequencyVal === null) return [];
      const formattedVal = completionIndex !== null ? Number(completionIndex.toFixed(2)).toString() : '';
      return [{
        id: 'completion-index',
        node: (
          <div className="flex items-center gap-0.5 shrink-0">
            {formattedVal && (
              <span className="text-emerald-750 font-extrabold flex items-center bg-emerald-50/25 px-0.5 min-[375px]:px-1 py-0.5 border border-emerald-100/25 text-[7px] xs:text-[7.5px] sm:text-[8px]" title="Completion Index">
                {formattedVal}
              </span>
            )}
            {frequencyVal && (
              <span className="text-blue-700 font-extrabold flex items-center bg-blue-50/25 px-0.5 min-[375px]:px-1 py-0.5 border border-blue-100/25 text-[7px] xs:text-[7.5px] sm:text-[8px]" title="Frequency">
                {frequencyVal}
              </span>
            )}
          </div>
        )
      }];
    })() : []),
    ...task.tags
      .filter((t) => tags.some(tg => tg.name === t))
      .map((t) => {
        const tag = tags.find(tg => tg.name === t);
        return {
          id: `tag-${t}`,
          node: (
            <span 
              key={t}
              className="flex items-center justify-center p-0.5 border shrink-0"
              style={{ backgroundColor: `${tag?.color || '#94a3b8'}0c`, borderColor: `${tag?.color || '#94a3b8'}20` }}
              title={`Area: ${tag?.name || t}`}
            >
              <DynamicIcon name={tag?.icon || 'Tag'} size={9} color={tag?.color || '#94a3b8'} />
            </span>
          )
        };
      })
  ];

  return (
    <div className={`relative ${pastel.cardBg} rounded-none flex flex-col ${isReordering ? 'border-none' : 'border-b border-slate-100 last:border-b-0'} transition-colors duration-150`}>
      <div className="relative overflow-hidden w-full">
        <motion.div 
          drag={(isReordering || subTab === 'count') ? undefined : "x"}
          dragConstraints={{ left: 0, right: 0 }}
          onDragEnd={(e, info) => {
            if (isReordering || subTab === 'count') return;
            if (info.offset.x > 120) {
              if (!isDaily) {
                hapticSuccess();
                if (task.type === TaskType.ONE_TIME) {
                  setShowCompletionPrompt(true);
                } else {
                  taskService.completeTask(task.id, task);
                }
              }
            }
            else if (info.offset.x < -120) {
              // Swipe left = snooze to tomorrow (same time). Delete lives in the task editor.
              const base = toDateSafe(task.dueDate) || new Date();
              const next = new Date(Math.max(base.getTime(), Date.now()));
              next.setDate(next.getDate() + 1);
              if (!task.dueDate) next.setHours(9, 0, 0, 0);
              hapticThud();
              taskService.updateTask(task.id, { dueDate: next });
            }
          }}
          layout={isReordering ? false : true}
          className={`group px-3 py-1.5 flex flex-col items-start justify-center gap-y-0.5 relative z-10 cursor-pointer select-none border-l-[3px] w-full min-h-[34px] ${
            task.priority === TaskPriority.URGENT ? 'border-l-rose-500' : 'border-l-transparent'
          } bg-transparent ${pastel.hoverBg} transition-colors`}
          onClick={() => onEditTask(task)}
        >
          <div className="w-full flex flex-col items-start justify-center gap-y-0.5">
            <div className="flex items-center justify-between gap-2.5 w-full min-w-0 font-medium">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  disabled={isDaily}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isDaily) {
                      hapticSuccess();
                      if (task.type === TaskType.ONE_TIME) {
                        setShowCompletionPrompt(true);
                      } else {
                        taskService.completeTask(task.id, task);
                      }
                    }
                  }}
                  className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 transition-all ${
                    isDaily 
                      ? "bg-slate-50 border-slate-200 cursor-not-allowed text-slate-300"
                      : "border-slate-200 bg-white/70 hover:border-slate-350 hover:bg-white cursor-pointer"
                  }`}
                  title={isDaily ? "Daily Recurring Task (Track values directly below)" : "Complete Task"}
                >
                  {!isDaily ? (
                     <Check className="w-2.5 h-2.5 text-slate-850 opacity-0 group-hover:opacity-30 hover:!opacity-100 transition-opacity" strokeWidth={3} />
                  ) : (
                    <Check className="w-2.5 h-2.5 text-slate-300 opacity-60" strokeWidth={3} />
                  )}
                </button>

                {/* Notepad Toggle Button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsNotepadOpen(true);
                  }}
                  className={`w-4 h-4 hover:bg-amber-100/70 hover:border-amber-400 border rounded-sm flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                    task.notes ? 'text-amber-600 bg-amber-50 border-amber-300' : 'text-slate-400 bg-white/70 border-slate-200/60 hover:bg-white'
                  }`}
                  title={task.notes ? "View/Update Notes (Has content)" : "Add Task notes/updates"}
                >
                  <LucideIcons.FileText className="w-2.5 h-2.5" strokeWidth={2.5} />
                </button>

                <p className="text-[11.5px] font-bold text-slate-750 py-0.5 truncate flex-shrink-1" title={task.title}>{task.title}</p>
              </div>
              
              {/* Right-aligned metadata dates (added date & due date) */}
              <div className="flex items-center gap-1 shrink-0 select-none">
                <span className="text-[7.5px] font-extrabold text-slate-400 flex items-center gap-0.5 bg-white/70 border border-slate-200/40 px-1.5 py-0.5" title={`Added: ${format(addedDate, 'MMM d, yyyy')}`}>
                  <Plus className="w-1.5 h-1.5 text-slate-400" strokeWidth={4} />
                  {format(addedDate, 'MMM d')}
                </span>
                
                {isEditingDueDate ? (
                  <div 
                    className="flex items-center gap-1 bg-white border border-slate-200 shadow-md p-1 rounded-sm z-30"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input 
                      type="date"
                      className="text-[9px] border border-slate-200 px-1 py-0.5 outline-none rounded-sm font-bold bg-slate-50 text-slate-800"
                      value={dueEditDate}
                      onChange={(e) => setDueEditDate(e.target.value)}
                    />
                    <input 
                      type="time"
                      className="text-[9px] border border-slate-200 px-1 py-0.5 outline-none rounded-sm font-bold bg-slate-50 text-slate-800 w-[55px]"
                      value={dueEditTime}
                      onChange={(e) => setDueEditTime(e.target.value)}
                    />
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (dueEditDate) {
                          const [y, m, d] = dueEditDate.split('-').map(Number);
                          const [hr, min] = (dueEditTime || '09:00').split(':').map(Number);
                          const refDate = new Date(y, m - 1, d, hr, min);
                          await taskService.updateTask(task.id, { dueDate: refDate });
                        }
                        setIsEditingDueDate(false);
                      }}
                      className="p-1 hover:bg-emerald-50 rounded text-emerald-600 transition-colors"
                      title="Save due date"
                    >
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    </button>
                    {dueDate && (
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          await taskService.updateTask(task.id, { dueDate: null });
                          setIsEditingDueDate(false);
                        }}
                        className="p-1 hover:bg-rose-50 rounded text-rose-500 transition-colors"
                        title="Remove due date"
                      >
                        <Trash2 className="w-2.5 h-2.5" strokeWidth={3} />
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const d = safeDate(task.dueDate);
                        setDueEditDate(format(d || new Date(), 'yyyy-MM-dd'));
                        setDueEditTime(format(d || new Date(), 'HH:mm'));
                        setIsEditingDueDate(false);
                      }}
                      className="p-1 hover:bg-slate-100 rounded text-slate-400 transition-colors"
                      title="Cancel"
                    >
                      <LucideIcons.X className="w-2.5 h-2.5" strokeWidth={3} />
                    </button>
                  </div>
                ) : dueDate ? (
                  <span 
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsEditingDueDate(true);
                    }}
                    className={`flex items-center gap-0.5 px-1.5 py-0.5 border text-[7.5px] ${pastel.badgeText} ${pastel.badgeBg} cursor-pointer hover:brightness-95 active:scale-95 transition-all`} 
                    title="Click to edit Due Date and Time"
                  >
                    <Calendar className="w-1.5 h-1.5" style={{ color: pastel.badgeIconColor }} />
                    <span>{format(dueDate, 'MMM d')}</span>
                    <span className="font-normal opacity-85">@{format(dueDate, 'HH:mm')}</span>
                  </span>
                ) : (
                  <span 
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsEditingDueDate(true);
                    }}
                    className="flex items-center gap-0.5 px-1.5 py-0.5 border text-[7.5px] font-bold text-slate-400 bg-white/70 border-slate-200/40 cursor-pointer opacity-40 hover:opacity-100 hover:border-slate-300 hover:bg-white active:scale-95 transition-all" 
                    title="Click to add Due Date and Time"
                  >
                    <Calendar className="w-1.5 h-1.5 text-slate-400" />
                    <span>Set Due</span>
                  </span>
                )}
              </div>
            </div>

            <div className={`flex ${subTab === 'count' ? 'flex-nowrap' : 'flex-wrap'} items-center gap-1.5 text-[7px] xs:text-[7.5px] md:text-[8px] font-bold text-slate-400 select-none w-full mt-1`}>
              <button
                onClick={async (e) => {
                  e.stopPropagation();
                  await taskService.duplicateTask(task);
                }}
                className="w-4 h-4 rounded-sm border border-slate-200/60 bg-white/70 hover:border-slate-350 hover:bg-white flex items-center justify-center shrink-0 transition-all cursor-pointer text-slate-400 hover:text-slate-600"
                title="Duplicate/Clone Task"
              >
                <Copy className="w-2 h-2" strokeWidth={3} />
              </button>
              <button
                onClick={async (e) => {
                  e.stopPropagation();
                  if (isConfirmingDelete) {
                    await taskService.deleteTask(task.id);
                    setIsConfirmingDelete(false);
                  } else {
                    setIsConfirmingDelete(true);
                    setTimeout(() => setIsConfirmingDelete(false), 3000);
                  }
                }}
                className={`h-4 rounded-sm border flex items-center justify-center shrink-0 transition-all cursor-pointer font-bold ${
                  isConfirmingDelete 
                    ? "border-rose-500 bg-rose-500 text-white px-1.5 animate-pulse" 
                    : "w-4 border-rose-200/50 bg-rose-50/50 text-rose-500 hover:border-rose-350 hover:bg-rose-100/80"
                }`}
                title={isConfirmingDelete ? "Click again to confirm delete" : "Delete Task"}
              >
                {isConfirmingDelete ? (
                  <span className="text-[7.5px] uppercase font-black tracking-tight">Sure?</span>
                ) : (
                  <Trash2 className="w-2.5 h-2.5" strokeWidth={3} />
                )}
              </button>
              <div className={`flex items-center gap-1 flex-1 min-w-0 ${subTab === 'count' ? 'flex-nowrap overflow-x-auto scrollbar-hide' : 'flex-wrap'}`}>
                {metaItems.map(item => (
                  <div key={item.id} className="shrink-0">{item.node}</div>
                ))}
              </div>
{subTab === 'count' && (
            <div className="flex items-center gap-0.5 shrink-0 ml-auto" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const dateKey = format(new Date(), 'yyyy-MM-dd');
                  const val = task.history?.[dateKey] || 0;
                  const step = task.trackingType === 'time log' ? 5 : 1;
                  await taskService.updateTaskHistory(task.id, dateKey, Math.max(0, val - step), task);
                }}
                className="w-7 h-7 border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 border-dashed text-slate-500 rounded-lg font-bold text-sm flex items-center justify-center transition-all active:scale-90 hover:scale-105 active:bg-rose-100 select-none cursor-pointer"
                title={task.trackingType === 'time log' ? "Decrease Duration (-5m)" : "Decrease Count"}
              >
                —
              </button>
              <div 
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCalendarOpen(true);
                  setCurrentMonth(new Date());
                }}
                className="w-[40px] text-center flex flex-col justify-center select-none bg-slate-50 border border-slate-150 py-1 rounded-lg hover:bg-slate-100 hover:border-slate-350 hover:shadow-xs transition-all cursor-pointer active:scale-95 group/today"
                title="Click to view/edit monthly log history"
              >
                <span className="text-[7.5px] font-black text-slate-400 group-hover/today:text-slate-600 uppercase tracking-wider block leading-none mb-0.5">Today</span>
                <span className="text-[12px] font-black text-slate-800 group-hover/today:text-slate-950 leading-none">
                  {(() => {
                    const trackingVal = task.history?.[format(new Date(), 'yyyy-MM-dd')] || 0;
                    if (task.trackingType === 'time log') {
                      return `${trackingVal}m`;
                    }
                    return trackingVal;
                  })()}
                </span>
              </div>
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const dateKey = format(new Date(), 'yyyy-MM-dd');
                  const val = task.history?.[dateKey] || 0;
                  const step = task.trackingType === 'time log' ? 5 : 1;
                  await taskService.updateTaskHistory(task.id, dateKey, val + step, task);
                }}
                className="w-7 h-7 border border-slate-200 bg-white hover:bg-emerald-50 hover:text-emerald-600 border-dashed text-slate-500 rounded-lg font-bold text-sm flex items-center justify-center transition-all active:scale-90 hover:scale-105 active:bg-emerald-100 select-none cursor-pointer"
                title={task.trackingType === 'time log' ? "Increase Duration (+5m)" : "Increase Count"}
              >
                +
              </button>
            </div>
          )}
            </div>
          </div>

        </motion.div>
      </div>

      {isDaily && (
        <div 
          onClick={() => {
            setIsCalendarOpen(true);
            setCurrentMonth(new Date());
          }}
          className={`h-[34px] px-3 ${pastel.dailyRowBg} border-t border-slate-100/60 flex items-center justify-between gap-1 overflow-x-auto scrollbar-hide relative z-20 cursor-pointer transition-colors`}
          title="Click to view Montly History"
        >
          <div className="flex-1 flex items-center justify-between gap-1 py-0.5 select-none">
            {last7Days.map((day, i) => {
              const dateKey = format(day, 'yyyy-MM-dd');
              const val = task.history?.[dateKey] || 0;
              const isToday = isSameDay(day, new Date());
              const trackingType = task.trackingType || 'tick';

              return (
                <div key={i} className="flex items-center gap-1 bg-white/85 px-1 py-0.5 border border-slate-100 rounded-none shrink-0 min-w-[38px] sm:min-w-[45px] justify-center h-[21px] transition-all hover:bg-white">
                  <span className={`text-[7px] font-black tracking-tighter ${isToday ? 'text-sky-500 underline text-[8px]' : 'text-slate-400'}`}>
                    {format(day, 'eee').substring(0, 2)}
                  </span>
                  {trackingType === 'tick' ? (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        taskService.updateTaskHistory(task.id, dateKey, val ? 0 : 1, task);
                      }}
                      className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center transition-all cursor-pointer ${
                        val > 0 ? 'bg-slate-500 border-slate-500 shadow-sm' : 'bg-white border-slate-100 hover:border-slate-250'
                      }`}
                    >
                      {val > 0 && <Check className="w-2.5 h-2.5 text-white" strokeWidth={5} />}
                    </button>
                  ) : (
                    <input 
                      type="number"
                      className={`w-[22px] h-3.5 rounded-none border text-[8px] font-black text-center outline-none transition-all ${
                        val > 0 ? 'bg-slate-50 border-slate-100 text-slate-600' : 'bg-white border-slate-100 focus:border-slate-200'
                      }`}
                      value={val || ''}
                      placeholder={trackingType === 'time log' ? 'm' : '0'}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        taskService.updateTaskHistory(task.id, dateKey, Math.max(0, parseInt(e.target.value) || 0), task);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsCalendarOpen(true);
              setCurrentMonth(new Date());
            }}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100/50 rounded-sm shrink-0 transition-all ml-1 cursor-pointer"
            title="Open Month History Calendar"
          >
            <Calendar className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Monthly Interactive Calendar Modal Overlay */}
      <AnimatePresence>
        {isCalendarOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs cursor-pointer" 
              onClick={() => setIsCalendarOpen(false)}
            />
            
            {/* Modal Container */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white border border-slate-150 shadow-2xl relative z-10 w-full max-w-sm overflow-hidden flex flex-col rounded-none"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Slate accent header bar */}
              <div className="h-1 bg-slate-800" />
              
              {/* Top Row Title */}
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <div className="min-w-0">
                  <span className="text-[9px] font-black tracking-wider text-slate-400 uppercase">Interactive Log Chart</span>
                  <h3 className="text-xs font-black text-slate-800 truncate" title={task.title}>{task.title}</h3>
                </div>
                <button 
                  onClick={() => setIsCalendarOpen(false)}
                  className="text-slate-400 hover:text-slate-700 w-6 h-6 flex items-center justify-center text-xs font-bold rounded-none border border-slate-100 hover:bg-slate-50 transition-colors"
                >
                  ✕
                </button>
              </div>

              {/* Navigation Bar for Months */}
              <div className="p-3 bg-slate-50/50 border-b border-slate-100 flex items-center justify-between">
                <button 
                  type="button"
                  onClick={() => setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                  className="p-1 px-2.5 rounded-none border border-slate-200 bg-white hover:bg-slate-100 font-bold text-[10px] text-slate-600 transition-all shrink-0 cursor-pointer"
                >
                  ← Prev
                </button>
                <span className="text-xs font-black text-slate-800 tracking-tight">
                  {format(currentMonth, 'MMMM yyyy')}
                </span>
                <button 
                  type="button"
                  onClick={() => setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                  className="p-1 px-2.5 rounded-none border border-slate-200 bg-white hover:bg-slate-100 font-bold text-[10px] text-slate-605 transition-all shrink-0 cursor-pointer"
                >
                  Next →
                </button>
              </div>

              {/* Grid Wrapper */}
              <div className="p-4 space-y-3 flex-1 overflow-y-auto max-h-[380px] bg-white">
                {/* Days abbreviations header group */}
                <div className="grid grid-cols-7 gap-1 text-center">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(dayName => (
                    <span key={dayName} className="text-[9px] font-black text-slate-450 select-none uppercase">
                      {dayName}
                    </span>
                  ))}
                </div>

                {/* Day block layout */}
                <div className="grid grid-cols-7 gap-1">
                  {generateCalendarDays(currentMonth).map((day, idx) => {
                    const dateKey = format(day, 'yyyy-MM-dd');
                    const val = task.history?.[dateKey] || 0;
                    const isToday = isSameDay(day, new Date());
                    const isCurrentMonthDay = isSameDay(startOfMonth(day), startOfMonth(currentMonth));
                    const isEditing = editingDateKey === dateKey;
                    const trackingType = task.trackingType || 'tick';

                    return (
                      <div 
                        key={idx}
                        onClick={() => {
                          if (trackingType === 'tick') {
                            taskService.updateTaskHistory(task.id, dateKey, val ? 0 : 1, task);
                          } else {
                            setEditingDateKey(dateKey);
                            setTempValue(val ? String(val) : "");
                          }
                        }}
                        className={`aspect-square rounded-none border flex flex-col justify-between p-1.5 relative cursor-pointer group transition-all ${
                          isCurrentMonthDay 
                            ? isToday 
                              ? 'bg-slate-50 border-slate-900 ring-1 ring-slate-900/10'
                              : 'bg-white border-slate-100 hover:border-slate-300'
                            : 'bg-slate-50/40 border-slate-100/30 text-slate-300'
                        }`}
                      >
                        {/* Numerical day code */}
                        <span className={`text-[9px] font-bold ${
                          !isCurrentMonthDay 
                            ? 'text-slate-300' 
                            : isToday 
                              ? 'text-slate-900 font-black' 
                              : 'text-slate-500'
                        }`}>
                          {format(day, 'd')}
                        </span>

                        {/* Node value representing target item */}
                        <div className="flex-1 flex items-center justify-center min-w-0" onClick={(e) => trackingType !== 'tick' && isEditing && e.stopPropagation()}>
                          {isEditing ? (
                            <input
                              type="number"
                              autoFocus
                              className="w-full text-center text-[10px] sm:text-xs font-black h-5 bg-sky-50 border border-sky-200 rounded-none outline-none focus:border-sky-505 px-0.5"
                              value={tempValue}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setTempValue(e.target.value)}
                              onBlur={() => {
                                const parsed = parseInt(tempValue, 10);
                                taskService.updateTaskHistory(task.id, dateKey, isNaN(parsed) || parsed < 0 ? 0 : parsed, task);
                                setEditingDateKey(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const parsed = parseInt(tempValue, 10);
                                  taskService.updateTaskHistory(task.id, dateKey, isNaN(parsed) || parsed < 0 ? 0 : parsed, task);
                                  setEditingDateKey(null);
                                } else if (e.key === 'Escape') {
                                  setEditingDateKey(null);
                                }
                              }}
                            />
                          ) : (
                            <div className="select-none">
                              {trackingType === 'tick' ? (
                                val > 0 ? (
                                  <div className="w-4 h-4 bg-slate-800 rounded-full flex items-center justify-center text-white scale-110 shadow-xs transition-transform group-hover:scale-120">
                                    <Check className="w-2.5 h-2.5" strokeWidth={5} />
                                  </div>
                                ) : (
                                  <div className="w-3.5 h-3.5 rounded-full border border-dashed border-slate-150 group-hover:border-slate-300 transition-colors" />
                                )
                              ) : (
                                val > 0 ? (
                                  <span className={`text-[8px] font-black px-1 py-0.5 rounded-none shrink-0 min-w-[20px] text-center ${
                                    trackingType === 'time log' ? 'bg-sky-50 text-sky-600 border border-sky-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                                  }`}>
                                    {val}{trackingType === 'time log' ? 'm' : ''}
                                  </span>
                                ) : (
                                  <span className="text-[8px] font-bold text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity">
                                    +
                                  </span>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Standard status details footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[9px] font-bold text-slate-400">
                <span>Metric: {task.trackingType || 'tick'}</span>
                <span>Click cell to logging / toggle</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dynamic Notepad Modal Overlay */}
      <AnimatePresence>
        {isNotepadOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs cursor-pointer" 
              onClick={handleCloseNotepad}
            />
            
            {/* Modal Container */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white border border-slate-150 shadow-2xl relative z-50 w-full max-w-md overflow-hidden flex flex-col rounded-none"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Slate accent header bar */}
              <div className="h-1 bg-amber-500" />
              
              {/* Top Row Title */}
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <div className="min-w-0">
                  <span className="text-[9px] font-black tracking-wider text-slate-450 uppercase block">Updates & Notes Notepad</span>
                  <h3 className="text-xs font-black text-slate-800 truncate" title={task.title}>{task.title}</h3>
                </div>
                <button 
                  onClick={handleCloseNotepad}
                  className="text-slate-400 hover:text-slate-705 w-6 h-6 flex items-center justify-center text-xs font-bold rounded-none border border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Scrollable Content Area */}
              <div className="p-4 bg-white flex-1 overflow-y-auto max-h-[60vh] space-y-4">
                {/* Master Note Section */}
                <div>
                  <span className="text-[9px] font-black tracking-wider text-slate-400 uppercase block mb-1.5">Master Note (Persistent)</span>
                  <textarea
                    value={notesVal}
                    onChange={(e) => setNotesVal(e.target.value)}
                    placeholder="Record core guidelines, persistent details, or general notes..."
                    className="w-full h-24 text-xs font-mono p-3 bg-slate-50 border border-slate-150 rounded-none focus:outline-none focus:border-slate-300 text-slate-800 resize-none font-medium leading-relaxed"
                    autoFocus
                  />
                </div>

                {/* Timestamped Updates Section */}
                <div className="border-t border-slate-100 pt-4">
                  <span className="text-[9px] font-black tracking-wider text-slate-400 uppercase block mb-1.5">Timestamped Log Updates</span>
                  
                  {/* Add New Update Box */}
                  <div className="flex gap-2 mb-3">
                    <input
                      type="text"
                      value={newNoteContent}
                      onChange={(e) => setNewNoteContent(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTimestampedNote();
                        }
                      }}
                      placeholder="Add a progress update, block, or event log..."
                      className="flex-1 text-xs font-mono px-3 py-2 bg-slate-50 border border-slate-150 rounded-none focus:outline-none focus:border-slate-300 text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={handleAddTimestampedNote}
                      className="bg-slate-900 hover:bg-slate-800 text-white w-9 h-9 flex items-center justify-center text-xs font-black transition-colors rounded-none shrink-0 cursor-pointer"
                      title="Add timestamped update"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* List of Updates in timeline style */}
                  <div className="space-y-3 mt-4">
                    {timestampedNotes.length === 0 ? (
                      <div className="text-center py-6 text-slate-400 text-[9px] font-bold italic border border-dashed border-slate-150">
                        No timestamped log entries yet. Add one above to record task milestones.
                      </div>
                    ) : (
                      [...timestampedNotes]
                        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                        .map((item) => {
                          const dateStr = (() => {
                            try {
                              return format(new Date(item.createdAt), 'MMM d, yyyy h:mm a');
                            } catch (e) {
                              return 'Recent';
                            }
                          })();
                          return (
                            <div key={item.id} className="flex gap-3 text-xs items-start group relative">
                              {/* Timeline dot & line */}
                              <div className="flex flex-col items-center h-full mt-1.5 shrink-0">
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                <div className="w-[1px] flex-1 bg-slate-100 min-h-[16px]" />
                              </div>
                              {/* Content Card */}
                              <div className="flex-1 bg-slate-50 border border-slate-100 p-2.5 relative">
                                <div className="flex justify-between items-center gap-2">
                                  <span className="text-[9px] font-bold text-slate-400 flex items-center gap-1">
                                    <Clock className="w-2.5 h-2.5" />
                                    {dateStr}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTimestampedNote(item.id)}
                                    className="text-slate-300 hover:text-rose-600 transition-colors p-0.5 cursor-pointer"
                                    title="Delete entry"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <p className="text-xs text-slate-750 font-mono mt-1 break-words whitespace-pre-wrap font-medium leading-relaxed">
                                  {item.content}
                                </p>
                              </div>
                            </div>
                          );
                        })
                    )}
                  </div>
                </div>
              </div>

              {/* Save & status footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[9px] font-bold text-slate-400">
                <span>Changes autosave instantly</span>
                <button 
                  type="button"
                  onClick={handleCloseNotepad}
                  className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 text-[9px] font-black transition-all rounded-none tracking-tight cursor-pointer"
                >
                  Close Notepad
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Completion Tagging Prompt Modal Overlay */}
      <AnimatePresence>
        {showCompletionPrompt && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md" onClick={(e) => e.stopPropagation()}>
            {/* Backdrop */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/45 cursor-pointer" 
              onClick={() => setShowCompletionPrompt(false)}
            />
            
            {/* Modal Container */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white border border-slate-150 shadow-2xl relative z-50 w-full max-w-sm overflow-hidden flex flex-col rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Slate accent header bar */}
              <div className="h-1 bg-emerald-500" />
              
              {/* Top Row Title */}
              <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <div className="min-w-0">
                  <span className="text-[9px] font-black tracking-wider text-slate-450 uppercase block">Mark as done</span>
                  <h3 className="text-xs font-black text-slate-800 truncate" title={task.title}>{task.title}</h3>
                </div>
                <button 
                  onClick={() => setShowCompletionPrompt(false)}
                  className="text-slate-450 hover:text-slate-700 w-6 h-6 flex items-center justify-center text-xs font-bold rounded-full border border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Tag Selector Area */}
              <div className="p-4 bg-white space-y-3">
                <p className="text-[10px] font-extrabold uppercase text-slate-450 tracking-wider">Choose categories</p>
                <p className="text-[9px] font-bold text-slate-400 leading-normal">
                  Before finalizing, would you like to assign or change the categories for this task?
                </p>
                
                <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-150">
                  {tags.map(tag => {
                    const isSelected = completionTags.includes(tag.name);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => {
                          setCompletionTags(prev => 
                            prev.includes(tag.name) 
                              ? prev.filter(t => t !== tag.name) 
                              : [...prev, tag.name]
                          );
                        }}
                        className={`px-2 py-1 rounded-lg text-[9px] font-bold transition-all border flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                            : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <DynamicIcon name={tag.icon || 'Tag'} size={10} color={isSelected ? 'white' : tag.color} />
                        {tag.name}
                      </button>
                    );
                  })}
                  {tags.length === 0 && (
                    <p className="text-[9px] text-slate-400 font-bold py-2 text-center w-full">No categories yet</p>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => setShowCompletionPrompt(false)}
                  className="flex-1 py-2 text-slate-400 font-bold hover:text-slate-950 hover:bg-slate-100 rounded-lg transition-all capitalize tracking-tight text-[10px]"
                >
                  Cancel
                </button>
                <button 
                  type="button"
                  onClick={async () => {
                    setShowCompletionPrompt(false);
                    await taskService.completeTask(task.id, task);
                  }}
                  className="flex-1 py-2 border border-slate-200 hover:bg-slate-100 text-slate-600 font-bold rounded-lg transition-all capitalize tracking-tight text-[10px]"
                >
                  Skip & Complete
                </button>
                <button 
                  type="button"
                  onClick={async () => {
                    setShowCompletionPrompt(false);
                    await taskService.updateTask(task.id, { tags: completionTags });
                    await taskService.completeTask(task.id, { ...task, tags: completionTags });
                  }}
                  className="flex-[1.5] bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-lg shadow-sm transition-all active:scale-98 capitalize tracking-tight text-[10px]"
                >
                  Save & Complete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
});

const ReorderTaskWrapper = React.memo(({
  task,
  tags,
  subTab,
  onEditTask,
  last7Days,
  isDailyTask,
  formatDuration,
  tasks,
  onDragEnd
}: {
  task: Task;
  tags: Tag[];
  subTab: string;
  onEditTask: (task: Task) => void;
  last7Days: Date[];
  isDailyTask: (t: Task) => boolean;
  formatDuration: (mins: number) => string;
  tasks: Task[];
  onDragEnd: () => void;
}) => {
  const controls = useDragControls();
  const [isLongPressing, setIsLongPressing] = useState(false);
  const pointerDownEventRef = React.useRef<React.PointerEvent | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const startXRef = React.useRef(0);
  const startYRef = React.useRef(0);
  const itemRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const handleTouchMove = (e: TouchEvent) => {
      if (isLongPressing) {
        e.preventDefault();
      }
    };
    
    const element = itemRef.current;
    if (element) {
      element.addEventListener('touchmove', handleTouchMove, { passive: false });
    }
    return () => {
      if (element) {
        element.removeEventListener('touchmove', handleTouchMove);
      }
    };
  }, [isLongPressing]);

  const startLongPress = (e: React.PointerEvent) => {
    // Only support left-click drag on desktop
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerDownEventRef.current = e;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    setIsLongPressing(false);
    
    timerRef.current = window.setTimeout(() => {
      setIsLongPressing(true);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(50);
      }
      if (pointerDownEventRef.current) {
        controls.start(pointerDownEventRef.current);
      }
    }, 400);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!timerRef.current) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;
    // If the movement is more than 8 pixels before the timer fires, cancel the long press (treat as scroll)
    if (Math.sqrt(dx * dx + dy * dy) > 8) {
      cancelLongPress();
    }
  };

  const cancelLongPress = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pointerDownEventRef.current = null;
    setIsLongPressing(false);
  };

  return (
    <Reorder.Item
      key={task.id}
      value={task}
      dragListener={false}
      dragControls={controls}
      onPointerDown={startLongPress}
      onPointerMove={handlePointerMove}
      onPointerUp={cancelLongPress}
      onPointerLeave={cancelLongPress}
      onDragEnd={onDragEnd}
      className={`list-none select-none transition-all duration-200 border-b border-slate-100 last:border-b-0 ${
        isLongPressing ? 'scale-[1.015] shadow-2xl ring-2 ring-slate-900 border-transparent z-50 bg-white' : ''
      }`}
    >
      <div ref={itemRef} className="w-full bg-white rounded-none touch-pan-y">
        <PendingTaskItem
          task={{ ...task }}
          tags={tags}
          subTab={subTab}
          onEditTask={onEditTask}
          last7Days={last7Days}
          isDailyTask={isDailyTask}
          formatDuration={formatDuration}
          tasks={tasks}
          isReordering={true}
        />
      </div>
    </Reorder.Item>
  );
});

const TasksView = React.memo(function TasksView({ 
  tasks, 
  tags, 
  projects, 
  routines,
  goals,
  sortOrder,
  onSortChange,
  onEditTask,
  onEditGoal,
  onEditProject,
  onEditRoutine,
  subTab,
  onSubTabChange,
  refreshMeta,
  periodStart,
  periodEnd,
  titleOverride,
  searchQuery = '',
  onOpenVault,
  vaultCount
}: { 
  tasks: Task[], 
  tags: Tag[], 
  projects: Project[], 
  routines: Routine[],
  goals: Goal[],
  sortOrder: 'priority-date' | 'date-only' | 'importance' | 'alphabetical' | 'custom-user' | 'time-only' | 'duration' | 'completion-index' | 'frequency',
  onSortChange: (order: 'priority-date' | 'date-only' | 'importance' | 'alphabetical' | 'custom-user' | 'time-only' | 'duration' | 'completion-index' | 'frequency') => void,
  onEditTask: (task: Task) => void,
  onEditGoal: (goal: Goal) => void,
  onEditProject: (project: Project) => void,
  onEditRoutine: (routine: Routine) => void,
  subTab: TaskSubTab,
  onSubTabChange: (s: TaskSubTab) => void,
  refreshMeta: () => void,
  periodStart: Date,
  periodEnd: Date,
  titleOverride?: string,
  searchQuery?: string,
  onOpenVault?: () => void,
  vaultCount?: number
}) {
  const [tagFilter, setTagFilter] = useState<string>('');
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const formatDuration = (mins: number) => {
    if (!mins) return '0m';
    if (mins >= 1440) {
      const days = Math.floor(mins / 1440);
      const rem = mins % 1440;
      if (rem === 0) return `${days}d`;
      const hours = Math.floor(rem / 60);
      if (rem % 60 === 0) return `${days}d ${hours}h`;
      return `${days}d ${hours}h ${rem % 60}m`;
    }
    if (mins >= 60) {
      const hours = Math.floor(mins / 60);
      const rem = mins % 60;
      if (rem === 0) return `${hours}h`;
      return `${hours}h ${rem}m`;
    }
    return `${mins}m`;
  };
  const now = new Date();
  const priorityWeight = {
    [TaskPriority.URGENT]: 5,
    [TaskPriority.HIGH]: 4,
    [TaskPriority.MEDIUM]: 3,
    [TaskPriority.LOW]: 2,
    [TaskPriority.NEGLIGIBLE]: 1
  };

  const priorityMeta: Record<string, any> = {
    [TaskPriority.NEGLIGIBLE]: { label: 'Negligible', short: 'N', color: 'bg-cyan-50 text-cyan-600 border-cyan-100', icon: ArrowDown },
    [TaskPriority.LOW]: { label: 'Low', short: 'L', color: 'bg-emerald-50 text-emerald-600 border-emerald-100', icon: Circle },
    [TaskPriority.MEDIUM]: { label: 'Medium', short: 'M', color: 'bg-yellow-50 text-yellow-600 border-yellow-100', icon: Circle },
    [TaskPriority.HIGH]: { label: 'High', short: 'H', color: 'bg-orange-50 text-orange-600 border-orange-100', icon: ArrowUp },
    [TaskPriority.URGENT]: { label: 'Urgent', short: 'U', color: 'bg-rose-50 text-rose-600 border-rose-100', icon: Zap },
  };

  const getPriorityMeta = (p: string) => {
    return priorityMeta[p] || priorityMeta[TaskPriority.MEDIUM];
  };

  const isDailyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    const { recurrence: rec } = t;
    if (rec.type === 'interval') {
      if (rec.unit === 'days' && (rec.interval || 1) < 7) return true;
      if (rec.unit === 'weeks' && (rec.interval || 1) < 1) return true;
    }
    if (rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1) return true;
    return false;
  };

  const isWeeklyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    const { recurrence: rec } = t;
    if (isDailyTask(t)) return false;
    return rec.type === 'weekly' || (rec.type === 'interval' && rec.unit === 'weeks') || (rec.type === 'interval' && rec.unit === 'days' && rec.interval === 7);
  };

  const isMonthlyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    const { recurrence: rec } = t;
    if (isDailyTask(t) || isWeeklyTask(t)) return false;
    return (rec.type === 'interval' && rec.unit === 'months' && rec.interval === 1) || rec.type === 'end-of-month' || rec.type === 'monthly-relative';
  };

  const isQuarterlyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    if (isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t)) return false;
    const { recurrence: rec } = t;
    return rec.type === 'interval' && (
      (rec.unit === 'months' && rec.interval === 3) ||
      (rec.unit === 'years' && rec.interval === 0.25) ||
      (rec.unit === 'days' && (rec.interval === 90 || rec.interval === 91))
    );
  };

  const isHalfYearlyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    if (isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t) || isQuarterlyTask(t)) return false;
    const { recurrence: rec } = t;
    return rec.type === 'interval' && (
      (rec.unit === 'months' && rec.interval === 6) ||
      (rec.unit === 'years' && rec.interval === 0.5) ||
      (rec.unit === 'days' && (rec.interval === 180 || rec.interval === 182))
    );
  };

  const isYearlyTask = (t: Task) => {
    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
    if (isDailyTask(t) || isWeeklyTask(t) || isMonthlyTask(t) || isQuarterlyTask(t) || isHalfYearlyTask(t)) return false;
    const { recurrence: rec } = t;
    return rec.type === 'interval' && (
      (rec.unit === 'years' && (rec.interval === 1 || !rec.interval)) ||
      (rec.unit === 'months' && rec.interval === 12) ||
      (rec.unit === 'days' && (rec.interval === 365 || rec.interval === 366))
    );
  };

  const matchesSubTab = (t: Task, targetTab: string) => {
    if (targetTab === 'count') {
      return t.trackingType === 'batch log' || t.trackingType === 'time log';
    }
    if (targetTab === 'all') return true;
    if (targetTab === 'one-time') return t.type === TaskType.ONE_TIME;

    if (t.type !== TaskType.RECURRING || !t.recurrence) return false;

    const isDaily = isDailyTask(t);
    const isWeekly = isWeeklyTask(t);
    const isMonthly = isMonthlyTask(t);
    const isQuarterly = isQuarterlyTask(t);
    const isHalfYearly = isHalfYearlyTask(t);
    const isYearly = isYearlyTask(t);

    if (targetTab === 'daily') return isDaily;
    if (targetTab === 'weekly') return isWeekly;
    if (targetTab === 'monthly') return isMonthly;
    if (targetTab === 'quarterly') return isQuarterly;
    if (targetTab === 'half-yearly') return isHalfYearly;
    if (targetTab === 'yearly') return isYearly;

    if (targetTab === 'custom') {
      return !(isDaily || isWeekly || isMonthly || isQuarterly || isHalfYearly || isYearly);
    }

    return true;
  };

  const sortedPending = useMemo(() => {
    const filtered = [...tasks]
      .filter(t => t.status === 'pending' && !t.deleted)
      .filter(t => !tagFilter || t.tags.includes(tagFilter))
      .filter(t => !searchQuery || t.title.toLowerCase().includes(searchQuery.toLowerCase()))
      .filter(t => matchesSubTab(t, subTab));

    // Detect if 100% of tasks listed under selection are daily tasks
    const allDaily = filtered.length > 0 && filtered.every(t => isDailyTask(t));

    const getDueTimeInMinutes = (t: Task) => {
      if (t.targetTimeMinutes !== undefined && t.targetTimeMinutes !== null) {
        return t.targetTimeMinutes;
      }
      if (t.targetTime) {
        const timeStr = t.targetTime.trim();
        const isPM = /pm/i.test(timeStr);
        const isAM = /am/i.test(timeStr);
        const cleanStr = timeStr.replace(/(am|pm)/i, '').trim();
        const parts = cleanStr.split(':');
        if (parts.length >= 2) {
          let h = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10);
          if (!isNaN(h) && !isNaN(m)) {
            if (isPM && h < 12) h += 12;
            if (isAM && h === 12) h = 0;
            return h * 60 + m;
          }
        }
      }
      const d = safeDate(t.dueDate);
      if (!d) return 23 * 60 + 59; // Default to end of day
      return d.getHours() * 60 + d.getMinutes();
    };

    return filtered.sort((a, b) => {
      // 1. Highest priority is customOrder if in custom-user mode
      if (sortOrder === 'custom-user') {
        const orderA = a.customOrder;
        const orderB = b.customOrder;
        if (orderA !== undefined && orderB !== undefined) {
          if (orderA !== orderB) {
            const res = orderA - orderB;
            return sortDirection === 'desc' ? -res : res;
          }
        } else if (orderA !== undefined) {
          return sortDirection === 'desc' ? 1 : -1;
        } else if (orderB !== undefined) {
          return sortDirection === 'desc' ? -1 : 1;
        }
      }

      // 2. Direct user-selected specific sorting modes
      if (sortOrder === 'completion-index') {
        const valA = calculateCompletionIndex(a, tasks) ?? 0;
        const valB = calculateCompletionIndex(b, tasks) ?? 0;
        if (valA !== valB) {
          const res = valA - valB;
          return sortDirection === 'desc' ? -res : res;
        }
        // Fallback to title alphabetical order
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        const res = titleA.localeCompare(titleB);
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'frequency') {
        const parseFreq = (t: Task): number => {
          const freqStr = calculateTaskFrequency(t, tasks);
          if (!freqStr) return 999999;
          if (freqStr.endsWith('/d')) {
            return -parseFloat(freqStr) * 10;
          } else if (freqStr.endsWith('d')) {
            return parseFloat(freqStr) || 999999;
          }
          return 999999;
        };
        const valA = parseFreq(a);
        const valB = parseFreq(b);
        if (valA !== valB) {
          const res = valA - valB;
          return sortDirection === 'desc' ? -res : res;
        }
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        const res = titleA.localeCompare(titleB);
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'duration') {
        const durA = a.duration || 0;
        const durB = b.duration || 0;
        if (durA !== durB) {
          const res = durA - durB;
          return sortDirection === 'desc' ? -res : res;
        }
        // Fallback to title alphabetical order
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        const res = titleA.localeCompare(titleB);
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'priority-date') {
        const pA = priorityWeight[a.priority] || 0;
        const pB = priorityWeight[b.priority] || 0;
        if (pA !== pB) {
          const res = pB - pA;
          return sortDirection === 'desc' ? -res : res;
        }

        const dateA = safeDate(a.dueDate)?.getTime();
        const dateB = safeDate(b.dueDate)?.getTime();
        if (dateA && dateB) {
          const res = dateA - dateB;
          return sortDirection === 'desc' ? -res : res;
        }
        if (dateA) return sortDirection === 'desc' ? 1 : -1;
        if (dateB) return sortDirection === 'desc' ? -1 : 1;

        const cA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
        const cB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
        const res = cA - cB;
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'alphabetical') {
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        const res = titleA.localeCompare(titleB);
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'importance') {
        const scoreA = calculateImportance(a, tasks).score;
        const scoreB = calculateImportance(b, tasks).score;
        if (scoreA !== scoreB) {
          const res = scoreB - scoreA;
          return sortDirection === 'desc' ? -res : res;
        }
      }

      if (sortOrder === 'time-only') {
        const timeA = getDueTimeInMinutes(a);
        const timeB = getDueTimeInMinutes(b);
        if (timeA !== timeB) {
          const res = timeA - timeB;
          return sortDirection === 'desc' ? -res : res;
        }
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        const res = titleA.localeCompare(titleB);
        return sortDirection === 'desc' ? -res : res;
      }

      if (sortOrder === 'date-only') {
        const dateA = safeDate(a.dueDate)?.getTime();
        const dateB = safeDate(b.dueDate)?.getTime();
        if (dateA !== dateB) {
          if (dateA && dateB) {
            const res = dateA - dateB;
            return sortDirection === 'desc' ? -res : res;
          }
          if (dateA) return sortDirection === 'desc' ? 1 : -1;
          if (dateB) return sortDirection === 'desc' ? -1 : 1;
        }
      }

      // 3. Fallbacks per list tab/type (applied under 'custom-user' without drag positions, or other fallbacks)
      const isDailyList = allDaily || subTab === 'daily';
      const isOneTimeList = subTab === 'one-time' || titleOverride === 'Active Tasks';

      if (isDailyList) {
        // Default order for daily tasks: sort strictly by due time (no due date considered)
        const timeA = getDueTimeInMinutes(a);
        const timeB = getDueTimeInMinutes(b);
        if (timeA !== timeB) {
          const res = timeA - timeB;
          return sortDirection === 'desc' ? -res : res;
        }
        
        const titleA = (a.title || '').toLowerCase();
        const titleB = (b.title || '').toLowerCase();
        if (titleA !== titleB) {
          const res = titleA.localeCompare(titleB);
          return sortDirection === 'desc' ? -res : res;
        }

        const cA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
        const cB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
        const res = cA - cB;
        return sortDirection === 'desc' ? -res : res;
      }

      if (isOneTimeList) {
        // Two-level custom sorting: Level 1 - due date, Level 2 - date added
        const dateA = safeDate(a.dueDate)?.getTime();
        const dateB = safeDate(b.dueDate)?.getTime();
        
        if (dateA !== dateB) {
          if (dateA && dateB) {
            const res = dateA - dateB;
            return sortDirection === 'desc' ? -res : res;
          }
          if (dateA) return sortDirection === 'desc' ? 1 : -1;
          if (dateB) return sortDirection === 'desc' ? -1 : 1;
        }
        
        const cA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
        const cB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
        const res = cA - cB;
        return sortDirection === 'desc' ? -res : res;
      }

      // 4. Default fallback: priority-date sorting / system default
      const pA = priorityWeight[a.priority] || 0;
      const pB = priorityWeight[b.priority] || 0;
      if (pA !== pB) {
        const res = pB - pA;
        return sortDirection === 'desc' ? -res : res;
      }

      const dateA = safeDate(a.dueDate)?.getTime();
      const dateB = safeDate(b.dueDate)?.getTime();
      if (dateA && dateB) {
        const res = dateA - dateB;
        return sortDirection === 'desc' ? -res : res;
      }
      if (dateA) return sortDirection === 'desc' ? 1 : -1;
      if (dateB) return sortDirection === 'desc' ? -1 : 1;

      const cA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
      const cB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
      const res = cA - cB;
      return sortDirection === 'desc' ? -res : res;
    });
  }, [tasks, tagFilter, searchQuery, subTab, sortOrder, sortDirection]);

  const completed = useMemo(() => tasks.filter(t => t.status === 'completed'), [tasks]);

  const last7Days = useMemo(() => {
    return eachDayOfInterval({
      start: subDays(new Date(), 6),
      end: new Date()
    });
  }, []);

  const [localSortedTasks, setLocalSortedTasks] = useState<Task[]>([]);
  useEffect(() => {
    setLocalSortedTasks(sortedPending);
  }, [sortedPending]);

  const handleDragEnd = async () => {
    scheduleOrderSave('tasks', localSortedTasks, (t) => t.customOrder, (id, i) => taskService.updateTask(id, { customOrder: i }));
  };

  const [showGoalForm, setShowGoalForm] = useState(false);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectGoalId, setNewProjectGoalId] = useState('');

  const handleAddGoal = async () => {
    if (!newGoalTitle.trim()) return;
    await metaService.addGoal({ title: newGoalTitle, description: '', userId: auth.currentUser!.uid });
    setNewGoalTitle('');
    setShowGoalForm(false);
    refreshMeta();
  };

  const handleAddProject = async () => {
    if (!newProjectTitle.trim()) return;
    await metaService.addProject({ 
      title: newProjectTitle, 
      description: '', 
      userId: auth.currentUser!.uid, 
      goalId: newProjectGoalId || undefined 
    });
    setNewProjectTitle('');
    setNewProjectGoalId('');
    setShowProjectForm(false);
    refreshMeta();
  };

  const [showSortFilter, setShowSortFilter] = useState(false);

  const handleSortOptionClick = (option: 'priority-date' | 'date-only' | 'importance' | 'alphabetical' | 'custom-user' | 'time-only' | 'duration' | 'completion-index' | 'frequency') => {
    if (sortOrder === option) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      onSortChange(option);
      setSortDirection('asc');
    }
  };

  const tabStats = useMemo(() => {
    const tabs = ['all', 'one-time', 'count', 'daily', 'weekly', 'monthly', 'quarterly', 'half-yearly', 'yearly', 'custom'] as const;
    const stats: Record<string, { dueCount: number; total: number }> = {};
    
    tabs.forEach(tab => {
      const subTabTasks = tasks
        .filter(t => t.status === 'pending' && !t.deleted)
        .filter(t => !tagFilter || t.tags.includes(tagFilter))
        .filter(t => !searchQuery || t.title.toLowerCase().includes(searchQuery.toLowerCase()))
        .filter(t => matchesSubTab(t, tab));

      const total = subTabTasks.length;
      const dueCount = subTabTasks.filter(t => {
        if (!t.dueDate) return false;
        const d = safeDate(t.dueDate);
        if (!d) return false;
        return d <= endOfDay(new Date());
      }).length;

      stats[tab] = { dueCount, total };
    });
    
    return stats;
  }, [tasks, tagFilter, searchQuery]);

  return (
    <div className="space-y-1 animate-in fade-in duration-500">
      {/* Subtab Selection Panel */}
      <div className="flex bg-white border border-slate-200 overflow-x-auto scrollbar-hide select-none divide-x divide-slate-100">
        {(['all', 'one-time', 'count', 'daily', 'weekly', 'monthly', 'quarterly', 'half-yearly', 'yearly', 'custom'] as const).map(tab => {
          const label = tab === 'all' ? 'All' : tab === 'one-time' ? 'One-time' : tab === 'daily' ? 'Daily' : tab === 'weekly' ? 'Weekly' : tab === 'monthly' ? 'Monthly' : tab === 'quarterly' ? 'Quarterly' : tab === 'half-yearly' ? 'Half-yearly' : tab === 'yearly' ? 'Yearly' : tab === 'count' ? 'Measurable' : 'Custom';
          const s = tabStats[tab] || { dueCount: 0, total: 0 };
          const isActive = subTab === tab;
          
          return (
            <button
              key={tab}
              onClick={() => {
                onSubTabChange(tab);
              }}
              className={`flex-1 min-w-[84px] flex flex-col items-center justify-center py-2 px-1 transition-all outline-none cursor-pointer ${
                isActive 
                  ? 'bg-slate-950 text-white' 
                  : 'text-slate-500 hover:text-slate-850 bg-white hover:bg-slate-50/50'
              }`}
            >
              <span className={`text-[10px] font-bold tracking-tight uppercase block leading-none ${isActive ? 'text-white' : 'text-slate-700'}`}>
                {label}
              </span>
              <div className="flex items-center gap-1 mt-1 leading-none">
                <span className={`text-[9px] font-black ${s.dueCount > 0 ? (isActive ? 'text-rose-400 animate-pulse' : 'text-rose-600') : (isActive ? 'text-slate-400' : 'text-slate-400')}`}>
                  {s.dueCount}
                </span>
                <span className={`text-[8px] font-semibold ${isActive ? 'text-slate-700' : 'text-slate-300'}`}>/</span>
                <span className={`text-[9px] font-bold ${isActive ? 'text-slate-300' : 'text-slate-500'}`}>
                  {s.total}
                </span>
              </div>
            </button>
          );
        })}

        {onOpenVault && (
          <button
            type="button"
            onClick={onOpenVault}
            className="flex-1 min-w-[78px] flex flex-col items-center justify-center py-2 px-1 transition-all outline-none cursor-pointer bg-amber-50/50 hover:bg-amber-100/70 text-slate-700 border-l border-slate-200"
            title="Open Vault Subspace (Archived & Deleted tasks)"
          >
            <div className="flex items-center gap-1 leading-none">
              <Archive className="w-2.5 h-2.5 text-amber-600" />
              <span className="text-[10px] font-bold tracking-tight uppercase block leading-none text-amber-900">
                Vault
              </span>
            </div>
            <div className="flex items-center gap-1 mt-1 leading-none">
              <span className="text-[9px] font-bold text-amber-700">
                {vaultCount ?? 0}
              </span>
            </div>
          </button>
        )}
      </div>

      {/* Status Bar Section */}
      <div className="flex items-center justify-between px-3 py-1 bg-slate-100 border border-slate-100 rounded-none relative">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-none animate-pulse" />
          <span className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
            <span>{sortedPending.length} active tasks</span>
            {(() => {
              const totalMins = sortedPending.reduce((sum, t) => sum + (t.duration || 0), 0);
              if (totalMins > 0) {
                return (
                  <span className="text-slate-400 font-medium">
                    • {formatTotalDuration(totalMins)}
                  </span>
                );
              }
              return null;
            })()}
          </span>
          {tagFilter && (
            <span className="text-[9px] text-slate-500 bg-white border border-slate-100 px-1 py-0.5 rounded-none font-bold">
              Area: {tagFilter}
            </span>
          )}
        </div>

        <div className="relative">
          <button 
            onClick={() => setShowSortFilter(!showSortFilter)}
            className={`p-2 rounded-none border text-slate-700 hover:bg-slate-50 transition-colors flex items-center justify-center ${
              showSortFilter ? 'bg-slate-100 border-slate-100' : 'bg-white border-slate-100 hover:border-slate-200'
            }`}
            title="Sort & Filter Areas"
          >
            <ArrowUpDown className="w-4 h-4 text-slate-800" />
          </button>

          {showSortFilter && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowSortFilter(false)} />
              <div className="absolute right-0 top-10 w-56 bg-white border border-slate-100 shadow-xl py-3 px-4 z-50 text-left rounded-none animate-in fade-in duration-100">
                <div className="space-y-3">
                  {/* Sort Section */}
                  <div>
                    <p className="text-[8.5px] font-bold text-slate-400 mb-2">Primary Sort</p>
                    <div className="flex flex-col gap-1">
                      <button
                        onClick={() => handleSortOptionClick('priority-date')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'priority-date' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Priority Sort</span>
                          {sortOrder === 'priority-date' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'priority-date' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('alphabetical')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'alphabetical' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Alphabetical Sort</span>
                          {sortOrder === 'alphabetical' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'alphabetical' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('date-only')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'date-only' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Date Sort</span>
                          {sortOrder === 'date-only' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'date-only' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('importance')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'importance' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Importance Sort</span>
                          {sortOrder === 'importance' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'importance' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('time-only')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'time-only' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Time of Day Sort</span>
                          {sortOrder === 'time-only' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'time-only' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('duration')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'duration' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Duration Sort</span>
                          {sortOrder === 'duration' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'duration' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('completion-index')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'completion-index' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Completion Index</span>
                          {sortOrder === 'completion-index' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'completion-index' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('frequency')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'frequency' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Frequency</span>
                          {sortOrder === 'frequency' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'frequency' && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleSortOptionClick('custom-user')}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          sortOrder === 'custom-user' ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>Custom User Order</span>
                          {sortOrder === 'custom-user' && (
                            <span className="text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">
                              {sortDirection === 'asc' ? '↑ Asc' : '↓ Desc'}
                            </span>
                          )}
                        </span>
                        {sortOrder === 'custom-user' && <Check className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Area Filter Section */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-[8.5px] font-bold text-slate-400 mb-2">Filter By Area</p>
                    <div className="flex flex-col gap-1 max-h-40 overflow-y-auto scrollbar-hide">
                      <button
                        onClick={() => { setTagFilter(''); setShowSortFilter(false); }}
                        className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                          !tagFilter ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>All Areas</span>
                        {!tagFilter && <Check className="w-3.5 h-3.5" />}
                      </button>
                      {tags.map(tag => (
                        <button
                          key={tag.id}
                          onClick={() => { setTagFilter(tag.name); setShowSortFilter(false); }}
                          className={`w-full text-left text-[10.5px] font-bold px-2 py-1.5 transition-colors flex items-center justify-between rounded-none ${
                            tagFilter === tag.name ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 shrink-0" style={{ backgroundColor: tag.color }} />
                            {tag.name}
                          </span>
                          {tagFilter === tag.name && <Check className="w-3.5 h-3.5" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col bg-white border border-slate-100 rounded-none overflow-hidden">
        {/* List of Tasks */}
        {(() => {
          const isRecTab = ['daily', 'weekly', 'monthly', 'quarterly', 'half-yearly', 'yearly', 'custom'].includes(subTab);
          const hasRecurring = tasks.some(t => t.type === TaskType.RECURRING);
          if (sortedPending.length === 0 && (!isRecTab || !hasRecurring)) {
            return (
              <div className="bg-white p-12 text-center rounded-3xl border border-dashed border-slate-200">
                <CheckCircle2 className="w-8 h-8 text-slate-100 mx-auto mb-4" />
                <p className="text-[10px] text-slate-400 font-bold tracking-tight leading-relaxed">No pending items.<br/>System optimized.</p>
              </div>
            );
          }
          return null;
        })()}

        {sortOrder === 'custom-user' ? (
          <Reorder.Group
            axis="y"
            values={localSortedTasks}
            onReorder={setLocalSortedTasks}
            className="space-y-0"
          >
            {localSortedTasks.map((task) => (
              <ReorderTaskWrapper
                key={task.id}
                task={task}
                tags={tags}
                subTab={subTab}
                onEditTask={onEditTask}
                last7Days={last7Days}
                isDailyTask={isDailyTask}
                formatDuration={formatDuration}
                tasks={tasks}
                onDragEnd={handleDragEnd}
              />
            ))}
          </Reorder.Group>
        ) : (
          sortedPending.map((task) => (
            <PendingTaskItem
              key={task.id}
              task={task}
              tags={tags}
              subTab={subTab}
              onEditTask={onEditTask}
              last7Days={last7Days}
              isDailyTask={isDailyTask}
              formatDuration={formatDuration}
              tasks={tasks}
            />
          ))
        )}
      </div>

    </div>
  );
});

const ExpensesView = React.memo(function ExpensesView({ 
  transactions, 
  tags, 
  projects, 
  goals, 
  settings, 
  timeRange, 
  activeTagFilter,
  onTagFilterChange,
  onAdd,
  onEditTx,
  sortBy,
  onSortChange,
  typeFilter,
  onTypeFilterChange
}: { 
  transactions: Transaction[], 
  tags: Tag[], 
  projects: Project[], 
  goals: Goal[],
  settings: UserSettings, 
  timeRange: TimeRange,
  activeTagFilter: string,
  onTagFilterChange: (tag: string) => void,
  onAdd: () => void,
  onEditTx: (tx: Transaction) => void,
  sortBy: 'date' | 'value',
  onSortChange: (s: 'date' | 'value') => void,
  typeFilter: 'all' | 'income' | 'expense',
  onTypeFilterChange: (f: 'all' | 'income' | 'expense') => void
}) {
  const [showTagPicker, setShowTagPicker] = useState(false);
  const formatCurrency = (val: number) => `${settings.currencySymbol}${val.toLocaleString()}`;

  const processedTxs = transactions
    .filter(t => !activeTagFilter || t.tags.includes(activeTagFilter))
    .filter(t => typeFilter === 'all' || t.type === typeFilter)
    .sort((a, b) => {
      // If sorting by value, group by type first
      if (sortBy === 'value') {
        if (a.type !== b.type) return a.type === 'income' ? -1 : 1;
        if (b.amount !== a.amount) return b.amount - a.amount;
        return (b.date?.seconds || 0) - (a.date?.seconds || 0);
      }
      return (b.date?.seconds || 0) - (a.date?.seconds || 0);
    });

  const totalExpense = processedTxs.filter(t => t.type === 'expense').reduce((acc, t) => acc + t.amount, 0);
  const totalIncome = processedTxs.filter(t => t.type === 'income').reduce((acc, t) => acc + t.amount, 0);

  const grouped = processedTxs.reduce((acc, tx) => {
    const rawDate = safeDate(tx.date) || new Date();
    const dateStr = format(rawDate, 'yyyy-MM-dd');
    if (!acc[dateStr]) acc[dateStr] = [];
    acc[dateStr].push(tx);
    return acc;
  }, {} as Record<string, Transaction[]>);

  const sortedDates = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-200">
          <p className="text-[10px] font-bold text-rose-400 capitalize mb-1">Total spent</p>
          <h2 className="text-xl font-bold text-slate-900 truncate">{formatCurrency(totalExpense)}</h2>
        </div>
        <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-200">
          <p className="text-[10px] font-bold text-emerald-400 capitalize mb-1">Total Inflow</p>
          <h2 className="text-xl font-bold text-slate-900 truncate">{formatCurrency(totalIncome)}</h2>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
             <div className="w-10 h-10 bg-slate-900 rounded-2xl flex items-center justify-center text-white font-bold shadow-lg">
                <span className="text-xl">{settings.currencySymbol}</span>
             </div>
             <div>
                <h2 className="text-lg font-bold text-slate-900 tracking-tight leading-none">Transactions</h2>
             </div>
        </div>
        <div className="flex items-center gap-2 bg-white p-0.5 rounded-xl border border-slate-200 shadow-sm px-2">
          <div className="flex items-center gap-1 border-r border-slate-100 pr-2 mr-1">
            <button 
              onClick={() => setShowTagPicker(!showTagPicker)}
              className={`p-1.5 rounded-lg transition-all ${activeTagFilter || showTagPicker ? 'bg-slate-900 text-white' : 'text-slate-300 hover:text-slate-500'}`}
            >
              <TagIcon className="w-3.5 h-3.5" />
            </button>
          </div>
          <button 
            onClick={() => onSortChange(sortBy === 'date' ? 'value' : 'date')}
            className={`p-1.5 rounded-xl transition-all ${sortBy === 'value' ? 'bg-slate-900 text-white' : 'text-slate-400 hover:bg-slate-50'}`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showTagPicker && (
        <motion.div 
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex bg-white p-1 rounded-2xl shadow-sm border border-slate-200 overflow-x-auto scrollbar-hide gap-1 animate-in slide-in-from-top-1"
        >
          <button
            onClick={() => { onTagFilterChange(''); setShowTagPicker(false); }}
            className={`px-3 py-1.5 rounded-xl font-bold text-[8px] capitalize transition-all whitespace-nowrap border ${
              !activeTagFilter ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'text-slate-400 bg-white border-slate-100 hover:border-slate-200'
            }`}
          >
            All Areas
          </button>
          {tags.map(tag => (
            <button
              key={tag.id}
              onClick={() => { onTagFilterChange(tag.name); setShowTagPicker(false); }}
              className={`px-3 py-1.5 rounded-xl font-bold text-[8px] capitalize transition-all whitespace-nowrap border ${
                activeTagFilter === tag.name ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'text-slate-400 bg-white border-slate-100 hover:border-slate-200'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <DynamicIcon name={tag.icon || 'Tag'} size={10} color={activeTagFilter === tag.name ? 'white' : tag.color} />
                {tag.name}
              </div>
            </button>
          ))}
        </motion.div>
      )}

      <div className="space-y-8">
        {sortedDates.map(date => (
          <div key={date} className="space-y-3">
            <div className="flex items-center gap-3 px-2">
              <span className="text-[10px] font-bold text-slate-400 capitalize">{format(new Date(date), 'eeee, do MMMM')}</span>
              <div className="h-[1px] flex-1 bg-slate-50" />
            </div>
            <div className="space-y-2">
              {grouped[date].map(tx => {
                const tag = tags.find(t => t.name === tx.tags[0]);
                return (
                  <div key={tx.id} onClick={() => onEditTx(tx)} className="group flex justify-between items-center p-3 bg-white rounded-2xl shadow-sm border border-slate-100 active:scale-[0.98] transition-all cursor-pointer hover:border-slate-300">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-sm" style={{ backgroundColor: tag?.color || '#94a3b8' }}>
                         <DynamicIcon name={tag?.icon || 'Tag'} size={14} color="white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{tx.title}</p>
                        <div className="flex gap-1 mt-0.5">
                           <span className="text-[8px] font-bold text-slate-400 capitalize">{tx.tags.join(', ')}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <p className={`font-bold text-sm tabular-nums ${tx.type === 'expense' ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {tx.type === 'expense' ? '-' : '+'}{formatCurrency(tx.amount)}
                      </p>
                      <button 
                        onClick={(e) => { e.stopPropagation(); financeService.deleteTransaction(tx.id); }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-rose-50 rounded-lg text-rose-300 hover:text-rose-500 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {processedTxs.length === 0 && (
          <div className="text-center py-20 bg-white rounded-[2rem] border border-dashed border-slate-200">
            <p className="text-[10px] text-slate-300 font-bold capitalize italic">No ledger entries detected</p>
          </div>
        )}
      </div>
    </div>
  );
});

const ListsView = React.memo(function ListsView({ lists, onAdd }: { lists: UserList[], onAdd: () => void }) {
  return <ListsPage lists={lists} onAdd={onAdd} />;
});


function ListComponent({ list, defaultExpanded = false }: { list: UserList, defaultExpanded?: boolean }) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [newItem, setNewItem] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editingTitleText, setEditingTitleText] = useState(list.title);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemText, setEditingItemText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setEditingTitleText(list.title);
  }, [list.title]);

  const items = [...(list.items || [])].sort((a,b) => a.order - b.order);

  const handleCopyList = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const titleLine = list.title.trim();
    const contentLines = items
      .map(item => {
        const text = (item.content || '').trim();
        if (!text) return null;
        return item.completed ? `- [x] ${text}` : `- ${text}`;
      })
      .filter((line): line is string => Boolean(line));

    const formattedText = contentLines.length > 0
      ? `${titleLine}\n${contentLines.join('\n')}`
      : titleLine;

    let didCopy = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(formattedText);
        didCopy = true;
      }
    } catch {
      didCopy = false;
    }

    if (!didCopy) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = formattedText;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, formattedText.length);
        didCopy = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        didCopy = false;
      }
    }

    if (didCopy) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleReorder = async (newItems: ListItem[]) => {
    const updated = newItems.map((item, i) => ({ ...item, order: i }));
    await listService.updateList(list.id, { items: updated });
  };

  const addItem = async () => {
    if (!newItem.trim()) return;
    const newItemObj: ListItem = {
      id: Math.random().toString(36).substr(2, 9),
      content: newItem,
      completed: false,
      order: items.length
    };
    await listService.updateList(list.id, {
      items: [...(list.items || []), newItemObj]
    });
    setNewItem('');
  };

  const toggleItem = async (itemId: string) => {
    const updated = (list.items || []).map(item => 
      item.id === itemId ? { ...item, completed: !item.completed } : item
    );
    await listService.updateList(list.id, { items: updated });
  };

  const deleteItem = async (itemId: string) => {
    const updated = (list.items || []).filter(item => item.id !== itemId);
    await listService.updateList(list.id, { items: updated });
  };

  const saveTitle = async () => {
    if (!editingTitleText.trim()) {
      setEditingTitleText(list.title);
      setIsEditingTitle(false);
      return;
    }
    if (editingTitleText.trim() !== list.title) {
      await listService.updateList(list.id, { title: editingTitleText.trim() });
    }
    setIsEditingTitle(false);
  };

  const saveInlineEdit = async (itemId: string) => {
    if (!editingItemText.trim()) {
      setEditingItemId(null);
      return;
    }
    const updated = (list.items || []).map(item => 
      item.id === itemId ? { ...item, content: editingItemText.trim() } : item
    );
    await listService.updateList(list.id, { items: updated });
    setEditingItemId(null);
  };

  return (
    <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden flex flex-col transition-all">
      <div 
        className="p-5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 transition-colors"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-8 h-8 bg-slate-900 rounded-xl flex items-center justify-center shrink-0">
            <ListIcon className="w-4 h-4 text-white" />
          </div>
          {isEditingTitle ? (
            <input
              type="text"
              autoFocus
              className="flex-1 max-w-[200px] sm:max-w-xs bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
              value={editingTitleText}
              onChange={(e) => setEditingTitleText(e.target.value)}
              onBlur={saveTitle}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveTitle();
                if (e.key === 'Escape') {
                  setEditingTitleText(list.title);
                  setIsEditingTitle(false);
                }
              }}
            />
          ) : (
            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-2 group/title">
                <h4 
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEditingTitle(true);
                  }}
                  className="font-bold text-slate-900 text-sm capitalize tracking-tight hover:underline cursor-pointer truncate"
                  title="Click to rename list"
                >
                  {list.title}
                </h4>
                <LucideIcons.Edit2 
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEditingTitle(true);
                  }}
                  className="w-3 h-3 text-slate-400 opacity-0 group-hover/title:opacity-100 transition-opacity cursor-pointer hover:text-slate-650 shrink-0" 
                />
              </div>

              {list.items && list.items.length > 0 ? (
                <div className="mt-0.5 flex items-center text-[11px] text-slate-500 font-medium truncate max-w-xs sm:max-w-md">
                  <span className="truncate text-slate-600 text-[11px]" title={list.items.map(i => i.content?.trim()).filter(Boolean).join(', ')}>
                    {list.items.map(i => i.content?.trim()).filter(Boolean).slice(0, 5).join(', ')}
                    {list.items.length > 5 ? `, +${list.items.length - 5} more` : ''}
                  </span>
                </div>
              ) : (
                <p className="text-[10px] text-slate-400 font-medium italic mt-0.5">Empty list • Click to add entries</p>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyList}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition-all cursor-pointer ${
              copied
                ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-transparent'
            }`}
            title="Copy list title and contents as text"
            aria-label="Copy list as text"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span className={copied ? 'inline' : 'hidden sm:inline'}>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <p className="text-[10px] font-bold text-slate-400 capitalize tracking-tight flex items-center gap-2 select-none">
            {list.items?.length || 0} ITEMS
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </p>
        </div>
      </div>

      <AnimatePresence>
        {isExpanded && (
          <motion.div 
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            className="overflow-hidden border-t border-slate-50"
          >
            <div className="p-5 space-y-3">
              <div className="flex gap-2 mb-4">
                <input 
                  className="flex-1 bg-slate-50 border-none rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:ring-2 focus:ring-slate-900"
                  placeholder="Record new entry..."
                  value={newItem}
                  onChange={e => setNewItem(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && addItem()}
                />
                <button onClick={addItem} className="bg-slate-900 text-white p-2.5 rounded-xl active:scale-90 transition-transform">
                  <Check className="w-4 h-4" />
                </button>
              </div>

                <Reorder.Group axis="y" values={items} onReorder={handleReorder} className="space-y-2">
                  {items.map(item => (
                    <Reorder.Item 
                      key={item.id} 
                      value={item}
                      dragListener={editingItemId !== item.id}
                      className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100 group"
                    >
                      <button 
                        onClick={() => toggleItem(item.id)}
                        className={`transition-colors shrink-0 ${item.completed ? 'text-emerald-500' : 'text-slate-200'}`}
                      >
                        <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                      </button>

                      {editingItemId === item.id ? (
                        <input
                          type="text"
                          autoFocus
                          className="flex-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[13px] font-medium text-slate-700 outline-none focus:ring-1 focus:ring-slate-900"
                          value={editingItemText}
                          onChange={(e) => setEditingItemText(e.target.value)}
                          onBlur={() => saveInlineEdit(item.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveInlineEdit(item.id);
                            if (e.key === 'Escape') setEditingItemId(null);
                          }}
                        />
                      ) : (
                        <span 
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingItemId(item.id);
                            setEditingItemText(item.content);
                          }}
                          className={`flex-1 text-[13px] font-medium transition-all cursor-text hover:text-slate-900 hover:bg-slate-100/50 px-1 py-0.5 rounded ${item.completed ? 'text-slate-300 line-through' : 'text-slate-700'}`}
                          title="Click to edit"
                        >
                          {item.content}
                        </span>
                      )}

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        {editingItemId !== item.id && <GripVertical className="w-4 h-4 text-slate-300 cursor-grab active:cursor-grabbing" />}
                        <button onClick={() => deleteItem(item.id)} className="p-1 hover:bg-rose-50 rounded-md transition-colors"><Trash2 className="w-3.5 h-3.5 text-rose-400" /></button>
                      </div>
                    </Reorder.Item>
                  ))}
                </Reorder.Group>

              <button 
                onClick={() => listService.deleteList(list.id)}
                className="w-full py-2 text-[8px] font-bold text-rose-300 hover:text-rose-500 capitalize tracking-tight transition-colors mt-4"
              >
                Destroy Register
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ListForm({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await listService.addList(title);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div 
         initial={{ opacity: 0, scale: 0.9 }}
         animate={{ opacity: 1, scale: 1 }}
         className="bg-white rounded-[2rem] shadow-2xl w-full max-w-xs overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">New list</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <label className="text-[12px] font-bold text-slate-400 pl-1">Name</label>
              <input 
                autoFocus
                className="w-full bg-slate-50 border-none rounded-xl p-4 text-xs font-bold outline-none focus:ring-2 focus:ring-slate-900"
                placeholder="e.g. Books to read, Places to eat"
                value={title}
                onChange={e => setTitle(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl shadow-xl tracking-tight text-[14px] active:scale-95 transition-transform">Create list</button>
            <button onClick={onClose} type="button" className="w-full text-slate-400 font-bold text-[13px]">Cancel</button>
          </form>
        </div>
      </motion.div>
    </div>
  );
}

function SettingsModal({ 
  settings, 
  tags, 
  tasks,
  routines,
  onSave, 
  onClose,
  onReplayTour
}: { 
  settings: UserSettings, 
  tags: Tag[], 
  tasks: Task[],
  routines: Routine[],
  onSave: (s: UserSettings) => void, 
  onClose: () => void,
  onReplayTour?: () => void
}) {
  const [curr, setCurr] = useState(settings.currency || 'USD');
  const [sym, setSym] = useState(settings.currencySymbol || '$');
  const [enabledFeatures, setEnabledFeatures] = useState<AppFeature[]>(() => {
    if (settings.enabledFeatures && settings.enabledFeatures.length > 0) {
      return settings.enabledFeatures;
    }
    return ['tasks', 'routines', 'credit', 'finance', 'lists', 'renewals', 'calories', 'vehicle', 'inventory', 'battery'];
  });

  const toggleFeature = (feat: AppFeature) => {
    setEnabledFeatures((prev) => {
      if (prev.includes(feat)) {
        if (prev.length <= 1) return prev;
        return prev.filter((f) => f !== feat);
      } else {
        return [...prev, feat];
      }
    });
  };
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [isConfirmingTagDelete, setIsConfirmingTagDelete] = useState<string | null>(null);
  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState('');
  const [tagIcon, setTagIcon] = useState('Tag');
  const [isManuallyStyled, setIsManuallyStyled] = useState(false);

  React.useEffect(() => {
    if (editingTag && tagName && !isManuallyStyled) {
      setTagColor(suggestColor(tagName, tags));
      setTagIcon(suggestIcon(tagName, tags));
    }
  }, [tagName, editingTag, isManuallyStyled, tags]);
  const [expandedColorGroup, setExpandedColorGroup] = useState<string | null>(null);
  const [expandedIconGroup, setExpandedIconGroup] = useState<string | null>(null);

  const [selectedIconGroupTab, setSelectedIconGroupTab] = useState('Life & People');

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStatus, setImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [auditQuery, setAuditQuery] = useState('');

  const [remainingTasksText, setRemainingTasksText] = useState('');
  const [deployRemainingProgress, setDeployRemainingProgress] = useState(0);
  const [deployRemainingTotal, setDeployRemainingTotal] = useState(0);
  const [deployRemaininging, setDeployRemaininging] = useState(false);
  const [deployRemainingStatus, setDeployRemainingStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const handleDeployRemainingTasks = async () => {
    if (!auth.currentUser || !remainingTasksText.trim()) return;
    setDeployRemaininging(true);
    setDeployRemainingStatus('idle');
    setDeployRemainingProgress(0);

    const lines = remainingTasksText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    setDeployRemainingTotal(lines.length);

    try {
      const routinesList = [
        'Official Weekly Followup', 'Personal Weekly Followup', 
        'Morning Routine', 'Night Routine', 'Driving Routine', 'Weekend Routine', 
        'Personal (R)', 'Official (R)',
        'Personal', 'Official', 'Shopping'
      ];
      const frequencies = [
        'Quarterly from completion', 'Quarterly', 'Bimonthly', 'Semiannually from completion', 'Semiannually', 
        'End Of Month from completion', 'End Of Month strict', 'End Of Month', 
        'Every Sat', 'Every Fri', 'Every Mon', 'Daily', 'Yearly', 
        'Weekly from completion', 'Every 3 years', 'Every 20 years', 'Every 2 years', 
        'The 1st Mon of each month', 'No Repeat', 'once'
      ];
      const spheres = ['Finance', 'Personal', 'Investive', 'Official', 'Home', 'Health', 'No Context'];
      const trailKeywords = ['No Status', 'Pending', 'Completed', 'Myself', 'No Goal', 'No Start Date'];

      const defaultTagSpecs: Record<string, { color: string; icon: string }> = {
        finance: { color: '#059669', icon: 'Wallet' },
        parents: { color: '#fbbf24', icon: 'Users' },
        self: { color: '#8b5cf6', icon: 'User' },
        personal: { color: '#8b5cf6', icon: 'User' },
        career: { color: '#2563eb', icon: 'Briefcase' },
        investive: { color: '#eab308', icon: 'TrendingUp' },
        essential: { color: '#0ea5e9', icon: 'Sparkles' },
        essentials: { color: '#0ea5e9', icon: 'Sparkles' },
        entropy: { color: '#64748b', icon: 'Flame' },
        home: { color: '#f59e0b', icon: 'Home' },
        family: { color: '#f59e0b', icon: 'Users' },
        health: { color: '#f43f5e', icon: 'Heart' },
        spouse: { color: '#ef4444', icon: 'User' },
        official: { color: '#4f46e5', icon: 'Laptop' },
        'social media': { color: '#ec4899', icon: 'GlassWater' },
      };

      const routineMap: Record<string, string> = {};
      routines.forEach(r => {
        routineMap[r.title.toLowerCase()] = r.id;
      });

      const parsedTasks = lines.map((line) => {
        let title = '';
        let routineName = '';
        let frequencyRaw = '';
        let durationRaw = '';
        let priorityRaw = '';
        let sphereRaw = '';
        let tagsRaw = '';
        let dueDateRaw = '';

        let workingLine = line;

        // 1. Find Routine
        for (const r of routinesList) {
          const idxOfR = workingLine.indexOf(r);
          if (idxOfR !== -1) {
            title = workingLine.substring(0, idxOfR).trim();
            routineName = r;
            workingLine = workingLine.substring(idxOfR + r.length).trim();
            break;
          }
        }
        if (!routineName) {
          title = workingLine;
          workingLine = '';
        }

        // 2. Find Frequency
        for (const f of frequencies) {
          if (workingLine.toLowerCase().startsWith(f.toLowerCase())) {
            frequencyRaw = f;
            workingLine = workingLine.substring(f.length).trim();
            break;
          }
        }

        // 3. Find Duration
        const durMatch = workingLine.match(/^(\d+\s*mins?|\d+\s*hours?|No Length|No Duration)/i);
        if (durMatch) {
          durationRaw = durMatch[0];
          workingLine = workingLine.substring(durationRaw.length).trim();
        }

        // 4. Date 1
        const date1Match = workingLine.match(/^([A-Z][a-z]{2}\s+\d{1,2})(?:,\s*(20\d{2}))?/);
        if (date1Match) {
          workingLine = workingLine.substring(date1Match[0].length).trim();
        }

        // 5. Priority
        const prioMatch = workingLine.match(/^([3210\-]{1,2}\s+(?:Top|High|Med|Low|Neg)|(?:Top|High|Med|Low|Neg))/i);
        if (prioMatch) {
          priorityRaw = prioMatch[0];
          workingLine = workingLine.substring(priorityRaw.length).trim();
        }

        // 6. Sphere (Area/Context)
        for (const s of spheres) {
          if (workingLine.toLowerCase().startsWith(s.toLowerCase())) {
            sphereRaw = s;
            workingLine = workingLine.substring(s.length).trim();
            break;
          }
        }

        // 7. Due Date
        const date2Match = workingLine.match(/^([A-Z][a-z]{2}\s+\d{1,2})(?:,\s*(20\d{2}))?/);
        if (date2Match) {
          dueDateRaw = date2Match[0];
          workingLine = workingLine.substring(date2Match[0].length).trim();
        } else if (workingLine.toLowerCase().startsWith('no due date')) {
          dueDateRaw = 'No Due Date';
          workingLine = workingLine.substring(11).trim();
        }

        // 8. Tags
        let tagsEndIdx = workingLine.length;
        for (const kw of trailKeywords) {
          const indexKw = workingLine.indexOf(kw);
          if (indexKw !== -1 && indexKw < tagsEndIdx) {
            tagsEndIdx = indexKw;
          }
        }
        tagsRaw = workingLine.substring(0, tagsEndIdx).trim();
        if (tagsRaw.toLowerCase() === 'no tags') {
          tagsRaw = '';
        }

        // Helper conversions
        const priorityVal = priorityRaw.toLowerCase();
        let parsedPriority = TaskPriority.MEDIUM;
        if (priorityVal.includes('top') || priorityVal.includes('urgent')) {
          parsedPriority = TaskPriority.URGENT;
        } else if (priorityVal.includes('high')) {
          parsedPriority = TaskPriority.HIGH;
        } else if (priorityVal.includes('low')) {
          parsedPriority = TaskPriority.LOW;
        } else if (priorityVal.includes('neg')) {
          parsedPriority = TaskPriority.NEGLIGIBLE;
        }

        let parsedDuration = 0;
        const durNorm = durationRaw.toLowerCase();
        if (durNorm && !durNorm.includes('no length')) {
          const minsMatch = durNorm.match(/(\d+)\s*min/);
          if (minsMatch) parsedDuration = parseInt(minsMatch[1], 10);
          const hoursMatch = durNorm.match(/(\d+(\.\d+)?)\s*hour/);
          if (hoursMatch) parsedDuration = Math.round(parseFloat(hoursMatch[1]) * 60);
        }

        const tagList: string[] = [];
        if (tagsRaw) {
          tagsRaw.split(/[,|;/]+/).forEach(s => {
            const cleaned = s.trim();
            if (cleaned) tagList.push(cleaned);
          });
        }
        if (sphereRaw && sphereRaw.toLowerCase() !== 'no context' && !tagList.includes(sphereRaw)) {
          tagList.push(sphereRaw);
        }

        let parsedDueDate: Date | null = null;
        if (dueDateRaw && !dueDateRaw.toLowerCase().includes('no due date')) {
          const dObj = new Date(dueDateRaw);
          if (!isNaN(dObj.getTime())) parsedDueDate = dObj;
        }

        let parsedRecurrenceConfig: any = { type: 'none' };
        const freqNorm = frequencyRaw.toLowerCase().trim();
        if (freqNorm && !freqNorm.includes('no repeat')) {
          if (freqNorm.includes('yearly') || freqNorm === 'annual') {
            parsedRecurrenceConfig = { type: 'interval', interval: 1, unit: 'years' };
          } else if (freqNorm.includes('bimonthly')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 2, unit: 'months' };
          } else if (freqNorm.includes('semiannually')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 6, unit: 'months' };
          } else if (freqNorm.includes('quarterly')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 3, unit: 'months' };
          } else if (freqNorm.includes('every 3 years')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 3, unit: 'years' };
          } else if (freqNorm.includes('every 2 years')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 2, unit: 'years' };
          } else if (freqNorm.includes('every 20 years')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 20, unit: 'years' };
          } else if (freqNorm.includes('daily')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 1, unit: 'days' };
          } else if (freqNorm.includes('every mon')) {
            parsedRecurrenceConfig = { type: 'weekly', weekDays: ['mo'] };
          } else if (freqNorm.includes('every sat')) {
            parsedRecurrenceConfig = { type: 'weekly', weekDays: ['sa'] };
          } else if (freqNorm.includes('every fri')) {
            parsedRecurrenceConfig = { type: 'weekly', weekDays: ['fr'] };
          } else if (freqNorm.includes('1st mon')) {
            parsedRecurrenceConfig = { type: 'monthly-relative', dayInstance: '1st', dayOfWeek: 'mo' };
          } else if (freqNorm.includes('end of month') || freqNorm.includes('eom')) {
            parsedRecurrenceConfig = { type: 'end-of-month' };
          } else if (freqNorm.includes('weekly')) {
            parsedRecurrenceConfig = { type: 'interval', interval: 1, unit: 'weeks' };
          }
        }

        return {
          title,
          routineName,
          parsedPriority,
          parsedDuration,
          parsedTags: tagList,
          parsedDueDate,
          parsedRecurrenceType: frequencyRaw.toLowerCase().includes('(s)') ? RecurrenceType.STRICT : RecurrenceType.COMPLETION,
          parsedRecurrenceConfig
        };
      });

      // Verification of tags and routines creation in small batches
      const uniqueTags = new Set<string>();
      const uniqueRoutines = new Set<string>();
      parsedTasks.forEach(pt => {
        pt.parsedTags.forEach(tg => uniqueTags.add(tg));
        if (pt.routineName) uniqueRoutines.add(pt.routineName);
      });

      // Align missing tags
      for (const tName of Array.from(uniqueTags)) {
        const exists = tags.some(t => t.name.toLowerCase() === tName.toLowerCase());
        if (!exists) {
          const spec = defaultTagSpecs[tName.toLowerCase()] || { color: suggestColor(tName, tags), icon: suggestIcon(tName, tags) };
          await metaService.addTag(tName, spec.color, spec.icon);
        }
      }

      // Align missing routines
      for (const rName of Array.from(uniqueRoutines)) {
        if (!routineMap[rName.toLowerCase()]) {
          const docRef = await routineService.addRoutine({
            title: rName,
            description: 'Automatic helper routines from Predefined remaining list',
            tags: []
          });
          if (docRef) {
            routineMap[rName.toLowerCase()] = docRef.id;
          }
        }
      }

      // Upload tasks in chunks
      const chunkSize = 15;
      for (let i = 0; i < parsedTasks.length; i += chunkSize) {
        const chunk = parsedTasks.slice(i, i + chunkSize);
        await Promise.all(chunk.map(async (pTask) => {
          const isRecurring = pTask.parsedRecurrenceConfig.type !== 'none';
          await taskService.addTask({
            title: pTask.title,
            type: isRecurring ? TaskType.RECURRING : TaskType.ONE_TIME,
            priority: pTask.parsedPriority,
            recurrenceType: pTask.parsedRecurrenceType,
            recurrence: pTask.parsedRecurrenceConfig,
            tags: pTask.parsedTags,
            routineId: pTask.routineName ? (routineMap[pTask.routineName.toLowerCase()] || '') : '',
            duration: pTask.parsedDuration,
            dueDate: pTask.parsedDueDate
          });
        }));
        setDeployRemainingProgress(Math.min(i + chunkSize, parsedTasks.length));
      }

      setDeployRemainingStatus('success');
      setRemainingTasksText('');
    } catch (err) {
      console.error(err);
      setDeployRemainingStatus('error');
    } finally {
      setDeployRemaininging(false);
    }
  };

  const handleImportPredefined = async () => {
    if (!auth.currentUser) return;
    setImporting(true);
    setImportProgress(0);
    setImportStatus('idle');
    try {
      await importPredefinedTasks(
        auth.currentUser.uid,
        tags,
        routines,
        (index, total) => {
          setImportProgress(index);
        }
      );
      setImportStatus('success');
    } catch (err) {
      console.error(err);
      setImportStatus('error');
    } finally {
      setImporting(false);
    }
  };

  const completedTasks = tasks.filter(t => t.status === 'completed' && !t.deleted);
  const deletedTasks = tasks.filter(t => t.deleted === true);

  const startEdit = (tag: Tag) => {
    setEditingTag(tag);
    setTagName(tag.name);
    setTagColor(tag.color);
    setTagIcon(tag.icon || 'Tag');
    setIsManuallyStyled(!tag.id.startsWith('temp-'));
  };

  const saveTag = async () => {
    if (!editingTag || !tagName) return;
    await metaService.updateTag(editingTag.id, { name: tagName, color: tagColor, icon: tagIcon });
    setEditingTag(null);
  };

  const currencies = CURRENCIES;

  // Derive completed (not deleted) and deleted tasks

  const handleRestoreCompleted = async (task: Task) => {
    await taskService.updateTask(task.id, { status: 'pending', completedAt: null });
  };

  const handleDeleteCompleted = async (task: Task) => {
    await taskService.deleteTask(task.id);
  };

  const handleRestoreDeleted = async (task: Task) => {
    await taskService.restoreTask(task.id);
  };

  const handlePermanentDelete = async (task: Task) => {
    await taskService.permanentlyDeleteTask(task.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-start">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40" 
        onClick={onClose}
      />

      {/* Side drawer */}
      <motion.div 
        initial={{ x: '-100%' }}
        animate={{ x: 0 }}
        exit={{ x: '-100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 220 }}
        className="relative bg-white h-full w-80 max-w-[90vw] shadow-2xl z-50 flex flex-col rounded-none outline-none border-r border-slate-205"
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-4 h-4 text-slate-500" />
            <span className="text-[15px] font-black text-slate-800">Settings</span>
          </div>
          <button 
            onClick={onClose} 
            className="text-lg font-bold text-slate-400 hover:text-slate-700 w-8 h-8 flex items-center justify-center hover:bg-slate-100 rounded-none transition-colors"
          >
            &times;
          </button>
        </div>

        {/* Scrollable Panel content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 scrollbar-hide">
          <div className="space-y-5">
              {/* Modules */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-extrabold text-slate-700">Modules</label>
                  <span className="text-[12px] font-semibold text-slate-400">{enabledFeatures.length} of 10 on</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'tasks', label: 'Tasks & Growth', icon: CheckSquare },
                    { id: 'routines', label: 'Routines', icon: Clock },
                    { id: 'credit', label: 'Calculators', icon: Calculator },
                    { id: 'finance', label: 'Finance', icon: Wallet },
                    { id: 'lists', label: 'Lists', icon: ListTodo },
                    { id: 'renewals', label: 'Renewals', icon: CreditCard },
                    { id: 'calories', label: 'Nutrition', icon: Flame },
                    { id: 'vehicle', label: 'Vehicle', icon: Car },
                    { id: 'inventory', label: 'Inventory', icon: Package },
                    { id: 'battery', label: 'Battery', icon: Zap }
                  ].map((feat) => {
                    const isChecked = enabledFeatures.includes(feat.id as AppFeature);
                    const FeatIcon = feat.icon;
                    return (
                      <button
                        key={feat.id}
                        type="button"
                        onClick={() => toggleFeature(feat.id as AppFeature)}
                        aria-pressed={isChecked}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                          isChecked ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-400'
                        }`}
                      >
                        <FeatIcon className="w-4 h-4 shrink-0" />
                        <span className="text-[12px] font-bold truncate">{feat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Currency setup */}
              <div className="space-y-2">
                <label className="text-[12px] font-extrabold text-slate-700">Currency</label>
                <select 
                  value={curr}
                  onChange={(e) => {
                    const selectedCode = e.target.value;
                    const c = currencies.find(curr => curr.code === selectedCode);
                    if (c) {
                      setCurr(c.code);
                      setSym(c.symbol);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-none px-3 py-2 text-xs font-bold focus:ring-2 focus:ring-slate-900 outline-none transition-all"
                >
                  {currencies.map(c => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              {/* Life areas */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-bold text-slate-400 uppercase tracking-wider">Categories</label>
                  <button
                    onClick={() => {
                      const newId = 'temp-' + Date.now();
                      const newTag: Tag = { id: newId, name: 'New category', color: COLOR_GROUPS[0].colors[5], icon: 'Tag', userId: auth.currentUser!.uid };
                      startEdit(newTag);
                    }}
                    className="text-[11px] font-black uppercase text-white bg-slate-900 px-2 py-1 rounded-none hover:bg-slate-800 transition-all"
                  >
                    Create New
                  </button>
                </div>
                
                <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto pr-1 scrollbar-hide">
                  {((editingTag && editingTag.id.startsWith('temp-')) ? [editingTag, ...tags] : tags).map(tag => (
                    <div key={tag.id} className={editingTag?.id === tag.id ? "w-full" : "shrink-0"}>
                      {(editingTag?.id === tag.id) ? (
                        <div className="w-full p-3 bg-slate-50 rounded-none border border-slate-200 animate-in fade-in zoom-in-95 space-y-2">
                          <div className="space-y-1">
                            <label className="text-[11px] font-black text-slate-400 uppercase tracking-wider">Category name</label>
                            <input 
                              className="w-full bg-white border border-slate-200 rounded-none px-2 py-1.5 text-xs font-bold outline-none focus:border-slate-400" 
                              value={tagName}
                              onChange={e => setTagName(e.target.value)}
                              placeholder="e.g. Work, Health, Personal..."
                            />
                          </div>

                          {/* Interactive Style Designer */}
                          <div className="space-y-2.5 p-2.5 bg-white border border-slate-100 rounded-sm">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                              <p className="text-[8.5px] font-black text-slate-400 uppercase tracking-tight">Style Customization</p>
                              {isManuallyStyled && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsManuallyStyled(false);
                                    setTagColor(suggestColor(tagName, tags));
                                    setTagIcon(suggestIcon(tagName, tags));
                                  }}
                                  className="text-[11px] font-extrabold text-blue-600 hover:text-blue-800 uppercase tracking-wider transition-colors"
                                >
                                  Reset to Auto
                                </button>
                              )}
                            </div>

                            {/* Live Preview Display Card & Name Badge */}
                            <div className="flex items-center gap-2 p-1.5 bg-slate-50 border border-slate-150/40 rounded-sm">
                              <div 
                                className="w-7 h-7 rounded-none flex items-center justify-center text-white shrink-0 shadow-sm transition-all duration-300" 
                                style={{ backgroundColor: tagColor || '#64748b' }}
                              >
                                <DynamicIcon name={tagIcon || 'Tag'} size={12} color="white" />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="text-[11px] font-black uppercase text-slate-400 leading-none">
                                  {isManuallyStyled ? '✨ Custom Style' : '⚡ Auto-Suggested'}
                                </span>
                                <span className="text-[12px] font-extrabold text-slate-700 mt-0.5 leading-none truncate">
                                  {tagName.trim() || 'New category'}
                                </span>
                              </div>
                            </div>

                            {/* Color Selector */}
                            <div className="space-y-1">
                              <label className="text-[11px] font-black text-slate-400 uppercase tracking-wider block">Custom Color</label>
                              <div className="flex flex-wrap gap-1">
                                {[
                                  '#64748b', '#ef4444', '#f97316', '#fbbf24', '#eab308', '#84cc16',
                                  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6',
                                  '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e'
                                ].map(colorHex => {
                                  const isSelected = tagColor === colorHex;
                                  return (
                                    <button
                                      key={colorHex}
                                      type="button"
                                      onClick={() => {
                                        setTagColor(colorHex);
                                        setIsManuallyStyled(true);
                                      }}
                                      className="w-4 h-4 rounded-full border border-slate-200 shadow-sm transition-transform hover:scale-110 flex items-center justify-center shrink-0"
                                      style={{ backgroundColor: colorHex }}
                                      title={colorHex}
                                    >
                                      {isSelected && (
                                        <div className="w-1.5 h-1.5 rounded-full bg-white shadow-xs" />
                                      )}
                                    </button>
                                  );
                                })}
                                {/* Custom Color Picker Input Button */}
                                <div className="relative w-4 h-4 rounded-full border border-dashed border-slate-300 bg-white hover:border-slate-500 transition-all flex items-center justify-center cursor-pointer overflow-hidden shadow-sm shrink-0">
                                  <span className="text-[11px] font-bold text-slate-500 leading-none" style={{ marginTop: '-1px' }}>+</span>
                                  <input 
                                    type="color" 
                                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" 
                                    value={tagColor || '#64748b'}
                                    onChange={e => {
                                      setTagColor(e.target.value);
                                      setIsManuallyStyled(true);
                                    }}
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Icon Selector Categories */}
                            <div className="space-y-1 pt-1 border-t border-slate-100">
                              <label className="text-[11px] font-black text-slate-400 uppercase tracking-wider block">Custom Icon</label>
                              <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-none border-b border-slate-100 flex-nowrap shrink-0">
                                {ICON_GROUPS.map(grp => (
                                  <button
                                    key={grp.name}
                                    type="button"
                                    onClick={() => setSelectedIconGroupTab(grp.name)}
                                    className={`text-[11px] font-black uppercase whitespace-nowrap px-1.5 py-0.5 border-b transition-all shrink-0 ${
                                      selectedIconGroupTab === grp.name 
                                        ? 'border-slate-800 text-slate-800 font-black' 
                                        : 'border-transparent text-slate-450 text-slate-400 hover:text-slate-600'
                                    }`}
                                  >
                                    {grp.name.split(' ')[0]}
                                  </button>
                                ))}
                              </div>

                              {/* Icons Grid for Active Tab */}
                              <div className="grid grid-cols-6 gap-1 max-h-24 overflow-y-auto p-1 bg-slate-50 border border-slate-100 rounded-sm scrollbar-hide">
                                {(ICON_GROUPS.find(g => g.name === selectedIconGroupTab)?.icons || []).map(iconName => {
                                  const isSelected = tagIcon === iconName;
                                  return (
                                    <button
                                      key={iconName}
                                      type="button"
                                      onClick={() => {
                                        setTagIcon(iconName);
                                        setIsManuallyStyled(true);
                                      }}
                                      className={`p-1.5 rounded-none flex items-center justify-center transition-all ${
                                        isSelected 
                                          ? 'bg-slate-900 text-white font-bold shadow-sm scale-105 z-10' 
                                          : 'bg-white text-slate-500 hover:bg-slate-200 hover:text-slate-800 border border-slate-100'
                                      }`}
                                      title={iconName}
                                    >
                                      <DynamicIcon name={iconName} size={10} />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                          
                          <div className="flex gap-1.5 pt-1">
                            <button onClick={async () => {
                              if (editingTag.id.startsWith('temp-')) {
                                await metaService.addTag(tagName, tagColor, tagIcon);
                              } else {
                                await saveTag();
                              }
                              setEditingTag(null);
                            }} className="flex-1 bg-slate-900 text-white py-1.5 rounded-none text-[11px] font-black uppercase">Save</button>
                            <button onClick={() => setEditingTag(null)} className="flex-1 bg-slate-200 text-slate-500 py-1.5 rounded-none text-[11px] font-black uppercase">Cancel</button>
                          </div>
                          {!editingTag.id.startsWith('temp-') && (
                            <button 
                              onClick={async () => {
                                if (isConfirmingTagDelete === tag.id) {
                                  await (metaService as any).deleteTag(tag.id);
                                  setEditingTag(null);
                                  setIsConfirmingTagDelete(null);
                                } else {
                                  setIsConfirmingTagDelete(tag.id);
                                  setTimeout(() => setIsConfirmingTagDelete(null), 4000);
                                }
                              }} 
                              className={`w-full mt-1 text-[11px] font-black uppercase py-1.5 transition-all ${
                                isConfirmingTagDelete === tag.id
                                  ? 'bg-rose-600 text-white animate-pulse'
                                  : 'text-rose-500 hover:bg-rose-50'
                              }`}
                            >
                              {isConfirmingTagDelete === tag.id ? 'Confirm Remove Area?' : 'Remove Area'}
                            </button>
                          )}
                        </div>
                      ) : (
                        <div 
                          onClick={() => startEdit(tag)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-none hover:bg-slate-50 border border-slate-200 bg-white cursor-pointer hover:border-slate-400 transition-all"
                        >
                          <div className="w-4 h-4 rounded-none flex items-center justify-center text-white shrink-0" style={{ backgroundColor: tag.color }}>
                            <DynamicIcon name={tag.icon || 'Tag'} size={8} color="white" />
                          </div>
                          <span className="text-[12px] font-bold text-slate-700">{tag.name}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Help */}
              <div className="pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onReplayTour?.()}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-sky-50 text-sky-700 active:bg-sky-100 text-left"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span className="flex-1">
                    <span className="block text-[13px] font-bold">App tour</span>
                    <span className="block text-[12px] text-sky-600/80">Replay the intro to features and navigation</span>
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Save settings */}
              <button 
                onClick={() => onSave({ ...settings, currency: curr, currencySymbol: sym, enabledFeatures, hasConfiguredFeatures: true })} 
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-black py-2.5 rounded-none text-[11px] tracking-widest uppercase transition-all"
              >
                Save settings
              </button>

              {/* Session Profile */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-3 bg-slate-50 p-2 border border-slate-105 rounded-none">
                  {(auth.currentUser?.photoURL || getStoredUserSession()?.photoURL) ? (
                    <img src={auth.currentUser?.photoURL || getStoredUserSession()?.photoURL || ''} alt="" className="w-8 h-8 rounded-none border border-white shadow-sm" />
                  ) : (
                    <div className="w-8 h-8 bg-slate-200 rounded-none flex items-center justify-center text-slate-400">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                  <div className="flex-1 overflow-hidden">
                    <p className="text-[11px] font-black text-slate-900 truncate tracking-tight">{auth.currentUser?.displayName || getStoredUserSession()?.displayName || 'Signed in'}</p>
                    <p className="text-[11px] font-medium text-slate-400 truncate">{auth.currentUser?.email || getStoredUserSession()?.email}</p>
                  </div>
                </div>
                <UsageMeter />
                <UpdateStatus />
                <button 
                  onClick={() => {
                    const uid = auth.currentUser?.uid;
                    clearUserSession(uid);
                    appSignOut();
                  }} 
                  className="w-full flex items-center justify-center gap-1.5 bg-rose-50 text-rose-500 hover:bg-rose-100 py-2.5 rounded-none font-black text-[11px] uppercase tracking-wide transition-all border border-rose-100 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Log out
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
  );
}

function TaskForm({ task, prefill, tags, projects, routines, goals, onClose, refreshMeta }: { 
  task?: Task,
  prefill?: { goalId?: string; projectId?: string },
  tags: Tag[], 
  projects: Project[], 
  routines: Routine[],
  goals: Goal[], 
  onClose: () => void,
  refreshMeta: () => void 
}) {
  const [titles, setTitles] = useState<string[]>(task ? [task.title] : ['']);
  const [priority, setPriority] = useState<TaskPriority>(task?.priority || TaskPriority.NEGLIGIBLE);
  const [type, setType] = useState<TaskType>(task?.type || TaskType.ONE_TIME);
  const [recType, setRecType] = useState<RecurrenceType>(task?.recurrenceType || RecurrenceType.COMPLETION);
  const [dueDate, setDueDate] = useState<string>(() => {
    const d = safeDate(task?.dueDate);
    return format(d || new Date(), 'yyyy-MM-dd');
  });
  const [dueTime, setDueTime] = useState<string>(() => {
    const d = safeDate(task?.dueDate);
    return format(d || new Date(), 'HH:mm');
  });
  const [selectedTags, setSelectedTags] = useState<string[]>(() => {
    if (task?.tags) return task.tags;
    const initialType = task?.type || TaskType.ONE_TIME;
    if (initialType === TaskType.ONE_TIME) return [];
    if (tags && tags.length > 0) return [tags[0].name];
    return [];
  });
  const [projectId, setProjectId] = useState(task?.projectId || prefill?.projectId || '');
  const [routineId, setRoutineId] = useState(task?.routineId || '');
  const [goalId, setGoalId] = useState(task?.goalId || prefill?.goalId || '');
  const [duration, setDuration] = useState(task?.duration || 5);
  const [durationHrs, setDurationHrs] = useState<number>(() => Math.floor((task?.duration || 5) / 60));
  const [durationMins, setDurationMins] = useState<number>(() => (task?.duration || 5) % 60);
  const [isDurationDropdownOpen, setIsDurationDropdownOpen] = useState(false);

  useEffect(() => {
    setDuration((durationHrs * 60) + durationMins);
  }, [durationHrs, durationMins]);
  const [trackingType, setTrackingType] = useState<TrackingType>(task?.trackingType || 'tick');
  const [recurrence, setRecurrence] = useState<RecurrenceConfig>(task?.recurrence || { 
    type: 'interval', 
    interval: 1, 
    unit: 'days',
    weekDays: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
    dayInstance: '1st',
    dayOfWeek: 'mo'
  });

  // In-line creation states
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [showNewGoal, setShowNewGoal] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [showNewRoutine, setShowNewRoutine] = useState(false);
  const [newRoutineTitle, setNewRoutineTitle] = useState('');
  const [tagSearch, setTagSearch] = useState('');
  const [showWarning, setShowWarning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleProjectIdChange = (id: string) => {
    setProjectId(id);
    if (id) {
      const project = projects.find(p => p.id === id);
      if (project?.goalId) {
        setGoalId(project.goalId);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const activeTitles = titles.map(t => t.trim()).filter(Boolean);
    if (activeTitles.length === 0) return;
    if (type === TaskType.RECURRING && selectedTags.length === 0) {
      setShowWarning(true);
      setTimeout(() => setShowWarning(false), 3000);
      return;
    }

    setIsSubmitting(true);
    try {
      const baseTaskData = {
        priority,
        type,
        recurrenceType: type === TaskType.RECURRING ? recType : undefined,
        recurrence: type === TaskType.RECURRING ? recurrence : undefined,
        trackingType: type === TaskType.RECURRING ? trackingType : undefined,
        dueDate: dueDate ? new Date(`${dueDate}T${dueTime || '09:00'}:00`) : null,
        tags: selectedTags,
        projectId: projectId || null,
        routineId: routineId || null,
        goalId: goalId || null,
        duration,
        count: 1
      };

      if (task) {
        await taskService.updateTask(task.id, { ...baseTaskData, title: activeTitles[0] });
      } else {
        for (const t of activeTitles) {
          await taskService.addTask({ ...baseTaskData, title: t });
        }
      }
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleTag = (tagName: string) => {
    setSelectedTags(prev => prev.includes(tagName) ? prev.filter(t => t !== tagName) : [...prev, tagName]);
  };

  const handleAddTag = async () => {
    if (!newTagName.trim()) return;
    const cleanName = newTagName.trim();
    await metaService.addTag(cleanName, suggestColor(cleanName, tags), suggestIcon(cleanName, tags));
    toggleTag(cleanName);
    setNewTagName('');
    setShowNewTag(false);
  };

  const handleAddGoal = async () => {
    if (!newGoalTitle.trim()) return;
    const res = await metaService.addGoal({ title: newGoalTitle, description: '', userId: auth.currentUser!.uid });
    setGoalId(res.id);
    setNewGoalTitle('');
    setShowNewGoal(false);
    refreshMeta();
  };

  const handleAddProject = async () => {
    if (!newProjectTitle.trim()) return;
    const res = await metaService.addProject({ title: newProjectTitle, description: '', userId: auth.currentUser!.uid, goalId: goalId || undefined });
    setProjectId(res.id);
    setNewProjectTitle('');
    setShowNewProject(false);
    refreshMeta();
  };

  const handleAddRoutine = async () => {
    if (!newRoutineTitle.trim()) return;
    const res = await routineService.addRoutine({ title: newRoutineTitle, description: '', tags: selectedTags });
    if (res) setRoutineId(res.id);
    setNewRoutineTitle('');
    setShowNewRoutine(false);
    refreshMeta();
  };

  const filteredTags = tags.filter(t => t.name.toLowerCase().includes(tagSearch.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-[2rem] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100"
      >
        <div className="p-6 max-h-[85vh] overflow-y-auto scrollbar-hide">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-xl font-black text-slate-900 tracking-tight">{task ? 'Edit Task' : 'New Task'}</h2>
            <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-full transition-colors text-slate-400 hover:text-slate-700 text-lg">&times;</button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {showWarning && (
              <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold rounded-xl flex items-center gap-2 animate-bounce">
                <span>⚠️</span>
                <span>Please pick at least one category below to save the task.</span>
              </div>
            )}
            {/* Primary Objective Input Group */}
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-450 uppercase tracking-wider block pl-0.5">
                {task ? 'Task name' : 'Task name (use + to add several)'}
              </label>
              <div className="space-y-2 max-h-40 overflow-y-auto scrollbar-thin pr-1">
                {titles.map((t, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input 
                      autoFocus={idx === titles.length - 1 && !task}
                      className={`w-full text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 placeholder:text-slate-350 focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition-all outline-none ${showWarning ? 'ring-2 ring-amber-400' : ''}`} 
                      placeholder={idx === 0 ? "What needs doing?" : "Add another task..."}
                      value={t}
                      onChange={e => {
                        const newTitles = [...titles];
                        newTitles[idx] = e.target.value;
                        setTitles(newTitles);
                      }}
                      required={titles.length === 1}
                    />
                    {!task && (
                      <div className="flex items-center gap-1 shrink-0">
                        {idx > 0 && (
                          <button 
                            type="button" 
                            onClick={() => {
                              setTitles(prev => prev.filter((_, i) => i !== idx));
                            }}
                            className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-xl transition-colors hover:scale-105 active:scale-95 animate-in fade-in zoom-in duration-200"
                            title="Remove Task"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {idx === titles.length - 1 && (
                          <button 
                            type="button" 
                            onClick={() => {
                              setTitles(prev => [...prev, '']);
                            }}
                            className="p-1.5 bg-slate-900 text-white hover:bg-slate-800 rounded-xl transition-colors hover:scale-105 active:scale-95"
                            title="Add Task"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Taxonomy Alignment Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Goal Selection */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-0.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Goal</label>
                  <button type="button" onClick={() => setShowNewGoal(true)} className="text-[9px] font-bold text-slate-900 hover:underline hover:scale-105 transition-all">+ New</button>
                </div>
                {showNewGoal ? (
                  <div className="flex gap-1 animate-in fade-in zoom-in-95">
                    <input className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px] font-bold outline-none" placeholder="Title..." value={newGoalTitle} onChange={e => setNewGoalTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), handleAddGoal())} />
                    <button type="button" onClick={handleAddGoal} className="bg-slate-900 text-white p-1 rounded-xl"><Plus className="w-3 h-3"/></button>
                  </div>
                ) : (
                  <select className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl px-2 py-1.5 text-xs font-bold outline-none transition-all" value={goalId} onChange={e => setGoalId(e.target.value)}>
                    <option value="">None</option>
                    {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
                  </select>
                )}
              </div>

              {/* Project Selection */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-0.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Project</label>
                  <button type="button" onClick={() => setShowNewProject(true)} className="text-[9px] font-bold text-slate-900 hover:underline hover:scale-105 transition-all">+ New</button>
                </div>
                {showNewProject ? (
                  <div className="flex gap-1 animate-in fade-in zoom-in-95">
                    <input className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px] font-bold outline-none" placeholder="Title..." value={newProjectTitle} onChange={e => setNewProjectTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), handleAddProject())} />
                    <button type="button" onClick={handleAddProject} className="bg-slate-900 text-white p-1 rounded-xl"><Plus className="w-3 h-3"/></button>
                  </div>
                ) : (
                  <select className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl px-2 py-1.5 text-xs font-bold outline-none transition-all" value={projectId} onChange={e => handleProjectIdChange(e.target.value)}>
                    <option value="">None</option>
                    {projects.filter(p => !goalId || p.goalId === goalId).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                )}
              </div>

              {/* Routine Selection */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-0.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Routine</label>
                  <button type="button" onClick={() => setShowNewRoutine(true)} className="text-[9px] font-bold text-slate-900 hover:underline hover:scale-105 transition-all">+ New</button>
                </div>
                {showNewRoutine ? (
                  <div className="flex gap-1 animate-in fade-in zoom-in-95">
                    <input className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px] font-bold outline-none" placeholder="Title..." value={newRoutineTitle} onChange={e => setNewRoutineTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), handleAddRoutine())} />
                    <button type="button" onClick={handleAddRoutine} className="bg-slate-900 text-white p-1 rounded-xl"><Plus className="w-3 h-3"/></button>
                  </div>
                ) : (
                  <select className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl px-2 py-1.5 text-xs font-bold outline-none transition-all" value={routineId} onChange={e => setRoutineId(e.target.value)}>
                    <option value="">None</option>
                    {routines.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
                  </select>
                )}
              </div>
            </div>

            {/* Schedule & Timing Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Target Date */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">Target Date</label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input 
                    type="date" 
                    className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl py-1.5 pl-9 pr-2 text-xs font-bold outline-none transition-all focus:border-slate-900" 
                    value={dueDate}
                    onChange={e => setDueDate(e.target.value)}
                  />
                </div>
              </div>

              {/* Target Time */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">Target Time</label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input 
                    type="time" 
                    className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl py-1.5 pl-9 pr-2 text-xs font-bold outline-none transition-all focus:border-slate-900" 
                    value={dueTime}
                    onChange={e => setDueTime(e.target.value)}
                  />
                </div>
              </div>

              {/* Duration Select */}
              <div className="space-y-1 relative">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">
                  {trackingType === 'batch log' ? 'Est per count' : 'Duration'}
                </label>
                
                {/* Trigger Button */}
                <button
                  type="button"
                  onClick={() => setIsDurationDropdownOpen(!isDurationDropdownOpen)}
                  className="w-full bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl py-2 px-3 text-xs font-bold outline-none transition-all flex items-center justify-between text-slate-700 hover:text-slate-900 focus:border-slate-900"
                >
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      {durationHrs > 0 ? `${durationHrs}h ` : ''}
                      {durationMins > 0 || durationHrs === 0 ? `${durationMins}m` : ''}
                    </span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {/* Dropdown Overlay */}
                {isDurationDropdownOpen && (
                  <>
                    {/* Transparent Click-Outside Backdrop */}
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setIsDurationDropdownOpen(false)} 
                    />
                    
                    {/* Dual Roller Box */}
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-xl p-3 z-50 animate-in fade-in slide-in-from-top-1 duration-150">
                      <div className="grid grid-cols-2 gap-3 text-center mb-2">
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest pb-1 border-b border-slate-100">Hours</div>
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest pb-1 border-b border-slate-100">Minutes</div>
                      </div>
                      
                      <div className="flex gap-2">
                        {/* Hours List */}
                        <div className="flex-1 max-h-36 overflow-y-auto scrollbar-none space-y-0.5 py-1 px-0.5 bg-slate-50 rounded-lg">
                          {Array.from({ length: 24 }).map((_, h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => {
                                setDurationHrs(h);
                              }}
                              className={`w-full py-1 text-center rounded-md font-mono text-xs font-bold transition-all ${
                                durationHrs === h 
                                  ? 'bg-slate-900 text-white shadow-sm' 
                                  : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                              }`}
                            >
                              {h}
                            </button>
                          ))}
                        </div>

                        {/* Minutes List */}
                        <div className="flex-1 max-h-36 overflow-y-auto scrollbar-none space-y-0.5 py-1 px-0.5 bg-slate-50 rounded-lg">
                          {Array.from({ length: 60 }).map((_, m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setDurationMins(m);
                              }}
                              className={`w-full py-1 text-center rounded-md font-mono text-xs font-bold transition-all ${
                                durationMins === m 
                                  ? 'bg-slate-900 text-white shadow-sm' 
                                  : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                              }`}
                            >
                              {m < 10 ? `0${m}` : m}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Done Button */}
                      <button
                        type="button"
                        onClick={() => setIsDurationDropdownOpen(false)}
                        className="w-full mt-3 bg-slate-900 text-white rounded-lg py-1.5 text-xs font-bold hover:bg-slate-800 transition-colors"
                      >
                        Done
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Strategy & Importance Grid */}
            <div className={`grid grid-cols-1 ${type === TaskType.RECURRING ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
              {/* Priority Select */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">Priority</label>
                <div className="p-0.5 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-5 gap-0.5">
                  {Object.values(TaskPriority).sort((a, b) => Number(a) - Number(b)).map(p => {
                    const meta = (({
                      [TaskPriority.NEGLIGIBLE]: { label: 'Negl', icon: ArrowDown },
                      [TaskPriority.LOW]: { label: 'Low', icon: ArrowDown },
                      [TaskPriority.MEDIUM]: { label: 'Med', icon: Circle },
                      [TaskPriority.HIGH]: { label: 'High', icon: ArrowUp },
                      [TaskPriority.URGENT]: { label: 'Urg', icon: Zap }
                    }) as any)[p];
                    
                    if (!meta) return null;
                    
                    const isSelected = priority === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPriority(p)}
                        className={`py-1 rounded-md text-[8px] font-bold capitalize flex flex-col items-center justify-center gap-0.5 transition-all ${
                          isSelected 
                            ? 'bg-slate-900 border-transparent text-white shadow-sm' 
                            : 'hover:bg-slate-100 bg-transparent text-slate-400'
                        }`}
                      >
                        {React.createElement(meta.icon, { className: "w-2 h-2" })}
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Task Type Switch */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">Type</label>
                <div className="flex bg-slate-50 border border-slate-200 p-0.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setType(TaskType.ONE_TIME)}
                    className={`flex-1 py-1 px-2 rounded-lg text-xs font-bold capitalize transition-all ${type === TaskType.ONE_TIME ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-700'}`}
                  >
                    Once
                  </button>
                  <button
                    type="button"
                    onClick={() => setType(TaskType.RECURRING)}
                    className={`flex-1 py-1 px-2 rounded-lg text-xs font-bold capitalize transition-all ${type === TaskType.RECURRING ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-700'}`}
                  >
                    Recur
                  </button>
                </div>
              </div>

              {/* Logging Protocol */}
              {type === TaskType.RECURRING && (
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block pl-0.5">How to track it</label>
                  <div className="flex bg-slate-50 border border-slate-200 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setTrackingType('tick')}
                      className={`flex-1 py-1 rounded-lg text-[9px] font-bold capitalize transition-all ${trackingType === 'tick' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-700'}`}
                    >
                      Tick
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrackingType('batch log')}
                      className={`flex-1 py-1 rounded-lg text-[9px] font-bold capitalize transition-all ${trackingType === 'batch log' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-700'}`}
                    >
                      Batch
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrackingType('time log')}
                      className={`flex-[1.2] py-1 rounded-lg text-[9px] font-bold capitalize transition-all ${trackingType === 'time log' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-700'}`}
                    >
                      Time
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Life Areas & Spheres */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Categories</label>
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2 py-0.5 max-w-[160px]">
                  <Search className="w-2.5 h-2.5 text-slate-400" />
                  <input 
                    className="text-[10px] outline-none flex-1 bg-transparent font-bold placeholder:text-slate-350" 
                    placeholder="Search areas..."
                    value={tagSearch}
                    onChange={e => setTagSearch(e.target.value)}
                  />
                  <button type="button" onClick={() => setShowNewTag(true)} className="w-3.5 h-3.5 rounded-lg bg-slate-900 flex items-center justify-center hover:bg-slate-800 transition-colors">
                    <Plus className="w-2 h-2 text-white" />
                  </button>
                </div>
              </div>
              
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto p-1.5 bg-slate-50 rounded-xl border border-slate-150">
                {filteredTags.map(tag => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.name)}
                    className={`px-2 py-1 rounded-lg text-[9px] font-bold transition-all border flex items-center gap-1 ${
                      selectedTags.includes(tag.name)
                        ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                        : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    <DynamicIcon name={tag.icon || 'Tag'} size={10} color={selectedTags.includes(tag.name) ? 'white' : tag.color} />
                    {tag.name}
                  </button>
                ))}
              </div>

              {showNewTag && (
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex gap-1.5">
                    <input 
                      className="flex-1 bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold outline-none focus:border-slate-900" 
                      placeholder="Category name..."
                      value={newTagName}
                      onChange={e => setNewTagName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                    />
                    <button type="button" onClick={handleAddTag} className="bg-slate-900 text-white px-2.5 py-1 rounded-lg text-[10px] font-bold">Add</button>
                    <button type="button" onClick={() => setShowNewTag(false)} className="text-slate-400 hover:text-slate-600 text-[10px] font-bold">Cancel</button>
                  </div>
                </div>
              )}
            </div>

            {/* Recurrence Details Container */}
            {type === TaskType.RECURRING && (
              <div className="space-y-2 p-2.5 bg-slate-50 rounded-xl border border-slate-150 animate-in slide-in-from-top-1 duration-200">
                {/* Recurrence Type Toggle */}
                <div className="flex bg-white p-0.5 rounded-lg shadow-sm border border-slate-150">
                  <button
                    type="button"
                    onClick={() => setRecType(RecurrenceType.STRICT)}
                    className={`flex-1 py-1 px-1 rounded-md text-[9px] font-bold capitalize transition-all flex items-center justify-center gap-1 ${recType === RecurrenceType.STRICT ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    {recType === RecurrenceType.STRICT && <Check className="w-2.5 h-2.5" />} From Due Date
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecType(RecurrenceType.COMPLETION)}
                    className={`flex-1 py-1 px-1 rounded-md text-[9px] font-bold capitalize transition-all flex items-center justify-center gap-1 ${recType === RecurrenceType.COMPLETION ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    {recType === RecurrenceType.COMPLETION && <Check className="w-2.5 h-2.5" />} From Completion
                  </button>
                </div>

                {/* Recurrence Options */}
                <div className="space-y-0.5 bg-white rounded-lg border border-slate-150 overflow-hidden">
                  {/* No Repeat */}
                  <div 
                    onClick={() => setRecurrence({ ...recurrence, type: 'none' })}
                    className={`flex items-center px-3 py-1.5 cursor-pointer transition-all border-b border-slate-50 last:border-0 ${recurrence.type === 'none' ? 'bg-blue-50/40 border-l-2 border-l-slate-900 font-extrabold' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`text-[11px] font-bold ${recurrence.type === 'none' ? 'text-slate-900' : 'text-slate-500'}`}>No Repeat</span>
                  </div>

                  {/* Every X Days/Weeks... */}
                  <div 
                    onClick={() => setRecurrence({ ...recurrence, type: 'interval' })}
                    className={`flex items-center gap-2 px-3 py-1.5 cursor-pointer transition-all border-b border-slate-50 last:border-0 ${recurrence.type === 'interval' ? 'bg-blue-50/40 border-l-2 border-l-slate-900' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`text-[11px] font-bold ${recurrence.type === 'interval' ? 'text-slate-900' : 'text-slate-500'}`}>Every</span>
                    <input 
                      type="number" 
                      value={recurrence.interval || 1} 
                      onChange={e => setRecurrence({ ...recurrence, type: 'interval', interval: parseInt(e.target.value) || 1 })}
                      onClick={e => e.stopPropagation()}
                      className="w-10 bg-white border border-slate-200 rounded-lg py-0.5 px-1 text-[11px] font-bold text-center outline-none focus:border-slate-900"
                    />
                    <select 
                      value={recurrence.unit || 'days'} 
                      onChange={e => setRecurrence({ ...recurrence, type: 'interval', unit: e.target.value as any })}
                      onClick={e => e.stopPropagation()}
                      className="bg-white border border-slate-200 rounded-lg py-0.5 px-1.5 text-[11px] font-bold outline-none"
                    >
                      <option value="days">Days</option>
                      <option value="weeks">Weeks</option>
                      <option value="months">Months</option>
                      <option value="years">Years</option>
                    </select>
                  </div>

                  {/* Every [Days of Week] */}
                  <div 
                    onClick={() => setRecurrence({ ...recurrence, type: 'weekly' })}
                    className={`flex flex-col gap-1.5 px-3 py-2 cursor-pointer transition-all border-b border-slate-50 last:border-0 ${recurrence.type === 'weekly' ? 'bg-blue-50/40 border-l-2 border-l-slate-900' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`text-[11px] font-bold ${recurrence.type === 'weekly' ? 'text-slate-900' : 'text-slate-500'}`}>Every Day of Week</span>
                    <div className="flex gap-1 overflow-x-auto scrollbar-hide py-0.5">
                      {['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map(day => (
                        <button
                          key={day}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const current = recurrence.weekDays || [];
                            const allDays = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
                            
                            let next;
                            if (current.length === 0) {
                              next = allDays;
                            } else if (current.length === allDays.length) {
                              next = current.filter(d => d !== day);
                            } else if (current.length === 1 && current.includes(day)) {
                              next = current.filter(d => d !== day);
                            } else {
                              next = current.includes(day) ? current.filter(d => d !== day) : [...current, day];
                            }
                            
                            setRecurrence({ ...recurrence, type: 'weekly', weekDays: next });
                          }}
                          className={`w-7 h-7 rounded-md border text-[9px] font-bold capitalize transition-all flex items-center justify-center ${
                            recurrence.type === 'weekly' && recurrence.weekDays?.includes(day)
                              ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                              : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
                          }`}
                        >
                          {day}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* On the Xth Yday */}
                  <div 
                    onClick={() => setRecurrence({ ...recurrence, type: 'monthly-relative' })}
                    className={`flex items-center gap-2 px-3 py-1.5 cursor-pointer transition-all border-b border-slate-50 last:border-0 ${recurrence.type === 'monthly-relative' ? 'bg-blue-50/40 border-l-2 border-l-slate-900 font-bold' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`text-[11px] font-bold ${recurrence.type === 'monthly-relative' ? 'text-slate-900' : 'text-slate-500'}`}>On the</span>
                    <select 
                      value={recurrence.dayInstance || '1st'} 
                      onChange={e => setRecurrence({ ...recurrence, type: 'monthly-relative', dayInstance: e.target.value as any })}
                      onClick={e => e.stopPropagation()}
                      className="bg-white border border-slate-200 rounded-lg py-0.5 px-1.5 text-[11px] font-bold outline-none"
                    >
                      <option value="1st">1st</option>
                      <option value="2nd">2nd</option>
                      <option value="3rd">3rd</option>
                      <option value="4th">4th</option>
                      <option value="last">last</option>
                    </select>
                    <select 
                      value={recurrence.dayOfWeek || 'mo'} 
                      onChange={e => setRecurrence({ ...recurrence, type: 'monthly-relative', dayOfWeek: e.target.value as any })}
                      onClick={e => e.stopPropagation()}
                      className="bg-white border border-slate-200 rounded-lg py-0.5 px-1.5 text-[11px] font-bold outline-none"
                    >
                      <option value="mo">Mo</option>
                      <option value="tu">Tu</option>
                      <option value="we">We</option>
                      <option value="th">Th</option>
                      <option value="fr">Fr</option>
                      <option value="sa">Sa</option>
                      <option value="su">Su</option>
                    </select>
                  </div>

                  {/* End of Month */}
                  <div 
                    onClick={() => setRecurrence({ ...recurrence, type: 'end-of-month' })}
                    className={`flex items-center px-3 py-1.5 cursor-pointer transition-all border-b border-slate-50 last:border-0 ${recurrence.type === 'end-of-month' ? 'bg-blue-50/40 border-l-2 border-l-slate-900 font-extrabold' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`text-[11px] font-bold ${recurrence.type === 'end-of-month' ? 'text-slate-900' : 'text-slate-500'}`}>End Of Month</span>
                  </div>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 flex gap-3">
              <button onClick={onClose} type="button" className="flex-1 py-2.5 text-slate-400 font-bold hover:text-slate-950 hover:bg-slate-50 rounded-xl transition-all capitalize tracking-tight text-xs">Abandon</button>
              <button 
                type="submit" 
                disabled={isSubmitting}
                className={`flex-[2] bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl shadow-md transition-all active:scale-98 capitalize tracking-tight text-xs ${isSubmitting ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {isSubmitting ? 'Committing...' : (task ? 'Update Strategy' : 'Commit Task')}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
}

function TransactionForm({ 
  transaction,
  tags, 
  projects, 
  goals, 
  settings, 
  onClose,
  refreshMeta
}: { 
  transaction?: Transaction,
  tags: Tag[], 
  projects: Project[], 
  goals: Goal[], 
  settings: UserSettings,
  onClose: () => void,
  refreshMeta: () => void 
}) {
  const [title, setTitle] = useState(transaction?.title || '');
  const [note, setNote] = useState(transaction?.note || '');
  const [amount, setAmount] = useState<number>(transaction?.amount || 0);
  const [type, setType] = useState<'income' | 'expense'>(transaction?.type || 'expense');
  const [selectedTags, setSelectedTags] = useState<string[]>(transaction?.tags || []);
  const [projectId, setProjectId] = useState(transaction?.projectId || '');
  const [goalId, setGoalId] = useState(transaction?.goalId || '');
  const [date, setDate] = useState(() => {
    const d = safeDate(transaction?.date);
    return format(d || new Date(), 'yyyy-MM-dd');
  });

  const [showNewGoal, setShowNewGoal] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');

  const handleAddTag = async () => {
    if (!newTagName.trim()) return;
    const cleanName = newTagName.trim();
    await metaService.addTag(cleanName, suggestColor(cleanName, tags), suggestIcon(cleanName, tags));
    setSelectedTags(prev => prev.includes(cleanName) ? prev : [...prev, cleanName]);
    setNewTagName('');
    setShowNewTag(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !title || selectedTags.length === 0) return;
    const sDate = safeDate(date + 'T00:00:00');
    if (!sDate) return;
    const txData = {
      type,
      title,
      amount,
      tags: selectedTags,
      date: sDate,
      note: note || null,
      projectId: projectId || null,
      goalId: goalId || null
    };

    if (transaction) {
      await financeService.updateTransaction(transaction.id, txData);
    } else {
      await financeService.addTransaction(txData);
    }
    onClose();
  };

  const handleAddGoal = async () => {
    if (!newGoalTitle.trim()) return;
    const res = await metaService.addGoal({ title: newGoalTitle, description: '', userId: auth.currentUser!.uid });
    setGoalId(res.id);
    setNewGoalTitle('');
    setShowNewGoal(false);
    refreshMeta();
  };

  const handleAddProject = async () => {
    if (!newProjectTitle.trim()) return;
    const res = await metaService.addProject({ title: newProjectTitle, description: '', userId: auth.currentUser!.uid, goalId: goalId || undefined });
    setProjectId(res.id);
    setNewProjectTitle('');
    setShowNewProject(false);
    refreshMeta();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">Finances</h2>
            <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full transition-colors">&times;</button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex bg-slate-100 p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold capitalize tracking-tight transition-all ${type === 'expense' ? 'bg-white shadow text-red-600' : 'text-slate-500'}`}
              >
                Expense
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold capitalize tracking-tight transition-all ${type === 'income' ? 'bg-white shadow text-emerald-600' : 'text-slate-500'}`}
              >
                Income
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Transaction Title</label>
              <input 
                autoFocus
                className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-bold outline-none ring-slate-900 focus:ring-2 transition-all" 
                placeholder="What was this for?"
                value={title}
                onChange={e => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Transaction Date</label>
                <input 
                  type="date"
                  className="w-full bg-slate-50 border-none rounded-xl p-3 text-xs font-bold outline-none ring-slate-900 focus:ring-2 transition-all" 
                  value={date}
                  onChange={e => setDate(e.target.value)}
                />
              </div>
              <div className="space-y-1 text-center">
                <label className="text-[10px] font-bold text-slate-400 capitalize">Amount ({settings.currencySymbol})</label>
                <input 
                  type="number" 
                  className="w-full bg-slate-100 border-none rounded-2xl p-4 text-2xl font-black text-center outline-none ring-slate-900 focus:ring-2 transition-all tabular-nums" 
                  value={amount === 0 ? '' : amount}
                  onChange={e => setAmount(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <label className="text-[10px] font-bold text-slate-400 capitalize">Life Areas</label>
                <button type="button" onClick={() => setShowNewTag(true)} className="text-[9px] font-black text-slate-900 hover:underline">+ NEW</button>
              </div>
              {showNewTag ? (
                <div className="flex gap-1 animate-in fade-in zoom-in-95 my-1.5">
                  <input className="flex-1 bg-slate-50 border-none rounded-xl px-3 py-2 text-xs font-bold animate-pulse focus:animate-none" placeholder="New Area Name..." value={newTagName} onChange={e => setNewTagName(e.target.value)} />
                  <button type="button" onClick={handleAddTag} className="bg-slate-900 text-white p-2 rounded-xl"><Plus className="w-3 h-3"/></button>
                  <button type="button" onClick={() => setShowNewTag(false)} className="text-slate-400 text-xs font-bold px-1">X</button>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto p-1 bg-slate-50 rounded-xl border border-slate-100">
                {tags.map(tag => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => setSelectedTags(prev => prev.includes(tag.name) ? prev.filter(t => t !== tag.name) : [...prev, tag.name])}
                    className={`px-2 py-1 rounded-lg text-[9px] font-bold transition-all border flex items-center gap-1.5 ${
                      selectedTags.includes(tag.name)
                        ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                        : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    <DynamicIcon name={tag.icon || 'Tag'} size={10} color={selectedTags.includes(tag.name) ? 'white' : tag.color} />
                    {tag.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <label className="text-[10px] font-bold text-slate-400 capitalize">Link Project</label>
                <button type="button" onClick={() => setShowNewProject(true)} className="text-[9px] font-black text-slate-900 hover:underline">+ NEW</button>
              </div>
              {showNewProject ? (
                <div className="flex gap-1 animate-in fade-in zoom-in-95">
                  <input className="flex-1 bg-slate-50 border-none rounded-xl px-3 py-2 text-xs font-bold" placeholder="Title..." value={newProjectTitle} onChange={e => setNewProjectTitle(e.target.value)} />
                  <button type="button" onClick={handleAddProject} className="bg-slate-900 text-white p-2 rounded-xl"><Plus className="w-3 h-3"/></button>
                  <button type="button" onClick={() => setShowNewProject(false)} className="text-slate-400 text-xs font-bold px-1">X</button>
                </div>
              ) : (
                <select className="w-full bg-slate-50 border-none rounded-xl p-2.5 text-xs font-bold outline-none" value={projectId} onChange={e => setProjectId(e.target.value)}>
                  <option value="">None (Standalone)</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Secret Memo</label>
              <textarea className="w-full bg-slate-50 border-none rounded-xl p-3 text-xs font-medium outline-none h-20 resize-none" placeholder="Details..." value={note} onChange={e => setNote(e.target.value)} />
            </div>

            <div className="pt-4 flex gap-4">
              <button onClick={onClose} type="button" className="flex-1 text-slate-400 font-bold py-3 capitalize tracking-tight text-[10px]">Cancel</button>
              <button type="submit" className="flex-[2] bg-slate-900 hover:bg-slate-800 text-white font-bold py-4 rounded-2xl shadow-lg transition-all active:scale-95 capitalize tracking-tight text-[10px]">
                {transaction ? 'Sync Record' : 'Log Entry'}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
}

function GoalForm({ goal, onSave, onClose }: { goal: Goal, onSave: () => void, onClose: () => void }) {
  const [title, setTitle] = useState(goal.title);
  const [description, setDescription] = useState(goal.description || '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await metaService.updateGoal(goal.id, { title, description });
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm p-8 space-y-6">
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Edit Goal</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Title</label>
            <input className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-slate-900" value={title} onChange={e => setTitle(e.target.value)} required />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Description</label>
            <textarea className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-medium outline-none h-24 resize-none" value={description} onChange={e => setDescription(e.target.value)} />
          </div>
          <div className="flex gap-4">
            <button type="button" onClick={() => { metaService.deleteGoal(goal.id).then(onSave).then(onClose); }} className="flex-1 py-3 text-rose-500 font-bold text-[10px] capitalize">Delete</button>
            <button type="submit" className="flex-[2] bg-slate-900 text-white font-bold py-3 rounded-xl shadow-lg capitalize text-[10px]">Update</button>
          </div>
          <button type="button" onClick={onClose} className="w-full text-slate-400 font-bold text-[10px] capitalize">Cancel</button>
        </form>
      </motion.div>
    </div>
  );
}

function ProjectEditForm({ project, goals, onSave, onClose, refreshMeta }: { project: Project, goals: Goal[], onSave: () => void, onClose: () => void, refreshMeta: () => void }) {
  const [title, setTitle] = useState(project.title);
  const [description, setDescription] = useState(project.description || '');
  const [goalId, setGoalId] = useState(project.goalId || '');
  const [showNewGoal, setShowNewGoal] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await metaService.updateProject(project.id, { title, description, goalId: goalId || null as any });
    onSave();
    onClose();
  };

  const handleAddGoal = async () => {
    if (!newGoalTitle.trim()) return;
    const res = await metaService.addGoal({ title: newGoalTitle, description: '', userId: auth.currentUser!.uid });
    setGoalId(res.id);
    setNewGoalTitle('');
    setShowNewGoal(false);
    refreshMeta();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm p-8 space-y-6">
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Edit Project</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Title</label>
            <input className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-slate-900" value={title} onChange={e => setTitle(e.target.value)} required />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1">
              <label className="text-[10px] font-bold text-slate-400 capitalize">Link to Goal</label>
              <button type="button" onClick={() => setShowNewGoal(true)} className="text-[9px] font-black text-slate-900 hover:underline">+ NEW</button>
            </div>
            {showNewGoal ? (
              <div className="flex gap-1 animate-in fade-in zoom-in-95">
                <input className="flex-1 bg-slate-50 border-none rounded-xl px-3 py-2 text-xs font-bold" placeholder="Goal title..." value={newGoalTitle} onChange={e => setNewGoalTitle(e.target.value)} />
                <button type="button" onClick={handleAddGoal} className="bg-slate-900 text-white p-2 rounded-xl"><Plus className="w-3 h-3"/></button>
                <button type="button" onClick={() => setShowNewGoal(false)} className="text-slate-400 text-[10px] font-bold px-1">X</button>
              </div>
            ) : (
              <select className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-bold outline-none" value={goalId} onChange={e => setGoalId(e.target.value)}>
                <option value="">No Goal</option>
                {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Description</label>
            <textarea className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-medium outline-none h-24 resize-none" value={description} onChange={e => setDescription(e.target.value)} />
          </div>
          <div className="flex gap-4">
            <button type="button" onClick={() => { metaService.deleteProject(project.id).then(onSave).then(onClose); }} className="flex-1 py-3 text-rose-500 font-bold text-[10px] capitalize">Delete</button>
            <button type="submit" className="flex-[2] bg-slate-900 text-white font-bold py-3 rounded-xl shadow-lg capitalize text-[10px]">Update</button>
          </div>
          <button type="button" onClick={onClose} className="w-full text-slate-400 font-bold text-[10px] capitalize">Cancel</button>
        </form>
      </motion.div>
    </div>
  );
}

function RoutineModal({ routine, onSave, onClose }: { routine?: Routine | null, onSave: () => void, onClose: () => void }) {
  const [title, setTitle] = useState(routine?.title || '');
  const [description, setDescription] = useState(routine?.description || '');
  const [startTime, setStartTime] = useState(routine?.startTime || '');
  const [endTime, setEndTime] = useState(routine?.endTime || '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (routine) {
      await routineService.updateRoutine(routine.id, {
        title: title.trim(),
        description: description.trim() || undefined,
        startTime: startTime || undefined,
        endTime: endTime || undefined
      });
    } else {
      await routineService.addRoutine({
        title: title.trim(),
        description: description.trim() || undefined,
        tags: [],
        startTime: startTime || undefined,
        endTime: endTime || undefined
      });
    }
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm p-8 space-y-6">
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">{routine ? 'Edit Routine' : 'New Routine'}</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Title</label>
            <input className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-slate-900" placeholder="Routine title..." value={title} onChange={e => setTitle(e.target.value)} required />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Start Time (Optional)</label>
              <input type="time" className="w-full bg-slate-50 border-none rounded-xl p-3 text-xs font-bold outline-none focus:ring-2 focus:ring-slate-900" value={startTime} onChange={e => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">End Time (Optional)</label>
              <input type="time" className="w-full bg-slate-50 border-none rounded-xl p-3 text-xs font-bold outline-none focus:ring-2 focus:ring-slate-900" value={endTime} onChange={e => setEndTime(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 capitalize pl-1">Description</label>
            <textarea className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm font-medium outline-none h-20 resize-none" placeholder="Details or goals for this routine..." value={description} onChange={e => setDescription(e.target.value)} />
          </div>

          <div className="flex gap-4">
            {routine && (
              <button type="button" onClick={() => { routineService.deleteRoutine(routine.id).then(onSave).then(onClose); }} className="flex-1 py-3 text-rose-500 font-bold text-[10px] capitalize">Delete</button>
            )}
            <button type="submit" className="flex-[2] bg-slate-900 text-white font-bold py-3 rounded-xl shadow-lg capitalize text-[10px]">
              {routine ? 'Update Routine' : 'Create Routine'}
            </button>
          </div>
          <button type="button" onClick={onClose} className="w-full text-slate-400 font-bold text-[10px] capitalize">Cancel</button>
        </form>
      </motion.div>
    </div>
  );
}
