import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  FileSpreadsheet, 
  X, 
  Plus, 
  Trash2, 
  Search, 
  Check, 
  Loader2, 
  ArrowUp, 
  ArrowDown, 
  ArrowUpDown, 
  Trash, 
  Layers, 
  Briefcase, 
  Bookmark, 
  PlusCircle,
  HelpCircle,
  AlertCircle
} from 'lucide-react';
import { Task, TaskType, TaskPriority, Goal, Project, Routine, Tag, RecurrenceConfig, RecurrenceType } from '../types';
import { taskService } from '../services/dataService';
import { format } from 'date-fns';

interface TabularTaskEditorProps {
  tasks: Task[];
  goals: Goal[];
  projects: Project[];
  routines: Routine[];
  tags: Tag[];
  userId: string;
  onClose: () => void;
  refreshMeta?: () => void;
}

type SortRule = {
  column: string;
  direction: 'asc' | 'desc';
};

// Helper for mapping standard Date formats
const safeDateString = (dateVal: any): string => {
  if (!dateVal) return '';
  try {
    const d = dateVal.seconds ? new Date(dateVal.seconds * 1000) : new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    return format(d, 'yyyy-MM-dd');
  } catch (e) {
    return '';
  }
};

const safeTimeString = (dateVal: any): string => {
  if (!dateVal) return '';
  try {
    const d = dateVal.seconds ? new Date(dateVal.seconds * 1000) : new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const h = String(d.getHours()).padStart(2, '0');
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  } catch (e) {
    return '';
  }
};

