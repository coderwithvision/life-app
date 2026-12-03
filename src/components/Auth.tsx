import { signInWithGoogleAnywhere, signInWithAppleNative } from '../lib/nativeAuth';
import { isIOSApp } from '../lib/platform';
import React, { useState, useRef, useEffect } from 'react';
import { LogIn } from 'lucide-react';
import { Logo } from './Logo';
import { saveUserSession, getStoredUserSession } from '../utils/authSession';

export default function Auth() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSigningInRef = useRef(false);

  // Check localStorage first on load/refresh - if active session exists, dispatch session update
  useEffect(() => {
    const existingSession = getStoredUserSession();
    if (existingSession) {
      window.dispatchEvent(new CustomEvent('life-auth-session-updated', { detail: existingSession }));
    }
  }, []);

  const runSignIn = async (signIn: () => Promise<{ user: any }>) => {
    if (loading || isSigningInRef.current) return;
    isSigningInRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await signIn();
      if (result?.user) {
        saveUserSession(result.user);
      }
    } catch (err: any) {
      const code = err?.code || '';
      const msg = err?.message || String(err || '');
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        msg.includes('popup-closed-by-user') ||
        msg.includes('cancelled-popup-request') ||
        msg.includes('Pending promise was never set') ||
        /cancel/i.test(msg)
      ) {
        // User closed the popup / native account picker - standard cancellation, not a crash
        setError('Sign in was cancelled. Click below to try again.');
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setError('The sign in popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setError('This email already has a Life account created with a different sign-in method. Use "Sign in with Google" to get to your data.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(`This address (${window.location.hostname}) is not allowed to sign in yet. In Firebase console > Authentication > Settings > Authorized domains, add "${window.location.hostname}". (${code})`);
      } else {
        console.warn('Sign-in failed:', err);
        const detail = code || String(msg || '').replace(/\s+/g, ' ').slice(0, 120);
        setError(`Authentication failed. Please try again.${detail ? ` (${detail})` : ''}`);
      }
    } finally {
      isSigningInRef.current = false;
      setLoading(false);
    }
  };

  const login = () => runSignIn(signInWithGoogleAnywhere);
  const loginWithApple = () => runSignIn(signInWithAppleNative);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-50 p-6 text-center">
      <div className="mb-12 space-y-6">
        <div className="flex justify-center">
          <Logo size={120} />
        </div>
        <div className="space-y-1">
          <h1 className="text-4xl font-bold text-slate-900 tracking-tight">Life</h1>
          <p className="text-slate-400 text-sm font-medium">Personal Operating System</p>
        </div>
      </div>
      
      <div className="space-y-4 w-full max-w-xs">
        <button 
          onClick={login} 
          disabled={loading}
          className={`w-full flex items-center justify-center gap-3 px-8 py-4 rounded-2xl font-bold transition-all shadow-xl active:scale-95 ${
            loading ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {loading ? (
            <div className="w-5 h-5 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" />
          ) : (
            <LogIn className="w-5 h-5" />
          )}
          {loading ? 'Authenticating...' : 'Sign in with Google'}
        </button>
        
        {isIOSApp() && (
          <button
            onClick={loginWithApple}
            disabled={loading}
            className={`w-full flex items-center justify-center gap-3 px-8 py-4 rounded-2xl font-bold transition-all shadow-xl active:scale-95 border ${
              loading ? 'bg-slate-100 text-slate-400 border-slate-100 cursor-not-allowed' : 'bg-white text-slate-900 border-slate-900 hover:bg-slate-50'
            }`}
          >
            Sign in with Apple
          </button>
        )}

        {error && (
          <p className="text-xs font-bold text-red-500 bg-red-50 p-3 rounded-xl border border-red-100">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
