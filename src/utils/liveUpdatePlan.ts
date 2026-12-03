// The decision part of live updates (no phone or network needed, so it is tested on its own).

export type Feed = { build: number; version: string; url: string; native: string; notes?: string };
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
