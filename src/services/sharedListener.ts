/**
 * One live listener per query, shared by every screen that asks for it.
 *
 * Before: Today, Renewals, the reminder service and the Vehicle screens each opened their own listener on the
 * same collection, and every one of them downloaded the whole collection again.
 * Now: the first caller opens the listener, the others get the latest copy straight away, and the listener
 * stays open for a few minutes after the last screen leaves, so moving between tabs costs no reads at all.
 */
interface Entry<T> {
  subs: Set<(v: T) => void>;
  last: T | undefined;
  has: boolean;
  stop?: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

const entries = new Map<string, Entry<any>>();
const GRACE_MS = 10 * 60 * 1000;

export function shareListener<T>(
  key: string,
  start: (emit: (value: T) => void) => () => void,
  cb: (value: T) => void,
): () => void {
  let e = entries.get(key) as Entry<T> | undefined;
  if (!e) {
    e = { subs: new Set(), last: undefined, has: false };
    entries.set(key, e);
    const entry = e;
    entry.stop = start((value) => {
      entry.last = value;
      entry.has = true;
      entry.subs.forEach((fn) => fn(value));
    });
  }
  if (e.timer) { clearTimeout(e.timer); e.timer = undefined; }
  e.subs.add(cb);
  if (e.has) cb(e.last as T);

  const entry = e;
  return () => {
    entry.subs.delete(cb);
    if (entry.subs.size === 0 && !entry.timer) {
      entry.timer = setTimeout(() => {
        if (entry.subs.size === 0) {
          entry.stop?.();
          if (entries.get(key) === entry) entries.delete(key);
        }
      }, GRACE_MS);
    }
  };
}

/** Closes every shared listener at once (sign-out / account switch). */
export function closeSharedListeners(): void {
  entries.forEach((e) => { if (e.timer) clearTimeout(e.timer); e.stop?.(); });
  entries.clear();
}

export function sharedListenerCount(): number {
  return entries.size;
}

/** The latest data of a shared listener, without opening anything (undefined if nobody is listening yet). */
export function peekShared<T>(key: string): T | undefined {
  const e = entries.get(key);
  return e && e.has ? (e.last as T) : undefined;
}
