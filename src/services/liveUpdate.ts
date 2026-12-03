import { isNativeApp } from '../lib/platform';
import { buildOf, planUpdate, type Feed } from '../utils/liveUpdatePlan';

/**
 * Live updates: the installed app downloads newer web code (screens, logic) from a GitHub Pages feed, so a change
 * does not need a new APK. Anything that touches the native side (a new plugin, permissions, ad ids) still needs
 * one fresh APK; the feed says so and the app shows a notice instead of installing something that would not work.
 *
 * The feed (written by .github/workflows/android-apk.yml) is `${VITE_UPDATE_URL}/version.json`:
 *   { build: 12, version: "1.0.12", url: "bundle-1.0.12.zip", native: "ab12cd34ef", notes: "what changed" }
 */

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'ready'; id: string; version: string; notes: string }
  | { kind: 'needs-install'; notes: string };

const BASE = (import.meta.env.VITE_UPDATE_URL || '').replace(/\/+$/, '');

/** Call as early as possible: tells the updater this version started fine (otherwise it rolls back after ~10 s). */
export async function startLiveUpdates(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    await CapacitorUpdater.notifyAppReady();
  } catch (e) {
    console.warn('Live updates are not available:', e);
  }
}

/** Looks at the feed and, if there is newer web code for this app, downloads it (it is applied by "Restart now" or the next start). */
export async function checkForUpdate(): Promise<UpdateState> {
  if (!isNativeApp() || !BASE) return { kind: 'idle' };
  try {
    const res = await fetch(`${BASE}/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return { kind: 'idle' };
    const feed = (await res.json()) as Feed;
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    const cur: any = await CapacitorUpdater.current();
    const running = cur?.bundle?.id === 'builtin' || !cur?.bundle?.version ? Number(__BUILD_ID__) || 0 : buildOf(cur.bundle.version);
    const plan = planUpdate(feed, running, __NATIVE_ID__);
    if (plan === 'none') return { kind: 'idle' };
    if (plan === 'needs-install') return { kind: 'needs-install', notes: feed.notes || '' };

    const listed: any = await CapacitorUpdater.list();
    const have = (listed?.bundles || []).find((b: any) => b.version === feed.version);
    const bundle: any = have || (await CapacitorUpdater.download({ url: `${BASE}/${feed.url}`, version: feed.version }));
    await CapacitorUpdater.next({ id: bundle.id });
    return { kind: 'ready', id: bundle.id, version: feed.version, notes: feed.notes || '' };
  } catch (e) {
    console.warn('Update check failed:', e);
    return { kind: 'idle' };
  }
}

/** Switches to the downloaded version right now (the screen reloads). */
export async function applyUpdate(id: string): Promise<void> {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  await CapacitorUpdater.set({ id });
}
