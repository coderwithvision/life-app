import { useEffect, useMemo, useRef, useState } from 'react';
import type { Renewal, Task } from '../types';
import { renewalsService } from '../services/renewalsService';
import { applyPlan, cancelAll, remindersSupported } from '../services/reminderService';
import { planReminders } from '../utils/reminderPlan';

/** Invisible: keeps the phone's scheduled reminders in step with your tasks and documents. */
export default function ReminderSync({ userId, tasks, enabled }: { userId: string; tasks: Task[]; enabled: boolean }) {
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const lastSig = useRef('');

  useEffect(() => {
    if (!remindersSupported() || !userId) return;
    return renewalsService.subscribeRenewals(userId, setRenewals);
  }, [userId]);

  const plan = useMemo(() => planReminders({ tasks, renewals }), [tasks, renewals]);

  useEffect(() => {
    if (!remindersSupported()) return;
    if (!enabled) { lastSig.current = ''; cancelAll(); return; }
    const sig = plan.map(p => `${p.id}@${p.at.getTime()}:${p.title}`).join('|');
    if (sig === lastSig.current) return;
    const t = setTimeout(() => { lastSig.current = sig; applyPlan(plan); }, 2500);
    return () => clearTimeout(t);
  }, [plan, enabled]);

  return null;
}
