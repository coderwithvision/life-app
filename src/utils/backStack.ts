/**
 * Phone back button = back inside the app.
 *
 * Every screen that sits "on top" of another (a form, a sheet, an opened list, a tab other than Today) registers a
 * "layer" while it is open. For each layer one entry is added to the web view's history; the phone's back button then
 * pops that entry (popstate) and we close the top layer instead of leaving the app. With no layer left, back leaves the app as before.
 * History changes are applied together a moment later, so a modal replaced by another one in the same instant costs nothing.
 */
type Layer = { id: number; fn: () => void };
const layers: Layer[] = [];
let pushed = 0; // history entries added by us
let skip = 0; // popstate events caused by our own history.go()
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let installed = false;
let native = false; // the phone app tells us about every Back press itself (see nativeBack.ts), so no history entries are needed

const canUse = () => typeof window !== 'undefined' && typeof window.history?.pushState === 'function';

// A page reload (the live-update "Restart now") keeps the web view's history, including the entries we pushed before.
// Each of our entries carries its number in history.state, so a reload that lands on one is recognised here and those
// leftovers are walked back to the start; otherwise the first few Back presses would do nothing visible.
try {
  const left = canUse() ? Number((window.history.state as any)?.lifeBack) : 0;
  if (left > 0) pushed = left;
} catch { /* ignore */ }

function reconcile() {
  if (native) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const want = layers.length;
      while (pushed < want) { pushed += 1; window.history.pushState({ lifeBack: pushed }, ''); }
      if (pushed > want) { const n = pushed - want; pushed = want; skip += 1; window.history.go(-n); }
    } catch { /* history not available: back simply leaves the app as before */ }
  }, 0);
}

// Walk back over entries left behind by an earlier load (see above). Not in tests, where there is no window.
if (pushed > 0) { installed = true; window.addEventListener('popstate', onPop); reconcile(); }

function onPop() {
  if (skip > 0) { skip -= 1; return; }
  if (pushed > 0) pushed -= 1;
  const top = layers.pop();
  if (top) top.fn();
}

/** Registers a layer; the returned function removes it. `base` layers (a tab other than Today) always stay underneath the others. */
export function addLayer(fn: () => void, base = false): () => void {
  if (!canUse() && !native) return () => {};
  if (!installed && !native && canUse()) { installed = true; window.addEventListener('popstate', onPop); }
  const layer: Layer = { id: ++seq, fn };
  if (base) layers.unshift(layer); else layers.push(layer);
  reconcile();
  return () => {
    const i = layers.findIndex((l) => l.id === layer.id);
    if (i >= 0) { layers.splice(i, 1); reconcile(); }
  };
}

/** For tests: how many layers are registered. */
export const layerCount = () => layers.length;

/**
 * In the phone app the Back button is delivered to us directly (Capacitor's App plugin), so layers need no history entries at all:
 * Back closes the top layer, and with none open the app leaves. Turning it on also clears any entries pushed before it was on.
 */
export function setNativeBack(on: boolean): void {
  if (on === native) return;
  native = on;
  if (on) {
    if (timer) { clearTimeout(timer); timer = undefined; }
    if (pushed > 0 && canUse()) { const n = pushed; pushed = 0; skip += 1; try { window.history.go(-n); } catch { /* ignore */ } }
  } else {
    if (!installed && canUse()) { installed = true; window.addEventListener('popstate', onPop); }
    reconcile();
  }
}

/** One Back press from the phone: closes the top layer. False when there is nothing to close (the app should then leave). */
export function handleNativeBack(): boolean {
  const top = layers.pop();
  if (!top) return false;
  top.fn();
  return true;
}
