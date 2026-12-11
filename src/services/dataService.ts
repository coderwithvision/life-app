import { shareListener, peekShared } from './sharedListener';
import { expenseEdited, expenseDeleted } from './vehicleService';
import { collection, doc, query, where, serverTimestamp, Timestamp, orderBy } from 'firebase/firestore';
import { addDoc, updateDoc, onSnapshot, getDocs, getDoc, setDoc, deleteDoc } from './firestoreMeter';
import { db, auth } from '../firebase';
import { Task, TaskType, Project, Routine, Goal, Transaction, Tag, OperationType, UserSettings, TaskPriority, UserList, RecurrenceType } from '../types';
import { handleFirestoreError } from '../lib/error-handler';
import { addDays, addWeeks, addMonths, addYears, startOfDay, endOfMonth, isBefore, nextDay } from 'date-fns';

function isPlainObject(obj: any): boolean {
  return (
    obj !== null &&
    typeof obj === 'object' &&
    (Object.getPrototypeOf(obj) === Object.prototype || Object.getPrototypeOf(obj) === null)
  );
}

function sanitizeData(data: any): any {
  if (data === undefined) {
    return null;
  }
  if (data === null) {
    return null;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeData(item));
  }
  if (isPlainObject(data)) {
    const sanitized: any = {};
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined) {
        const cleaned = sanitizeData(value);
        if (cleaned !== undefined) {
          sanitized[key] = cleaned;
        }
      }
    });
    return sanitized;
  }
  return data;
}

const safeDate = (d: any): Date => {
  if (!d) return new Date();
  let date: Date;
  if (d.toDate && typeof d.toDate === 'function') date = d.toDate();
  else if (d && typeof d === 'object' && typeof d.seconds === 'number') date = new Date(d.seconds * 1000);
  else if (d && typeof d === 'object' && typeof d._seconds === 'number') date = new Date(d._seconds * 1000);
  else if (d instanceof Date) date = d;
  else date = new Date(d);
  
  if (isNaN(date.getTime())) return new Date();
  return date;
};

const calculateNextDueDate = (currentDueDate: Date, task: Task): Date => {
  const { recurrence, recurrenceType } = task;
  if (!recurrence) return currentDueDate;

  const completedAt = safeDate(task.completedAt);
  const baseDate = recurrenceType === RecurrenceType.STRICT ? currentDueDate : completedAt;

  let nextDate: Date;

  if (recurrence.type === 'interval') {
    const interval = recurrence.interval || 1;
    const unit = recurrence.unit || 'days';
    if (unit === 'days') nextDate = addDays(baseDate, interval);
    else if (unit === 'weeks') nextDate = addWeeks(baseDate, interval);
    else if (unit === 'months') nextDate = addMonths(baseDate, interval);
    else if (unit === 'years') nextDate = addYears(baseDate, interval);
    else nextDate = addDays(baseDate, 1);
  } else if (recurrence.type === 'weekly' && recurrence.weekDays?.length) {
    // Find the next available weekday from the current base date
    const dayMap: Record<string, number> = { 'su': 0, 'mo': 1, 'tu': 2, 'we': 3, 'th': 4, 'fr': 5, 'sa': 6 };
    const targetDays = recurrence.weekDays.map(d => dayMap[d.toLowerCase()]).sort();
    const currentDay = baseDate.getDay();
    
    const nextTargetDay = targetDays.find(d => d > currentDay);
    if (nextTargetDay !== undefined) {
      nextDate = addDays(baseDate, nextTargetDay - currentDay);
    } else {
      // Wrap to next week
      nextDate = addDays(baseDate, (7 - currentDay) + targetDays[0]);
    }
  } else if (recurrence.type === 'end-of-month') {
    nextDate = endOfMonth(addMonths(baseDate, 1));
  } else if (recurrence.type === 'monthly-relative') {
    // Simplified relative monthly logic
    nextDate = addMonths(baseDate, 1);
  } else {
    nextDate = addDays(baseDate, 1);
  }

  // Preserve the specific time of day (hours, minutes, seconds, milliseconds) of currentDueDate
  const resultDate = new Date(nextDate);
  resultDate.setHours(
    currentDueDate.getHours(),
    currentDueDate.getMinutes(),
    currentDueDate.getSeconds(),
    currentDueDate.getMilliseconds()
  );
  return resultDate;
};

