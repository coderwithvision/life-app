import React, { useCallback, useEffect, useRef } from 'react';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import * as MP from '../utils/mathPlot';

/**
 * The flat (2D) graph: a canvas you can drag, pinch and wheel-zoom. Everything is re-sampled for the part of the
 * plane that is on screen, so zooming in keeps curves smooth. Equal scale on both axes (circles stay round).
 */

export type PlotItem = { id: string; color: string; row: Extract<MP.ParsedRow, { ok: true }> };

type Props = {
  items: PlotItem[];
  solutions: Record<string, number[][]>;
  odeStart: { x: number; y: number };
  onOdeStart: (p: { x: number; y: number }) => void;
  /** The window to show. Change `targetKey` to make the plot jump to a new `target`. */
  target: MP.Bounds2;
  targetKey: number;
  onView: (b: MP.Bounds2) => void;
  /** Changes whenever a slider moves, so the plot redraws. */
  paramsKey: string;
};

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MIN_S = 0.02, MAX_S = 20000;

export default function MathPlot2D(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const size = useRef({ w: 0, h: 0 });
  const view = useRef({ cx: 0, cy: 0, s: 40 });
  const raf = useRef(0);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastKey = useRef(-1);
  const lastView = useRef<MP.Bounds2 | null>(null);

  const bounds = (): MP.Bounds2 => {
    const { w, h } = size.current, { cx, cy, s } = view.current;
    return { xmin: cx - w / 2 / s, xmax: cx + w / 2 / s, ymin: cy - h / 2 / s, ymax: cy + h / 2 / s };
  };

  const fit = useCallback(() => {
    const { w, h } = size.current;
    if (!w || !h) return;
    const t = propsRef.current.target;
    const s = Math.min(w / (t.xmax - t.xmin), h / (t.ymax - t.ymin));
    view.current = { cx: (t.xmin + t.xmax) / 2, cy: (t.ymin + t.ymax) / 2, s: clamp(s, MIN_S, MAX_S) };
  }, []);

  const draw = useCallback(() => {
    raf.current = 0;
    const cv = canvas.current;
    const { w, h } = size.current;
    if (!cv || !w || !h) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { cx, cy, s } = view.current;
    const b = bounds();
    const X = (x: number) => w / 2 + (x - cx) * s;
    const Y = (y: number) => h / 2 - (y - cy) * s;
    const P = propsRef.current;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    // grid, axes, numbers
    const xt = MP.niceTicks(b.xmin, b.xmax, Math.max(3, w / 80));
    const yt = MP.niceTicks(b.ymin, b.ymax, Math.max(3, h / 70));
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#e8edf3';
    ctx.beginPath();
    for (const t of xt) { const px = Math.round(X(t)) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, h); }
    for (const t of yt) { const py = Math.round(Y(t)) + 0.5; ctx.moveTo(0, py); ctx.lineTo(w, py); }
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (b.xmin <= 0 && b.xmax >= 0) { const px = Math.round(X(0)) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, h); }
    if (b.ymin <= 0 && b.ymax >= 0) { const py = Math.round(Y(0)) + 0.5; ctx.moveTo(0, py); ctx.lineTo(w, py); }
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const ax = clamp(Y(0) + 13, 12, h - 4);
    for (const t of xt) if (t !== 0) ctx.fillText(MP.formatTick(t), clamp(X(t), 14, w - 14), ax);
    ctx.textAlign = 'left';
    const ay = clamp(X(0) + 4, 2, w - 34);
    for (const t of yt) if (t !== 0) ctx.fillText(MP.formatTick(t), ay, clamp(Y(t) - 3, 10, h - 2));
    if (b.xmin <= 0 && b.xmax >= 0 && b.ymin <= 0 && b.ymax >= 0) ctx.fillText('0', X(0) + 4, Y(0) + 12);

    const strokeLines = (lines: number[][], color: string, width = 2.5, dash: number[] = []) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dash);
      ctx.beginPath();
      for (const l of lines) { ctx.moveTo(X(l[0]), Y(l[1])); for (let i = 2; i < l.length; i += 2) ctx.lineTo(X(l[i]), Y(l[i + 1])); }
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const strokeSegs = (segs: number[], color: string, width = 2.5, dash: number[] = []) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i < segs.length; i += 4) { ctx.moveTo(X(segs[i]), Y(segs[i + 1])); ctx.lineTo(X(segs[i + 2]), Y(segs[i + 3])); }
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const nx = Math.ceil(w / 3), ny = Math.ceil(h / 3);

    for (const it of P.items) {
      const part = it.row.part;
      const col = it.color;
      try {
        switch (part.kind) {
          case 'explicit':
            strokeLines(MP.sampleExplicit(part.f.f, b.xmin, b.xmax, Math.min(2000, Math.ceil(w * 1.3)), b.ymin, b.ymax), col);
            break;
          case 'implicit2':
            strokeSegs(MP.marchingSquares(part.f.f, b, nx, ny), col);
            break;
          case 'param2':
            strokeLines(MP.sampleParam2(part.fx.f, part.fy.f, part.t0, part.t1, 1200), col);
            break;
          case 'polar':
            strokeLines(MP.samplePolar(part.f.f, part.t0, part.t1, 1600), col);
            break;
          case 'ineq2': {
            ctx.fillStyle = rgba(col, 0.2);
            const step = 6;
            for (let py = 0; py < h; py += step) {
              let run = -1;
              for (let px = 0; px <= w; px += step) {
                const inside = px < w && MP.inequalityHolds(part.f.f(cx + (px + step / 2 - w / 2) / s, cy - (py + step / 2 - h / 2) / s), part.op);
                if (inside && run < 0) run = px;
                if (!inside && run >= 0) { ctx.fillRect(run, py, px - run, step); run = -1; }
              }
            }
            strokeSegs(MP.marchingSquares(part.f.f, b, nx, ny), col, 2.5, part.op === '<' || part.op === '>' ? [7, 5] : []);
            break;
          }
          case 'ode': {
            const gx = Math.max(4, Math.floor(w / 26)), gy = Math.max(4, Math.floor(h / 26));
            strokeSegs(MP.slopeSegments(part.f.f, b, gx, gy, s, s, 13), rgba(col, 0.45), 1.4);
            const path = MP.rk4Path(part.f.f, P.odeStart.x, P.odeStart.y, b.xmin - (b.xmax - b.xmin), b.xmax + (b.xmax - b.xmin), 900);
            strokeLines([path], col, 3);
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = col; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(X(P.odeStart.x), Y(P.odeStart.y), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            break;
          }
          case 'ode2': {
            // y(x) solid, y'(x) thin dashed, and a dot where it starts (x = 0)
            const sol = MP.rk4Second(part.f.f, part.init.y0, part.init.v0, b.xmin - (b.xmax - b.xmin), b.xmax + (b.xmax - b.xmin), 1600);
            strokeLines([sol.v], rgba(col, 0.55), 1.8, [6, 5]);
            strokeLines([sol.y], col, 3);
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = col; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(X(0), Y(part.init.y0), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            break;
          }
          case 'area': {
            const pts: number[] = [];
            const steps = 200;
            for (let i = 0; i <= steps; i++) {
              const x = part.a + ((part.b - part.a) * i) / steps, y = part.f.f(x);
              if (Number.isFinite(y)) pts.push(x, y);
            }
            if (pts.length >= 4) {
              ctx.fillStyle = rgba(col, 0.25);
              ctx.beginPath();
              ctx.moveTo(X(pts[0]), Y(0));
              for (let i = 0; i < pts.length; i += 2) ctx.lineTo(X(pts[i]), Y(pts[i + 1]));
              ctx.lineTo(X(pts[pts.length - 2]), Y(0));
              ctx.closePath();
              ctx.fill();
            }
            strokeLines(MP.sampleExplicit(part.f.f, b.xmin, b.xmax, Math.min(2000, Math.ceil(w * 1.3)), b.ymin, b.ymax), col);
            break;
          }
          case 'system': {
            const dashes: number[][] = [[], [9, 6]];
            part.fns.forEach((f, i) => strokeSegs(MP.marchingSquares(f.f, b, nx, ny), col, 2.2, dashes[i % 2]));
            for (const p of P.solutions[it.id] || []) {
              ctx.fillStyle = col; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            }
            break;
          }
        }
      } catch { /* a bad row never stops the others from drawing */ }
    }

    // report the visible window (not on every frame)
    if (viewTimer.current) clearTimeout(viewTimer.current);
    viewTimer.current = setTimeout(() => {
      const nb = bounds(), lb = lastView.current;
      const tol = 1e-9 * (nb.xmax - nb.xmin);
      if (lb && Math.abs(lb.xmin - nb.xmin) < tol && Math.abs(lb.xmax - nb.xmax) < tol && Math.abs(lb.ymin - nb.ymin) < tol && Math.abs(lb.ymax - nb.ymax) < tol) return;
      lastView.current = nb;
      propsRef.current.onView(nb);
    }, 160);
  }, []);

  const schedule = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(draw);
  }, [draw]);

  // size / pixel ratio
  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const apply = () => {
      const w = Math.max(50, Math.floor(el.clientWidth)), h = Math.max(50, Math.floor(el.clientHeight));
      const first = size.current.w === 0;
      const old = size.current;
      size.current = { w, h };
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      cv.width = Math.floor(w * dpr);
      cv.height = Math.floor(h * dpr);
      if (first) fit();
      else if (old.w !== w || old.h !== h) { /* keep the centre and scale */ }
      schedule();
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => { ro.disconnect(); if (raf.current) cancelAnimationFrame(raf.current); if (viewTimer.current) clearTimeout(viewTimer.current); raf.current = 0; };
  }, [fit, schedule]);

  // a new window from outside
  useEffect(() => {
    if (lastKey.current !== props.targetKey) { lastKey.current = props.targetKey; fit(); }
    schedule();
  }, [props.targetKey, fit, schedule]);

  // anything else that changes what is drawn
  useEffect(() => { schedule(); }, [props.items, props.solutions, props.odeStart, props.paramsKey, schedule]);

  // mouse wheel (non-passive so the page does not scroll)
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zoomAt = (px: number, py: number, factor: number) => {
    const { w, h } = size.current, v = view.current;
    const wx = v.cx + (px - w / 2) / v.s, wy = v.cy - (py - h / 2) / v.s;
    const s = clamp(v.s * factor, MIN_S, MAX_S);
    view.current = { s, cx: wx - (px - w / 2) / s, cy: wy + (py - h / 2) / s };
    schedule();
  };

  // pointers: one finger / mouse drags, two fingers pinch, a quick tap picks the ODE start
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef({ moved: false, downX: 0, downY: 0, pinchDist: 0 });
  const local = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const world = (px: number, py: number) => {
    const { w, h } = size.current, v = view.current;
    return { x: v.cx + (px - w / 2) / v.s, y: v.cy - (py - h / 2) / v.s };
  };
  const showReadout = (px: number, py: number) => {
    const el = readout.current;
    if (!el) return;
    const p = world(px, py);
    const span = view.current.s;
    const dp = span > 400 ? 4 : span > 40 ? 3 : 2;
    let text = `x ${p.x.toFixed(dp)}   y ${p.y.toFixed(dp)}`;
    const first = propsRef.current.items.find((i) => i.row.part.kind === 'explicit');
    if (first && first.row.part.kind === 'explicit') {
      const v = first.row.part.f.f(p.x);
      if (Number.isFinite(v)) text += `   f(x) ${v.toFixed(dp)}`;
    }
    el.textContent = text;
  };

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    if (ptrs.current.size === 1) gest.current = { moved: false, downX: p.x, downY: p.y, pinchDist: 0 };
    if (ptrs.current.size === 2) {
      const [a, c] = [...ptrs.current.values()];
      gest.current.pinchDist = Math.hypot(a.x - c.x, a.y - c.y) || 1;
      gest.current.moved = true;
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const p = local(e);
    showReadout(p.x, p.y);
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    if (ptrs.current.size === 1) {
      const v = view.current;
      if (Math.hypot(p.x - gest.current.downX, p.y - gest.current.downY) > 5) gest.current.moved = true;
      if (gest.current.moved) { view.current = { ...v, cx: v.cx - (p.x - prev.x) / v.s, cy: v.cy + (p.y - prev.y) / v.s }; schedule(); }
      ptrs.current.set(e.pointerId, p);
    } else if (ptrs.current.size === 2) {
      ptrs.current.set(e.pointerId, p);
      const [a, c] = [...ptrs.current.values()];
      const dist = Math.hypot(a.x - c.x, a.y - c.y) || 1;
      const factor = dist / (gest.current.pinchDist || dist);
      gest.current.pinchDist = dist;
      zoomAt((a.x + c.x) / 2, (a.y + c.y) / 2, factor);
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const wasOne = ptrs.current.size === 1;
    const p = local(e);
    ptrs.current.delete(e.pointerId);
    if (wasOne && !gest.current.moved && propsRef.current.items.some((i) => i.row.part.kind === 'ode')) {
      propsRef.current.onOdeStart(world(p.x, p.y));
    }
    if (ptrs.current.size === 1) { const rest = [...ptrs.current.values()][0]; gest.current = { moved: true, downX: rest.x, downY: rest.y, pinchDist: 0 }; }
  };

  const btn = 'w-9 h-9 rounded-lg bg-white/90 border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 active:bg-slate-100';
  return (
    <div ref={wrap} className="relative w-full h-full overflow-hidden bg-white select-none">
      <canvas
        ref={canvas}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'none' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => { if (readout.current) readout.current.textContent = ''; }}
      />
      <div className="absolute right-2 top-2 flex flex-col gap-1.5">
        <button aria-label="Zoom in" className={btn} onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1.5)}><Plus className="w-4 h-4" /></button>
        <button aria-label="Zoom out" className={btn} onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1 / 1.5)}><Minus className="w-4 h-4" /></button>
        <button aria-label="Reset view" className={btn} onClick={() => { fit(); schedule(); }}><Maximize2 className="w-4 h-4" /></button>
      </div>
      <div ref={readout} className="absolute left-2 bottom-2 px-2 py-0.5 rounded-md bg-white/85 text-[11px] font-semibold text-slate-600 tabular-nums pointer-events-none empty:hidden" />
    </div>
  );
}
