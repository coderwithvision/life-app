/**
 * AI Usage & Bandwidth Tracker
 * 
 * Accurately tracks Gemini API calls, token counts, and calculates
 * real dynamic utilization for both:
 * 1. Rolling 60-second window (Requests Per Minute / Tokens Per Minute)
 * 2. Daily UTC quota (Requests Per Day / Tokens Per Day)
 */

export interface AiUsageEvent {
  id: string;
  timestamp: number; // Unix epoch ms
  endpoint: string;
  totalTokens: number;
  promptTokens?: number;
  completionTokens?: number;
}

export interface AiUsageMetrics {
  // Per-Minute (Rolling 60 seconds)
  rpmLimit: number;
  tpmLimit: number;
  minuteRequests: number;
  minuteTokens: number;
  minuteRequestsPercent: number;
  minuteTokensPercent: number;
  minuteCooldownSecs: number; // Seconds until all calls in rolling 60s window expire
  
  // Per-Day (00:00 UTC to 23:59 UTC)
  rpdLimit: number;
  tpdLimit: number;
  dayRequests: number;
  dayTokens: number;
  dayRequestsPercent: number;
  dayTokensPercent: number;
  dailyResetFormatted: string; // e.g. "4h 22m"
  
  // Total summary
  todayEvents: AiUsageEvent[];
}

const STORAGE_KEY = 'gemini_ai_usage_events_v2';
export const AI_USAGE_EVENT_NAME = 'ai_usage_tracker_updated';

import { auth } from '../firebase';
import { recordCloudAiUsage } from '../services/aiUsageCloudService';

// Gemini 2.5 / 3.6 Flash free tier rate limits
export const GEMINI_LIMITS = {
  RPM: 15,
  TPM: 1_000_000,
  RPD: 1_500,
  TPD: 1_500_000_000 // 1.5 Billion tokens a day (1,500 requests x 1,000,000 tokens)
};

export function formatTokenCount(num: number): string {
  if (!num || num <= 0) return '0';
  if (num >= 1_000_000_000) {
    const val = (num / 1_000_000_000).toFixed(num % 1_000_000_000 === 0 ? 0 : 2);
    return `${val}B`;
  }
  if (num >= 1_000_000) {
    const val = (num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 2);
    return `${val}M`;
  }
  if (num >= 1_000) {
    const val = (num / 1_000).toFixed(num % 1_000 === 0 ? 0 : 1);
    return `${val}k`;
  }
  return num.toLocaleString();
}

export function getStoredEvents(): AiUsageEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list: AiUsageEvent[] = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    
    // Purge events older than 48 hours to keep storage minimal
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    return list.filter(e => e.timestamp > cutoff);
  } catch (err) {
    console.warn('Failed to parse stored AI usage events', err);
    return [];
  }
}

export function recordAiCall(
  endpoint: string,
  totalTokens: number = 850,
  promptTokens?: number,
  completionTokens?: number
): void {
  try {
    const events = getStoredEvents();
    const newEvent: AiUsageEvent = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: Date.now(),
      endpoint,
      totalTokens: Math.max(50, totalTokens || 850),
      promptTokens,
      completionTokens
    };
    
    const updated = [...events, newEvent];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    
    // Multi-device Cloud Sync: Also save to Firestore cloud database
    const currentUser = auth.currentUser;
    if (currentUser?.uid) {
      recordCloudAiUsage(currentUser.uid, endpoint, totalTokens, promptTokens, completionTokens).catch((err) => {
        console.warn('Failed to sync AI usage to cloud Firestore:', err);
      });
    }
    
    // Notify all active widgets across the application
    window.dispatchEvent(new CustomEvent(AI_USAGE_EVENT_NAME, { detail: newEvent }));
  } catch (err) {
    console.warn('Failed to record AI usage event', err);
  }
}

export function getAiUsageMetrics(): AiUsageMetrics {
  const events = getStoredEvents();
  const now = Date.now();
  
  // 1. Calculate Rolling 60-Second Window (RPM & TPM)
  const oneMinuteAgo = now - 60 * 1000;
  const recentEvents = events.filter(e => e.timestamp > oneMinuteAgo);
  const minuteRequests = recentEvents.length;
  const minuteTokens = recentEvents.reduce((sum, e) => sum + (e.totalTokens || 0), 0);
  
  const minuteRequestsPercent = Math.min(100, (minuteRequests / GEMINI_LIMITS.RPM) * 100);
  const minuteTokensPercent = Math.min(100, (minuteTokens / GEMINI_LIMITS.TPM) * 100);
  
  // Cooldown time: seconds until the oldest event in recentEvents expires
  let minuteCooldownSecs = 0;
  if (recentEvents.length > 0) {
    const oldestTimestamp = Math.min(...recentEvents.map(e => e.timestamp));
    const expiresAt = oldestTimestamp + 60 * 1000;
    minuteCooldownSecs = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  }
  
  // 2. Calculate Today's UTC Window (RPD & TPD)
  const nowDate = new Date(now);
  const startOfTodayUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate(),
    0, 0, 0, 0
  );
  
  const todayEvents = events.filter(e => e.timestamp >= startOfTodayUtc);
  const dayRequests = todayEvents.length;
  const dayTokens = todayEvents.reduce((sum, e) => sum + (e.totalTokens || 0), 0);
  
  const dayRequestsPercent = Math.min(100, (dayRequests / GEMINI_LIMITS.RPD) * 100);
  const dayTokensPercent = Math.min(100, (dayTokens / GEMINI_LIMITS.TPD) * 100);
  
  // Time remaining until 00:00 UTC
  const tomorrowUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate() + 1,
    0, 0, 0, 0
  );
  const msToMidnightUtc = tomorrowUtc - now;
  const hrs = Math.floor(msToMidnightUtc / (1000 * 60 * 60));
  const mins = Math.floor((msToMidnightUtc % (1000 * 60 * 60)) / (1000 * 60));
  const dailyResetFormatted = `${hrs}h ${mins}m`;
  
  return {
    rpmLimit: GEMINI_LIMITS.RPM,
    tpmLimit: GEMINI_LIMITS.TPM,
    minuteRequests,
    minuteTokens,
    minuteRequestsPercent,
    minuteTokensPercent,
    minuteCooldownSecs,
    rpdLimit: GEMINI_LIMITS.RPD,
    tpdLimit: GEMINI_LIMITS.TPD,
    dayRequests,
    dayTokens,
    dayRequestsPercent,
    dayTokensPercent,
    dailyResetFormatted,
    todayEvents
  };
}