const isDailyTask = (t: Task): boolean => {
  if (t.type !== TaskType.RECURRING || !t.recurrence) return false;
  const { recurrence: rec } = t;
  if (rec.type === 'interval') {
    if (rec.unit === 'days' && (rec.interval || 1) < 7) return true;
    if (rec.unit === 'weeks' && (rec.interval || 1) < 1) return true;
  }
  if (rec.type === 'weekly' && (rec.weekDays?.length || 0) > 1) return true;
  return false;
};

export const taskService = {
  subscribeTasks: (userId: string, callback: (tasks: Task[]) => void) => shareListener(`tasks:${userId}`, (callback: (tasks: Task[]) => void) => {
    const q = query(
      collection(db, 'tasks'), 
      where('userId', '==', userId)
    );
    return onSnapshot(q, (snapshot) => {
      const tasks = snapshot.docs.map(doc => {
        const data = doc.data();
        return { 
          id: doc.id, 
          ...data,
          // Ensure we handle timestamp conversions consistently
          dueDate: data.dueDate,
          createdAt: data.createdAt,
          completedAt: data.completedAt
        } as Task;
      });
      callback(tasks);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'tasks'));
  }, callback),

  addTask: async (task: Omit<Task, 'id' | 'createdAt' | 'userId' | 'status'>) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const parsedDueDate = task.dueDate ? (task.dueDate instanceof Date ? Timestamp.fromDate(task.dueDate) : task.dueDate) : null;
      const data = sanitizeData({
        ...task,
        dueDate: parsedDueDate,
        initialDueDate: task.initialDueDate ? (task.initialDueDate instanceof Date ? Timestamp.fromDate(task.initialDueDate) : task.initialDueDate) : parsedDueDate,
        userId,
        createdAt: serverTimestamp(),
        status: 'pending',
        history: {}
      });
      await addDoc(collection(db, 'tasks'), data);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'tasks');
    }
  },

  completeTask: async (taskId: string, currentTask: Task) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const taskRef = doc(db, 'tasks', taskId);
      const completionTime = new Date();
      await updateDoc(taskRef, {
        status: 'completed',
        completedAt: Timestamp.fromDate(completionTime)
      });

      // Handle recurrence: create next entry if applicable
      if (currentTask.type === TaskType.RECURRING && currentTask.recurrence) {
        let currentDueDate = safeDate(currentTask.dueDate);
        
        const nextDue = calculateNextDueDate(currentDueDate, { ...currentTask, completedAt: Timestamp.fromDate(completionTime) });

        const nextTask: Omit<Task, 'id' | 'createdAt' | 'userId' | 'status'> = {
          title: currentTask.title,
          type: TaskType.RECURRING,
          priority: currentTask.priority,
          recurrence: currentTask.recurrence,
          recurrenceType: currentTask.recurrenceType || RecurrenceType.COMPLETION,
          tags: currentTask.tags,
          projectId: currentTask.projectId,
          goalId: currentTask.goalId,
          routineId: currentTask.routineId,
          duration: currentTask.duration,
          trackingType: currentTask.trackingType,
          dueDate: Timestamp.fromDate(nextDue),
          initialDueDate: Timestamp.fromDate(nextDue)
        };
        await taskService.addTask(nextTask);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  },

  updateTask: async (taskId: string, updates: Partial<Task>) => {
    try {
      const docRef = doc(db, 'tasks', taskId);
      if (updates.dueDate !== undefined) {
        updates.initialDueDate = updates.dueDate;
      }
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  },

  deleteTask: async (taskId: string) => {
    try {
      const docRef = doc(db, 'tasks', taskId);
      await updateDoc(docRef, { deleted: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  },

  permanentlyDeleteTask: async (taskId: string) => {
    try {
      const docRef = doc(db, 'tasks', taskId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `tasks/${taskId}`);
    }
  },

  restoreTask: async (taskId: string) => {
    try {
      const docRef = doc(db, 'tasks', taskId);
      await updateDoc(docRef, { deleted: false });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  },

  updateTaskHistory: async (taskId: string, dateKey: string, value: number, task?: Task) => {
    try {
      const docRef = doc(db, 'tasks', taskId);
      const updates: any = {
        [`history.${dateKey}`]: value
      };

      if (task && task.type === TaskType.RECURRING && task.recurrence && isDailyTask(task)) {
        const formatLocalDate = (d: Date) => {
          const year = d.getFullYear();
          const month = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          return `${year}-${month}-${day}`;
        };

        // Determine or initialize initialDueDate
        let initialDueDate: any = task.initialDueDate;
        if (!initialDueDate) {
          const dDate = safeDate(task.dueDate);
          const cDate = safeDate(task.createdAt);
          if (!task.history || Object.keys(task.history).length === 0) {
            initialDueDate = Timestamp.fromDate(dDate);
          } else {
            const fallbackDate = new Date(cDate);
            fallbackDate.setHours(dDate.getHours(), dDate.getMinutes(), dDate.getSeconds(), dDate.getMilliseconds());
            initialDueDate = Timestamp.fromDate(fallbackDate);
          }
          updates.initialDueDate = initialDueDate;
        } else {
          // Self-healing: if the user edited the task's due time, task.dueDate has the new time,
          // but initialDueDate might still have the old time. Let's make sure initialDueDate's
          // time of day is in sync with the current task.dueDate's time of day so the simulation
          // uses the updated time of day.
          const initDate = safeDate(initialDueDate);
          const currDueDate = safeDate(task.dueDate);
          if (
            initDate.getHours() !== currDueDate.getHours() ||
            initDate.getMinutes() !== currDueDate.getMinutes() ||
            initDate.getSeconds() !== currDueDate.getSeconds()
          ) {
            initDate.setHours(
              currDueDate.getHours(),
              currDueDate.getMinutes(),
              currDueDate.getSeconds(),
              currDueDate.getMilliseconds()
            );
            initialDueDate = Timestamp.fromDate(initDate);
            updates.initialDueDate = initialDueDate;
          }
        }

        // Build the updated history object as it will be after this save
        const updatedHistory = { ...task.history, [dateKey]: value };

        // Get all active ticked date keys (value > 0) in sorted order
        const tickedDateKeys = Object.entries(updatedHistory)
          .filter(([_, val]) => val > 0)
          .map(([k, _]) => k)
          .sort();

        // Simulate the due date sequence from initialDueDate
        let currentDueDate = safeDate(initialDueDate);

        for (const tickedDateKey of tickedDateKeys) {
          const currentDueDateStr = formatLocalDate(currentDueDate);
          if (tickedDateKey >= currentDueDateStr) {
            const completedDate = new Date(tickedDateKey + 'T12:00:00');
            currentDueDate = calculateNextDueDate(currentDueDate, {
              ...task,
              completedAt: Timestamp.fromDate(completedDate)
            });
          }
        }

        updates.dueDate = Timestamp.fromDate(currentDueDate);
      }

      await updateDoc(docRef, updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  },
  duplicateTask: async (task: Task) => {
    try {
      const { id, createdAt, ...rest } = task;
      await taskService.addTask({
        ...rest,
        title: `${rest.title} (Copy)`
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'tasks');
    }
  }
};

export const routineService = {
  subscribeRoutines: (userId: string, callback: (routines: Routine[]) => void) => shareListener(`routines:${userId}`, (callback: (routines: Routine[]) => void) => {
    const q = query(
      collection(db, 'routines'), 
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    return onSnapshot(q, (snapshot) => {
      const routines = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Routine))
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
          if (a.order !== undefined) return -1;
          if (b.order !== undefined) return 1;
          const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
          const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
          return dateB - dateA;
        });
      callback(routines);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'routines'));
  }, callback),

  addRoutine: async (routine: Omit<Routine, 'id' | 'createdAt' | 'userId'>) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const data = sanitizeData({
        ...routine,
        userId,
        createdAt: serverTimestamp()
      });
      return await addDoc(collection(db, 'routines'), data);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'routines');
    }
  },

  updateRoutine: async (routineId: string, updates: Partial<Routine>) => {
    try {
      const docRef = doc(db, 'routines', routineId);
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `routines/${routineId}`);
    }
  },

  deleteRoutine: async (routineId: string) => {
    try {
      const docRef = doc(db, 'routines', routineId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `routines/${routineId}`);
    }
  }
};

