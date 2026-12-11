/**
 * Saving a new order of a list without hammering the database.
 *
 * Dragging a row fires the reorder callback on every swap, and the old code wrote the order of EVERY item
 * each time (a 20-item list dragged over 5 rows = 100 writes). Here the latest order is saved once, a moment
 * after the drag settles, and only for the items whose position really changed.
 */
type Writer = (id: string, index: number) => unknown;

/** Which items need a write: those whose new index differs from what is stored. */
export function changedPositions(ids: string[], stored: (id: string) => number | undefined): { id: string; index: number }[] {
  const out: { id: string; index: number }[] = [];
  ids.forEach((id, index) => { if (stored(id) !== index) out.push({ id, index }); });
  return out;
}

const known = new Map<string, Map<string, number | undefined>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleOrderSave<T extends { id: string }>(
  key: string,
  items: T[],
  currentOf: (item: T) => number | undefined,
  write: Writer,
  delayMs = 700,
): void {
  let m = known.get(key);
  if (!m) { m = new Map(); known.set(key, m); }
  const stored = m;
  // First time an item is seen, what is stored on it is what the database holds.
  items.forEach((it) => { if (!stored.has(it.id)) stored.set(it.id, currentOf(it)); });
  const ids = items.map((i) => i.id);

  const t = timers.get(key);
  if (t) clearTimeout(t);
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    for (const { id, index } of changedPositions(ids, (id) => stored.get(id))) {
      void write(id, index);
      stored.set(id, index);
    }
  }, delayMs));
}
