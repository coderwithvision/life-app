import { isNativeApp } from '../lib/platform';
import { buildOf, downloadUrls, planUpdate, type Feed } from '../utils/liveUpdatePlan';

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

/** What the last check found out (shown in Settings, "Updates"), so a silent failure can be seen and reported. */
let statusLine = 'Not checked yet.';
export const getUpdateStatus = () => statusLine;
export const appInfo = () => ({ build: Number(__BUILD_ID__) || 0, native: __NATIVE_ID__, feed: BASE || '(none)' });
const setStatus = (msg: string) => { statusLine = `${new Date().toLocaleTimeString()}  ${msg}`; };
const errText = (e: any) => String(e?.message || e?.code || e || 'unknown error').slice(0, 900);

/** Looks at the feed and, if there is newer web code for this app, downloads it (it is applied by "Restart now" or the next start). */
export async function checkForUpdate(): Promise<UpdateState> {
  if (!isNativeApp()) { setStatus('Not the phone app.'); return { kind: 'idle' }; }
  if (!BASE) { setStatus('This build has no update address.'); return { kind: 'idle' }; }
  let step = 'reading the feed';
  try {
    setStatus('Checking…');
    const res = await fetch(`${BASE}/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) { setStatus(`Feed answered ${res.status}.`); return { kind: 'idle' }; }
    const feed = (await res.json()) as Feed;
    step = 'loading the updater';
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    step = 'asking the updater which version runs';
    const cur: any = await CapacitorUpdater.current();
    const running = cur?.bundle?.id === 'builtin' || !cur?.bundle?.version ? Number(__BUILD_ID__) || 0 : buildOf(cur.bundle.version);
    const plan = planUpdate(feed, running, __NATIVE_ID__);
    if (plan === 'none') { setStatus(`Up to date (running build ${running}, feed build ${feed.build}).`); return { kind: 'idle' }; }
    if (plan === 'needs-install') { setStatus(`Feed build ${feed.build} needs a fresh APK (shell ${feed.native} vs ${__NATIVE_ID__}).`); return { kind: 'needs-install', notes: feed.notes || '' }; }

    step = 'listing downloaded versions';
    const listed: any = await CapacitorUpdater.list();
    // A half-downloaded or failed copy of this version must not be reused: remove it and fetch again.
    for (const b of (listed?.bundles || [])) {
      if (b.version === feed.version && (b.status === 'error' || b.status === 'downloading' || b.status === 'pending')) {
        try { await CapacitorUpdater.delete({ id: b.id }); } catch { /* ignore */ }
      }
    }
    const have = (listed?.bundles || []).find((b: any) => b.version === feed.version && b.status === 'success');
    step = `downloading ${feed.version}`;
    let bundle: any = have;
    const attempts: string[] = [];
    if (!bundle) {
      for (const zipUrl of downloadUrls(feed, BASE)) {
        const host = zipUrl.replace(/^https?:\/\//, '').split('/')[0];
        // Can the web view itself read the file? (tells "not reachable" apart from "the updater could not use it")
        let reach = '';
        try { const h = await fetch(zipUrl, { method: 'HEAD', cache: 'no-store' }); reach = `web view: ${h.status}`; } catch (e) { reach = `web view: ${errText(e)}`; }
        setStatus(`Downloading ${feed.version} from ${host}… (${reach})`);
        try { bundle = await CapacitorUpdater.download({ url: zipUrl, version: feed.version }); break; }
        catch (e: any) {
          const detail = [e?.message, e?.code, e?.errorMessage, e?.data ? JSON.stringify(e.data) : ''].filter(Boolean).join(' | ');
          attempts.push(`${host} → ${detail || 'failed'} (${reach})`);
          // a failed copy of this version must not stay behind
          try { const l2: any = await CapacitorUpdater.list(); for (const b2 of (l2?.bundles || [])) if (b2.version === feed.version && b2.status !== 'success') await CapacitorUpdater.delete({ id: b2.id }); } catch { /* ignore */ }
        }
      }
      if (!bundle) throw new Error(attempts.join('  ||  '));
    }
    step = 'preparing the restart';
    await CapacitorUpdater.next({ id: bundle.id });
    setStatus(`Version ${feed.version} is ready (running build ${running}).`);
    return { kind: 'ready', id: bundle.id, version: feed.version, notes: feed.notes || '' };
  } catch (e) {
    console.warn('Update check failed:', e);
    setStatus(`Failed while ${step}: ${errText(e)}`);
    return { kind: 'idle' };
  }
}

/** Switches to the downloaded version right now (the screen reloads). */
export async function applyUpdate(id: string): Promise<void> {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  await CapacitorUpdater.set({ id });
}