export const financeService = {
  subscribeTransactions: (userId: string, callback: (txs: Transaction[]) => void) => shareListener(`transactions:${userId}`, (callback: (txs: Transaction[]) => void) => {
    const q = query(
      collection(db, 'transactions'), 
      where('userId', '==', userId)
    );
    return onSnapshot(q, (snapshot) => {
      const txs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Transaction));
      callback(txs);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'transactions'));
  }, callback),

  addTransaction: async (tx: Omit<Transaction, 'id' | 'userId'>) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const data = sanitizeData({
        ...tx,
        userId,
        date: tx.date || serverTimestamp()
      });
      await addDoc(collection(db, 'transactions'), data);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'transactions');
    }
  },

  updateTransaction: async (txId: string, updates: Partial<Transaction>) => {
    try {
      const docRef = doc(db, 'transactions', txId);
      await updateDoc(docRef, sanitizeData(updates));
      // an expense that mirrors a vehicle entry carries its amount and day over to that entry
      const uid = auth.currentUser?.uid;
      const linked = uid ? peekShared<Transaction[]>(`transactions:${uid}`)?.find((t) => t.id === txId) : undefined;
      if (linked?.vehicleRecordId) void expenseEdited(linked, updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `transactions/${txId}`);
    }
  },

  deleteTransaction: async (txId: string) => {
    try {
      const docRef = doc(db, 'transactions', txId);
      const uid = auth.currentUser?.uid;
      const linked = uid ? peekShared<Transaction[]>(`transactions:${uid}`)?.find((t) => t.id === txId) : undefined;
      await deleteDoc(docRef);
      if (linked?.vehicleRecordId) void expenseDeleted(linked);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `transactions/${txId}`);
    }
  }
};

