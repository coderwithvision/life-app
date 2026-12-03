// Pure helpers for the scan service (no Cloudflare-specific types, so they can be unit-tested anywhere).

/** Errors that are the user's/set-up's fault, not a crash. The message is shown to the user as-is. */
export class AiConfigError extends Error {}

export type Part = { text?: string; inlineData?: { mimeType: string; data: string } };

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter around it). */
export function extractJson(raw: unknown): any {
  if (raw && typeof raw === 'object') return raw;
  const text = String(raw ?? '').trim();
  if (!text) throw new Error('The AI returned an empty answer. Please try again.');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error('The AI answer could not be read. Please try again with a clearer photo.');
  }
}

const isEmpty = (v: any) => v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** Merge per-image results: first non-empty value wins (front image first); lists are joined. */
export function mergeResults(results: any[]): any {
  const merged: any = {};
  for (const r of results) {
    for (const [k, v] of Object.entries(r || {})) {
      if (Array.isArray(v)) {
        const prev: any[] = Array.isArray(merged[k]) ? merged[k] : [];
        const seen = new Set(prev.map((x) => JSON.stringify(x?.key ?? x)));
        for (const item of v) {
          const id = JSON.stringify((item as any)?.key ?? item);
          if (!seen.has(id)) {
            prev.push(item);
            seen.add(id);
          }
        }
        merged[k] = prev;
      } else if (isEmpty(merged[k]) && !isEmpty(v)) {
        merged[k] = v;
      } else if (k === 'notes' && typeof v === 'string' && v && merged[k] && !String(merged[k]).includes(v)) {
        merged[k] = `${merged[k]} ${v}`.trim();
      }
    }
  }
  return merged;
}

/** "data:image/jpeg;base64,AAAA" -> { mimeType, data } (images and PDFs only), else null. */
export function parseDataUrl(value: unknown): { mimeType: string; data: string } | null {
  if (typeof value !== 'string') return null;
  const m = value.match(/^data:(image\/[a-zA-Z+]+|application\/pdf);base64,(.+)$/s);
  return m ? { mimeType: m[1], data: m[2] } : null;
}

/** Friendly text for the errors Workers AI throws. */
export function aiErrorMessage(err: any): string {
  const msg = String(err?.message || err || '');
  if (/agree|licen[cs]e|terms/i.test(msg)) {
    return 'The vision model needs a one-time licence acceptance on your Cloudflare account. See ONLINE_SETUP.md, "One-time model licence".';
  }
  if (/limit|quota|neurons|capacity|429/i.test(msg)) {
    return 'The free daily AI allowance is used up. It resets at 00:00 UTC. Please try again later.';
  }
  return msg || 'The AI request failed.';
}

/** CORS headers for an allowed origin, or an empty object for any other origin. */
export function corsHeaders(origin: string | null, allowed: Set<string>): Record<string, string> {
  if (!origin || !allowed.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

/** Origins used by the Capacitor WebViews, plus anything extra (comma separated). */
export function buildAllowedOrigins(extra: string | undefined): Set<string> {
  return new Set<string>([
    'capacitor://localhost', // iOS app
    'https://localhost', // Android app (Capacitor default scheme)
    'http://localhost',
    ...(extra || '').split(',').map((o) => o.trim()).filter(Boolean),
  ]);
}

/** Sliding one-minute window per user. Returns true when the user is over the limit. */
export function isRateLimited(hits: Map<string, number[]>, uid: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(uid) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(uid, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  }
  return recent.length > limit;
}

/** base64 -> bytes (works in Workers and in Node). */
export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
