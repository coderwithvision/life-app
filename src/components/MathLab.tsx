import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, EyeOff, Info, Plus, RotateCcw, X } from 'lucide-react';
import * as MP from '../utils/mathPlot';
import { PALETTE_2D, PALETTE_3D, type Chip } from '../utils/mathPalette';
import MathPlot2D, { type PlotItem } from './MathPlot2D';
import { tap } from '../utils/haptics';

// The 3D view carries the three.js library, so it is only fetched when the 3D tab is opened.
const MathPlot3D = lazy(() => import('./MathPlot3D'));

/**
 * Math lab: type equations, see them drawn in 2D or 3D. Everything runs on the phone (no internet needed).
 * See MINDMAP_MATHLAB.md for what it can and cannot do.
 */

type Row = { id: string; text: string; on: boolean };
type Mode = '2d' | '3d';
type Saved = {
  mode: Mode; rows2: Row[]; rows3: Row[]; params: Record<string, number>; ranges: Record<string, number>;
  w2: MP.Bounds2; w3: MP.Bounds3; quality: 'normal' | 'sharp'; ode: { x: number; y: number };
};

const KEY = 'mathlab.v1';
const MAX_ROWS = 8;
const COLORS = ['#0284c7', '#e11d48', '#059669', '#d97706', '#7c3aed', '#db2777', '#0d9488', '#ea580c'];
const newId = () => Math.random().toString(36).slice(2, 8);
const mkRow = (text = ''): Row => ({ id: newId(), text, on: true });

const DEFAULTS = (): Saved => ({
  mode: '2d',
  rows2: [mkRow('y = a*sin(b*x)')],
  rows3: [mkRow('z = sin(sqrt(x^2 + y^2))')],
  params: { a: 2, b: 1 },
  ranges: {},
  w2: { ...MP.DEFAULT_2D },
  w3: { ...MP.DEFAULT_3D },
  quality: 'normal',
  ode: { x: 0, y: 1 },
});

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function load(): Saved {
  const d = DEFAULTS();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return d;
    const rows = (a: any, fallback: Row[]): Row[] => {
      if (!Array.isArray(a)) return fallback;
      const out = a.filter((r) => r && typeof r.text === 'string').slice(0, MAX_ROWS).map((r) => ({ id: typeof r.id === 'string' ? r.id : newId(), text: r.text.slice(0, 300), on: r.on !== false }));
      return out.length ? out : fallback;
    };
    const win = (w: any, base: any) => (w && Object.keys(base).every((k) => isFiniteNum(w[k])) && w.xmax > w.xmin && w.ymax > w.ymin ? w : base);
    const w3 = win(raw.w3, d.w3);
    return {
      mode: raw.mode === '3d' ? '3d' : '2d',
      rows2: rows(raw.rows2, d.rows2),
      rows3: rows(raw.rows3, d.rows3),
      params: raw.params && typeof raw.params === 'object' ? Object.fromEntries(Object.entries(raw.params).filter(([, v]) => isFiniteNum(v))) as Record<string, number> : d.params,
      ranges: raw.ranges && typeof raw.ranges === 'object' ? Object.fromEntries(Object.entries(raw.ranges).filter(([, v]) => isFiniteNum(v))) as Record<string, number> : {},
      w2: win(raw.w2, d.w2),
      w3: w3.zmax > w3.zmin ? w3 : d.w3,
      quality: raw.quality === 'sharp' ? 'sharp' : 'normal',
      ode: raw.ode && isFiniteNum(raw.ode.x) && isFiniteNum(raw.ode.y) ? raw.ode : d.ode,
    };
  } catch {
    return d;
  }
}

const fmtNum = (v: number) => String(parseFloat(v.toPrecision(5)));

