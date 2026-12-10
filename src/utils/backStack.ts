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

const canUse = () => typeof window !== 'undefined' && typeof window.history?.pushState === 'function';

function reconcile() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const want = layers.length;
      while (pushed < want) { pushed += 1; window.history.pushState({ lifeBack: pushed }, ''); }
      if (pushed > want) { const n = pushed - want; pushed = want; skip += 1; window.history.go(-n); }
    } catch { /* history not available: back simply leaves the app as before */ }
  }, 0);
}

function onPop() {
  if (skip > 0) { skip -= 1; return; }
  if (pushed > 0) pushed -= 1;
  const top = layers.pop();
  if (top) top.fn();
}

/** Registers a layer; the returned function removes it. `base` layers (a tab other than Today) always stay underneath the others. */
export function addLayer(fn: () => void, base = false): () => void {
  if (!canUse()) return () => {};
  if (!installed) { installed = true; window.addEventListener('popstate', onPop); }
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
