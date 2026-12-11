/**
 * Cloud-Synchronized AI Limit & Usage Service (Firebase Firestore)
 * 
 * Synchronizes Gemini AI rate limits and token quotas across multiple devices:
 * - Stores 'Requests Today', 'Requests This Minute', 'Tokens This Minute', and 'Tokens Today'
 *   linked to the user's specific Firebase login ID.
 * - Performs pre-flight checks before any Gemini API call to guarantee limits:
 *   * 15 Requests Per Minute (RPM)
 *   * 1,000,000 Tokens Per Minute (TPM)
 *   * 1,500 Requests Per Day (RPD)
 *   * 1,500,000,000 Tokens Per Day (1.5 Billion TPD: 1,500 requests x 1,000,000 tokens)
 * - Updates cloud database immediately after successful API calls.
 * - Real-time onSnapshot listener ensures cross-device instantaneous sync.
 */

import { doc } from 'firebase/firestore';
import { getDoc, setDoc, onSnapshot } from './firestoreMeter';
import { db, auth } from '../firebase';
import { AiUsageMetrics, AI_USAGE_EVENT_NAME } from '../utils/aiUsageTracker';

export interface RecentAiCallRecord {
  id: string;
  timestamp: number; // Unix epoch ms
  endpoint: string;
  totalTokens: number;
  promptTokens?: number;
  completionTokens?: number;
}

export interface UserAiLimitsDoc {
  userId: string;
  requestsToday: number;
  tokensToday: number;
  todayUtcDate: string; // YYYY-MM-DD
  requestsThisMinute: number;
  tokensThisMinute: number;
  recentCalls: RecentAiCallRecord[];
  lastUpdated: number;
}

/** Client-side Gemini quota tracking is switched off (set to false to bring it back). */
const NO_CLIENT_QUOTA = true;

export const CLOUD_GEMINI_LIMITS = {
  RPM: 15,
  TPM: 1_000_000,
  RPD: 1_500,
  TPD: 1_500_000_000 // 1.5 Billion tokens a day (1,500 requests x 1M tokens each)
};

export function getTodayUtcDateString(timestamp: number = Date.now()): string {
  const d = new Date(timestamp);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calculateMsUntilNextUtcMidnight(): { hrs: number; mins: number; formatted: string } {
  const now = Date.now();
  const nowDate = new Date(now);
  const tomorrowUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate() + 1,
    0, 0, 0, 0
  );
  const msRemaining = Math.max(0, tomorrowUtc - now);
  const hrs = Math.floor(msRemaining / (1000 * 60 * 60));
  const mins = Math.floor((msRemaining % (1000 * 60 * 60)) / (1000 * 60));
  return { hrs, mins, formatted: `${hrs}h ${mins}m` };
}

/**
 * Pre-flight check: Verifies against Firestore cloud database before making Gemini API calls.
 * Throws a descriptive error if 15 RPM, 1M TPM, 1,500 RPD, or 1.5B TPD are exceeded.
 */