export function TabularTaskEditor({
  tasks,
  goals,
  projects,
  routines,
  tags,
  userId,
  onClose,
  refreshMeta
}: TabularTaskEditorProps) {
  // Local filtered search and states
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'one-time' | 'recurring'>('all');
  const [sortRules, setSortRules] = useState<SortRule[]>([]);
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [savingStatus, setSavingStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  // Selected task rows for batch operations
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [batchField, setBatchField] = useState<string>('');
  const [batchValue, setBatchValue] = useState<any>('');

  // Editing cells status: tracks { taskId: { fieldName: true } }
  const [editingCell, setEditingCell] = useState<{ taskId: string; field: string } | null>(null);

  // Temporary local values during edits
  const [localVal, setLocalVal] = useState<any>('');
  const editInputRef = useRef<any>(null);

  // Focus edit input helper
  useEffect(() => {
    if (editingCell && editInputRef.current) {
      editInputRef.current.focus();
      if (editInputRef.current.select) {
        editInputRef.current.select();
      }
    }
  }, [editingCell]);

  // Priority metadata for display and sort
  const priorityOptions = [
    { value: TaskPriority.NEGLIGIBLE, label: 'Negligible', color: 'bg-slate-100 text-slate-700 border-slate-200' },
    { value: TaskPriority.LOW, label: 'Low', color: 'bg-blue-55 text-blue-700 border-blue-200' },
    { value: TaskPriority.MEDIUM, label: 'Medium', color: 'bg-slate-200 text-slate-800 border-slate-300' },
    { value: TaskPriority.HIGH, label: 'High', color: 'bg-orange-55 text-orange-700 border-orange-200' },
    { value: TaskPriority.URGENT, label: 'Urgent', color: 'bg-rose-55 text-rose-700 border-rose-200' }
  ];

  const getPriorityLabel = (p: TaskPriority) => {
    return priorityOptions.find(o => o.value === p)?.label || p;
  };

  const getPriorityColor = (p: TaskPriority) => {
    return priorityOptions.find(o => o.value === p)?.color || 'bg-slate-105';
  };

  // Status mapping
  const statusOptions = [
    { value: 'pending', label: 'Pending' },
    { value: 'completed', label: 'Completed' }
  ];

  // Auto-save triggers
  const handleSaveField = async (task: Task, fieldName: keyof Task | string, val: any) => {
    setEditingCell(null);
    setSavingStatus('saving');

    try {
      let updatePayload: Partial<Task> = {};

      if (fieldName === 'tags') {
        // Parse list of string tags
        const tgArray = typeof val === 'string' 
          ? val.split(',').map(s => s.trim()).filter(Boolean)
          : val;
        updatePayload = { tags: tgArray };
      } else if (fieldName === 'duration') {
        const mins = parseInt(val);
        updatePayload = { duration: isNaN(mins) ? 0 : mins };
      } else if (fieldName === 'dueDate') {
        if (val) {
          const originalDate = task.dueDate ? (task.dueDate.seconds ? new Date(task.dueDate.seconds * 1000) : new Date(task.dueDate)) : new Date();
          const [yr, mo, dy] = val.split('-').map(Number);
          originalDate.setFullYear(yr, mo - 1, dy);
          updatePayload = { dueDate: originalDate };
        } else {
          updatePayload = { dueDate: null };
        }
      } else if (fieldName === 'dueTime') {
        const timeStr = val || '09:00';
        const [hours, minutes] = timeStr.split(':').map(Number);
        const originalDate = task.dueDate ? (task.dueDate.seconds ? new Date(task.dueDate.seconds * 1000) : new Date(task.dueDate)) : new Date();
        originalDate.setHours(hours || 0, minutes || 0, 0, 0);
        updatePayload = { dueDate: originalDate };
      } else if (fieldName === 'rec_pattern') {
        const pattern = val;
        if (pattern === 'none') {
          updatePayload = {
            type: TaskType.ONE_TIME,
            recurrence: null as any,
            recurrenceType: null as any,
            trackingType: null as any
          };
        } else {
          const currentRec = (task.recurrence || {}) as RecurrenceConfig;
          const nextRec: RecurrenceConfig = {
            type: pattern,
            interval: currentRec.interval || 1,
            unit: currentRec.unit || 'days',
            weekDays: currentRec.weekDays || ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
            dayInstance: currentRec.dayInstance || '1st',
            dayOfWeek: currentRec.dayOfWeek || 'mo'
          };
          updatePayload = {
            type: TaskType.RECURRING,
            recurrence: nextRec,
            recurrenceType: task.recurrenceType || RecurrenceType.COMPLETION,
            trackingType: task.trackingType || 'tick'
          };
        }
      } else if (fieldName === 'rec_interval') {
        const intervalNum = parseInt(val);
        const currentRec = task.recurrence || { type: 'interval', interval: 1, unit: 'days' };
        const nextRec = {
          ...currentRec,
          interval: isNaN(intervalNum) ? 1 : intervalNum
        };
        updatePayload = {
          recurrence: nextRec
        };
      } else if (fieldName === 'rec_unit') {
        const currentRec = task.recurrence || { type: 'interval', interval: 1, unit: 'days' };
        const nextRec = {
          ...currentRec,
          unit: val
        };
        updatePayload = {
          recurrence: nextRec
        };
      } else if (fieldName === 'recurrenceType') {
        updatePayload = {
          recurrenceType: val
        };
      } else if (fieldName === 'trackingType') {
        updatePayload = {
          trackingType: val
        };
      } else if (fieldName === 'count') {
        const num = parseInt(val);
        updatePayload = {
          count: isNaN(num) ? 1 : num
        };
      } else if (fieldName === 'goalId') {
        updatePayload = { goalId: val || null as any };
      } else if (fieldName === 'projectId') {
        updatePayload = { projectId: val || null as any };
        // Linked hierarchy sync if applicable
        if (val) {
          const matchedProj = projects.find(pr => pr.id === val);
          if (matchedProj?.goalId) {
            updatePayload.goalId = matchedProj.goalId;
          }
        }
      } else if (fieldName === 'routineId') {
        updatePayload = { routineId: val || null as any };
      } else {
        updatePayload = { [fieldName]: val };
      }

      await taskService.updateTask(task.id, updatePayload);
      setSavingStatus('saved');
      setTimeout(() => setSavingStatus('idle'), 1500);
      if (refreshMeta) refreshMeta();
    } catch (e: any) {
      setSavingStatus('error');
      setErrorMsg(e.message || 'Firestore update failed');
      setTimeout(() => setSavingStatus('idle'), 5000);
    }
  };

  // Add a blank/initial task row
  const handleAddRow = async () => {
    setSavingStatus('saving');
    try {
      const draftTask: Partial<Task> = {
        title: 'New Tabular Task',
        type: TaskType.ONE_TIME,
        priority: TaskPriority.NEGLIGIBLE,
        tags: [tags[0]?.name || 'Routine'],
        dueDate: new Date(),
        duration: 15,
        status: 'pending',
        userId: userId,
        createdAt: new Date(),
        count: 1
      };
      await taskService.addTask(draftTask as Task);
      setSavingStatus('saved');
      setTimeout(() => setSavingStatus('idle'), 1200);
      if (refreshMeta) refreshMeta();
    } catch (e: any) {
      setSavingStatus('error');
      setErrorMsg(e.message || 'Row creation failed');
      setTimeout(() => setSavingStatus('idle'), 4000);
    }
  };

  // Delete a task row
  const handleDeleteRow = async (taskId: string) => {
    if (!window.confirm('Are you sure you want to delete this task?')) return;
    setSavingStatus('saving');
    try {
      await taskService.deleteTask(taskId);
      setSavingStatus('saved');
      setTimeout(() => setSavingStatus('idle'), 1205);
      if (refreshMeta) refreshMeta();
    } catch (e: any) {
      setSavingStatus('error');
      setErrorMsg(e.message || 'Row deletion failed');
      setTimeout(() => setSavingStatus('idle'), 4000);
    }
  };

  // Apply batch updates to multiple tasks
  const handleApplyBatchUpdate = async () => {
    if (selectedTaskIds.size === 0 || !batchField) return;

    setSavingStatus('saving');
    try {
      let updatePayload: Partial<Task> = {};
      
      const staticFields = [
        'tags_overwrite', 'duration', 'goalId', 'projectId', 'routineId', 'priority', 'status', 'type'
      ];

      if (staticFields.includes(batchField)) {
        if (batchField === 'tags_overwrite') {
          const tgArray = typeof batchValue === 'string' 
            ? batchValue.split(',').map(s => s.trim()).filter(Boolean)
            : batchValue;
          updatePayload = { tags: tgArray };
        } else if (batchField === 'duration') {
          const mins = parseInt(batchValue);
          updatePayload = { duration: isNaN(mins) ? 0 : mins };
        } else if (batchField === 'goalId') {
          updatePayload = { goalId: batchValue || null as any };
        } else if (batchField === 'projectId') {
          updatePayload = { projectId: batchValue || null as any };
          if (batchValue) {
            const matchedProj = projects.find(pr => pr.id === batchValue);
            if (matchedProj?.goalId) {
              updatePayload.goalId = matchedProj.goalId;
            }
          }
        } else if (batchField === 'routineId') {
          updatePayload = { routineId: batchValue || null as any };
        } else {
          updatePayload = { [batchField]: batchValue };
        }
      }

      // Perform updates
      const promises = Array.from(selectedTaskIds).map(async (idVal) => {
        const taskId = idVal as string;
        const t = tasks.find(item => item.id === taskId);
        if (!t) return;

        let specificPayload = { ...updatePayload };
        if (batchField === 'tags_add') {
          const originalTags = t.tags || [];
          const newTagsPassed = typeof batchValue === 'string'
            ? batchValue.split(',').map(s => s.trim()).filter(Boolean)
            : [];
          const mergedTags = Array.from(new Set([...originalTags, ...newTagsPassed]));
          specificPayload = { tags: mergedTags };
        } else if (batchField === 'dueTime') {
          const timeStr = batchValue || '09:00';
          const [hours, minutes] = timeStr.split(':').map(Number);
          const originalDate = t.dueDate ? (t.dueDate.seconds ? new Date(t.dueDate.seconds * 1000) : new Date(t.dueDate)) : new Date();
          originalDate.setHours(hours || 0, minutes || 0, 0, 0);
          specificPayload = { dueDate: originalDate };
        } else if (batchField === 'dueDate') {
          if (batchValue) {
            const originalDate = t.dueDate ? (t.dueDate.seconds ? new Date(t.dueDate.seconds * 1000) : new Date(t.dueDate)) : new Date();
            const [yr, mo, dy] = batchValue.split('-').map(Number);
            originalDate.setFullYear(yr, mo - 1, dy);
            specificPayload = { dueDate: originalDate };
          } else {
            specificPayload = { dueDate: null };
          }
        } else if (batchField === 'rec_pattern') {
          const pattern = batchValue;
          if (pattern === 'none') {
            specificPayload = {
              type: TaskType.ONE_TIME,
              recurrence: null as any,
              recurrenceType: null as any,
              trackingType: null as any
            };
          } else {
            const currentRec = (t.recurrence || {}) as RecurrenceConfig;
            const nextRec: RecurrenceConfig = {
              type: pattern,
              interval: currentRec.interval || 1,
              unit: currentRec.unit || 'days',
              weekDays: currentRec.weekDays || ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
              dayInstance: currentRec.dayInstance || '1st',
              dayOfWeek: currentRec.dayOfWeek || 'mo'
            };
            specificPayload = {
              type: TaskType.RECURRING,
              recurrence: nextRec,
              recurrenceType: t.recurrenceType || RecurrenceType.COMPLETION,
              trackingType: t.trackingType || 'tick'
            };
          }
        } else if (batchField === 'rec_interval') {
          const intervalNum = parseInt(batchValue);
          const currentRec = t.recurrence || { type: 'interval', interval: 1, unit: 'days' };
          specificPayload = {
            recurrence: {
              ...currentRec,
              interval: isNaN(intervalNum) ? 1 : intervalNum
            }
          };
        } else if (batchField === 'rec_unit') {
          const currentRec = t.recurrence || { type: 'interval', interval: 1, unit: 'days' };
          specificPayload = {
            recurrence: {
              ...currentRec,
              unit: batchValue
            }
          };
        } else if (batchField === 'recurrenceType') {
          specificPayload = { recurrenceType: batchValue };
        } else if (batchField === 'trackingType') {
          specificPayload = { trackingType: batchValue };
        } else if (batchField === 'count') {
          const num = parseInt(batchValue);
          specificPayload = { count: isNaN(num) ? 1 : num };
        }

        await taskService.updateTask(taskId, specificPayload);
      });

      await Promise.all(promises);

      setSavingStatus('saved');
      setSelectedTaskIds(new Set());
      setBatchField('');
      setBatchValue('');
      setTimeout(() => setSavingStatus('idle'), 1500);
      if (refreshMeta) refreshMeta();
    } catch (e: any) {
      setSavingStatus('error');
      setErrorMsg(e.message || 'Batch update failed');
      setTimeout(() => setSavingStatus('idle'), 5000);
    }
  };

  // Apply batch deletion
  const handleBatchDelete = async () => {
    if (selectedTaskIds.size === 0) return;
    if (!window.confirm(`Are you sure you want to permanently delete all ${selectedTaskIds.size} selected tasks?`)) return;

    setSavingStatus('saving');
    try {
      const promises = Array.from(selectedTaskIds).map(async (idVal) => {
        const taskId = idVal as string;
        await taskService.deleteTask(taskId);
      });
      await Promise.all(promises);

      setSavingStatus('saved');
      setSelectedTaskIds(new Set());
      setTimeout(() => setSavingStatus('idle'), 1500);
      if (refreshMeta) refreshMeta();
    } catch (e: any) {
      setSavingStatus('error');
      setErrorMsg(e.message || 'Batch deletion failed');
      setTimeout(() => setSavingStatus('idle'), 5000);
    }
  };

  // Initialize edit session
  const startEditCell = (taskId: string, field: string, value: any) => {
    setEditingCell({ taskId, field });
    if (field === 'tags' && Array.isArray(value)) {
      setLocalVal(value.join(', '));
    } else if (field === 'dueDate') {
      setLocalVal(safeDateString(value));
    } else if (field === 'dueTime') {
      setLocalVal(safeTimeString(value));
    } else if (field === 'rec_pattern') {
      setLocalVal(value?.type || 'none');
    } else if (field === 'rec_interval') {
      setLocalVal(value?.interval || 1);
    } else if (field === 'rec_unit') {
      setLocalVal(value?.unit || 'days');
    } else {
      setLocalVal(value || '');
    }
  };

  // Key press listener in cell editing
  const handleKeyDown = (e: React.KeyboardEvent, task: Task, fieldName: string) => {
    if (e.key === 'Enter') {
      handleSaveField(task, fieldName, localVal);
    } else if (e.key === 'Escape') {
      setEditingCell(null);
    }
  };

  // Toggles the sorting rule of a column (Shift adds it to list, normal click resets to single)
  const toggleColumnSort = (colId: string, event: React.MouseEvent) => {
    const isShift = event.shiftKey;
    const existingIdx = sortRules.findIndex(r => r.column === colId);

    if (existingIdx > -1) {
      const existingRule = sortRules[existingIdx];
      const nextDirection = existingRule.direction === 'asc' ? 'desc' : 'asc';
      const updated = [...sortRules];
      updated[existingIdx] = { ...existingRule, direction: nextDirection };
      setSortRules(isShift ? updated : [{ column: colId, direction: nextDirection }]);
    } else {
      // Create new
      const newRule: SortRule = { column: colId, direction: 'asc' };
      setSortRules(isShift ? [...sortRules, newRule] : [newRule]);
    }
  };

  // Get sorting status labels
  const getSortIndicator = (colId: string) => {
    const idx = sortRules.findIndex(r => r.column === colId);
    if (idx === -1) return null;
    const rule = sortRules[idx];
    return (
      <span className="inline-flex items-center gap-0.5 ml-1 text-[9px] bg-slate-900 text-white px-1.5 py-0.5 font-extrabold rounded-sm shrink-0">
        {rule.direction === 'asc' ? <ArrowUp className="w-2.5 h-2.5" /> : <ArrowDown className="w-2.5 h-2.5" />}
        {sortRules.length > 1 && <span>{idx + 1}</span>}
      </span>
    );
  };

  // Clear all sort configurations
  const clearSorts = () => {
    setSortRules([]);
  };

  // Calculate sort values
  const getSortCompareValue = (task: Task, col: string): any => {
    switch (col) {
      case 'title':
        return (task.title || '').toLowerCase();
      case 'status':
        return task.status || '';
      case 'type':
        return task.type || '';
      case 'priority':
        // Negligible is -2, low -1, medium 0, high 1, urgent 2
        return parseInt(task.priority) || 0;
      case 'duration':
        return task.duration || 0;
      case 'dueDate':
        const dStr = safeDateString(task.dueDate);
        return dStr ? new Date(dStr).getTime() : 0;
      case 'dueTime':
        return safeTimeString(task.dueDate);
      case 'rec_pattern':
        return task.recurrence?.type || 'none';
      case 'rec_interval':
        return task.recurrence?.interval || 0;
      case 'rec_unit':
        return task.recurrence?.unit || '';
      case 'recurrenceType':
        return task.recurrenceType || '';
      case 'trackingType':
        return task.trackingType || '';
      case 'count':
        return task.count || 0;
      case 'goal':
        if (!task.goalId) return '';
        const gName = goals.find(g => g.id === task.goalId)?.title || '';
        return gName.toLowerCase();
      case 'project':
        if (!task.projectId) return '';
        const pName = projects.find(p => p.id === task.projectId)?.title || '';
        return pName.toLowerCase();
      case 'routine':
        if (!task.routineId) return '';
        const rName = routines.find(r => r.id === task.routineId)?.title || '';
        return rName.toLowerCase();
      case 'tags':
        return (task.tags || []).join(', ').toLowerCase();
      case 'notes':
        return (task.notes || '').toLowerCase();
      default:
        return '';
    }
  };

  // Comprehensive sorting logic applying layered conditions
  const processedTasks = useMemo(() => {
    let result = tasks.filter(t => !t.deleted);

    // Apply simple checks filters
    if (statusFilter !== 'all') {
      result = result.filter(t => t.status === statusFilter);
    }
    if (typeFilter !== 'all') {
      result = result.filter(t => t.type === typeFilter);
    }

    if (search.trim()) {
      const query = search.toLowerCase();
      result = result.filter(t => 
        (t.title || '').toLowerCase().includes(query) ||
        (t.notes || '').toLowerCase().includes(query) ||
        (t.tags || []).some(tg => tg.toLowerCase().includes(query))
      );
    }

    // Apply sort multi-columns nested comparisons
    if (sortRules.length > 0) {
      result.sort((a, b) => {
        for (const rule of sortRules) {
          const valA = getSortCompareValue(a, rule.column);
          const valB = getSortCompareValue(b, rule.column);
          if (valA === valB) continue;

          if (typeof valA === 'string' && typeof valB === 'string') {
            const comparison = valA.localeCompare(valB);
            return rule.direction === 'asc' ? comparison : -comparison;
          }

          // Numeric comparison
          if (valA < valB) return rule.direction === 'asc' ? -1 : 1;
          if (valA > valB) return rule.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }

    return result;
  }, [tasks, statusFilter, typeFilter, search, sortRules, goals, projects, routines]);

  // Headers config mapping
  const headers = [
    { id: 'status', label: 'Status', width: 'w-24' },
    { id: 'trackingType', label: 'Tracking Mode', width: 'w-32' },
    { id: 'count', label: 'Target / Count', width: 'w-32' },
    { id: 'title', label: 'Task Title', width: 'w-64 min-w-[16rem]' },
    { id: 'type', label: 'Type', width: 'w-32' },
    { id: 'rec_pattern', label: 'Freq Pattern', width: 'w-36' },
    { id: 'rec_interval', label: 'Interval', width: 'w-24' },
    { id: 'rec_unit', label: 'Interval Unit', width: 'w-32' },
    { id: 'recurrenceType', label: 'Evaluation Logic', width: 'w-36' },
    { id: 'priority', label: 'Priority', width: 'w-32' },
    { id: 'duration', label: 'Duration (m)', width: 'w-28' },
    { id: 'dueDate', label: 'Due Date', width: 'w-36' },
    { id: 'dueTime', label: 'Due Time', width: 'w-28' },
    { id: 'goal', label: 'Life Goal', width: 'w-48' },
    { id: 'project', label: 'Project', width: 'w-48' },
    { id: 'routine', label: 'Routine', width: 'w-48' },
    { id: 'tags', label: 'Tags', width: 'w-48' },
    { id: 'notes', label: 'Notes', width: 'w-56' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 10 }}
        className="bg-white w-full h-[90vh] rounded-[2.5rem] shadow-2xl border border-slate-100 flex flex-col overflow-hidden"
      >
        {/* Banner/Header row */}
        <div className="border-b border-slate-100 px-8 py-5 flex items-center justify-between shrink-0 bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-slate-900 text-white rounded-[1.25rem]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[13px] font-extrabold tracking-tight text-slate-950 uppercase">Excel Tabular Tasks Editor</h2>
              <p className="text-[10px] text-slate-400 font-bold mt-0.5">Edit multiple parameters simultaneously in spreadsheet layout with multi-column sorting support.</p>
            </div>
          </div>

          {/* Sync / status spinner */}
          <div className="flex items-center gap-3">
            <AnimatePresence mode="wait">
              {savingStatus === 'saving' && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-1.5 text-[10px] text-slate-400 font-bold bg-slate-100 px-3 py-1 rounded-full border border-slate-205"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                </motion.div>
              )}
              {savingStatus === 'saved' && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-1 text-[10px] text-emerald-600 font-extrabold bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100"
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" /> Sync Saved
                </motion.div>
              )}
              {savingStatus === 'error' && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-1 text-[10px] text-rose-500 font-extrabold bg-rose-50 px-3 py-1 rounded-full border border-rose-100"
                  title={errorMsg}
                >
                  <AlertCircle className="w-3.5 h-3.5" /> Error Saving
                </motion.div>
              )}
            </AnimatePresence>

            <button 
              onClick={onClose}
              className="p-2 rounded-full text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              title="Close Spreadsheet"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Configurations, search bar, filters and active sort rules toolbar */}
        <div className="px-8 py-4 bg-white border-b border-slate-100 flex flex-wrap gap-4 items-center justify-between shrink-0">
          <div className="flex flex-wrap items-center gap-3.5">
            {/* Search inputs */}
            <div className="relative w-64">
              <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-400" />
              <input 
                type="text"
                placeholder="Search spreadsheet tasks..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-1.5 border border-slate-200 text-[11px] font-bold text-slate-700 placeholder:text-slate-350 focus:outline-none focus:ring-1 focus:ring-slate-950 focus:border-slate-950 bg-slate-50/50"
              />
            </div>

            {/* Status filters dropdown */}
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">Status:</span>
              <select 
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as any)}
                className="px-2 py-1.5 border border-slate-200 text-[11px] font-bold text-slate-700 outline-none focus:ring-1 focus:ring-slate-950 bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            {/* Type Filter dropdown */}
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">Type:</span>
              <select 
                value={typeFilter}
                onChange={e => setTypeFilter(e.target.value as any)}
                className="px-2 py-1.5 border border-slate-200 text-[11px] font-bold text-slate-700 outline-none focus:ring-1 focus:ring-slate-950 bg-white"
              >
                <option value="all">All Types</option>
                <option value="one-time">One-Time</option>
                <option value="recurring">Recurring</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Sort helper banner */}
            {sortRules.length > 0 && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-150 px-3 py-1 rounded-sm">
                <span className="text-[9px] font-extrabold text-slate-405 uppercase">Active Sort:</span>
                <div className="flex flex-wrap gap-1">
                  {sortRules.map((rule, idx) => (
                    <span 
                      key={idx}
                      className="text-[9px] font-bold bg-slate-900 text-white px-1.5 py-0.5 rounded-sm flex items-center gap-1"
                    >
                      {rule.column} ({rule.direction})
                      <button 
                        onClick={() => setSortRules(sortRules.filter((_, i) => i !== idx))}
                        className="hover:text-rose-450 focus:outline-none"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <button 
                  onClick={clearSorts} 
                  className="text-[9px] font-bold text-rose-500 hover:text-rose-600 transition-colors ml-1.5 uppercase hover:underline"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Manual Excel adding actions */}
            <button
              onClick={handleAddRow}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shadow-sm transition-all cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" /> + Add Row Task
            </button>
          </div>
        </div>

        {/* Batch Actions panel */}
        <AnimatePresence>
          {selectedTaskIds.size > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden bg-slate-900 text-white px-8 border-b border-slate-950 flex flex-wrap items-center justify-between shrink-0"
            >
              <div className="py-2.5 flex flex-wrap items-center gap-4 text-xs font-bold">
                <span className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 text-[10px] font-extrabold uppercase rounded border border-slate-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" /> {selectedTaskIds.size} Selected
                </span>

                <span className="text-slate-400 font-extrabold uppercase text-[10px] tracking-wider">Batch Update:</span>

                <select
                  value={batchField}
                  onChange={(e) => {
                    setBatchField(e.target.value);
                    setBatchValue('');
                  }}
                  className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-[11px] font-bold text-white outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400 text-slate-100"
                >
                  <option value="">-- Choose Parameter --</option>
                  <option value="priority">Priority</option>
                  <option value="status">Status</option>
                  <option value="type">Type</option>
                  <option value="dueTime">Due Time</option>
                  <option value="rec_pattern">Freq Pattern</option>
                  <option value="rec_interval">Recurrence Interval</option>
                  <option value="rec_unit">Interval Unit</option>
                  <option value="recurrenceType">Evaluation Logic</option>
                  <option value="trackingType">Tracking Mode</option>
                  <option value="count">Target / Count</option>
                  <option value="duration">Duration (m)</option>
                  <option value="dueDate">Due Date</option>
                  <option value="goalId">Life Goal</option>
                  <option value="projectId">Project</option>
                  <option value="routineId">Routine</option>
                  <option value="tags_overwrite">Overwrite Tags</option>
                  <option value="tags_add">Add Tags</option>
                </select>

                {batchField && (
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-bold uppercase text-[9px]">To:</span>
                    
                    {batchField === 'priority' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Priority --</option>
                        <option value="-2">Negligible</option>
                        <option value="-1">Low</option>
                        <option value="0">Medium</option>
                        <option value="1">High</option>
                        <option value="2">Urgent</option>
                      </select>
                    )}

                    {batchField === 'status' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Status --</option>
                        <option value="pending">Pending</option>
                        <option value="completed">Completed</option>
                      </select>
                    )}

                    {batchField === 'type' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Type --</option>
                        <option value="one-time">One-Time</option>
                        <option value="recurring">Recurring</option>
                      </select>
                    )}

                    {batchField === 'dueTime' && (
                      <input
                        type="time"
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    {batchField === 'rec_pattern' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Pattern --</option>
                        <option value="none">None (One-Time)</option>
                        <option value="interval">Custom Interval</option>
                        <option value="weekly">Days of Week</option>
                        <option value="end-of-month">End of Month</option>
                        <option value="monthly-relative">Monthly Relative</option>
                      </select>
                    )}

                    {batchField === 'rec_interval' && (
                      <input
                        type="number"
                        min="1"
                        placeholder="Interval..."
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="w-24 bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    {batchField === 'rec_unit' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Unit --</option>
                        <option value="days">Days</option>
                        <option value="weeks">Weeks</option>
                        <option value="months">Months</option>
                        <option value="years">Years</option>
                      </select>
                    )}

                    {batchField === 'recurrenceType' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Logic --</option>
                        <option value="strict">Strict Schedule</option>
                        <option value="completion">Upon Completion</option>
                      </select>
                    )}

                    {batchField === 'trackingType' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">-- Choose Mode --</option>
                        <option value="tick">Tick/Checkbox</option>
                        <option value="batch log">Batch Log</option>
                        <option value="time log">Time Log</option>
                      </select>
                    )}

                    {batchField === 'count' && (
                      <input
                        type="number"
                        min="1"
                        placeholder="Target..."
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="w-24 bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    {batchField === 'duration' && (
                      <input
                        type="number"
                        min="0"
                        placeholder="Minutes..."
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="w-24 bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    {batchField === 'dueDate' && (
                      <input
                        type="date"
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    {batchField === 'goalId' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">None (No Goal)</option>
                        {goals.map(g => (
                          <option key={g.id} value={g.id}>{g.title}</option>
                        ))}
                      </select>
                    )}

                    {batchField === 'projectId' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">None (No Project)</option>
                        {projects.map(p => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    )}

                    {batchField === 'routineId' && (
                      <select
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      >
                        <option value="">None (No Routine)</option>
                        {routines.map(r => (
                          <option key={r.id} value={r.id}>{r.title}</option>
                        ))}
                      </select>
                    )}

                    {(batchField === 'tags_overwrite' || batchField === 'tags_add') && (
                      <input
                        type="text"
                        placeholder="Tag1, Tag2..."
                        value={batchValue}
                        onChange={(e) => setBatchValue(e.target.value)}
                        className="w-48 bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                      />
                    )}

                    <button
                      onClick={handleApplyBatchUpdate}
                      disabled={batchField === '' || (['priority', 'status', 'type'].includes(batchField) && batchValue === '')}
                      className="px-3 py-1.5 bg-white hover:bg-slate-100 font-extrabold text-[10px] uppercase tracking-wide text-slate-900 rounded shrink-0 transition-colors disabled:opacity-40 disabled:hover:bg-white cursor-pointer"
                    >
                      Apply Batch Update
                    </button>
                  </div>
                )}
              </div>

              <div className="py-2 flex items-center gap-3">
                <button
                  onClick={handleBatchDelete}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 font-extrabold text-[10px] uppercase text-white rounded shrink-0 transition-all cursor-pointer shadow-sm"
                  title="Permanently remove all marked tasks"
                >
                  <Trash className="w-3.5 h-3.5" /> Delete Selected
                </button>
                <button
                  onClick={() => setSelectedTaskIds(new Set())}
                  className="text-[10px] font-black uppercase text-slate-400 hover:text-white hover:underline shrink-0"
                >
                  Cancel Selection
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable grid table body */}
        <div className="flex-1 overflow-auto bg-slate-50/50">
          <div className="min-w-max">
            {/* Headers Row */}
            <div className="flex sticky top-0 bg-slate-900 text-white z-10 border-b border-slate-800 shadow-sm">
              {/* Header: Selection Checkbox */}
              <div className="w-12 shrink-0 flex items-center justify-center border-r border-slate-800 bg-slate-950/40">
                <input 
                  type="checkbox" 
                  checked={processedTasks.length > 0 && selectedTaskIds.size === processedTasks.length}
                  ref={el => {
                    if (el) {
                      el.indeterminate = selectedTaskIds.size > 0 && selectedTaskIds.size < processedTasks.length;
                    }
                  }}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedTaskIds(new Set(processedTasks.map(t => t.id)));
                    } else {
                      setSelectedTaskIds(new Set());
                    }
                  }}
                  title="Select All Tasks"
                  className="w-4 h-4 rounded border-slate-700 bg-slate-800 text-white accent-slate-100 cursor-pointer"
                />
              </div>

              {/* Header: drag space or actions width buffer */}
              <div className="w-14 shrink-0 flex items-center justify-center border-r border-slate-800 text-[10px] font-black tracking-wider text-slate-400">
                #
              </div>

              {headers.map((h) => (
                <div 
                  key={h.id}
                  onClick={(e) => toggleColumnSort(h.id, e)}
                  title="Click to Sort. Hold Shift to Sort by Multiple Columns."
                  className={`${h.width} shrink-0 py-3 px-4 border-r border-slate-800 font-extrabold text-[10px] uppercase tracking-wider text-slate-200 select-none flex items-center justify-between cursor-pointer hover:bg-slate-800 hover:text-white transition-colors`}
                >
                  <span>{h.label}</span>
                  <div className="flex items-center">
                    {getSortIndicator(h.id) || <ArrowUpDown className="w-3 h-3 text-slate-500 opacity-60 hover:opacity-100" />}
                  </div>
                </div>
              ))}

              <div className="w-20 shrink-0 flex items-center justify-center text-[10px] font-extrabold uppercase text-slate-350">
                Action
              </div>
            </div>

            {/* List Row items */}
            <div className="divide-y divide-slate-100 bg-white">
              {processedTasks.map((task, rowIndex) => (
                <div 
                  key={task.id} 
                  className="flex items-stretch hover:bg-slate-50/60 transition-colors group/row"
                >
                  {/* Selection Checkbox */}
                  <div className="w-12 shrink-0 border-r border-slate-100 px-2 py-2 flex items-center justify-center bg-slate-50/20 select-none">
                    <input 
                      type="checkbox"
                      checked={selectedTaskIds.has(task.id)}
                      onChange={(e) => {
                        const next = new Set(selectedTaskIds);
                        if (e.target.checked) {
                          next.add(task.id);
                        } else {
                          next.delete(task.id);
                        }
                        setSelectedTaskIds(next);
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-950 accent-slate-950 cursor-pointer"
                    />
                  </div>

                  {/* Row index label */}
                  <div className="w-14 shrink-0 flex items-center justify-center border-r border-slate-100 text-[9px] font-extrabold text-slate-400 bg-slate-50 select-none">
                    {rowIndex + 1}
                  </div>

                  {/* Cell: Status Checkbox */}
                  <div className="w-24 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center">
                    <input 
                      type="checkbox"
                      checked={task.status === 'completed'}
                      onChange={(e) => {
                        const nextStatus = e.target.checked ? 'completed' : 'pending';
                        handleSaveField(task, 'status', nextStatus);
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-950 accent-slate-950 cursor-pointer"
                    />
                  </div>

                  {/* Cell: Tracking Mode */}
                  <div 
                    className="w-32 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'trackingType', task.trackingType)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'trackingType' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'trackingType', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'trackingType', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="tick">Tick/Checkbox</option>
                        <option value="batch log">Batch Log</option>
                        <option value="time log">Time Log</option>
                      </select>
                    ) : (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700 border border-slate-205">
                        {task.trackingType || 'tick'}
                      </span>
                    )}
                  </div>

                  {/* Cell: Target Count */}
                  <div 
                    className="w-32 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'count', task.count)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'count' ? (
                      <input 
                        ref={editInputRef}
                        type="number"
                        min="1"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'count', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'count')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-700">
                        {task.count !== undefined ? task.count : 1}
                      </span>
                    )}
                  </div>

                  {/* Cell: Title Line */}
                  <div 
                    className="w-64 min-w-[16rem] shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'title', task.title)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'title' ? (
                      <input 
                        ref={editInputRef}
                        type="text"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'title', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'title')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800 focus:outline-none"
                      />
                    ) : (
                      <span className={`text-[11px] font-bold block truncate w-full cursor-pointer hover:underline text-slate-800 ${task.status === 'completed' ? 'line-through text-slate-400' : ''}`}>
                        {task.title || <em className="text-slate-300 font-medium">None</em>}
                      </span>
                    )}
                  </div>

                  {/* Cell: Type */}
                  <div 
                    className="w-32 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'type', task.type)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'type' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'type', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'type', localVal)}
                        className="w-full bg-white border border-slate-950 px-1.5 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="one-time">One-Time</option>
                        <option value="recurring">Recurring</option>
                      </select>
                    ) : (
                      <span className={`text-[9.5px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                        task.type === TaskType.RECURRING 
                          ? 'bg-blue-50 text-blue-800 border border-blue-100' 
                          : 'bg-slate-100 text-slate-800 border border-slate-150'
                      }`}>
                        {task.type === TaskType.RECURRING ? 'Recurring' : 'One-Time'}
                      </span>
                    )}
                  </div>

                  {/* Cell: Recurrence Pattern */}
                  <div 
                    className="w-36 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'rec_pattern', task.recurrence)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'rec_pattern' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'rec_pattern', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'rec_pattern', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="none">None (One-Time)</option>
                        <option value="interval">Custom Interval</option>
                        <option value="weekly">Days of Week</option>
                        <option value="end-of-month">End of Month</option>
                        <option value="monthly-relative">Monthly Relative</option>
                      </select>
                    ) : (
                      <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-sm ${
                        task.recurrence?.type 
                          ? 'bg-purple-50 text-purple-800 border border-purple-150' 
                          : 'bg-slate-100 text-slate-400 border border-slate-150'
                      }`}>
                        {task.recurrence?.type || 'none'}
                      </span>
                    )}
                  </div>

                  {/* Cell: Recurrence Interval */}
                  <div 
                    className="w-24 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => {
                      if (task.recurrence?.type === 'interval') {
                        startEditCell(task.id, 'rec_interval', task.recurrence);
                      }
                    }}
                  >
                    {task.recurrence?.type === 'interval' ? (
                      editingCell?.taskId === task.id && editingCell?.field === 'rec_interval' ? (
                        <input 
                          ref={editInputRef}
                          type="number"
                          min="1"
                          value={localVal}
                          onChange={e => setLocalVal(e.target.value)}
                          onBlur={() => handleSaveField(task, 'rec_interval', localVal)}
                          onKeyDown={e => handleKeyDown(e, task, 'rec_interval')}
                          className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800"
                        />
                      ) : (
                        <span className="text-[11px] font-bold text-slate-700">
                          {task.recurrence?.interval || 1}
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-slate-300 italic">-</span>
                    )}
                  </div>

                  {/* Cell: Recurrence Unit */}
                  <div 
                    className="w-32 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => {
                      if (task.recurrence?.type === 'interval') {
                        startEditCell(task.id, 'rec_unit', task.recurrence);
                      }
                    }}
                  >
                    {task.recurrence?.type === 'interval' ? (
                      editingCell?.taskId === task.id && editingCell?.field === 'rec_unit' ? (
                        <select 
                          ref={editInputRef}
                          value={localVal}
                          onChange={e => {
                            setLocalVal(e.target.value);
                            handleSaveField(task, 'rec_unit', e.target.value);
                          }}
                          onBlur={() => handleSaveField(task, 'rec_unit', localVal)}
                          className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                          autoFocus
                        >
                          <option value="days">Days</option>
                          <option value="weeks">Weeks</option>
                          <option value="months">Months</option>
                          <option value="years">Years</option>
                        </select>
                      ) : (
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-sm bg-slate-100 text-slate-600">
                          {task.recurrence?.unit || 'days'}
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-slate-300 italic">-</span>
                    )}
                  </div>

                  {/* Cell: Evaluation Logic (RecurrenceType) */}
                  <div 
                    className="w-36 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => {
                      if (task.type === TaskType.RECURRING) {
                        startEditCell(task.id, 'recurrenceType', task.recurrenceType);
                      }
                    }}
                  >
                    {task.type === TaskType.RECURRING ? (
                      editingCell?.taskId === task.id && editingCell?.field === 'recurrenceType' ? (
                        <select 
                          ref={editInputRef}
                          value={localVal}
                          onChange={e => {
                            setLocalVal(e.target.value);
                            handleSaveField(task, 'recurrenceType', e.target.value);
                          }}
                          onBlur={() => handleSaveField(task, 'recurrenceType', localVal)}
                          className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                          autoFocus
                        >
                          <option value="strict">Strict Schedule</option>
                          <option value="completion">Upon Completion</option>
                        </select>
                      ) : (
                        <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-sm ${
                          task.recurrenceType === 'strict' 
                            ? 'bg-rose-50 text-rose-700 border border-rose-150' 
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-150'
                        }`}>
                          {task.recurrenceType === 'strict' ? 'Strict' : 'Completion'}
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-slate-300 italic">-</span>
                    )}
                  </div>

                  {/* Cell: Priority */}
                  <div 
                    className="w-32 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'priority', task.priority)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'priority' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'priority', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'priority', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="-2">Negligible</option>
                        <option value="-1">Low</option>
                        <option value="0">Medium</option>
                        <option value="1">High</option>
                        <option value="2">Urgent</option>
                      </select>
                    ) : (
                      <span className={`text-[9.5px] font-extrabold px-2 py-0.5 rounded-sm border ${getPriorityColor(task.priority)}`}>
                        {getPriorityLabel(task.priority)}
                      </span>
                    )}
                  </div>

                  {/* Cell: Duration (minutes) */}
                  <div 
                    className="w-28 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'duration', task.duration)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'duration' ? (
                      <input 
                        ref={editInputRef}
                        type="number"
                        min="0"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'duration', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'duration')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-705">
                        {task.duration ? `${task.duration} mins` : '0 mins'}
                      </span>
                    )}
                  </div>

                  {/* Cell: Due Date */}
                  <div 
                    className="w-36 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'dueDate', task.dueDate)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'dueDate' ? (
                      <input 
                        ref={editInputRef}
                        type="date"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'dueDate', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'dueDate')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-850"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-700">
                        {safeDateString(task.dueDate) || <span className="text-slate-300 font-medium">No Date</span>}
                      </span>
                    )}
                  </div>

                  {/* Cell: Due Time */}
                  <div 
                    className="w-28 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center justify-center"
                    onClick={() => startEditCell(task.id, 'dueTime', task.dueDate)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'dueTime' ? (
                      <input 
                        ref={editInputRef}
                        type="time"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'dueTime', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'dueTime')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-850"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-700">
                        {safeTimeString(task.dueDate) || <span className="text-slate-300 font-medium">No Time</span>}
                      </span>
                    )}
                  </div>

                  {/* Cell: Goal Id */}
                  <div 
                    className="w-48 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'goalId', task.goalId)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'goalId' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'goalId', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'goalId', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="">None (No Goal)</option>
                        {goals.map(g => (
                          <option key={g.id} value={g.id}>{g.title}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-bold block truncate w-full text-slate-650">
                        {task.goalId ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-800">
                            <Bookmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {goals.find(g => g.id === task.goalId)?.title || 'Assigned Goal'}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-medium italic">Empty</span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Cell: Project Id */}
                  <div 
                    className="w-48 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'projectId', task.projectId)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'projectId' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'projectId', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'projectId', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="">None (No Project)</option>
                        {projects.map(p => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-bold block truncate w-full text-slate-650">
                        {task.projectId ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-800">
                            <Briefcase className="w-3.5 h-3.5 text-emerald-450 shrink-0" />
                            {projects.find(p => p.id === task.projectId)?.title || 'Project'}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-medium italic">Empty</span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Cell: Routine Id */}
                  <div 
                    className="w-48 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'routineId', task.routineId)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'routineId' ? (
                      <select 
                        ref={editInputRef}
                        value={localVal}
                        onChange={e => {
                          setLocalVal(e.target.value);
                          handleSaveField(task, 'routineId', e.target.value);
                        }}
                        onBlur={() => handleSaveField(task, 'routineId', localVal)}
                        className="w-full bg-white border border-slate-950 px-1 py-1 text-[11px] font-bold text-slate-800"
                        autoFocus
                      >
                        <option value="">None (No Routine)</option>
                        {routines.map(r => (
                          <option key={r.id} value={r.id}>{r.title}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-bold block truncate w-full text-slate-650">
                        {task.routineId ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-800">
                            <Layers className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                            {routines.find(r => r.id === task.routineId)?.title || 'Assigned Routine'}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-medium italic">Empty</span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Cell: Tags array inline parsing */}
                  <div 
                    className="w-48 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'tags', task.tags)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'tags' ? (
                      <input 
                        ref={editInputRef}
                        type="text"
                        placeholder="Tag1, Tag2..."
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'tags', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'tags')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800"
                      />
                    ) : (
                      <div className="flex flex-wrap gap-1 items-center overflow-hidden max-w-full">
                        {task.tags && task.tags.length > 0 ? (
                          task.tags.map((tg, keyIdx) => (
                            <span 
                              key={keyIdx}
                              className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 bg-slate-100 border border-slate-205 text-slate-600 rounded-sm inline-block tracking-tight shrink-0"
                            >
                              {tg}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-300 font-medium italic">No tags</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Cell: Notes */}
                  <div 
                    className="w-56 shrink-0 border-r border-slate-100 px-4 py-2 flex items-center"
                    onClick={() => startEditCell(task.id, 'notes', task.notes)}
                  >
                    {editingCell?.taskId === task.id && editingCell?.field === 'notes' ? (
                      <input 
                        ref={editInputRef}
                        type="text"
                        value={localVal}
                        onChange={e => setLocalVal(e.target.value)}
                        onBlur={() => handleSaveField(task, 'notes', localVal)}
                        onKeyDown={e => handleKeyDown(e, task, 'notes')}
                        className="w-full bg-slate-50 border border-slate-950 px-2 py-1 text-[11px] font-bold text-slate-800 focus:outline-none"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-slate-500 block truncate w-full cursor-pointer">
                        {task.notes || <span className="text-slate-305 italic font-medium">Empty notes</span>}
                      </span>
                    )}
                  </div>

                  {/* Actions cell */}
                  <div className="w-20 shrink-0 flex items-center justify-center bg-slate-50 opacity-0 group-hover/row:opacity-100 transition-opacity">
                    <button 
                      onClick={() => handleDeleteRow(task.id)}
                      className="p-1 px-2.5 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                      title="Delete task row"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {processedTasks.length === 0 && (
                <div className="text-center py-16 text-slate-350">
                  <HelpCircle className="w-10 h-10 mx-auto text-slate-200 stroke-[1.5]" />
                  <p className="text-[11px] font-extrabold uppercase tracking-wide mt-3">No spreadsheet tasks matched current filtering rules</p>
                  <button 
                    onClick={() => { setSearch(''); setStatusFilter('all'); setTypeFilter('all'); }}
                    className="mt-2 text-[10px] font-black text-slate-800 hover:underline"
                  >
                    RESET FILTERS
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer info counts bar */}
        <div className="border-t border-slate-100 bg-slate-50/50 px-8 py-4 flex flex-wrap gap-4 items-center justify-between shrink-0 text-[10px] font-bold text-slate-500">
          <div>
            Showing <span className="text-slate-900 font-extrabold">{processedTasks.length}</span> of <span className="text-slate-933 font-extrabold">{tasks.length}</span> tasks in the workspace.
          </div>
          <div className="flex items-center gap-4 text-[9px] text-slate-400 font-semibold">
            <span>💡 Click any cell to Edit parameters in-line. Press Enter or click away to Auto-Save.</span>
            <span>💡 Hold Shift while clicking headers to combine columns for Multi-Sorting!</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
