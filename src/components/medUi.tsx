import React, { useEffect, useState } from 'react';
import { ArrowLeft, Undo2, X } from 'lucide-react';
import { useBackLayer } from '../utils/backNav';

/** Colours for each person. Full class names so Tailwind keeps them. */
export const PERSON_TONE: Record<string, { bg: string; soft: string; text: string; ring: string; hex: string }> = {
  sky: { bg: 'bg-sky-500', soft: 'bg-sky-100', text: 'text-sky-700', ring: 'ring-sky-400', hex: '#0ea5e9' },
  emerald: { bg: 'bg-emerald-500', soft: 'bg-emerald-100', text: 'text-emerald-700', ring: 'ring-emerald-400', hex: '#10b981' },
  amber: { bg: 'bg-amber-500', soft: 'bg-amber-100', text: 'text-amber-700', ring: 'ring-amber-400', hex: '#f59e0b' },
  rose: { bg: 'bg-rose-500', soft: 'bg-rose-100', text: 'text-rose-700', ring: 'ring-rose-400', hex: '#f43f5e' },
  violet: { bg: 'bg-violet-500', soft: 'bg-violet-100', text: 'text-violet-700', ring: 'ring-violet-400', hex: '#8b5cf6' },
  teal: { bg: 'bg-teal-500', soft: 'bg-teal-100', text: 'text-teal-700', ring: 'ring-teal-400', hex: '#14b8a6' },
  orange: { bg: 'bg-orange-500', soft: 'bg-orange-100', text: 'text-orange-700', ring: 'ring-orange-400', hex: '#f97316' },
};
export const toneOf = (c?: string) => PERSON_TONE[c || ''] || PERSON_TONE.sky;

/** 'HH:mm' for a number of minutes after midnight. */
export const hhmmOf = (mins: number): string => {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** A full-screen page that sits over the tab. The phone's back button closes it. */
export function Sheet(p: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  useBackLayer(true, p.onClose);
  return (
    <div className="fixed inset-0 z-[70] bg-slate-50 flex flex-col">
      <div className="flex items-center gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 bg-white border-b border-slate-200">
        <button onClick={p.onClose} aria-label="Back" className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-700 active:scale-95 transition shrink-0">
          <ArrowLeft size={26} />
        </button>
        <h2 className="text-[22px] font-black text-slate-900 leading-tight min-w-0 truncate">{p.title}</h2>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">{p.children}</div>
      {p.footer && <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-200 space-y-2">{p.footer}</div>}
    </div>
  );
}

/** A short message at the bottom with an Undo button. */
export interface ToastMsg { id: number; text: string; undo?: () => void; bad?: boolean }
export function Toast({ toast, onGone }: { toast: ToastMsg | null; onGone: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onGone, toast.undo ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [toast?.id]);
  if (!toast) return null;
  return (
    <div className="fixed left-3 right-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[80] flex justify-center pointer-events-none">
      <div className={`pointer-events-auto max-w-md w-full rounded-2xl shadow-xl px-4 py-3 flex items-center gap-3 text-white ${toast.bad ? 'bg-rose-600' : 'bg-slate-900'}`}>
        <p className="flex-1 text-[17px] font-bold leading-snug">{toast.text}</p>
        {toast.undo && (
          <button onClick={() => { toast.undo?.(); onGone(); }} className="flex items-center gap-1.5 bg-white/15 rounded-xl px-3.5 py-2.5 text-[16px] font-black active:scale-95 transition">
            <Undo2 size={18} /> Undo
          </button>
        )}
        <button onClick={onGone} aria-label="Close" className="text-white/70 p-1"><X size={20} /></button>
      </div>
    </div>
  );
}

export function useToast() {
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const show = (text: string, opts: { undo?: () => void; bad?: boolean } = {}) => setToast({ id: Date.now(), text, ...opts });
  return { toast, show, clear: () => setToast(null) };
}

export const BIG_INPUT = 'w-full h-14 px-4 rounded-2xl border-2 border-slate-200 bg-white text-[18px] font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900';
export const LABEL = 'block text-[16px] font-black text-slate-800 mb-2';
export const HINT = 'text-[15px] font-semibold text-slate-500 leading-snug';
