/**
 * Authentication Session Management with Firebase Cloud Synchronization
 * 
 * Synchronizes user session state across multiple devices via Firebase Firestore
 * while maintaining seamless local persistence and real-time multi-device awareness.
 */

import { doc } from 'firebase/firestore';
import { getDoc, setDoc, onSnapshot, updateDoc } from '../services/firestoreMeter';
import { db } from '../firebase';

export interface StoredUserSession {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  lastLoginAt: string;
  isActive: boolean;
  userAgent?: string;
}

export const AUTH_STORAGE_KEY = 'life_app_user_session';
export const AUTH_EVENT_UPDATED = 'life-auth-session-updated';
export const AUTH_EVENT_CLEARED = 'life-auth-session-cleared';

/**
 * Checks localStorage first for an active session.
 * Returns the stored user session object if found, or null otherwise.
 */
export function getStoredUserSession(): StoredUserSession | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredUserSession;
    if (session && typeof session === 'object' && session.uid && session.isActive) {
      return session;
    }
  } catch (err) {
    console.warn('Failed to parse user session from storage', err);
  }
  return null;
}

/**
 * Saves the user's session and syncs it to Firebase Firestore for multi-device sync.
 */
export function saveUserSession(user: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
}): StoredUserSession {
  const session: StoredUserSession = {
    uid: user.uid,
    email: user.email || null,
    displayName: user.displayName || null,
    photoURL: user.photoURL || null,
    lastLoginAt: new Date().toISOString(),
    isActive: true,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'web'
  };

  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTH_EVENT_UPDATED, { detail: session }));
    }
  } catch (err) {
    console.error('Failed to save user session locally', err);
  }

  // Sync to Firebase Cloud Firestore for cross-device synchronization
  syncUserSessionToCloud(session).catch((err) => {
    console.warn('Failed to sync session to cloud Firestore:', err);
  });

  return session;
}

/**
 * Stores the user's active session in Firebase Firestore under user_sessions/{userId}
 */
export async function syncUserSessionToCloud(session: StoredUserSession): Promise<void> {
  if (!session.uid) return;
  // This record is only a cloud copy of the login: once every 12 hours is plenty
  // (it used to be written at every app start and every sign-in refresh).
  const stampKey = `life.sessionSync.${session.uid}`;
  try {
    const last = Number(localStorage.getItem(stampKey) || 0);
    if (Date.now() - last < 12 * 3600 * 1000) return;
    localStorage.setItem(stampKey, String(Date.now()));
  } catch { /* storage unavailable: just write */ }
  const docRef = doc(db, 'user_sessions', session.uid);
  await setDoc(docRef, {
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    photoURL: session.photoURL,
    lastLoginAt: session.lastLoginAt,
    isActive: true,
    lastActiveAt: new Date().toISOString()
  }, { merge: true });
}

/**
 * Fetches the user session directly from Firebase Firestore.
 */
export async function getCloudUserSession(userId: string): Promise<StoredUserSession | null> {
  try {
    const docRef = doc(db, 'user_sessions', userId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as StoredUserSession;
    }
  } catch (err) {
    console.warn('Failed to get cloud session:', err);
  }
  return null;
}

/**
 * Subscribes to real-time session changes in Firestore across multiple devices.
 */
export function subscribeCloudUserSession(
  userId: string,
  onSessionChange: (session: StoredUserSession | null) => void
): () => void {
  const docRef = doc(db, 'user_sessions', userId);
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const cloudSession = snap.data() as StoredUserSession;
        onSessionChange(cloudSession);
      } else {
        onSessionChange(null);
      }
    },
    (err) => {
      console.warn('Session cloud subscription error:', err);
    }
  );
}

/**
 * Clears the user's session from localStorage and marks inactive in cloud upon logout.
 */
export function clearUserSession(userId?: string): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTH_EVENT_CLEARED));
    }
  } catch (err) {
    console.error('Failed to clear user session locally', err);
  }

  if (userId) {
    const docRef = doc(db, 'user_sessions', userId);
    updateDoc(docRef, { isActive: false, lastLogoutAt: new Date().toISOString() }).catch(() => {});
  }
}