function NumField(p: { label: string; value: number; onCommit: (v: number) => void }) {
  const [t, setT] = useState(fmtNum(p.value));
  useEffect(() => setT(fmtNum(p.value)), [p.value]);
  const commit = () => {
    const v = Number(t.replace(/pi/gi, String(Math.PI)));
    if (Number.isFinite(v)) p.onCommit(v); else setT(fmtNum(p.value));
  };
  return (
    <label className="flex items-center gap-1.5 text-[12px] font-bold text-slate-500">
      <span className="w-9 text-right">{p.label}</span>
      <input
        value={t}
        onChange={(e) => setT(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        inputMode="decimal"
        className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-800 outline-none focus:border-sky-400 tabular-nums"
      />
    </label>
  );
}

const kindLabel = (p: Extract<MP.ParsedRow, { ok: true }>, mode: Mode): string => {
  const extended = mode === '3d' && (p.part.kind === 'explicit' || p.part.kind === 'implicit2');
  return p.label + (extended ? ' (extended along z)' : '');
};

export default function MathLab() {
  const [init] = useState(load);
  const [mode, setMode] = useState<Mode>(init.mode);
  const [rows2, setRows2] = useState<Row[]>(init.rows2);
  const [rows3, setRows3] = useState<Row[]>(init.rows3);
  const [params, setParams] = useState<Record<string, number>>(init.params);
  const [ranges, setRanges] = useState<Record<string, number>>(init.ranges);
  const [w2, setW2] = useState<MP.Bounds2>(init.w2);
  const [w2Key, setW2Key] = useState(0);
  const [view2, setView2] = useState<MP.Bounds2 | null>(null);
  const [w3, setW3] = useState<MP.Bounds3>(init.w3);
  const [quality, setQuality] = useState<'normal' | 'sharp'>(init.quality);
  const [wire, setWire] = useState(false);
  const [ode, setOde] = useState(init.ode);
  const [activeId, setActiveId] = useState('');
  const [group, setGroup] = useState('basics');
  const [showWindow, setShowWindow] = useState(false);
  const [showLimits, setShowLimits] = useState(false);

  const rows = mode === '2d' ? rows2 : rows3;
  const setRows = mode === '2d' ? setRows2 : setRows3;
  const palette = mode === '2d' ? PALETTE_2D : PALETTE_3D;
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const cache = useRef(new Map<string, MP.ParsedRow>());

  // remember everything (a little after the last change)
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const s: Saved = { mode, rows2, rows3, params, ranges, w2, w3, quality, ode };
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch { /* storage full or blocked: nothing to do */ }
    }, 400);
    return () => clearTimeout(id);
  }, [mode, rows2, rows3, params, ranges, w2, w3, quality, ode]);

  // parse each row (unchanged text keeps its compiled functions)
  const parsed = useMemo(() => {
    const c = cache.current;
    return rows.map((r) => {
      let p = c.get(r.text);
      if (!p) { p = MP.parseRow(r.text); c.set(r.text, p); if (c.size > 80) c.delete(c.keys().next().value as string); }
      let problem = '';
      if (p.ok) {
        const k = p.part.kind;
        if (mode === '2d' && p.dim === 3) problem = 'This one is 3D. Open the 3D tab to see it.';
        if (mode === '3d' && p.dim === 2 && !(k === 'explicit' || k === 'implicit2')) problem = 'This one is flat (2D). Open the 2D tab to see it.';
      } else problem = (p as { error: string }).error;
      return { row: r, p, problem };
    });
  }, [rows, mode]);

  const usable = useMemo(
    () => parsed.filter((x) => x.p.ok && !x.problem && x.row.on).map((x) => ({ id: x.row.id, p: x.p as Extract<MP.ParsedRow, { ok: true }>, color: COLORS[rows.findIndex((r) => r.id === x.row.id) % COLORS.length] })),
    [parsed, rows],
  );
  const items: PlotItem[] = useMemo(() => usable.map((u) => ({ id: u.id, color: u.color, row: u.p })), [usable]);

  // sliders: every name that is not x, y, z, t, u, v, theta, e, pi
  const paramNames = useMemo(() => {
    const s = new Set<string>();
    for (const x of parsed) if (x.p.ok && !x.problem) x.p.params.forEach((n) => s.add(n));
    return [...s].sort();
  }, [parsed]);
  const values = useMemo(() => Object.fromEntries(paramNames.map((n) => [n, params[n] ?? MP.paramDefault(n)])), [paramNames, params]);
  const paramsKey = useMemo(() => JSON.stringify(values), [values]);
  useMemo(() => { for (const x of parsed) if (x.p.ok) x.p.setParams(values); }, [parsed, values]);

  // where systems of equations meet
  const solveBounds = mode === '2d' ? view2 || w2 : w3;
  const solutions = useMemo(() => {
    const out: Record<string, number[][]> = {};
    for (const it of items) {
      const part = it.row.part;
      if (part.kind !== 'system') continue;
      try {
        if (part.dim === 2 && mode === '2d') out[it.id] = MP.solve2D(part.fns, solveBounds as MP.Bounds2, 200);
        else if (part.dim === 3 && mode === '3d' && part.fns.length === 3) out[it.id] = MP.solve3D(part.fns, w3, 40);
      } catch { out[it.id] = []; }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, paramsKey, solveBounds, mode, w3]);

  // ------------------------------------------------ editing rows
  const updateRow = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = (text = '') => {
    const r = mkRow(text);
    setRows((rs) => (rs.length >= MAX_ROWS ? rs : [...rs, r]));
    setActiveId(r.id);
    return r;
  };
  const removeRow = (id: string) => setRows((rs) => (rs.length <= 1 ? [{ ...rs[0], text: '' }] : rs.filter((r) => r.id !== id)));

  const applyChip = (chip: Chip) => {
    tap();
    const active = rows.find((r) => r.id === activeId) || rows[rows.length - 1];
    if (chip.set) {
      if (active && !active.text.trim()) updateRow(active.id, { text: chip.text, on: true });
      else if (rows.length < MAX_ROWS) addRow(chip.text);
      else if (active) updateRow(active.id, { text: chip.text, on: true });
      return;
    }
    if (!active) { addRow(chip.text); return; }
    const el = inputs.current.get(active.id);
    const start = el && el.selectionStart !== null ? el.selectionStart : active.text.length;
    const end = el && el.selectionEnd !== null ? el.selectionEnd : start;
    const text = active.text.slice(0, start) + chip.text + active.text.slice(end);
    const caret = start + chip.text.length - (chip.back || 0);
    updateRow(active.id, { text, on: true });
    requestAnimationFrame(() => {
      const e2 = inputs.current.get(active.id);
      if (e2) { e2.focus(); e2.setSelectionRange(caret, caret); }
    });
  };

  const keepFocus = { onPointerDown: (e: React.PointerEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  // ------------------------------------------------ window
  const commit2 = (patch: Partial<MP.Bounds2>) => {
    const base = view2 || w2;
    const n = { ...base, ...patch };
    if (!(n.xmax > n.xmin) || !(n.ymax > n.ymin)) return;
    setW2(n); setW2Key((k) => k + 1);
  };
  const commit3 = (patch: Partial<MP.Bounds3>) => {
    const n = { ...w3, ...patch };
    if (!(n.xmax > n.xmin) || !(n.ymax > n.ymin) || !(n.zmax > n.zmin)) return;
    setW3(n);
  };
  const preset3 = (r: number) => setW3({ xmin: -r, xmax: r, ymin: -r, ymax: r, zmin: -r, zmax: r });
  const cur2 = view2 || w2;

  // ------------------------------------------------ what to show under each row
  const noteFor = (x: (typeof parsed)[number]) => {
    if (!x.p.ok) return x.problem ? <div className="text-[12px] font-semibold text-rose-600 mt-1">{x.problem}</div> : null;
    if (x.problem) return x.row.text.trim() ? <div className="text-[12px] font-semibold text-rose-600 mt-1">{x.problem}</div> : null;
    const p = x.p as Extract<MP.ParsedRow, { ok: true }>;
    const sol = solutions[x.row.id];
    const part = p.part;
    return (
      <div className="mt-1 space-y-0.5">
        <div className="text-[12px] font-semibold text-slate-400">
          {kindLabel(p, mode)}{p.derived ? <span className="text-slate-500"> · worked out: <span className="font-mono">{p.derived}</span></span> : null}
        </div>
        {part.kind === 'area' && <div className="text-[12px] font-bold text-slate-700">Area = {fmtNum(MP.areaValue(part))}</div>}
        {part.kind === 'ode' && <div className="text-[12px] font-semibold text-slate-500">Tap the graph to choose where the solution starts (now at {fmtNum(ode.x)}, {fmtNum(ode.y)}).</div>}
        {part.kind === 'ode2' && <div className="text-[12px] font-semibold text-slate-500">Solid line: y. Dashed line: its slope v = y′. It starts at x = 0 with y = y0 and slope v0 (sliders below).</div>}
        {part.kind === 'system' && part.dim === 2 && (
          <div className="text-[12px] font-bold text-slate-700">
            {sol && sol.length ? `Meet at ${sol.slice(0, 8).map((q) => `(${fmtNum(q[0])}, ${fmtNum(q[1])})`).join('  ')}${sol.length > 8 ? ' …' : ''}` : 'They do not meet in this window.'}
          </div>
        )}
        {part.kind === 'system' && part.dim === 3 && part.fns.length === 2 && <div className="text-[12px] font-semibold text-slate-500">The dark line is where the two surfaces meet.</div>}
        {part.kind === 'system' && part.dim === 3 && part.fns.length === 3 && (
          <div className="text-[12px] font-bold text-slate-700">
            {sol && sol.length ? `Meet at ${sol.slice(0, 6).map((q) => `(${fmtNum(q[0])}, ${fmtNum(q[1])}, ${fmtNum(q[2])})`).join('  ')}` : 'They do not meet at a point inside the box.'}
          </div>
        )}
      </div>
    );
  };

  const group_ = palette.find((g) => g.id === group) || palette[0];
  const card = 'bg-white rounded-2xl border border-slate-200 p-3';

  return (
    <div className="space-y-3 pb-24">
      {/* 2D / 3D */}
      <div className="flex gap-1 p-1 rounded-xl bg-slate-100">
        {(['2d', '3d'] as Mode[]).map((m) => (
          <button key={m} onClick={() => { setMode(m); setGroup('basics'); }} className={`flex-1 py-2 rounded-lg text-[14px] font-extrabold ${mode === m ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}>
            {m === '2d' ? '2D graph' : '3D graph'}
          </button>
        ))}
      </div>

      {/* the picture */}
      <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white" style={{ height: '44vh', minHeight: 270, maxHeight: 460 }}>
        {mode === '2d' ? (
          <MathPlot2D items={items} solutions={solutions} odeStart={ode} onOdeStart={setOde} target={w2} targetKey={w2Key} onView={setView2} paramsKey={paramsKey} />
        ) : (
          <Suspense fallback={<div className="w-full h-full flex items-center justify-center text-[13px] font-semibold text-slate-400">Loading 3D…</div>}>
            <MathPlot3D items={items} solutions={solutions} bounds={w3} quality={quality} wire={wire} paramsKey={paramsKey} resetKey={0} />
          </Suspense>
        )}
      </div>
      {mode === '3d' && (
        <div className="flex items-center gap-2 -mt-1">
          <button onClick={() => setWire((v) => !v)} className={`px-3 py-1.5 rounded-lg text-[12px] font-bold ${wire ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>Wireframe</button>
          <button onClick={() => setQuality((q) => (q === 'normal' ? 'sharp' : 'normal'))} className={`px-3 py-1.5 rounded-lg text-[12px] font-bold ${quality === 'sharp' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {quality === 'sharp' ? 'Sharper (slower)' : 'Normal detail'}
          </button>
          <span className="text-[12px] font-semibold text-slate-400 ml-auto">Drag to turn · pinch to zoom</span>
        </div>
      )}
      {mode === '2d' && <div className="-mt-1 text-[12px] font-semibold text-slate-400">Drag to move · pinch or scroll to zoom · the graph keeps true scale</div>}

      {/* equations */}
      <div className={card}>
        <div className="space-y-2">
          {parsed.map((x, i) => (
            <div key={x.row.id}>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => updateRow(x.row.id, { on: !x.row.on })}
                  aria-label={x.row.on ? 'Hide this equation' : 'Show this equation'}
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: x.row.on ? COLORS[i % COLORS.length] : '#e2e8f0' }}
                >
                  {x.row.on ? <Eye className="w-4 h-4 text-white" /> : <EyeOff className="w-4 h-4 text-slate-500" />}
                </button>
                <input
                  ref={(el) => { if (el) inputs.current.set(x.row.id, el); else inputs.current.delete(x.row.id); }}
                  value={x.row.text}
                  onChange={(e) => updateRow(x.row.id, { text: e.target.value })}
                  onFocus={() => setActiveId(x.row.id)}
                  placeholder={mode === '2d' ? 'y = x^2   or   x^2 + y^2 = 9' : 'z = x^2 - y^2   or   x^2 + y^2 + z^2 = 9'}
                  autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
                  enterKeyHint="done"
                  className={`flex-1 min-w-0 px-3 py-2 rounded-xl border text-[15px] font-mono outline-none ${x.problem && x.row.text.trim() ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 focus:border-sky-400'}`}
                />
                <button onClick={() => removeRow(x.row.id)} aria-label="Remove this equation" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 active:bg-slate-100 shrink-0">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="pl-10">{noteFor(x)}</div>
            </div>
          ))}
        </div>
        <button
          onClick={() => addRow()}
          disabled={rows.length >= MAX_ROWS}
          className="mt-2.5 px-3 py-1.5 rounded-lg bg-slate-100 text-[13px] font-bold text-slate-700 flex items-center gap-1 active:bg-slate-200 disabled:opacity-40"
        >
          <Plus className="w-4 h-4" /> Add equation
        </button>
      </div>

      {/* sliders */}
      {paramNames.length > 0 && (
        <div className={card}>
          <div className="text-[12px] font-extrabold uppercase tracking-wide text-slate-400 mb-2">Sliders · letters that are not x, y, z become sliders</div>
          <div className="space-y-2.5">
            {paramNames.map((n) => {
              const R = ranges[n] ?? 10;
              const v = values[n];
              return (
                <div key={n} className="flex items-center gap-2">
                  <div className="w-14 text-[14px] font-mono font-bold text-slate-700">{n} = {fmtNum(Math.round(v * 1000) / 1000)}</div>
                  <input
                    type="range" min={-R} max={R} step={R / 200} value={clampNum(v, -R, R)}
                    onChange={(e) => setParams((p) => ({ ...p, [n]: Number(e.target.value) }))}
                    className="flex-1 accent-sky-600"
                    aria-label={`Slider for ${n}`}
                  />
                  <button
                    onClick={() => { const next = R === 1 ? 10 : R === 10 ? 100 : 1; setRanges((r) => ({ ...r, [n]: next })); setParams((p) => ({ ...p, [n]: clampNum(p[n] ?? MP.paramDefault(n), -next, next) })); }}
                    className="px-2 py-1 rounded-md bg-slate-100 text-[11px] font-bold text-slate-600 active:bg-slate-200 shrink-0"
                    aria-label="Change the slider range"
                  >
                    ±{R}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ready-made pieces */}
      <div className={card}>
        <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
          {palette.map((g) => (
            <button key={g.id} onClick={() => setGroup(g.id)} {...keepFocus} className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-bold ${group_.id === g.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {g.title}
            </button>
          ))}
        </div>
        {group_.hint && <div className="text-[12px] font-semibold text-slate-400 mb-1.5">{group_.hint}</div>}
        {group_.chips.some((c) => c.set) && <div className="text-[12px] font-semibold text-slate-400 mb-1.5">Tap an example to add it as a new equation</div>}
        <div className="flex flex-wrap gap-1.5">
          {group_.chips.map((c) => (
            <button key={c.label + c.text} onClick={() => applyChip(c)} {...keepFocus} className={`px-3 py-1.5 rounded-lg text-[13px] font-bold active:scale-95 ${c.set ? 'bg-sky-50 text-sky-800 border border-sky-200' : 'bg-slate-100 text-slate-800'}`}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* window */}
      <div className={card}>
        <button onClick={() => setShowWindow((v) => !v)} className="w-full flex items-center justify-between text-[13px] font-extrabold text-slate-700">
          <span>{mode === '2d' ? 'Window (what part of the plane you see)' : 'Box (the part of space that is drawn)'}</span>
          {showWindow ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {showWindow && (
          <div className="mt-2.5 space-y-2.5">
            {mode === '2d' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <NumField label="x min" value={cur2.xmin} onCommit={(v) => commit2({ xmin: v })} />
                  <NumField label="x max" value={cur2.xmax} onCommit={(v) => commit2({ xmax: v })} />
                  <NumField label="y min" value={cur2.ymin} onCommit={(v) => commit2({ ymin: v })} />
                  <NumField label="y max" value={cur2.ymax} onCommit={(v) => commit2({ ymax: v })} />
                </div>
                <button onClick={() => { setW2({ ...MP.DEFAULT_2D }); setW2Key((k) => k + 1); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-[12px] font-bold text-slate-700 flex items-center gap-1 active:bg-slate-200">
                  <RotateCcw className="w-3.5 h-3.5" /> Back to the usual window
                </button>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <NumField label="x min" value={w3.xmin} onCommit={(v) => commit3({ xmin: v })} />
                  <NumField label="x max" value={w3.xmax} onCommit={(v) => commit3({ xmax: v })} />
                  <NumField label="y min" value={w3.ymin} onCommit={(v) => commit3({ ymin: v })} />
                  <NumField label="y max" value={w3.ymax} onCommit={(v) => commit3({ ymax: v })} />
                  <NumField label="z min" value={w3.zmin} onCommit={(v) => commit3({ zmin: v })} />
                  <NumField label="z max" value={w3.zmax} onCommit={(v) => commit3({ zmax: v })} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px] font-bold text-slate-400">Quick box:</span>
                  {[2, 5, 10, 20].map((r) => (
                    <button key={r} onClick={() => preset3(r)} className="px-2.5 py-1 rounded-md bg-slate-100 text-[12px] font-bold text-slate-700 active:bg-slate-200">±{r}</button>
                  ))}
                </div>
                <div className="text-[12px] font-semibold text-slate-400">Smaller boxes give sharper pictures. Anything outside the box is not drawn.</div>
              </>
            )}
          </div>
        )}
      </div>

      {/* limits */}
      <div className={card}>
        <button onClick={() => setShowLimits((v) => !v)} className="w-full flex items-center justify-between text-[13px] font-extrabold text-slate-700">
          <span className="flex items-center gap-1.5"><Info className="w-4 h-4 text-slate-400" /> What this can and cannot do</span>
          {showLimits ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {showLimits && (
          <div className="mt-2.5 space-y-2 text-[13px] leading-snug text-slate-600">
            <p><b className="text-slate-800">Can do:</b> curves y = f(x), any x–y equation (circles, hyperbolas, x·y = 1…), polar r = f(θ), parametric curves, shaded inequalities, slope fields for y′ = f(x, y), area under a curve, surfaces z = f(x, y), solids such as x² + y² + z² = 9, parametric surfaces and 3D curves, and where 2 or 3 equations meet. Derivatives (diff), antiderivatives (integral) and sums are worked out for you.</p>
            <p><b className="text-slate-800">Cannot do:</b> solve equations in closed form (it draws and finds numbers, it does not write “x = …”), draw 4 variables, use complex numbers, or find every antiderivative (some, like e^(x²), have no formula; use the numeric area form instead).</p>
            <p><b className="text-slate-800">Good to know:</b> it works on a finite grid, so a very thin surface, a sharp spike or a curve that just touches another can be missed. Zoom in or shrink the box to see more. Only real numbers are drawn: sqrt of a negative number leaves a gap.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function clampNum(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
