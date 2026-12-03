import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDocs, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import {
  ArrowLeft, Check, ChevronDown, ChevronRight, Link2, LayoutGrid, Maximize2, Network, Pencil, Plus, Redo2, Trash2, Undo2, X,
} from 'lucide-react';
import { auth, db } from '../firebase';
import * as MM from '../utils/mindMap';
import { tap, thud, warn } from '../utils/haptics';

/**
 * Mind map: a free canvas of nodes. Drag a node to move it, drag empty space to pan, pinch / mouse wheel to zoom.
 * A node can have many parents and many children, with no level rules (loops are allowed).
 * One map = one Firestore document in `mindmaps` (see src/utils/mindMap.ts for the size limits).
 */

type MapDoc = { id: string; title: string; data: MM.MapData; updatedAt?: number };

// Full class names on purpose so Tailwind keeps them.
const TONE: Record<string, { box: string; dot: string }> = {
  sky: { box: 'bg-sky-100 border-sky-400 text-sky-950', dot: 'bg-sky-400' },
  emerald: { box: 'bg-emerald-100 border-emerald-400 text-emerald-950', dot: 'bg-emerald-400' },
  amber: { box: 'bg-amber-100 border-amber-400 text-amber-950', dot: 'bg-amber-400' },
  rose: { box: 'bg-rose-100 border-rose-400 text-rose-950', dot: 'bg-rose-400' },
  violet: { box: 'bg-violet-100 border-violet-400 text-violet-950', dot: 'bg-violet-400' },
  teal: { box: 'bg-teal-100 border-teal-400 text-teal-950', dot: 'bg-teal-400' },
  orange: { box: 'bg-orange-100 border-orange-400 text-orange-950', dot: 'bg-orange-400' },
  slate: { box: 'bg-slate-100 border-slate-400 text-slate-900', dot: 'bg-slate-400' },
};

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- one node on the canvas

const NodeBox = memo(function NodeBox(p: {
  node: MM.MapNode;
  x: number;
  y: number;
  selected: boolean;
  anchor: boolean;
  hiddenBelow: number;
}) {
  const tone = TONE[p.node.color] || TONE.sky;
  return (
    <div
      data-node-id={p.node.id}
      style={{ position: 'absolute', left: p.x, top: p.y, width: MM.NODE_W, height: MM.NODE_H, touchAction: 'none' }}
      className={`rounded-xl border-2 px-2 flex items-center justify-center text-center shadow-sm cursor-grab active:cursor-grabbing select-none ${tone.box} ${
        p.selected ? 'ring-2 ring-offset-1 ring-slate-900' : ''
      } ${p.anchor ? 'ring-2 ring-offset-1 ring-sky-500 animate-pulse' : ''}`}
    >
      <span className="text-[12px] font-bold leading-tight line-clamp-2 break-words pointer-events-none">
        {p.node.text || <span className="opacity-50">New idea</span>}
      </span>
      {p.node.note && <span className="absolute left-1 top-1 w-1.5 h-1.5 rounded-full bg-slate-500/60 pointer-events-none" />}
      {p.hiddenBelow > 0 && (
        <span className="absolute -right-2 -bottom-2 min-w-5 h-5 px-1 rounded-full bg-slate-900 text-white text-[11px] font-bold flex items-center justify-center pointer-events-none">
          +{p.hiddenBelow}
        </span>
      )}
      {p.selected && (
        <span
          data-handle
          title="Drag to another node to link"
          style={{ position: 'absolute', right: -14, top: MM.NODE_H / 2 - 11, width: 22, height: 22, touchAction: 'none' }}
          className="rounded-full bg-slate-900 text-white flex items-center justify-center shadow cursor-crosshair"
        >
          <ChevronRight className="w-3.5 h-3.5 pointer-events-none" />
        </span>
      )}
    </div>
  );
});

// ---------------------------------------------------------------- edit sheet

