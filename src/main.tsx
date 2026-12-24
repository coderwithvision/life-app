import './liveBoot';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './index.css';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from './firebase';
import { isNativeApp } from './lib/platform';
import UpdateBanner from './components/UpdateBanner';
import { startLiveUpdates } from './services/liveUpdate';
import { installNativeBack } from './utils/nativeBack';

// Lets CSS apply safe-area padding only inside the Android/iOS app
if (isNativeApp()) {
  document.documentElement.classList.add('native-app');
}

// Global error filter for known Firebase SDK auth popup race conditions and Vite WebSocket errors
if (typeof window !== 'undefined') {
  const isIgnoredError = (reason: unknown) => {
    if (!reason) return false;
    let str = '';
    try {
      if (typeof reason === 'object') {
        const obj = reason as Record<string, any>;
        str = `${obj.message || ''} ${obj.code || ''} ${obj.stack || ''} ${obj.name || ''}`;
      } else {
        str = String(reason);
      }
    } catch {
      str = String(reason || '');
    }
    return str.includes('Pending promise was never set') ||
           str.includes('auth/popup-closed-by-user') ||
           str.includes('auth/cancelled-popup-request') ||
           str.includes('WebSocket') ||
           str.includes('@vite/client') ||
           str.includes('vite:ws');
  };

  window.addEventListener('unhandledrejection', (event) => {
    if (isIgnoredError(event.reason)) {
      event.preventDefault();
      event.stopImmediatePropagation?.();
      event.stopPropagation();
    }
  }, true);

  window.addEventListener('error', (event) => {
    if (isIgnoredError(event.message) || isIgnoredError(event.error) || (event.filename && event.filename.includes('@vite/client'))) {
      event.preventDefault();
      event.stopImmediatePropagation?.();
      event.stopPropagation();
    }
  }, true);

  // Auto-scroll focused input into view on mobile so it is never obscured by the virtual keyboard
  window.addEventListener('focusin', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      setTimeout(() => {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          target.scrollIntoView(false);
        }
      }, 280);
    }
  });
}

// Development only: remove any service worker left over from earlier runs so edits always show up
if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
}

// Mandatory connection test
async function testConnection() {
  try {
    // Attempting to read a dummy document to verify connection and rules
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration or connection.");
    }
  }
}
testConnection();

// Phone app: the Back button closes the open screen first, and only then leaves
void installNativeBack();

// Live updates: confirm this version started fine (otherwise the updater rolls back to the previous one)
startLiveUpdates();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <UpdateBanner />
  </StrictMode>,
);

// Tells the white-page guard in index.html that the app drew something.
setTimeout(() => { if (document.getElementById('root')?.childElementCount) (window as any).__lifeBooted = true; }, 3000);