export const metaService = {
  subscribeTags: (callback: (tags: Tag[]) => void, ownerId?: string) => shareListener(`tags:${ownerId || auth.currentUser?.uid || "global"}`, (callback: (tags: Tag[]) => void) => {
    // The owner is passed in by the caller: at start-up the signed-in user is known from the saved session
    // before Firebase Auth has finished, and the tag query must not fall back to the "global only" one.
    const userId = ownerId || auth.currentUser?.uid;
    const q = userId 
      ? query(collection(db, 'tags'), where('userId', 'in', [userId, 'global']))
      : query(collection(db, 'tags'), where('userId', '==', 'global'));
    
    return onSnapshot(q, (snapshot) => {
      const tags = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Tag));
      callback(tags);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'tags'));
  }, callback),

  addTag: async (name: string, color: string, icon?: string) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const docRef = await addDoc(collection(db, 'tags'), {
        name,
        color,
        icon: icon || 'Tag',
        userId
      });
      return docRef.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'tags');
    }
  },

  updateTag: async (tagId: string, updates: Partial<Tag>) => {
    try {
      const docRef = doc(db, 'tags', tagId);
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tags/${tagId}`);
    }
  },

  deleteTag: async (tagId: string) => {
    try {
      const docRef = doc(db, 'tags', tagId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `tags/${tagId}`);
    }
  },

  addGoal: async ({ title, description, userId, tags = [] }: { title: string, description: string, userId: string, tags?: string[] }) => {
    try {
      const data = sanitizeData({
        title,
        description,
        tags,
        userId,
        createdAt: serverTimestamp()
      });
      const docRef = await addDoc(collection(db, 'goals'), data);
      return { id: docRef.id };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'goals');
      throw error;
    }
  },

  updateGoal: async (goalId: string, updates: Partial<Goal>) => {
    try {
      const docRef = doc(db, 'goals', goalId);
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `goals/${goalId}`);
    }
  },

  deleteGoal: async (goalId: string) => {
    try {
      const docRef = doc(db, 'goals', goalId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `goals/${goalId}`);
    }
  },

  addProject: async ({ title, description, userId, goalId, tags = [] }: { title: string, description: string, userId: string, goalId?: string, tags?: string[] }) => {
    try {
      const data = sanitizeData({
        title,
        description,
        goalId,
        tags,
        userId,
        createdAt: serverTimestamp()
      });
      const docRef = await addDoc(collection(db, 'projects'), data);
      return { id: docRef.id };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'projects');
      throw error;
    }
  },

  updateProject: async (projectId: string, updates: Partial<Project>) => {
    try {
      const docRef = doc(db, 'projects', projectId);
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
    }
  },

  deleteProject: async (projectId: string) => {
    try {
      const docRef = doc(db, 'projects', projectId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
    }
  },

  getGoals: async (userId: string) => {
    const q = query(collection(db, 'goals'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Goal))
      .sort((a, b) => {
        if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
        if (a.order !== undefined) return -1;
        if (b.order !== undefined) return 1;
        const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
        const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
        return dateB - dateA;
      });
  },

  subscribeGoals: (userId: string, callback: (goals: Goal[]) => void) => shareListener(`goals:${userId}`, (callback: (goals: Goal[]) => void) => {
    const q = query(collection(db, 'goals'), where('userId', '==', userId));
    return onSnapshot(q, (snap) => {
      const goalsList = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Goal))
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
          if (a.order !== undefined) return -1;
          if (b.order !== undefined) return 1;
          const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
          const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
          return dateB - dateA;
        });
      callback(goalsList);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'goals');
    });
  }, callback),

  getProjects: async (userId: string) => {
    const q = query(collection(db, 'projects'), where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project))
      .sort((a, b) => {
        if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
        if (a.order !== undefined) return -1;
        if (b.order !== undefined) return 1;
        const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
        const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
        return dateB - dateA;
      });
  },

  subscribeProjects: (userId: string, callback: (projects: Project[]) => void) => shareListener(`projects:${userId}`, (callback: (projects: Project[]) => void) => {
    const q = query(collection(db, 'projects'), where('userId', '==', userId));
    return onSnapshot(q, (snap) => {
      const projectsList = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project))
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
          if (a.order !== undefined) return -1;
          if (b.order !== undefined) return 1;
          const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
          const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
          return dateB - dateA;
        });
      callback(projectsList);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'projects');
    });
  }, callback)
};

export const settingsService = {
  getSettings: async (userId: string): Promise<UserSettings> => {
    const docRef = doc(db, 'settings', userId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as UserSettings;
    }
    return { currency: 'USD', currencySymbol: '$' };
  },
  updateSettings: async (userId: string, settings: Partial<UserSettings>) => {
    const docRef = doc(db, 'settings', userId);
    await setDoc(docRef, settings, { merge: true });
  }
};

export const listService = {
  subscribeLists: (userId: string, callback: (lists: UserList[]) => void) => shareListener(`lists:${userId}`, (callback: (lists: UserList[]) => void) => {
    const q = query(collection(db, 'lists'), where('userId', '==', userId));
    return onSnapshot(q, (snapshot) => {
      const lists = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as UserList))
        .sort((a, b) => {
          const dateA = a.createdAt?.seconds || a.createdAt?.toMillis?.() || 0;
          const dateB = b.createdAt?.seconds || b.createdAt?.toMillis?.() || 0;
          return dateB - dateA;
        });
      callback(lists);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'lists'));
  }, callback),

  addList: async (title: string) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const data = sanitizeData({
        title,
        userId,
        items: [],
        createdAt: serverTimestamp()
      });
      await addDoc(collection(db, 'lists'), data);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'lists');
    }
  },

  updateList: async (listId: string, updates: Partial<UserList>) => {
    try {
      const docRef = doc(db, 'lists', listId);
      await updateDoc(docRef, sanitizeData(updates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `lists/${listId}`);
    }
  },

  deleteList: async (listId: string) => {
    try {
      const docRef = doc(db, 'lists', listId);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `lists/${listId}`);
    }
  }
};

export default { taskService, routineService, financeService, metaService, settingsService, listService };
