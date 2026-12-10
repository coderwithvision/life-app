/**
 * A tiny hand-over from the Today screen to another tab: "open the add-meal form" or "start renewing document X".
 * The target tab reads it once when it opens (takeIntent) and the note is gone afterwards.
 */
export type TodayIntent = { kind: 'add-meal' } | { kind: 'add-renewal' } | { kind: 'renew'; id: string };

let pending: TodayIntent | null = null;

export const setIntent = (i: TodayIntent) => { pending = i; };

/** Returns the waiting note if it is of this kind, and clears it. */
export function takeIntent<K extends TodayIntent['kind']>(kind: K): Extract<TodayIntent, { kind: K }> | null {
  if (pending && pending.kind === kind) {
    const i = pending as Extract<TodayIntent, { kind: K }>;
    pending = null;
    return i;
  }
  return null;
}
