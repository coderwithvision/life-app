import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';

/**
 * Base URL of the backend that hosts the /api/* routes (Gemini scanning etc.).
 *
 * - In the browser/PWA served by the same server this is empty, so calls stay same-origin.
 * - In the Android/iOS app there is no server on the device, so it MUST be set at build time:
 *     VITE_API_BASE_URL=https://your-backend.example.com
 */
const BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

export const apiUrl = (path: string): string => `${BASE}${path}`;

/**
 * fetch() wrapper for the app's own backend. Adds the signed-in user's Firebase ID token
 * so the backend can refuse anonymous callers (protects the Gemini API key).
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // Installed app with no scan service configured yet: answer clearly instead of calling a server that is not there.
  if (!BASE && Capacitor.isNativePlatform()) {
    return new Response(
      JSON.stringify({ error: 'Scanning is not set up yet. You can still type the details in by hand.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }
  const headers = new Headers(init.headers);
  try {
    const user = auth.currentUser;
    if (user) {
      headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
    }
  } catch (err) {
    console.warn('Could not attach auth token to API request:', err);
  }
  return fetch(apiUrl(path), { ...init, headers });
}
