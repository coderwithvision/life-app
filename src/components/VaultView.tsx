import React, { useState } from 'react';
import { Task, Tag } from '../types';
import * as LucideIcons from 'lucide-react';
import { 
  Calendar, 
  Trash2, 
  Copy, 
  RotateCw, 
  Search, 
  Clock, 
  Repeat, 
  Archive,
  AlertCircle,
  PiggyBank,
  CheckCircle2
} from 'lucide-react';
import { format } from 'date-fns';

interface VaultViewProps {
  completedTasks: Task[];
  deletedTasks: Task[];
  tags: Tag[];
  onEditTask: (task: Task) => void;
  onDuplicateTask: (task: Task) => void;
  onRestoreCompleted: (task: Task) => void;
  onDeleteCompleted: (task: Task) => void;
  onRestoreDeleted: (task: Task) => void;
  onPermanentDelete: (task: Task) => void;
  onBackToTasks?: () => void;
}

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

const DynamicIcon = ({ name, className, size = 16, color }: { name: string, className?: string, size?: number, color?: string }) => {
  const Icon = (LucideIcons as any)[name] || LucideIcons.Tag;
  return <Icon className={className} size={size} style={{ color }} />;
};

const getShortRecurrenceString = (task: Task) => {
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
      return `${idx}${recurrence.dayOfWeek?.toUpperCase()}`;
    }
    case 'end-of-month': return 'EOM';
    default: return 'rec';
  }
};

