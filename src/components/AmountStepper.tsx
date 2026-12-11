import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

/**
 * A number box with − / + roller buttons.
 * Each tap moves to the next multiple of `step` (10 by default, so 25 → 30 → 40 and 25 → 20), holding the button
 * keeps rolling and speeds up, and the box itself can always be typed into (5, 15, 37.5 ...).
 */
export function AmountStepper({
  value, onChange, step = 10, min = 0, max = 1_000_000, label, prefix, className = '', size = 'md',
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  label?: string;
  prefix?: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const [text, setText] = useState(String(value));
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * 100) / 100));
  const move = (dir: 1 | -1, mult: number) => {
    const cur = latest.current;
    const unit = step * mult;
    const snapped = dir > 0 ? (Math.floor(cur / unit + 1e-9) + 1) * unit : (Math.ceil(cur / unit - 1e-9) - 1) * unit;
    const next = clamp(snapped);
    latest.current = next;
    setText(String(next));
    onChange(next);
  };

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => stop, []);
  const hold = (dir: 1 | -1) => (e: React.PointerEvent) => {
    e.preventDefault();
    stop();
    move(dir, 1);
    let ticks = 0;
    const loop = () => {
      ticks++;
      // after about a second the roller moves five steps at a time
      move(dir, ticks > 8 ? 5 : 1);
      timer.current = setTimeout(loop, ticks > 8 ? 70 : 140);
    };
    timer.current = setTimeout(loop, 420);
  };

  const h = size === 'sm' ? 'h-9' : 'h-11';
  const btn = `${h} w-11 shrink-0 flex items-center justify-center bg-slate-100 text-slate-700 active:bg-slate-200 select-none touch-none`;
  return (
    <div className={className}>
      {label && <label className="text-[11px] font-black text-slate-700 uppercase block mb-1">{label}</label>}
      <div className="flex items-stretch rounded-2xl overflow-hidden border border-slate-200 bg-white">
        <button type="button" aria-label="Less" className={btn} onPointerDown={hold(-1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>
          <Minus className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 flex items-center justify-center gap-1 px-1">
          {prefix && <span className="text-[13px] font-bold text-slate-400">{prefix}</span>}
          <input
            type="number"
            inputMode="decimal"
            value={text}
            min={min}
            max={max}
            step="any"
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value !== '' && isFinite(n)) { latest.current = clamp(n); onChange(clamp(n)); }
            }}
            onBlur={() => { if (text === '' || !isFinite(Number(text))) { setText(String(value)); } }}
            className="w-full min-w-0 text-center bg-transparent text-[16px] font-black text-slate-900 outline-none"
          />
        </div>
        <button type="button" aria-label="More" className={btn} onPointerDown={hold(1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/** Whole-number counter (days, hours ...): − / + by 1, typed values allowed. */
export function CountStepper(props: { value: number; onChange: (v: number) => void; label?: string; unit: string; min?: number; max?: number; className?: string }) {
  const { value, onChange, label, unit, min = 0, max = 999, className = '' } = props;
  const set = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n))));
  return (
    <div className={className}>
      {label && <label className="text-[11px] font-black text-slate-700 uppercase block mb-1">{label}</label>}
      <div className="flex items-stretch rounded-2xl overflow-hidden border border-slate-200 bg-white h-11">
        <button type="button" aria-label="Less" className="w-10 shrink-0 flex items-center justify-center bg-slate-100 active:bg-slate-200" onClick={() => set(value - 1)}><Minus className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0 flex items-center justify-center gap-1">
          <input type="number" inputMode="numeric" value={value} min={min} max={max} onChange={(e) => set(Number(e.target.value) || 0)} className="w-12 text-center bg-transparent text-[16px] font-black text-slate-900 outline-none" />
          <span className="text-[12px] font-bold text-slate-400">{unit}{value === 1 ? '' : 's'}</span>
        </div>
        <button type="button" aria-label="More" className="w-10 shrink-0 flex items-center justify-center bg-slate-100 active:bg-slate-200" onClick={() => set(value + 1)}><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
