import { isNativeApp } from '../lib/platform';
import { bootPlan, downloadUrls, planUpdate, type Feed } from '../utils/liveUpdatePlan';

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

/*
 * How it works (our own, no third-party downloader: the phone's own web view does the download):
 *  1. fetch the feed, then fetch the zip, unpack it with JSZip into the app's private folder  live/<version>/
 *  2. "Restart now" points the web view at that folder (Capacitor's WebView.setServerBasePath) and marks it "on trial"
 *  3. the new version, once it has run for a few seconds, makes the choice permanent (persistServerBasePath).
 *     If it crashes before that, nothing was saved, so the next start simply opens the version built into the APK.
 */

const BASE = (import.meta.env.VITE_UPDATE_URL || '').replace(/\/+$/, '');
const DIR = 'live';
const K_READY = 'live.ready'; // version that is downloaded and unpacked, waiting for "Restart now"
const K_TRIAL = 'live.trial'; // version that was just switched to and has not proven itself yet
const K_ACTIVE = 'live.active'; // version made permanent
const K_TRIES = 'live.tries'; // how many times in a row the start-up switch to K_ACTIVE was tried without the new version proving itself
const K_NOTE = 'live.note'; // what happened at the last start (shown in the Updates box)
const RUN_VERSION = `1.0.${Number(__BUILD_ID__) || 0}`;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const fsPlugin = async () => { const m = await import('@capacitor/filesystem'); return { Filesystem: m.Filesystem, Directory: m.Directory }; };
/** Capacitor plugin objects must never be returned straight from an async function: the promise machinery would treat them as
 * "thenable" and wait for ever. They travel inside a plain wrapper object instead. */
const webViewPlugin = async (): Promise<{ wv: any }> => {
  const core: any = await import('@capacitor/core');
  const wv = core.WebView ?? core.Capacitor?.Plugins?.WebView;
  if (!wv?.setServerBasePath) throw new Error('This phone app cannot switch web versions (WebView plugin missing).');
  return { wv };
};
/** A native call that never answers must show up as an error, not as a button that says "Restarting…" for ever. */
const within = <T,>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)} s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });

/** What the last check found out (shown on the More tab, "Updates"), so a silent failure can be seen and reported. */
let statusLine = 'Not checked yet.';
export const getUpdateStatus = () => statusLine;
export const appInfo = () => ({
  build: Number(__BUILD_ID__) || 0,
  native: __NATIVE_ID__,
  feed: BASE || '(none)',
  active: store.get(K_ACTIVE) || '-',
  note: store.get(K_NOTE) || '-',
  from: store.get(K_ACTIVE) === RUN_VERSION ? 'live update' : store.get(K_TRIAL) === RUN_VERSION ? 'live update (on trial)' : 'built into the APK',
});
const setStatus = (msg: string) => { statusLine = `${new Date().toLocaleTimeString()}  ${msg}`; };
const errText = (e: any) => String(e?.message || e?.code || e || 'unknown error').slice(0, 900);

/** Call at start-up. A freshly switched version that has run for a few seconds is made permanent; old unpacked versions are cleaned away. */
export async function startLiveUpdates(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    if (store.get(K_TRIAL) === RUN_VERSION) {
      const persist = async (attempt: number): Promise<void> => {
        try {
          const { wv } = await webViewPlugin();
          await within(wv.persistServerBasePath(), 8000, 'Saving the version');
          store.set(K_ACTIVE, RUN_VERSION);
          store.del(K_TRIAL);
          store.del(K_TRIES);
          store.set(K_NOTE, `${RUN_VERSION} proved itself and was saved.`);
          setStatus(`Version ${RUN_VERSION} is now permanent.`);
        } catch (e) {
          setStatus(`Could not make ${RUN_VERSION} permanent (try ${attempt}): ${errText(e)}`);
          if (attempt < 3) setTimeout(() => { void persist(attempt + 1); }, 5000);
        }
      };
      setTimeout(() => { void persist(1); }, 4000);
    }
    setTimeout(async () => {
      try {
        const { Filesystem, Directory } = await fsPlugin();
        const keep = new Set([store.get(K_ACTIVE), store.get(K_READY), store.get(K_TRIAL), RUN_VERSION].filter(Boolean) as string[]);
        const list = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
        for (const f of list.files) if (!keep.has(f.name)) await Filesystem.rmdir({ path: `${DIR}/${f.name}`, directory: Directory.Data, recursive: true });
      } catch { /* nothing to clean */ }
    }, 20000);
  } catch (e) {
    console.warn('Live updates are not available:', e);
  }
}