export async function checkPreflightAiLimits(userId?: string): Promise<{
  allowed: boolean;
  requestsThisMinute: number;
  tokensThisMinute: number;
  requestsToday: number;
  tokensToday: number;
}> {
  // The AI provider is no longer Gemini, so its quota rules do not apply. The backend enforces its own
  // per-user rate limit, which is the only gate that matters now.
  if (NO_CLIENT_QUOTA) {
    return { allowed: true, requestsThisMinute: 0, tokensThisMinute: 0, requestsToday: 0, tokensToday: 0 };
  }
  const targetUid = userId || auth.currentUser?.uid;
  if (!targetUid) {
    // If not yet authenticated, allow call or proceed with fallback
    return {
      allowed: true,
      requestsThisMinute: 0,
      tokensThisMinute: 0,
      requestsToday: 0,
      tokensToday: 0
    };
  }

  const docRef = doc(db, 'user_ai_limits', targetUid);
  const snap = await getDoc(docRef);

  if (!snap.exists()) {
    // No previous records in cloud database; user is at 0 utilization
    return {
      allowed: true,
      requestsThisMinute: 0,
      tokensThisMinute: 0,
      requestsToday: 0,
      tokensToday: 0
    };
  }

  const data = snap.data() as UserAiLimitsDoc;
  const now = Date.now();
  const currentUtcDate = getTodayUtcDateString(now);

  // Check if day has rolled over at 00:00 UTC
  const isSameDay = data.todayUtcDate === currentUtcDate;
  const requestsToday = isSameDay ? (data.requestsToday || 0) : 0;
  const tokensToday = isSameDay ? (data.tokensToday || 0) : 0;

  // Calculate rolling 60-second window across all devices
  const oneMinuteAgo = now - 60 * 1000;
  const recentCalls = Array.isArray(data.recentCalls) ? data.recentCalls : [];
  const callsThisMinute = recentCalls.filter(c => c.timestamp > oneMinuteAgo);
  const requestsThisMinute = callsThisMinute.length;
  const tokensThisMinute = callsThisMinute.reduce((sum, c) => sum + (c.totalTokens || 0), 0);

  // 1. Check 15 Requests Per Minute limit
  if (requestsThisMinute >= CLOUD_GEMINI_LIMITS.RPM) {
    const oldest = Math.min(...callsThisMinute.map(c => c.timestamp));
    const secondsRemaining = Math.max(1, Math.ceil((oldest + 60 * 1000 - now) / 1000));
    throw new Error(
      `Rate limit exceeded: You have reached the cloud limit of 15 Requests Per Minute. Please wait ${secondsRemaining} second(s) for the rolling window to clear.`
    );
  }

  // 2. Check 1,000,000 Tokens Per Minute limit
  if (tokensThisMinute >= CLOUD_GEMINI_LIMITS.TPM) {
    const oldest = Math.min(...callsThisMinute.map(c => c.timestamp));
    const secondsRemaining = Math.max(1, Math.ceil((oldest + 60 * 1000 - now) / 1000));
    throw new Error(
      `Rate limit exceeded: You have reached the cloud limit of 1,000,000 Tokens Per Minute. Please wait ${secondsRemaining} second(s) for token bandwidth to reset.`
    );
  }

  // 3. Check 1,500 Requests Per Day limit
  if (requestsToday >= CLOUD_GEMINI_LIMITS.RPD) {
    const { formatted } = calculateMsUntilNextUtcMidnight();
    throw new Error(
      `Daily quota reached: You have reached the cloud limit of 1,500 Requests Per Day. Your daily quota resets in ${formatted} (00:00 UTC).`
    );
  }

  // 4. Check 1,500,000,000 Tokens Per Day limit (1.5 Billion tokens/day)
  if (tokensToday >= CLOUD_GEMINI_LIMITS.TPD) {
    const { formatted } = calculateMsUntilNextUtcMidnight();
    throw new Error(
      `Daily token quota reached: You have reached the 1.5 Billion Tokens Per Day limit. Your daily quota resets in ${formatted} (00:00 UTC).`
    );
  }

  return {
    allowed: true,
    requestsThisMinute,
    tokensThisMinute,
    requestsToday,
    tokensToday
  };
}

/**
 * Updates the cloud database with the new token and request counts after a successful API call.
 */
