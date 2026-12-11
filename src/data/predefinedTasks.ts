import { collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { addDoc } from '../services/firestoreMeter';
import { db } from '../firebase';
import { metaService, routineService } from '../services/dataService';
import { Task, TaskType, RecurrenceType, TaskPriority, Tag, Routine } from '../types';

export interface PredefinedTaskCompact {
  t: string;      // title
  r: string;      // routine name
  rt: 's' | 'c';  // recurrenceType: 's' = strict, 'c' = completion
  rc: string;     // recurrenceConfig code: 'Y'=yearly, '2M'=bimonthly, '6M'=semiannually, '3M_C'=quarterly from completion, 'EOM_C'=end-of-month completion, 'EOM_S'=end-of-month strict, 'W:mo'=weekly mon, 'W:sa'=weekly sat, 'W:fr'=weekly fri, '3Y'=every 3 years, '20Y'=every 20 years, 'D'=daily, 'N'=none
  d: number;      // duration in mins
  ca: string;     // createdAt date string
  p: '2' | '1' | '0' | '-1' | '-2'; // priority raw string
  sp: string;    // sphere name
  dd: string | null; // dueDate date string or null
  tg: string[];  // tags array
}

export const PREDEFINED_TASKS_COMPACT: PredefinedTaskCompact[] = [
  // Daily Tasks from Excel Sheet
  { t: "Brush Teeth (M) - 2m", r: "Morning Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "01 Sleep on Time", r: "Night Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "02 Six Hour Sleep", r: "Night Routine", rt: "s", rc: "D", d: 360, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Cambly - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Charge Devices (M) -I", r: "Morning Routine", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Feet Clean (E)", r: "Evening Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Fragrance - I", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Helmet Clean - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Medicines (M) - 2m", r: "Morning Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Duolingo - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Daily Vocbulary - 1m", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Deepstash - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Kinnu - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Gratitude Morning", r: "Morning Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Emotional/Body Awareness - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Anger Management", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Brush Teeth (E)", r: "Evening Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Body Cream and Powder - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Comb Hair (Hair Serum/Oil) 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Charge Devices (O)", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "EVOO Spoon - I", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Water Plants (H)", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Daily Smoothie - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Build App/ Creativity - 15m", r: "", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Daily Blink - 20m", r: "", rt: "s", rc: "D", d: 20, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Face Clean (E)", r: "Evening Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Face Clean - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Booksnap - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Dark Chocolate Bite -I", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Call Back - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Ear Cleaning - 1m", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Shower - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Face Serum", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Sunscreen - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Beard Cream - 1m", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Arrange Clothes", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Moisturise Lips - I", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Blinkist - 15m", r: "", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Walnut Oil - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Headway - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Instaread - 15m", r: "", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Safe Driving", r: "Driving Routine", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Wallet Reset - 1m", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "ELSA Speak - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Review To Do List - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Nouns/Concepts Capture(M) - 5m", r: "Morning Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Learna AI - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Scientific American Artl - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Refill Water (O)", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Shoes Clean - 1m", r: "", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Dry Clothes", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Food Prep (M)", r: "Morning Routine", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Apps Update - 30m", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Syllable Pronuncian - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Efficiency Index - 1h", r: "", rt: "s", rc: "D", d: 60, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "YouTube Course Tier-I (M)", r: "Morning Routine", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Water Plants (O)", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Body Cream and Powder (E)", r: "Evening Routine", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Dance Practice", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Write Today’s Agenda - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Do the Dishes (E)", r: "Evening Routine", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Ear Cleaning (E)", r: "Evening Routine", rt: "s", rc: "D", d: 1, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Delegated Work Review - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Aeon Article - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Face Mask", r: "", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Food Prep (E)", r: "Evening Routine", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Forum Reading - 30m", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "House Cleaning", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Vocabulary Builder - 30m", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Visualise your Goals - 2 mins", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Exercise (E) - 1h", r: "Evening Routine", rt: "s", rc: "D", d: 60, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Intermittent Fast Limit (E)", r: "Evening Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Ready Bag - 2m", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Intermittent Fast Limit (M)", r: "Morning Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Journal Writing and Day Review", r: "Night Routine", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "LookAhead - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Office Hours Work - 1h", r: "", rt: "s", rc: "D", d: 60, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Pendency List Review - 1h", r: "", rt: "s", rc: "D", d: 60, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Medicines (A)", r: "Afternoon Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Medicines (N)", r: "Night Routine", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "MOOC Course", r: "", rt: "s", rc: "D", d: 45, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Musical Instrument Practice", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Refill Water (H)", r: "", rt: "s", rc: "D", d: 2, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "SS Promotion Check", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Shower (E)", r: "Evening Routine", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Veggie Lentils Fruits Dinner", r: "Night Routine", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "Iron Clothes", r: "", rt: "s", rc: "D", d: 15, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Science Exploration", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "Uptime - 5m", r: "", rt: "s", rc: "D", d: 5, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "WPME Exercise - 10m", r: "", rt: "s", rc: "D", d: 10, ca: "2026-05-24", p: "0", sp: "Health", dd: null, tg: ["health"] },
  { t: "YouTube Course Tier-I (E)", r: "Evening Routine", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] },
  { t: "[D] Wash Clothes", r: "", rt: "s", rc: "D", d: 30, ca: "2026-05-24", p: "0", sp: "Personal", dd: null, tg: ["personal"] }
];

const priorityMap: Record<string, TaskPriority> = {
  '2': TaskPriority.URGENT,
  '1': TaskPriority.HIGH,
  '0': TaskPriority.MEDIUM,
  '-1': TaskPriority.LOW,
  '-2': TaskPriority.NEGLIGIBLE
};

const TAG_SPECS: Record<string, { color: string; icon: string }> = {
  'finance': { color: '#059669', icon: 'Wallet' },
  'parents': { color: '#fbbf24', icon: 'Users' },
  'self': { color: '#8b5cf6', icon: 'User' },
  'personal': { color: '#8b5cf6', icon: 'User' },
  'career': { color: '#2563eb', icon: 'Briefcase' },
  'investive': { color: '#eab308', icon: 'TrendingUp' },
  'essential': { color: '#0ea5e9', icon: 'Sparkles' },
  'essentials': { color: '#0ea5e9', icon: 'Sparkles' },
  'entropy': { color: '#64748b', icon: 'Flame' },
  'home': { color: '#f59e0b', icon: 'Home' },
  'family': { color: '#f59e0b', icon: 'Users' },
  'health': { color: '#f43f5e', icon: 'Heart' },
  'spouse': { color: '#ef4444', icon: 'User' },
  'official': { color: '#4f46e5', icon: 'Laptop' },
  'social media': { color: '#ec4899', icon: 'GlassWater' },
};

function parseRecurrence(rc: string) {
  if (rc === 'N') return { type: 'none' as const };
  if (rc === 'Y') return { type: 'interval' as const, interval: 1, unit: 'years' as const };
  if (rc === '2M') return { type: 'interval' as const, interval: 2, unit: 'months' as const };
  if (rc === '6M') return { type: 'interval' as const, interval: 6, unit: 'months' as const };
  if (rc === '3M_C') return { type: 'interval' as const, interval: 3, unit: 'months' as const };
  if (rc === 'EOM_C' || rc === 'EOM_S') return { type: 'end-of-month' as const };
  if (rc === 'W:mo') return { type: 'weekly' as const, weekDays: ['mo'] };
  if (rc === 'W:sa') return { type: 'weekly' as const, weekDays: ['sa'] };
  if (rc === 'W:fr') return { type: 'weekly' as const, weekDays: ['fr'] };
  if (rc === '3Y') return { type: 'interval' as const, interval: 3, unit: 'years' as const };
  if (rc === '20Y') return { type: 'interval' as const, interval: 20, unit: 'years' as const };
  if (rc === 'D') return { type: 'interval' as const, interval: 1, unit: 'days' as const };
  if (rc === 'M_REL:1mo') return { type: 'monthly-relative' as const, dayInstance: '1st' as const, dayOfWeek: 'mo' };
  return { type: 'none' as const };
}

export async function importPredefinedTasks(
  userId: string,
  existingTags: Tag[],
  existingRoutines: Routine[],
  onProgress?: (index: number, total: number) => void
) {
  if (!userId) throw new Error('Not authenticated');

  // Gather unique tags needed
  const uniqueTagsSet = new Set<string>();
  PREDEFINED_TASKS_COMPACT.forEach(task => {
    task.tg.forEach(t => uniqueTagsSet.add(t));
    if (task.sp && task.sp !== 'No Context') {
      uniqueTagsSet.add(task.sp);
    }
  });

  // Create any missing tags
  const tagsToCreate = Array.from(uniqueTagsSet);
  for (const tagName of tagsToCreate) {
    const isExist = existingTags.some(t => t.name.toLowerCase() === tagName.toLowerCase());
    if (!isExist) {
      const spec = TAG_SPECS[tagName.toLowerCase()] || { color: '#64748b', icon: 'Tag' };
      await metaService.addTag(tagName, spec.color, spec.icon);
    }
  }

  // Refetch or update custom tags in temporary scope
  // For routines
  const routineMap: Record<string, string> = {};
  existingRoutines.forEach(r => {
    routineMap[r.title.toLowerCase()] = r.id;
  });

  // Unique routines needed
  const uniqueRoutinesSet = new Set<string>();
  PREDEFINED_TASKS_COMPACT.forEach(task => {
    if (task.r) {
      uniqueRoutinesSet.add(task.r);
    }
  });

  // Create missing routines
  const routinesToCreate = Array.from(uniqueRoutinesSet);
  for (const routineName of routinesToCreate) {
    if (!routineMap[routineName.toLowerCase()]) {
      const docRef = await routineService.addRoutine({
        title: routineName,
        description: 'Automatic custom routine',
        tags: []
      });
      if (docRef) {
        routineMap[routineName.toLowerCase()] = docRef.id;
      }
    }
  }

  // Slice tasks and upload in chunks
  const totalTasks = PREDEFINED_TASKS_COMPACT.length;
  const chunkSize = 15;
  
  for (let i = 0; i < totalTasks; i += chunkSize) {
    const chunk = PREDEFINED_TASKS_COMPACT.slice(i, i + chunkSize);
    
    await Promise.all(chunk.map(async (compact) => {
      const taskTags = [...compact.tg];
      if (compact.sp && compact.sp !== 'No Context' && !taskTags.includes(compact.sp)) {
        taskTags.push(compact.sp);
      }

      // Format custom fields
      const recurrenceVal = parseRecurrence(compact.rc);
      const isRecurring = compact.rc !== 'N';

      const dataToSave = {
        title: compact.t,
        type: isRecurring ? TaskType.RECURRING : TaskType.ONE_TIME,
        priority: priorityMap[compact.p] || TaskPriority.MEDIUM,
        recurrenceType: compact.rt === 's' ? RecurrenceType.STRICT : RecurrenceType.COMPLETION,
        recurrence: recurrenceVal,
        tags: taskTags,
        routineId: compact.r ? (routineMap[compact.r.toLowerCase()] || '') : '',
        duration: compact.d,
        status: 'pending' as const,
        history: {},
        userId,
        dueDate: compact.dd ? Timestamp.fromDate(new Date(compact.dd)) : null,
        createdAt: compact.ca ? Timestamp.fromDate(new Date(compact.ca)) : serverTimestamp()
      };

      await addDoc(collection(db, 'tasks'), dataToSave);
    }));

    if (onProgress) {
      const currentProgress = Math.min(i + chunkSize, totalTasks);
      onProgress(currentProgress, totalTasks);
    }
  }
}