export const VaultView: React.FC<VaultViewProps> = ({
  completedTasks,
  deletedTasks,
  tags,
  onEditTask,
  onDuplicateTask,
  onRestoreCompleted,
  onDeleteCompleted,
  onRestoreDeleted,
  onPermanentDelete,
  onBackToTasks,
}) => {
  const [subTab, setSubTab] = useState<'archived' | 'trash'>('archived');
  const [query, setQuery] = useState('');

  const currentTasks = subTab === 'archived' ? completedTasks : deletedTasks;
  const filtered = currentTasks.filter(t => 
    t.title.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Title & Selector Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 border border-slate-200 rounded-none shadow-sm">
        <div className="flex items-center justify-between sm:justify-start gap-2 flex-1">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-slate-900 text-white">
              <Archive className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-black tracking-wider uppercase text-slate-900">Vault & Records</h2>
                <span className="text-[8px] uppercase tracking-wider font-bold bg-amber-100 text-amber-800 px-1 py-0.2">Tasks Subspace</span>
              </div>
              <p className="text-[9px] font-bold text-slate-400">Manage completed or deleted tasks with editing and cloning options</p>
            </div>
          </div>

          {onBackToTasks && (
            <button
              type="button"
              onClick={onBackToTasks}
              className="text-[10px] font-bold text-sky-600 hover:text-sky-800 flex sm:hidden items-center gap-1 border border-sky-100 bg-sky-50 px-2 py-1"
            >
              ← Back
            </button>
          )}
        </div>

        {/* Unified Subtab Selector */}
        <div className="flex bg-slate-100 p-0.5 rounded-none border border-slate-200 shrink-0">
          <button
            onClick={() => { setSubTab('archived'); setQuery(''); }}
            className={`px-3 py-1 text-[9px] font-black uppercase tracking-tight transition-all rounded-none ${
              subTab === 'archived'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-700 bg-transparent'
            }`}
          >
            Archive ({completedTasks.length})
          </button>
          <button
            onClick={() => { setSubTab('trash'); setQuery(''); }}
            className={`px-3 py-1 text-[9px] font-black uppercase tracking-tight transition-all rounded-none ${
              subTab === 'trash'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-700 bg-transparent'
            }`}
          >
            Trash Bin ({deletedTasks.length})
          </button>
        </div>
      </div>

      {/* Lookup Seach Field */}
      <div className="bg-white border border-slate-200 rounded-none px-3 py-2 flex items-center gap-2 shadow-sm">
        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input 
          type="text"
          className="flex-1 bg-transparent border-none outline-none text-[11px] font-bold text-slate-800 placeholder:text-slate-300"
          placeholder={`Search ${subTab === 'archived' ? 'completed' : 'deleted'} tasks...`}
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        {query && (
          <button 
            onClick={() => setQuery('')}
            className="text-[8px] font-black text-slate-400 hover:text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded-none uppercase"
          >
            Clear
          </button>
        )}
      </div>

      {/* Main Task List */}
      <div className="flex flex-col bg-white border border-slate-205 rounded-none overflow-hidden shadow-sm">
        {filtered.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-none border border-dashed border-slate-200 my-2 mx-2">
            <AlertCircle className="w-6 h-6 text-slate-300 mx-auto mb-2" />
            <span className="text-[10px] text-slate-400 font-bold block">No records found matching lookup query.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-150">
            {filtered.map(task => {
              const dateVal = subTab === 'archived' ? task.completedAt : task.createdAt;
              const formattedDate = dateVal ? format(safeDate(dateVal) || new Date(), 'MMM d, yyyy h:mm a') : 'No date';
              const dueDate = task.dueDate ? safeDate(task.dueDate) : null;

              return (
                <div 
                  key={task.id} 
                  className="flex flex-col md:flex-row md:items-center justify-between p-2.5 hover:bg-slate-50 transition-colors gap-2"
                >
                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onEditTask(task)}>
                    <div className="flex items-center gap-1.5 mb-1">
                      {subTab === 'archived' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <p className={`text-[11.5px] font-black text-slate-800 leading-tight truncate ${subTab === 'archived' ? 'line-through opacity-60' : ''}`}>
                        {task.title}
                      </p>
                    </div>

                    {/* Metadata tags line */}
                    <div className="flex flex-wrap items-center gap-2 text-[8px] font-bold text-slate-400">
                      <span>{subTab === 'archived' ? 'Done' : 'Created'}: {formattedDate}</span>

                      {dueDate && (
                        <span className="text-rose-500 font-bold flex items-center gap-0.5 border-l border-slate-200 pl-1.5">
                          <Calendar className="w-2.5 h-2.5 text-rose-400" />
                          Due: {format(dueDate, 'MMM d')} @ {format(dueDate, 'HH:mm')}
                        </span>
                      )}

                      {task.recurrence && task.type === 'recurring' && (
                        <span className="text-amber-500 font-bold flex items-center gap-0.5 border-l border-slate-200 pl-1.5">
                          <Repeat className="w-2.5 h-2.5 text-amber-400" />
                          Recur: {getShortRecurrenceString(task)}
                        </span>
                      )}

                      {task.tags.filter(t => tags.some(tg => tg.name === t)).length > 0 && (
                        <div className="flex items-center gap-1 border-l border-slate-200 pl-1.5">
                          {task.tags.filter(t => tags.some(tg => tg.name === t)).map(t => {
                            const tag = tags.find(tg => tg.name === t);
                            return (
                              <span 
                                key={t} 
                                className="flex items-center justify-center p-0.5 border shrink-0 text-slate-500 rounded-none bg-slate-50/50"
                                style={{ borderColor: `${tag?.color || '#94a3b8'}20` }}
                                title={`Area: ${tag?.name || t}`}
                              >
                                <DynamicIcon name={tag?.icon || 'Tag'} size={8} color={tag?.color || '#94a3b8'} />
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions buttons shelf */}
                  <div className="flex items-center gap-1 shrink-0 bg-slate-50 p-1 border border-slate-100 rounded-none self-end md:self-center">
                    <button
                      onClick={() => onEditTask(task)}
                      className="flex items-center justify-center p-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 transition-all title='Edit Details'"
                    >
                      <LucideIcons.Pencil className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onDuplicateTask(task)}
                      className="flex items-center justify-center p-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-blue-500 transition-all"
                      title="Clone/Duplicate Task"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => subTab === 'archived' ? onRestoreCompleted(task) : onRestoreDeleted(task)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-emerald-50 border border-slate-200 text-emerald-600 font-black text-[9px] uppercase tracking-wide transition-all"
                      title="Restore Task"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                      Restore
                    </button>
                    <button
                      onClick={() => subTab === 'archived' ? onDeleteCompleted(task) : onPermanentDelete(task)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-rose-50 border border-slate-200 text-rose-500 font-black text-[9px] uppercase tracking-wide transition-all"
                      title={subTab === 'archived' ? 'Move to Trash' : 'Purge Permanently'}
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      {subTab === 'archived' ? 'Trash' : 'Purge'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