/**
 * Runs first thing at every start (src/liveBoot.ts). The APK always opens its own built-in web code; if a newer version
 * was made permanent earlier and the phone did not open it by itself, switch to it again, silently, before anything is shown for long.
 * Three failed attempts in a row (the new version never got to prove itself) and it gives up and stays on the built-in one.
 */
export async function bootIntoActive(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const active = store.get(K_ACTIVE);
    const running = Number(__BUILD_ID__) || 0;
    const tries = Number(store.get(K_TRIES) || 0) || 0;
    const plan = bootPlan(active, running, tries);
    if (plan === 'stay') {
      if (active && running > 0 && RUN_VERSION !== active) { store.del(K_ACTIVE); store.del(K_TRIES); store.set(K_NOTE, `Saved version ${active} is older than this app (build ${running}); forgotten.`); }
      return;
    }
    if (plan === 'give-up') {
      store.del(K_ACTIVE); store.del(K_TRIES);
      store.set(K_NOTE, `Version ${active} did not start ${tries} times in a row; staying on build ${running}.`);
      return;
    }
    const { Filesystem, Directory } = await fsPlugin();
    try { await Filesystem.stat({ path: `${DIR}/${active}/index.html`, directory: Directory.Data }); }
    catch { store.del(K_ACTIVE); store.del(K_TRIES); store.set(K_NOTE, `Saved version ${active} has no files any more; staying on build ${running}.`); return; }
    const { uri } = await within(Filesystem.getUri({ path: `${DIR}/${active}`, directory: Directory.Data }), 5000, 'Finding the folder');
    const { wv } = await webViewPlugin();
    store.set(K_TRIES, String(tries + 1));
    store.set(K_TRIAL, active as string);
    store.set(K_NOTE, `Start: the phone opened build ${running}; switching to ${active} (try ${tries + 1}).`);
    await within(wv.setServerBasePath({ path: uri.replace(/^file:\/\//, '') }), 8000, 'The switch');
  } catch (e) {
    store.set(K_NOTE, `Start-up switch failed: ${errText(e)}`);
  }
}

async function writeChunks(path: string, b64: string) {
  const { Filesystem, Directory } = await fsPlugin();
  const CH = 1 << 21; // a multiple of 4, so every piece is valid base64 on its own
  await Filesystem.writeFile({ path, directory: Directory.Data, data: b64.slice(0, CH), recursive: true });
  for (let i = CH; i < b64.length; i += CH) await Filesystem.appendFile({ path, directory: Directory.Data, data: b64.slice(i, i + CH) });
}

async function downloadAndUnpack(version: string, url: string): Promise<void> {
  const host = url.replace(/^https?:\/\//, '').split('/')[0];
  setStatus(`Downloading ${version} from ${host}…`);
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  setStatus(`Unpacking ${version} (${Math.round(buf.byteLength / 1024)} KB)…`);
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  if (!zip.file('index.html')) throw new Error('the zip has no index.html');
  const { Filesystem, Directory } = await fsPlugin();
  const root = `${DIR}/${version}`;
  try { await Filesystem.rmdir({ path: root, directory: Directory.Data, recursive: true }); } catch { /* not there yet */ }
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && !n.split('/').some((part) => part === '..' || part.startsWith('.')));
  let i = 0;
  for (const name of names) {
    i += 1;
    setStatus(`Unpacking ${version}: file ${i} of ${names.length}…`);
    const b64 = await zip.files[name].async('base64');
    const want = (b64.length / 4) * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
    // write, then ask the phone how big the file really is; a short or long file (a broken write) gets one more try, then stops the update
    for (let attempt = 1; ; attempt++) {
      await writeChunks(`${root}/${name}`, b64);
      const st = await Filesystem.stat({ path: `${root}/${name}`, directory: Directory.Data });
      if (Number(st.size) === want) break;
      if (attempt >= 2) throw new Error(`${name} was saved as ${st.size} bytes instead of ${want}`);
      setStatus(`Unpacking ${version}: ${name} came out the wrong size, writing it again…`);
    }
  }
  await Filesystem.stat({ path: `${root}/index.html`, directory: Directory.Data }); // throws if it did not land
}

/** Looks at the feed and, if there is newer web code for this app, downloads and unpacks it (it is switched to by "Restart now"). */
export async function checkForUpdate(): Promise<UpdateState> {
  if (!isNativeApp()) { setStatus('Not the phone app.'); return { kind: 'idle' }; }
  if (!BASE) { setStatus('This build has no update address.'); return { kind: 'idle' }; }
  let step = 'reading the feed';
  try {
    setStatus('Checking…');
    const res = await fetch(`${BASE}/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) { setStatus(`Feed answered ${res.status}.`); return { kind: 'idle' }; }
    const feed = (await res.json()) as Feed;
    const running = Number(__BUILD_ID__) || 0;
    const plan = planUpdate(feed, running, __NATIVE_ID__);
    if (plan === 'none') { setStatus(`Up to date (running build ${running}, feed build ${feed.build}).`); return { kind: 'idle' }; }
    if (plan === 'needs-install') { setStatus(`Feed build ${feed.build} needs a fresh APK (shell ${feed.native} vs ${__NATIVE_ID__}).`); return { kind: 'needs-install', notes: feed.notes || '' }; }

    step = 'looking at what is already downloaded';
    const { Filesystem, Directory } = await fsPlugin();
    let have = false;
    if (store.get(K_READY) === feed.version) {
      try { await Filesystem.stat({ path: `${DIR}/${feed.version}/index.html`, directory: Directory.Data }); have = true; } catch { have = false; }
    }
    if (!have) {
      step = `downloading ${feed.version}`;
      const attempts: string[] = [];
      let done = false;
      for (const url of downloadUrls(feed, BASE)) {
        try { await downloadAndUnpack(feed.version, url); done = true; break; }
        catch (e) { attempts.push(`${url.replace(/^https?:\/\//, '').split('/')[0]} → ${errText(e)}`); }
      }
      if (!done) throw new Error(attempts.join('  ||  '));
      store.set(K_READY, feed.version);
    }
    setStatus(`Version ${feed.version} is ready (running build ${running}). Tap Restart now.`);
    return { kind: 'ready', id: feed.version, version: feed.version, notes: feed.notes || '' };
  } catch (e) {
    console.warn('Update check failed:', e);
    setStatus(`Failed while ${step}: ${errText(e)}`);
    return { kind: 'idle' };
  }
}

/** Switches to the downloaded version right now (the screen reloads). Not permanent until the new version has run for a few seconds. */
export async function applyUpdate(version: string): Promise<void> {
  let step = 'finding the downloaded files';
  try {
    const { Filesystem, Directory } = await fsPlugin();
    const { uri } = await within(Filesystem.getUri({ path: `${DIR}/${version}`, directory: Directory.Data }), 8000, 'Finding the folder');
    const path = uri.replace(/^file:\/\//, '');
    step = 'reaching the web view';
    const { wv } = await webViewPlugin();
    store.set(K_TRIAL, version);
    step = 'switching';
    setStatus(`Switching to ${version} (${path})…`);
    await within(wv.setServerBasePath({ path }), 10000, 'The switch');
    setStatus(`Switch to ${version} was accepted; waiting for the screen to reload…`);
  } catch (e) {
    store.del(K_TRIAL);
    setStatus(`Failed while ${step}: ${errText(e)}`);
    throw e;
  }
}
