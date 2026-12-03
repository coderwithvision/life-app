/**
 * Free scan service for the Life app, running on Cloudflare Workers (no card needed).
 * Same endpoints as server.ts, so the app only needs VITE_API_BASE_URL to point here.
 *
 *   GET  /healthz
 *   POST /api/scan-card | /api/scan-vehicle-rc | /api/analyze-nutrition | /api/scan-inventory | /api/estimate-calories
 *
 * Every /api call must carry the signed-in user's Firebase ID token (Authorization: Bearer ...).
 */
import firebaseConfig from '../../firebase-applet-config.json';
import { generate, type Env } from './ai';
import { AiConfigError, buildAllowedOrigins, corsHeaders, isRateLimited } from './lib';
import { TASKS } from './tasks';

const tokenCache = new Map<string, { uid: string; expires: number }>();
const hits = new Map<string, number[]>();

/** Verify the caller's Firebase ID token via Google's Identity Toolkit (no extra dependency). */
async function verifyIdToken(idToken: string): Promise<string | null> {
  const cached = tokenCache.get(idToken);
  if (cached && cached.expires > Date.now()) return cached.uid;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) }
  );
  if (!res.ok) return null;
  const data: any = await res.json();
  const uid: string | undefined = data?.users?.[0]?.localId;
  if (!uid) return null;

  if (tokenCache.size > 2000) tokenCache.clear();
  tokenCache.set(idToken, { uid, expires: Date.now() + 5 * 60 * 1000 });
  return uid;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request.headers.get('Origin'), buildAllowedOrigins(env.ALLOWED_ORIGINS));
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname === '/healthz') return new Response('ok', { status: 200, headers: cors });

    const task = TASKS[url.pathname];
    if (!task) return json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);

    // 1) who is calling?
    const match = (request.headers.get('Authorization') || '').match(/^Bearer (.+)$/);
    if (!match) return json({ error: 'Please sign in to use this feature.' }, 401);
    let uid: string | null = null;
    try {
      uid = await verifyIdToken(match[1]);
    } catch (err) {
      console.error('Token verification failed:', err);
      return json({ error: 'Could not verify your session. Please try again.' }, 503);
    }
    if (!uid) return json({ error: 'Your session expired. Please sign in again.' }, 401);
    if (isRateLimited(hits, uid, Number(env.RATE_LIMIT_PER_MINUTE) || 20)) {
      return json({ error: 'Too many requests. Please wait a minute and try again.' }, 429);
    }

    // 2) what do they want?
    let body: any;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'The request could not be read.' }, 400);
    }
    const built = task.build(body);
    if ('error' in built) return json({ error: built.error }, 400);

    // 3) ask the AI
    try {
      const { data, usage } = await generate(env, built.parts, task.schema);
      return json(task.withUsage ? { success: true, data, usage } : { success: true, data });
    } catch (error: any) {
      console.error(`${url.pathname} error:`, error);
      return json({ error: error?.message || task.failMessage }, error instanceof AiConfigError ? 422 : 500);
    }
  },
};
