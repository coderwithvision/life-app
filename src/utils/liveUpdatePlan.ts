// The decision part of live updates (no phone or network needed, so it is tested on its own).

export type Feed = { build: number; version: string; url: string; native: string; notes?: string; mirrors?: string[] };
export type Plan = 'none' | 'needs-install' | 'download';

/** The last number of "1.0.12" (the build). Anything that is not a version gives 0. */
export const buildOf = (version: string): number => {
  const m = /(\d+)\s*$/.exec(String(version || ''));
  return m ? parseInt(m[1], 10) : 0;
};

/** What to do with the feed: nothing (up to date), ask for a new APK, or download the new web code. */
export function planUpdate(feed: Partial<Feed> | null | undefined, runningBuild: number, runningNative: string): Plan {
  if (!feed || typeof feed.build !== 'number' || !Number.isFinite(feed.build) || !feed.version || !feed.url) return 'none';
  if (feed.build <= runningBuild) return 'none';
  if (feed.native !== runningNative) return 'needs-install';
  return 'download';
}

/** Where to try downloading the zip, in order: the main address first, then the mirror copies (only real https links). */
export function downloadUrls(feed: Pick<Feed, 'url' | 'mirrors'>, base: string): string[] {
  const main = /^https?:\/\//i.test(feed.url) ? feed.url : `${base.replace(/\/+$/, '')}/${feed.url}`;
  const extra = (Array.isArray(feed.mirrors) ? feed.mirrors : []).filter((u) => typeof u === 'string' && /^https:\/\//i.test(u));
  return Array.from(new Set([main, ...extra]));
}

/**
 * At every start the APK's own (older) web code runs first. If a newer version was made permanent earlier ("active") and the phone
 * did not open it by itself, this says what to do: stay (nothing newer), switch to it, or give up (it crashed `maxTries` times in a row).
 */
export function bootPlan(active: string | null | undefined, runningBuild: number, tries: number, maxTries = 3): 'stay' | 'switch' | 'give-up' {
  if (!active || buildOf(active) <= runningBuild) return 'stay';
  return tries >= maxTries ? 'give-up' : 'switch';
}
