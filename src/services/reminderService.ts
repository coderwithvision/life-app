import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PlannedReminder } from '../utils/reminderPlan';

const KEY = 'life.reminders.enabled';
const CHANNEL = 'reminders';

export const remindersSupported = () => Capacitor.isNativePlatform();

export const remindersEnabled = (): boolean => {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
};
export const setRemindersEnabled = (on: boolean) => {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
};

/** Ask the OS for permission (Android 13+/iOS). Returns true if reminders may be shown. */
export async function ensurePermission(): Promise<boolean> {
  if (!remindersSupported()) return false;
  try {
    let st = await LocalNotifications.checkPermissions();
    if (st.display === 'prompt' || st.display === 'prompt-with-rationale') st = await LocalNotifications.requestPermissions();
    return st.display === 'granted';
  } catch { return false; }
}

export async function cancelAll(): Promise<void> {
  if (!remindersSupported()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
  } catch { /* ignore */ }
}

/** Replace everything pending with the given plan. */
export async function applyPlan(plan: PlannedReminder[]): Promise<number> {
  if (!remindersSupported()) return 0;
  if (!(await ensurePermission())) return 0;
  try {
    if (Capacitor.getPlatform() === 'android') {
      await LocalNotifications.createChannel({ id: CHANNEL, name: 'Reminders', description: 'Due tasks and expiring documents', importance: 4 });
    }
    await cancelAll();
    if (plan.length === 0) return 0;
    await LocalNotifications.schedule({
      notifications: plan.map(p => ({
        id: p.id,
        title: p.title,
        body: p.body,
        schedule: { at: p.at, allowWhileIdle: true },
        channelId: CHANNEL,
      })),
    });
    return plan.length;
  } catch (e) {
    console.warn('Could not schedule reminders', e);
    return 0;
  }
}
