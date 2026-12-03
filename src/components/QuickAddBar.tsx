import React, { useMemo, useState } from 'react';
import { ArrowUp, Sparkles } from 'lucide-react';
import { taskService } from '../services/dataService';
import { parseQuickAdd } from '../utils/quickAdd';
import { success, warn } from '../utils/haptics';

interface Props {
  tagNames: string[];
  /** Opens the full form pre-filled when the person wants more control. */
  onOpenFullForm?: () => void;
}

/** One line to add a task: "Pay rent monthly on 1st #Finance high 15m". Parsed on the phone. */
export default function QuickAddBar({ tagNames, onOpenFullForm }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const parsed = useMemo(() => parseQuickAdd(text, tagNames), [text, tagNames]);

  const submit = async () => {
    if (!parsed || busy) return;
    setBusy(true);
    try {
      await taskService.addTask({
        title: parsed.title,
        type: parsed.type,
        priority: parsed.priority,
        recurrenceType: parsed.recurrenceType,
        recurrence: parsed.recurrence || undefined,
        trackingType: parsed.recurrence ? 'tick' : undefined,
        dueDate: parsed.dueDate,
        tags: parsed.tags,
        projectId: null,
        routineId: null,
        goalId: null,
        duration: parsed.duration,
        count: 1,
      } as any);
      success();
      setText('');
    } catch {
      warn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl shadow-sm p-2">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-sky-500 ml-2 shrink-0" />
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          enterKeyHint="done"
          placeholder="Add a task… e.g. Call mom tomorrow 6pm #Home"
          className="flex-1 min-w-0 bg-transparent outline-none text-[14px] font-medium text-slate-800 placeholder:text-slate-300 py-2"
        />
        <button
          onClick={submit}
          disabled={!parsed || busy}
          aria-label="Add task"
          className="w-9 h-9 shrink-0 rounded-xl bg-slate-900 text-white flex items-center justify-center disabled:bg-slate-200 active:scale-95 transition"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      </div>
      {parsed && (
        <div className="flex flex-wrap gap-1.5 px-2 pt-1 pb-1.5">
          {parsed.understood.length === 0 && (
            <span className="text-[12px] text-slate-400">Adds “{parsed.title}” with no date.</span>
          )}
          {parsed.understood.map(u => (
            <span key={u} className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">{u}</span>
          ))}
        </div>
      )}
      {!parsed && focused && text === '' && (
        <p className="px-2 pb-1.5 text-[12px] text-slate-400">
          Try: <span className="font-semibold">Gym every mon wed fri 1h</span> · <span className="font-semibold">Pay rent monthly on 1st high</span>
          {onOpenFullForm && <> · <button onMouseDown={e => e.preventDefault()} onClick={onOpenFullForm} className="underline">Full form</button></>}
        </p>
      )}
    </div>
  );
}
