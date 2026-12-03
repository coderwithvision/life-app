import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Share, PlusSquare, CheckCircle2, X } from 'lucide-react';
import { isNativeApp } from '../lib/platform';

export const PWAInstallButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Inside the Android/iOS app (or an installed PWA) there is nothing to install
  if (isInstalled || isNativeApp()) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`px-3 py-1.5 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-600 hover:to-indigo-700 text-white font-bold text-xs rounded-xl transition-all shadow-md flex items-center gap-1.5 active:scale-95 cursor-pointer ${className}`}
        title="Install Life Management OS as a dedicated app"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-100 font-bold text-xs rounded-xl border border-slate-700 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer ${className}`}
          title="Install on iPhone / iPad"
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 space-y-4 relative animate-in zoom-in-95 duration-200">
              <button
                onClick={() => setShowIOSGuide(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-full hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-sky-950 border border-sky-800/80 rounded-2xl flex items-center justify-center text-sky-400 shadow-lg shrink-0">
                  <Download className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-400">iOS Standalone Mode</span>
                  <h3 className="text-base font-black text-white">Install on iPhone / iPad</h3>
                </div>
              </div>

              <div className="bg-slate-950/90 border border-slate-800 p-4 rounded-2xl space-y-3 text-xs leading-relaxed text-slate-300">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 flex items-center justify-center font-bold shrink-0 text-[11px]">1</span>
                  <p>
                    Tap the <strong className="text-white flex-inline items-center gap-1"><Share className="w-3.5 h-3.5 text-sky-400 inline" /> Share</strong> button in your Safari browser bar.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 flex items-center justify-center font-bold shrink-0 text-[11px]">2</span>
                  <p>
                    Scroll down and tap <strong className="text-white flex-inline items-center gap-1"><PlusSquare className="w-3.5 h-3.5 text-sky-400 inline" /> Add to Home Screen</strong>.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 flex items-center justify-center font-bold shrink-0 text-[11px]">3</span>
                  <p>
                    Open the new <strong className="text-white">Life</strong> app icon on your Home Screen. It will run in its own dedicated window with persistent login session!
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Fallback button for manual guide / browsers
  return (
    <>
      <button
        onClick={() => setShowIOSGuide(true)}
        className={`px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-100 font-bold text-xs rounded-xl border border-slate-700 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer ${className}`}
        title="Install Life Management OS App"
      >
        <Download className="w-3.5 h-3.5 text-sky-400" />
        <span>Install App</span>
      </button>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 space-y-4 relative animate-in zoom-in-95 duration-200">
            <button
              onClick={() => setShowIOSGuide(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-full hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-sky-950 border border-sky-800/80 rounded-2xl flex items-center justify-center text-sky-400 shadow-lg shrink-0">
                <Download className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-400">Standalone App Mode</span>
                <h3 className="text-base font-black text-white">Add To Home Screen</h3>
              </div>
            </div>

            <div className="bg-slate-950/90 border border-slate-800 p-4 rounded-2xl space-y-3 text-xs leading-relaxed text-slate-300">
              <p>
                To install this app on your device:
              </p>
              <p>
                1. Open your browser options menu (or Share menu on iOS).<br />
                2. Select <strong>Add to Home Screen</strong> or <strong>Install App</strong>.<br />
                3. Launch from your home screen for full-screen window and persistent session!
              </p>
            </div>

            <button
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};