export async function recordCloudAiUsage(
  userId: string,
  endpoint: string,
  totalTokens: number = 850,
  promptTokens?: number,
  completionTokens?: number
): Promise<UserAiLimitsDoc> {
  // No cloud usage counters any more (saves a database write per scan).
  if (NO_CLIENT_QUOTA) return {} as UserAiLimitsDoc;
  const targetUid = userId || auth.currentUser?.uid;
  if (!targetUid) {
    throw new Error('Cannot update cloud AI limits: User is not authenticated');
  }

  const docRef = doc(db, 'user_ai_limits', targetUid);
  const now = Date.now();
  const currentUtcDate = getTodayUtcDateString(now);

  const snap = await getDoc(docRef);
  const existing = snap.exists() ? (snap.data() as UserAiLimitsDoc) : null;

  const isSameDay = existing && existing.todayUtcDate === currentUtcDate;
  const newRequestsToday = isSameDay ? ((existing.requestsToday || 0) + 1) : 1;
  const newTokensToday = isSameDay ? ((existing.tokensToday || 0) + totalTokens) : totalTokens;

  const newCall: RecentAiCallRecord = {
    id: `${now}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: now,
    endpoint,
    totalTokens: Math.max(50, totalTokens || 850),
    promptTokens,
    completionTokens
  };

  // Keep rolling history from the last 10 minutes to support multi-device calculations while keeping doc small
  const tenMinutesAgo = now - 10 * 60 * 1000;
  const previousCalls = existing && Array.isArray(existing.recentCalls) ? existing.recentCalls : [];
  const prunedCalls = [...previousCalls.filter(c => c.timestamp > tenMinutesAgo), newCall];

  // Calculate 'Requests This Minute' and 'Tokens This Minute'
  const oneMinuteAgo = now - 60 * 1000;
  const minuteCalls = prunedCalls.filter(c => c.timestamp > oneMinuteAgo);
  const requestsThisMinute = minuteCalls.length;
  const tokensThisMinute = minuteCalls.reduce((sum, c) => sum + (c.totalTokens || 0), 0);

  const updatedDoc: UserAiLimitsDoc = {
    userId: targetUid,
    requestsToday: newRequestsToday,
    tokensToday: newTokensToday,
    todayUtcDate: currentUtcDate,
    requestsThisMinute,
    tokensThisMinute,
    recentCalls: prunedCalls,
    lastUpdated: now
  };

  await setDoc(docRef, updatedDoc, { merge: true });

  // Broadcast event for active UI components
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_USAGE_EVENT_NAME, { detail: newCall }));
  }

  return updatedDoc;
}

/**
 * Subscribes to real-time changes in Firestore for user_ai_limits/{userId}.
 * Any call made on ANY device will trigger an instant update here!
 */
export function subscribeUserAiLimits(
  userId: string,
  onUpdate: (metrics: AiUsageMetrics) => void
): () => void {
  const docRef = doc(db, 'user_ai_limits', userId);

  const unsubscribe = onSnapshot(
    docRef,
    (snap) => {
      const now = Date.now();
      const currentUtcDate = getTodayUtcDateString(now);

      if (!snap.exists()) {
        const { formatted } = calculateMsUntilNextUtcMidnight();
        onUpdate({
          rpmLimit: CLOUD_GEMINI_LIMITS.RPM,
          tpmLimit: CLOUD_GEMINI_LIMITS.TPM,
          minuteRequests: 0,
          minuteTokens: 0,
          minuteRequestsPercent: 0,
          minuteTokensPercent: 0,
          minuteCooldownSecs: 0,
          rpdLimit: CLOUD_GEMINI_LIMITS.RPD,
          tpdLimit: CLOUD_GEMINI_LIMITS.TPD,
          dayRequests: 0,
          dayTokens: 0,
          dayRequestsPercent: 0,
          dayTokensPercent: 0,
          dailyResetFormatted: formatted,
          todayEvents: []
        });
        return;
      }

      const data = snap.data() as UserAiLimitsDoc;
      const isSameDay = data.todayUtcDate === currentUtcDate;
      const dayRequests = isSameDay ? (data.requestsToday || 0) : 0;
      const dayTokens = isSameDay ? (data.tokensToday || 0) : 0;

      const oneMinuteAgo = now - 60 * 1000;
      const recentCalls = Array.isArray(data.recentCalls) ? data.recentCalls : [];
      const minuteCalls = recentCalls.filter(c => c.timestamp > oneMinuteAgo);
      const minuteRequests = minuteCalls.length;
      const minuteTokens = minuteCalls.reduce((sum, c) => sum + (c.totalTokens || 0), 0);

      const minuteRequestsPercent = Math.min(100, (minuteRequests / CLOUD_GEMINI_LIMITS.RPM) * 100);
      const minuteTokensPercent = Math.min(100, (minuteTokens / CLOUD_GEMINI_LIMITS.TPM) * 100);

      const dayRequestsPercent = Math.min(100, (dayRequests / CLOUD_GEMINI_LIMITS.RPD) * 100);
      const dayTokensPercent = Math.min(100, (dayTokens / CLOUD_GEMINI_LIMITS.TPD) * 100);

      let minuteCooldownSecs = 0;
      if (minuteCalls.length > 0) {
        const oldest = Math.min(...minuteCalls.map(c => c.timestamp));
        minuteCooldownSecs = Math.max(0, Math.ceil((oldest + 60 * 1000 - now) / 1000));
      }

      const { formatted } = calculateMsUntilNextUtcMidnight();

      const metrics: AiUsageMetrics = {
        rpmLimit: CLOUD_GEMINI_LIMITS.RPM,
        tpmLimit: CLOUD_GEMINI_LIMITS.TPM,
        minuteRequests,
        minuteTokens,
        minuteRequestsPercent,
        minuteTokensPercent,
        minuteCooldownSecs,
        rpdLimit: CLOUD_GEMINI_LIMITS.RPD,
        tpdLimit: CLOUD_GEMINI_LIMITS.TPD,
        dayRequests,
        dayTokens,
        dayRequestsPercent,
        dayTokensPercent,
        dailyResetFormatted: formatted,
        todayEvents: recentCalls as any
      };

      onUpdate(metrics);

      // Notify any other widgets on this page
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AI_USAGE_EVENT_NAME, { detail: data }));
      }
    },
    (err) => {
      console.warn('Real-time subscription to user_ai_limits error:', err);
    }
  );

  return unsubscribe;
}