function EditSheet(p: {
  node: MM.MapNode;
  parents: MM.MapNode[];
  kids: MM.MapNode[];
  onDone: (patch: { text: string; note: string; color: string }) => void;
  onUnlink: (from: string, to: string) => void;
  onLink: (kind: 'child' | 'parent') => void;
  onToggleCollapse: () => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(p.node.text);
  const [note, setNote] = useState(p.node.note || '');
  const [color, setColor] = useState(p.node.color);
  const done = () => p.onDone({ text: text.trim(), note: note.trim(), color });
  const chip = (n: MM.MapNode, from: string, to: string) => (
    <span key={`${from}>${to}`} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-slate-100 text-[12px] font-semibold text-slate-700 max-w-[11rem]">
      <span className="truncate">{n.text || 'New idea'}</span>
      <button onClick={() => p.onUnlink(from, to)} aria-label="Remove link" className="w-5 h-5 rounded-full flex items-center justify-center text-slate-400 active:bg-slate-200">
        <X className="w-3 h-3" />
      </button>
    </span>
  );
  return (
    <div data-ui className="absolute inset-x-2 bottom-2 z-30 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2.5 max-h-[78%] overflow-y-auto">
      <input
        autoFocus
        value={text}
        maxLength={MM.MAX_TEXT}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') done(); }}
        placeholder="Idea"
        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-[15px] font-semibold outline-none focus:border-sky-400"
      />
      <div className="flex items-center gap-2">
        {MM.COLOR_KEYS.map((c) => (
          <button
            key={c}
            onClick={() => setColor(c)}
            aria-label={c}
            className={`w-7 h-7 rounded-full ${TONE[c].dot} ${color === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''}`}
          />
        ))}
      </div>
      <textarea
        value={note}
        maxLength={MM.MAX_NOTE}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="Note (optional)"
        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-[13px] outline-none focus:border-sky-400 resize-none"
      />
      {(p.parents.length > 0 || p.kids.length > 0) && (
        <div className="space-y-1.5">
          {p.parents.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[12px] font-bold text-slate-400 mr-1">Parents</span>
              {p.parents.map((n) => chip(n, n.id, p.node.id))}
            </div>
          )}
          {p.kids.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[12px] font-bold text-slate-400 mr-1">Children</span>
              {p.kids.map((n) => chip(n, p.node.id, n.id))}
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => { done(); p.onLink('child'); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-[12px] font-bold text-slate-700 flex items-center gap-1 active:bg-slate-200">
          <Link2 className="w-3.5 h-3.5" /> Link to a child
        </button>
        <button onClick={() => { done(); p.onLink('parent'); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-[12px] font-bold text-slate-700 flex items-center gap-1 active:bg-slate-200">
          <Link2 className="w-3.5 h-3.5" /> Link to a parent
        </button>
        {p.kids.length > 0 && (
          <button onClick={() => { done(); p.onToggleCollapse(); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-[12px] font-bold text-slate-700 flex items-center gap-1 active:bg-slate-200">
            {p.node.collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {p.node.collapsed ? 'Show children' : 'Hide children'}
          </button>
        )}
        <button onClick={p.onDelete} className="px-3 py-1.5 rounded-lg bg-rose-50 text-[12px] font-bold text-rose-600 flex items-center gap-1 active:bg-rose-100">
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </button>
        <button onClick={done} className="ml-auto px-4 py-1.5 rounded-lg bg-slate-900 text-[13px] font-bold text-white flex items-center gap-1 active:bg-slate-700">
          <Check className="w-4 h-4" /> Done
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the editor

type Gesture =
  | { t: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { t: 'node'; id: string; sx: number; sy: number; moved: boolean; ids: Set<string> }
  | { t: 'link'; from: string }
  | { t: 'pinch'; d0: number; k0: number; mx: number; my: number; vx: number; vy: number };

function Editor({ initial, onBack }: { initial: MapDoc; onBack: (d: MapDoc) => void }) {
  const [hist, setHist] = useState(() => MM.newHistory(initial.data));
  const data = hist.present;
  const [title, setTitle] = useState(initial.title);
  const [view, setView] = useState<MM.View>({ x: 0, y: 0, k: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState<{ kind: 'child' | 'parent'; anchor: string } | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null);
  const [rubber, setRubber] = useState<{ from: string; x: number; y: number } | null>(null);
  const [withKids, setWithKids] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: boolean } | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [size, setSize] = useState({ w: 0, h: 0 });

  const boxRef = useRef<HTMLDivElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const viewRef = useRef(view);
  viewRef.current = view;
  const titleRef = useRef(title);
  titleRef.current = title;
  const selRef = useRef(selectedId);
  selRef.current = selectedId;
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<{ t: number; id: string | null; x: number; y: number }>({ t: 0, id: null, x: 0, y: 0 });
  const dirty = useRef(false);
  const firstRun = useRef(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // dataRef is updated at once so several edits in one tap (e.g. "Done" then "Hide children") build on each other
  const commit = useCallback((next: MM.MapData) => {
    dataRef.current = next;
    setHist((h) => MM.pushHistory(h, next));
  }, []);
  const say = (text: string, undoAble = false) => {
    setToast({ text, undo: undoAble });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), undoAble ? 4500 : 2200);
  };

  // ---- saving: one document per map, saved shortly after the last change
  const flush = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      const d = JSON.parse(JSON.stringify(dataRef.current)) as MM.MapData; // drops undefined, which Firestore refuses
      await updateDoc(doc(db, 'mindmaps', initial.id), {
        title: titleRef.current.trim().slice(0, 80) || 'Untitled map',
        nodes: d.nodes,
        links: d.links,
        updatedAt: serverTimestamp(),
      });
      if (!dirty.current) setSaveState('saved');
    } catch (err: any) {
      console.error('Mind map save failed', err);
      dirty.current = true;
      setSaveState('error');
      say(err?.code === 'permission-denied' ? 'Could not save. Publish the updated Firestore rules (see MINDMAP_MATHLAB.md).' : 'Could not save. Tap "Not saved" to retry.');
    }
  }, [initial.id]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    dirty.current = true;
    setSaveState('saving');
    const t = setTimeout(() => flushRef.current(), 900);
    return () => clearTimeout(t);
  }, [data, title]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flushRef.current(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
      clearTimeout(toastTimer.current);
    };
  }, []);

  // ---- size of the canvas, and the first fit
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fitted = useRef(false);
  useEffect(() => {
    if (!fitted.current && size.w > 0) {
      fitted.current = true;
      setView(MM.fitView(dataRef.current.nodes, size.w, size.h));
    }
  }, [size.w, size.h]);

  // ---- derived
  const hidden = useMemo(() => MM.hiddenIds(data), [data]);
  const hiddenBelow = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of data.nodes) if (n.collapsed) m.set(n.id, MM.descendants(data, n.id).filter((id) => hidden.has(id)).length);
    return m;
  }, [data, hidden]);
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const stats = useMemo(() => MM.limitState(data), [data]);
  const posOf = (n: MM.MapNode) => (drag && drag.ids.has(n.id) ? { x: n.x + drag.dx, y: n.y + drag.dy } : { x: n.x, y: n.y });

  // what is on screen right now (keeps big maps fast)
  const margin = 80;
  const vx0 = -view.x / view.k - margin;
  const vy0 = -view.y / view.k - margin;
  const vx1 = (size.w - view.x) / view.k + margin;
  const vy1 = (size.h - view.y) / view.k + margin;
  const inView = (x: number, y: number) => x + MM.NODE_W >= vx0 && x <= vx1 && y + MM.NODE_H >= vy0 && y <= vy1;
  const shownNodes = data.nodes.filter((n) => {
    if (hidden.has(n.id)) return false;
    const p = posOf(n);
    return n.id === selectedId || inView(p.x, p.y);
  });
  const shownLinks = data.links.filter((l) => {
    if (hidden.has(l.from) || hidden.has(l.to)) return false;
    const a = byId.get(l.from), b = byId.get(l.to);
    if (!a || !b) return false;
    const pa = posOf(a), pb = posOf(b);
    const minX = Math.min(pa.x, pb.x), maxX = Math.max(pa.x, pb.x) + MM.NODE_W;
    const minY = Math.min(pa.y, pb.y), maxY = Math.max(pa.y, pb.y) + MM.NODE_H;
    return maxX >= vx0 && minX <= vx1 && maxY >= vy0 && minY <= vy1;
  });

  // ---- coordinates
  const local = (e: { clientX: number; clientY: number }) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (p: { x: number; y: number }) => ({ x: (p.x - viewRef.current.x) / viewRef.current.k, y: (p.y - viewRef.current.y) / viewRef.current.k });

  // mouse wheel zoom (needs a non-passive listener to stop the page scrolling)
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const v = viewRef.current;
      const k = clamp(v.k * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
      const wx = (px - v.x) / v.k, wy = (py - v.y) / v.k;
      setView({ k, x: px - wx * k, y: py - wy * k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---- actions
  const link = (from: string, to: string) => {
    const r = MM.addLink(dataRef.current, from, to);
    if (!r.ok) { say(r.reason || 'Could not link.'); warn(); return; }
    const loop = MM.wouldCloseLoop(dataRef.current, from, to);
    commit(r.data);
    tap();
    say(loop ? 'Linked. This closes a loop, which is allowed.' : 'Linked.');
  };

  const addAt = (x: number, y: number, parentIds: string[] = []) => {
    const r = MM.addNode(dataRef.current, { x, y, parentIds });
    if ('error' in r) { say(r.error); warn(); return; }
    commit(r.data);
    setSelectedId(r.node.id);
    setEditId(r.node.id);
    tap();
  };
  const addNodeCenter = () => {
    const c = toWorld({ x: size.w / 2, y: size.h / 2 });
    addAt(Math.round(c.x - MM.NODE_W / 2), Math.round(c.y - MM.NODE_H / 2));
  };
  const addChild = (parentId: string) => {
    const pos = MM.childSpawnPosition(dataRef.current, parentId);
    addAt(pos.x, pos.y, [parentId]);
  };
  const deleteNode = (id: string) => {
    commit(MM.removeNode(dataRef.current, id));
    setSelectedId(null);
    setEditId(null);
    setLinkMode(null);
    thud();
    say('Deleted.', true);
  };
  const toggleCollapse = (id: string) => {
    const n = dataRef.current.nodes.find((x) => x.id === id);
    if (!n) return;
    commit(MM.updateNode(dataRef.current, id, { collapsed: !n.collapsed }));
    tap();
  };
  const doUndo = () => { setHist((h) => MM.undo(h)); setToast(null); };
  const doRedo = () => setHist((h) => MM.redo(h));
  const fit = () => setView(MM.fitView(dataRef.current.nodes.filter((n) => !hidden.has(n.id)), size.w, size.h));
  const doTidy = () => {
    commit(MM.tidy(dataRef.current));
    setTimeout(() => setView(MM.fitView(dataRef.current.nodes, size.w, size.h)), 0);
    say('Tidied. Undo brings your layout back.', true);
  };

  // ---- pointer gestures
  const tapNode = (id: string) => {
    if (linkMode) {
      if (id === linkMode.anchor) { setLinkMode(null); return; }
      if (linkMode.kind === 'child') link(linkMode.anchor, id);
      else link(id, linkMode.anchor);
      setLinkMode(null);
      return;
    }
    const now = Date.now();
    const lt = lastTap.current;
    if (lt.id === id && now - lt.t < 350) {
      setSelectedId(id);
      setEditId(id);
      lastTap.current = { t: 0, id: null, x: 0, y: 0 };
      return;
    }
    lastTap.current = { t: now, id, x: 0, y: 0 };
    setSelectedId(id);
    tap();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-ui]')) return;
    if (editId) return; // finish the open edit first (Done), so typed text is never lost
    boxRef.current!.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const v = viewRef.current;

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { t: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: v.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vx: v.x, vy: v.y };
      setDrag(null);
      setRubber(null);
      return;
    }
    const handle = target.closest('[data-handle]');
    const nodeEl = target.closest('[data-node-id]') as HTMLElement | null;
    if (handle && selRef.current) {
      gesture.current = { t: 'link', from: selRef.current };
      const w = toWorld(p);
      setRubber({ from: selRef.current, x: w.x, y: w.y });
    } else if (nodeEl) {
      const id = nodeEl.dataset.nodeId!;
      const ids = new Set<string>([id]);
      if (withKids) for (const d of MM.descendants(dataRef.current, id)) ids.add(d);
      gesture.current = { t: 'node', id, sx: p.x, sy: p.y, moved: false, ids };
    } else {
      gesture.current = { t: 'pan', sx: p.x, sy: p.y, vx: v.x, vy: v.y, moved: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.t === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const k = clamp((g.k0 * d) / g.d0, MIN_ZOOM, MAX_ZOOM);
      const wx = (g.mx - g.vx) / g.k0, wy = (g.my - g.vy) / g.k0;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      setView({ k, x: cx - wx * k, y: cy - wy * k });
    } else if (g.t === 'pan') {
      const dx = p.x - g.sx, dy = p.y - g.sy;
      if (!g.moved && Math.hypot(dx, dy) > 3) g.moved = true;
      if (g.moved) setView({ ...viewRef.current, x: g.vx + dx, y: g.vy + dy });
    } else if (g.t === 'node') {
      const dx = p.x - g.sx, dy = p.y - g.sy;
      if (!g.moved && Math.hypot(dx, dy) > 4) {
        g.moved = true;
        setSelectedId(g.id);
      }
      if (g.moved) setDrag({ ids: g.ids, dx: dx / viewRef.current.k, dy: dy / viewRef.current.k });
    } else if (g.t === 'link') {
      const w = toWorld(p);
      setRubber({ from: g.from, x: w.x, y: w.y });
    }
  };

  const endPointer = (e: React.PointerEvent, cancelled = false) => {
    const had = pointers.current.has(e.pointerId);
    const p = had ? local(e) : null;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || !had) return;
    if (g.t === 'pinch') {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (g.t === 'node') {
      if (g.moved && !cancelled) {
        const dx = (p!.x - g.sx) / viewRef.current.k, dy = (p!.y - g.sy) / viewRef.current.k;
        commit(MM.moveNodes(dataRef.current, g.ids, dx, dy));
      } else if (!g.moved && !cancelled) {
        tapNode(g.id);
      }
      setDrag(null);
    } else if (g.t === 'link') {
      setRubber(null);
      if (!cancelled && p) {
        const w = toWorld(p);
        const hit = MM.hitNode(dataRef.current, w.x, w.y, new Set([g.from]));
        if (hit) link(g.from, hit);
      }
    } else if (g.t === 'pan' && !g.moved && !cancelled && p) {
      // tap on empty space: cancel things, and a quick second tap makes a new node here
      const now = Date.now();
      const lt = lastTap.current;
      if (!linkMode && lt.id === null && now - lt.t < 350 && Math.hypot(lt.x - p.x, lt.y - p.y) < 24) {
        const w = toWorld(p);
        addAt(Math.round(w.x - MM.NODE_W / 2), Math.round(w.y - MM.NODE_H / 2));
        lastTap.current = { t: 0, id: null, x: 0, y: 0 };
      } else {
        lastTap.current = { t: now, id: null, x: p.x, y: p.y };
        setSelectedId(null);
        setLinkMode(null);
      }
    }
  };

  // keyboard shortcuts for the desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
      const sel = selRef.current;
      if (!sel) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteNode(sel); }
      else if (e.key === 'Enter') { e.preventDefault(); setEditId(sel); }
      else if (e.key === 'Tab') { e.preventDefault(); addChild(sel); }
      else if (e.key === 'Escape') { setSelectedId(null); setLinkMode(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- render
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const editNode = editId ? byId.get(editId) : undefined;
  const k = view.k;
  const rubberFrom = rubber ? byId.get(rubber.from) : undefined;

  const btn = 'shrink-0 px-3 py-2 rounded-xl text-[12px] font-bold flex items-center gap-1.5 active:scale-95 transition-transform';

  return (
    <div className="flex flex-col gap-1.5" style={{ height: 'calc(100dvh - 11.5rem - var(--ad-lift, 0px))', minHeight: 380 }}>
      {/* top bar */}
      <div className="flex items-center gap-1.5">
        <button onClick={async () => { await flush(); onBack({ id: initial.id, title: title.trim() || 'Untitled map', data: dataRef.current, updatedAt: Date.now() }); }} className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 active:bg-slate-50" aria-label="Back to maps">
          <ArrowLeft className="w-4.5 h-4.5" />
        </button>
        <input
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[14px] font-bold text-slate-800 outline-none focus:border-sky-400"
          aria-label="Map name"
        />
        <button onClick={doUndo} disabled={!hist.past.length} className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 active:bg-slate-50" aria-label="Undo"><Undo2 className="w-4 h-4" /></button>
        <button onClick={doRedo} disabled={!hist.future.length} className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 active:bg-slate-50" aria-label="Redo"><Redo2 className="w-4 h-4" /></button>
        <button onClick={fit} className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 active:bg-slate-50" aria-label="Fit to screen"><Maximize2 className="w-4 h-4" /></button>
        <button onClick={doTidy} className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 active:bg-slate-50" aria-label="Tidy layout" title="Tidy layout"><LayoutGrid className="w-4 h-4" /></button>
      </div>

      {/* status line */}
      <div className="flex items-center gap-2 px-1 text-[12px] font-semibold text-slate-400">
        <span>{stats.nodes} nodes · {stats.links} links</span>
        <button
          onClick={() => { if (saveState === 'error') { dirty.current = true; flush(); } }}
          className={saveState === 'error' ? 'text-rose-500 underline' : saveState === 'saving' ? 'text-amber-500' : 'text-emerald-500'}
        >
          {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved'}
        </button>
        <button onClick={() => setWithKids((v) => !v)} className={`ml-auto px-2 py-0.5 rounded-full border text-[11px] font-bold ${withKids ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-200'}`}>
          Move with children
        </button>
      </div>
      {stats.level !== 'ok' && (
        <div className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold ${stats.level === 'full' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}>{stats.message}</div>
      )}

      {/* canvas */}
      <div
        ref={boxRef}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e)}
        onPointerCancel={(e) => endPointer(e, true)}
        className="relative flex-1 min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white outline-none select-none"
        style={{
          touchAction: 'none',
          backgroundImage: 'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
          backgroundSize: `${24 * k}px ${24 * k}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${view.x}px, ${view.y}px) scale(${k})`, transformOrigin: '0 0' }}>
          <svg style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible', pointerEvents: 'none' }}>
            <defs>
              <marker id="mm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#94a3b8" />
              </marker>
              <marker id="mm-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#0f172a" />
              </marker>
            </defs>
            {shownLinks.map((l) => {
              const a = byId.get(l.from)!, b = byId.get(l.to)!;
              const pa = posOf(a), pb = posOf(b);
              const e = MM.edgeEndpoints({ ...a, ...pa }, { ...b, ...pb });
              if (!e) return null;
              const on = l.from === selectedId || l.to === selectedId;
              return (
                <line key={`${l.from}>${l.to}`} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={on ? '#0f172a' : '#94a3b8'} strokeWidth={on ? 2.2 : 1.6} markerEnd={on ? 'url(#mm-arrow-on)' : 'url(#mm-arrow)'} />
              );
            })}
            {rubber && rubberFrom && (
              <line x1={rubberFrom.x + MM.NODE_W / 2} y1={rubberFrom.y + MM.NODE_H / 2} x2={rubber.x} y2={rubber.y} stroke="#0ea5e9" strokeWidth={2} strokeDasharray="6 4" />
            )}
          </svg>
          {shownNodes.map((n) => {
            const p = posOf(n);
            return <NodeBox key={n.id} node={n} x={p.x} y={p.y} selected={n.id === selectedId} anchor={linkMode?.anchor === n.id} hiddenBelow={hiddenBelow.get(n.id) || 0} />;
          })}
        </div>

        {data.nodes.length === 0 && !editNode && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-8 pointer-events-none">
            <Network className="w-9 h-9 text-slate-300" />
            <p className="text-[14px] font-bold text-slate-500">A blank space for your ideas</p>
            <p className="text-[12px] text-slate-400">Tap “Add node”, or double-tap anywhere. Drag nodes to move them, drag the dark handle on a selected node to another node to link them.</p>
          </div>
        )}

        {linkMode && (
          <div data-ui className="absolute top-2 inset-x-2 z-20 flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-600 text-white text-[12px] font-bold shadow-lg">
            <span className="flex-1">
              {linkMode.kind === 'child'
                ? `Tap the node that should become a child of “${byId.get(linkMode.anchor)?.text || 'New idea'}”`
                : `Tap the node that should become a parent of “${byId.get(linkMode.anchor)?.text || 'New idea'}”`}
            </span>
            <button onClick={() => setLinkMode(null)} className="px-2 py-1 rounded-lg bg-white/20 active:bg-white/30">Cancel</button>
          </div>
        )}

        {toast && (
          <div data-ui className="absolute top-2 left-1/2 -translate-x-1/2 z-40 max-w-[92%] flex items-center gap-3 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-[12px] font-bold shadow-lg">
            <span>{toast.text}</span>
            {toast.undo && <button onClick={doUndo} className="text-sky-300 underline">Undo</button>}
          </div>
        )}

        {/* action bar */}
        {!editNode && !linkMode && (
          <div data-ui className="absolute bottom-2 inset-x-2 z-20 flex items-center gap-1.5 overflow-x-auto scrollbar-hide justify-center">
            {selected ? (
              <>
                <button onClick={() => addChild(selected.id)} className={`${btn} bg-slate-900 text-white`}><Plus className="w-4 h-4" /> Child</button>
                <button onClick={() => setEditId(selected.id)} className={`${btn} bg-white border border-slate-200 text-slate-700 shadow`}><Pencil className="w-3.5 h-3.5" /> Edit</button>
                <button onClick={() => setLinkMode({ kind: 'child', anchor: selected.id })} className={`${btn} bg-white border border-slate-200 text-slate-700 shadow`}><Link2 className="w-3.5 h-3.5" /> Link child</button>
                <button onClick={() => setLinkMode({ kind: 'parent', anchor: selected.id })} className={`${btn} bg-white border border-slate-200 text-slate-700 shadow`}><Link2 className="w-3.5 h-3.5" /> Link parent</button>
                {MM.childrenOf(data, selected.id).length > 0 && (
                  <button onClick={() => toggleCollapse(selected.id)} className={`${btn} bg-white border border-slate-200 text-slate-700 shadow`}>
                    {selected.collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {selected.collapsed ? 'Show' : 'Hide'}
                  </button>
                )}
                <button onClick={() => deleteNode(selected.id)} className={`${btn} bg-white border border-rose-200 text-rose-600 shadow`}><Trash2 className="w-3.5 h-3.5" /></button>
              </>
            ) : (
              <button onClick={addNodeCenter} className={`${btn} bg-slate-900 text-white shadow-lg px-4`}><Plus className="w-4 h-4" /> Add node</button>
            )}
          </div>
        )}

        {editNode && (
          <EditSheet
            key={editNode.id}
            node={editNode}
            parents={MM.parentsOf(data, editNode.id).map((id) => byId.get(id)).filter(Boolean) as MM.MapNode[]}
            kids={MM.childrenOf(data, editNode.id).map((id) => byId.get(id)).filter(Boolean) as MM.MapNode[]}
            onDone={(patch) => {
              const cur = dataRef.current.nodes.find((n) => n.id === editNode.id);
              if (cur && (cur.text !== patch.text || (cur.note || '') !== patch.note || cur.color !== patch.color)) {
                commit(MM.updateNode(dataRef.current, editNode.id, { text: patch.text, note: patch.note, color: patch.color }));
              }
              setEditId(null);
            }}
            onUnlink={(from, to) => commit(MM.removeLink(dataRef.current, from, to))}
            onLink={(kind) => { setLinkMode({ kind, anchor: editNode.id }); setEditId(null); }}
            onToggleCollapse={() => toggleCollapse(editNode.id)}
            onDelete={() => deleteNode(editNode.id)}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- list of maps

export default function MindMapView() {
  const uid = auth.currentUser?.uid;
  const [maps, setMaps] = useState<MapDoc[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const snap = await getDocs(query(collection(db, 'mindmaps'), where('userId', '==', uid)));
      const list: MapDoc[] = snap.docs.map((d) => {
        const raw: any = d.data();
        return { id: d.id, title: String(raw.title || 'Untitled map'), data: MM.sanitize(raw), updatedAt: raw.updatedAt?.toMillis?.() ?? raw.createdAt?.toMillis?.() ?? 0 };
      });
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      setMaps(list);
      setError(null);
    } catch (err: any) {
      console.error('Loading mind maps failed', err);
      setMaps([]);
      setError(err?.code === 'permission-denied' ? 'Mind maps need one Firestore rules update first. See MINDMAP_MATHLAB.md, step "Publish the rules".' : 'Could not load your maps. Check your connection.');
    }
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    if (!uid) return;
    const title = newTitle.trim().slice(0, 80) || 'Untitled map';
    const first = (MM.addNode(MM.emptyMap(), { text: title, x: 0, y: 0 }) as { data: MM.MapData }).data;
    try {
      const ref = await addDoc(collection(db, 'mindmaps'), { userId: uid, title, nodes: first.nodes, links: first.links, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      setMaps((m) => [{ id: ref.id, title, data: first, updatedAt: Date.now() }, ...(m || [])]);
      setNaming(false);
      setNewTitle('');
      setOpenId(ref.id);
    } catch (err: any) {
      console.error(err);
      setError(err?.code === 'permission-denied' ? 'Mind maps need one Firestore rules update first. See MINDMAP_MATHLAB.md, step "Publish the rules".' : 'Could not create the map.');
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'mindmaps', id));
      setMaps((m) => (m || []).filter((x) => x.id !== id));
      setConfirmDel(null);
    } catch (err) {
      console.error(err);
      setError('Could not delete the map.');
    }
  };

  const open = maps?.find((m) => m.id === openId);
  if (open) {
    return (
      <Editor
        key={open.id}
        initial={open}
        onBack={(d) => {
          setMaps((m) => (m || []).map((x) => (x.id === d.id ? d : x)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
          setOpenId(null);
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <p className="text-[15px] font-black text-slate-900">Mind maps</p>
          <p className="text-[12px] text-slate-400">Free-form idea graphs. Many parents, many children, no levels.</p>
        </div>
        <button onClick={() => setNaming(true)} className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-[13px] font-bold flex items-center gap-1.5 active:bg-slate-700">
          <Plus className="w-4 h-4" /> New map
        </button>
      </div>

      {naming && (
        <div className="bg-white border border-slate-200 rounded-2xl p-3 flex items-center gap-2 shadow-sm">
          <input
            autoFocus
            value={newTitle}
            maxLength={80}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') create(); }}
            placeholder="Name of the map"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-[14px] outline-none focus:border-sky-400"
          />
          <button onClick={create} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-[13px] font-bold">Create</button>
          <button onClick={() => { setNaming(false); setNewTitle(''); }} className="px-2 py-2 text-slate-400" aria-label="Cancel"><X className="w-4 h-4" /></button>
        </div>
      )}

      {error && <div className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 text-[12px] font-semibold">{error}</div>}

      {maps === null ? (
        <p className="text-[13px] text-slate-400 px-1">Loading…</p>
      ) : maps.length === 0 && !error ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <Network className="w-9 h-9 text-slate-300 mx-auto" />
          <p className="text-[14px] font-bold text-slate-600">No maps yet</p>
          <p className="text-[12px] text-slate-400">Create one to lay out ideas, plans or family trees on a blank canvas.</p>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {maps.map((m) => {
            const st = MM.limitState(m.data);
            return (
              <div key={m.id} className="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 flex items-center gap-3">
                <button onClick={() => setOpenId(m.id)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                  <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-500 flex items-center justify-center shrink-0"><Network className="w-5 h-5" /></span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-bold text-slate-800 truncate">{m.title}</span>
                    <span className="block text-[12px] text-slate-400">
                      {st.nodes} nodes · {st.links} links{m.updatedAt ? ` · ${new Date(m.updatedAt).toLocaleDateString()}` : ''}
                    </span>
                  </span>
                </button>
                {confirmDel === m.id ? (
                  <span className="flex items-center gap-1 shrink-0">
                    <button onClick={() => remove(m.id)} className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[12px] font-bold">Delete</button>
                    <button onClick={() => setConfirmDel(null)} className="px-2 py-1.5 text-[12px] font-bold text-slate-500">No</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDel(m.id)} className="w-9 h-9 rounded-xl text-slate-300 active:bg-slate-50 flex items-center justify-center shrink-0" aria-label="Delete map">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
