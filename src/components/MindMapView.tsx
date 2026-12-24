import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackLayer } from '../utils/backNav';
import { collection, doc, query, serverTimestamp, where } from 'firebase/firestore';
import { addDoc, deleteDoc, getDocs, updateDoc } from '../services/firestoreMeter';
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight, Layers, Link2, LayoutGrid, Maximize2, Network, Pencil, Plus, Redo2, Settings2, Trash2, Undo2, X,
} from 'lucide-react';
import { auth, db } from '../firebase';
import * as MM from '../utils/mindMap';
import { MindMapLayers } from './MindMapLayers';
import { conceptsToMap, SCIENCE_MAP_TITLE, type Concept } from '../utils/conceptMap';
import scienceData from '../data/scienceConcepts.json';
import { tap, thud, warn } from '../utils/haptics';

/**
 * Mind map: a free canvas of nodes. Drag a node to move it, drag empty space to pan, pinch / mouse wheel to zoom.
 * A node can have many parents and many children, with no level rules (loops are allowed).
 * One map = one Firestore document in `mindmaps` (see src/utils/mindMap.ts for the size limits).
 */

type MapDoc = { id: string; title: string; data: MM.MapData; updatedAt?: number };

// Soft, muted fills (like sticky labels) so the words, not the boxes, stand out.
const TONE: Record<string, { bg: string }> = {
  slate: { bg: '#bdbdc0' },
  sky: { bg: '#a9cde9' },
  emerald: { bg: '#a8d8bd' },
  amber: { bg: '#ecd69d' },
  rose: { bg: '#ecb1b9' },
  violet: { bg: '#c9bcec' },
  teal: { bg: '#a2d8d3' },
  orange: { bg: '#ecbc93' },
};
const CANVAS_BG = '#efe8de';

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A slightly deeper shade of a node colour: the sub-info bubbles use it, so they read as part of the node. */
const deeper = (hex: string, by = 0.09) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * (1 - by));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

// ---------------------------------------------------------------- one node on the canvas

const NodeBox = memo(function NodeBox(p: {
  node: MM.MapNode;
  x: number;
  y: number;
  selected: boolean;
  anchor: boolean;
  hiddenBelow: number;
  subs: MM.SubInfo[];
}) {
  const tone = TONE[p.node.color] || TONE.slate;
  const { w, h } = MM.nodeSize(p.node);
  const oneLine = h <= MM.NODE_H;
  const budBg = deeper(tone.bg);
  const bubbles = useMemo(() => MM.bubblesFor(p.node, p.subs), [p.node.text, p.node.info, p.subs]);
  return (
    <div
      data-node-id={p.node.id}
      style={{
        position: 'absolute', left: p.x, top: p.y, width: w, height: h, touchAction: 'none', background: tone.bg,
        boxShadow: '0 1px 2px rgba(0,0,0,0.28)', fontSize: MM.FONT_PX, lineHeight: `${MM.LINE_H}px`,
        outline: p.selected ? '2px solid #1f2937' : p.anchor ? '2px solid #0ea5e9' : 'none', outlineOffset: 1,
      }}
      className={`rounded-md px-[7px] flex items-center justify-center text-center font-semibold text-neutral-900 cursor-grab active:cursor-grabbing select-none ${p.anchor ? 'animate-pulse' : ''}`}
    >
      <span className={`pointer-events-none ${oneLine ? 'whitespace-nowrap' : 'line-clamp-4 break-words'}`}>
        {p.node.text || <span className="opacity-50">New idea</span>}
      </span>
      {bubbles.map((b) => (
        <span
          key={b.id}
          style={{
            position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, lineHeight: `${b.h}px`, textAlign: 'center', borderRadius: b.h / 2, background: budBg,
            fontSize: MM.CORNER_FONT_PX, fontWeight: 600, color: '#3a3a3f', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none',
          } as React.CSSProperties}
        >
          {b.text}
        </span>
      ))}
      {p.node.note && <span className="absolute left-0.5 top-0.5 w-1 h-1 rounded-full bg-neutral-700/60 pointer-events-none" />}
      {p.hiddenBelow > 0 && (
        <span className="absolute -right-1.5 -bottom-1.5 min-w-4 h-4 px-1 rounded-full bg-neutral-800 text-white text-[9px] font-bold flex items-center justify-center pointer-events-none">
          +{p.hiddenBelow}
        </span>
      )}
      {p.selected && (
        <span
          data-handle
          title="Drag to another node to link"
          style={{ position: 'absolute', right: -17, top: h / 2 - 10, width: 20, height: 20, touchAction: 'none' }}
          className="rounded-full bg-neutral-800 text-white flex items-center justify-center shadow cursor-crosshair"
        >
          <ChevronRight className="w-3 h-3 pointer-events-none" />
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
  subs: MM.SubInfo[];
  onDone: (patch: { text: string; note: string; color: string; info: MM.NodeInfo }) => void;
  onUnlink: (from: string, to: string) => void;
  onLink: (kind: 'child' | 'parent') => void;
  onToggleCollapse: () => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(p.node.text);
  const [note, setNote] = useState(p.node.note || '');
  const [color, setColor] = useState(p.node.color);
  const [info, setInfo] = useState<MM.NodeInfo>(p.node.info || {});
  const done = () => p.onDone({ text: text.trim(), note: note.trim(), color, info });
  const chip = (n: MM.MapNode, from: string, to: string) => (
    <span key={`${from}>${to}`} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-slate-100 text-[12px] font-semibold text-slate-700 max-w-[11rem]">
      <span className="truncate">{n.text || 'New idea'}</span>
      <button onClick={() => p.onUnlink(from, to)} aria-label="Remove link" className="w-5 h-5 rounded-full flex items-center justify-center text-slate-400 active:bg-slate-200">
        <X className="w-3 h-3" />
      </button>
    </span>
  );
  return (
    <div data-ui className="absolute inset-x-2 bottom-2 z-30 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2 max-h-[80%] overflow-y-auto">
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
            style={{ background: TONE[c].bg }}
            className={`w-7 h-7 rounded-full ${color === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''}`}
          />
        ))}
      </div>
      {p.subs.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          {p.subs.map((sub, i) => (
            <label key={sub.id} className="block min-w-0">
              <span className="block text-[10px] font-bold text-slate-400 truncate">{sub.label || `Sub-info ${i + 1}`}</span>
              <input
                value={info[sub.id] || ''}
                maxLength={MM.MAX_INFO}
                onChange={(e) => setInfo((cur) => ({ ...cur, [sub.id]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === 'Enter') done(); }}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[12px] outline-none focus:border-sky-400"
              />
            </label>
          ))}
        </div>
      )}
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

// ---------------------------------------------------------------- sub-info (optional, per map)

/**
 * The sub-infos of a map: as many as you like, in the order you want. They appear as bubbles around each node, spread evenly
 * (360 / how many degrees apart), and in this order in the card view's info list.
 */
function SubsForm(p: { value: MM.SubInfo[]; onChange: (s: MM.SubInfo[]) => void; uses?: (id: string) => number }) {
  const list = p.value;
  const set = (i: number, label: string) => p.onChange(list.map((x, j) => (j === i ? { ...x, label: label.slice(0, MM.MAX_LABEL) } : x)));
  const add = () => { if (list.length < MM.MAX_SUBS) p.onChange([...list, { id: MM.newSubId(list.map((x) => x.id)), label: '' }]); };
  const n = list.length;
  return (
    <div className="space-y-1.5">
      {n === 0 ? (
        <p className="text-[12px] text-slate-500">No sub-infos yet. Add as many as you need, for example Year, Author, Status.</p>
      ) : (
        <p className="text-[12px] text-slate-500">{n} sub-info{n === 1 ? '' : 's'}: bubbles sit {Math.round((360 / n) * 10) / 10}° apart around each node. Use the arrows to change the order.</p>
      )}
      {list.map((x, i) => {
        const used = p.uses?.(x.id) || 0;
        return (
          <div key={x.id} className="flex items-center gap-1.5">
            <span className="w-5 text-center text-[11px] font-black text-slate-400">{i + 1}</span>
            <input
              value={x.label}
              maxLength={MM.MAX_LABEL}
              onChange={(e) => set(i, e.target.value)}
              placeholder={`Sub-info ${i + 1} name`}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[13px] outline-none focus:border-sky-400"
            />
            <button type="button" disabled={i === 0} onClick={() => p.onChange(MM.moveItem(list, i, i - 1))} aria-label="Move up" className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center disabled:opacity-30 active:bg-slate-200"><ArrowUp className="w-4 h-4" /></button>
            <button type="button" disabled={i === n - 1} onClick={() => p.onChange(MM.moveItem(list, i, i + 1))} aria-label="Move down" className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center disabled:opacity-30 active:bg-slate-200"><ArrowDown className="w-4 h-4" /></button>
            <button type="button" onClick={() => p.onChange(list.filter((_, j) => j !== i))} aria-label="Remove" title={used ? `Used on ${used} node${used === 1 ? '' : 's'}` : 'Remove'} className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center active:bg-rose-100 relative">
              <Trash2 className="w-4 h-4" />
              {used > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center">{used}</span>}
            </button>
          </div>
        );
      })}
      <button type="button" disabled={n >= MM.MAX_SUBS} onClick={add} className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-[12px] font-bold text-slate-600 disabled:opacity-40 active:bg-slate-50">
        <Plus className="w-3.5 h-3.5" /> Add a sub-info{n >= MM.MAX_SUBS ? ` (most is ${MM.MAX_SUBS})` : ''}
      </button>
    </div>
  );
}

function SubsSheet(p: { value: MM.SubInfo[]; uses: (id: string) => number; onSave: (s: MM.SubInfo[]) => void; onCancel: () => void }) {
  const [c, setC] = useState<MM.SubInfo[]>(p.value);
  const removed = p.value.filter((x) => !c.some((y) => y.id === x.id) && p.uses(x.id) > 0);
  return (
    <div data-ui className="absolute inset-x-2 bottom-2 z-30 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2.5 max-h-[85%] overflow-y-auto">
      <p className="text-[13px] font-extrabold text-slate-800">Sub-info of each node</p>
      <SubsForm value={c} onChange={setC} uses={p.uses} />
      {removed.length > 0 && <p className="text-[11px] font-semibold text-rose-600">Removing {removed.map((x) => x.label || 'a sub-info').join(', ')} also deletes what was typed there. Cancel to keep it.</p>}
      <p className="text-[11px] text-slate-400">Fill them in from a node's Edit sheet. In the layered view, the “i” button on a card lists them in this order.</p>
      <div className="flex justify-end gap-2">
        <button onClick={p.onCancel} className="px-3 py-1.5 rounded-lg text-[13px] font-bold text-slate-500">Cancel</button>
        <button onClick={() => p.onSave(c)} className="px-4 py-1.5 rounded-lg bg-slate-900 text-[13px] font-bold text-white active:bg-slate-700">Save</button>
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

/** Extra room (map units) around the whole map when sub-info bubbles are in use. */
const growFor = (d: MM.MapData) => (MM.subList(d).length ? 50 : 0);

function Editor({ initial, onBack }: { initial: MapDoc; onBack: (d: MapDoc) => void }) {
  const [hist, setHist] = useState(() => MM.newHistory(initial.data));
  const data = hist.present;
  const [title, setTitle] = useState(initial.title);
  const [view, setView] = useState<MM.View>({ x: 0, y: 0, k: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState<{ kind: 'child' | 'parent'; anchor: string } | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [showSubs, setShowSubs] = useState(false);
  const [drag, setDrag] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null);
  const [rubber, setRubber] = useState<{ from: string; x: number; y: number } | null>(null);
  const [withKids, setWithKids] = useState(false);
  const [layerMode, setLayerMode] = useState(false); // layered view (L1 > L2 > L3) instead of the free canvas
  const [layerTrail, setLayerTrail] = useState<string[]>([]);
  const [toast, setToast] = useState<{ text: string; undo?: boolean } | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [frameBottom, setFrameBottom] = useState(0);

  // keep the editor above the tab bar (and the ad), and stop the page behind it from scrolling
  useEffect(() => {
    const html = document.documentElement, body = document.body;
    const prev = [html.style.overflow, body.style.overflow];
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    const measure = () => {
      const nav = document.querySelector('[data-bottom-nav]') as HTMLElement | null;
      setFrameBottom(nav ? Math.max(0, Math.round(window.innerHeight - nav.getBoundingClientRect().top)) : 0);
    };
    measure();
    const t1 = setTimeout(measure, 400), t2 = setTimeout(measure, 1500);
    window.addEventListener('resize', measure);
    const nav = document.querySelector('[data-bottom-nav]');
    const ro = nav && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (nav && ro) ro.observe(nav);
    const iv = setInterval(measure, 2000); // the ad banner can appear a moment later and move the tab bar
    return () => {
      html.style.overflow = prev[0]; body.style.overflow = prev[1];
      clearTimeout(t1); clearTimeout(t2); clearInterval(iv);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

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
        subs: d.subs ?? [],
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
      setView(MM.fitView(dataRef.current.nodes, size.w, size.h, 24, growFor(dataRef.current)));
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
  const trail = useMemo(() => MM.layerPath(data, layerTrail), [data, layerTrail]);
  useBackLayer(layerMode && trail.length > 0, () => setLayerTrail(trail.slice(0, -1)));
  const posOf = (n: MM.MapNode) => (drag && drag.ids.has(n.id) ? { x: n.x + drag.dx, y: n.y + drag.dy } : { x: n.x, y: n.y });

  // what is on screen right now (keeps big maps fast)
  const subs = useMemo(() => MM.subList(data), [data]);
  const margin = subs.length ? 170 : 90;
  const vx0 = -view.x / view.k - margin;
  const vy0 = -view.y / view.k - margin;
  const vx1 = (size.w - view.x) / view.k + margin;
  const vy1 = (size.h - view.y) / view.k + margin;
  const inView = (n: MM.MapNode, x: number, y: number) => { const sz = MM.nodeSize(n); return x + sz.w >= vx0 && x <= vx1 && y + sz.h >= vy0 && y <= vy1; };
  const shownNodes = data.nodes.filter((n) => {
    if (hidden.has(n.id)) return false;
    const p = posOf(n);
    return n.id === selectedId || inView(n, p.x, p.y);
  });
  const shownLinks = data.links.filter((l) => {
    if (hidden.has(l.from) || hidden.has(l.to)) return false;
    const a = byId.get(l.from), b = byId.get(l.to);
    if (!a || !b) return false;
    const pa = posOf(a), pb = posOf(b);
    const sa = MM.nodeSize(a), sb = MM.nodeSize(b);
    const minX = Math.min(pa.x, pb.x), maxX = Math.max(pa.x + sa.w, pb.x + sb.w);
    const minY = Math.min(pa.y, pb.y), maxY = Math.max(pa.y + sa.h, pb.y + sb.h);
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
  const addInLayer = (parentId: string | null) => {
    if (parentId) { addChild(parentId); return; }
    const pos = MM.childSpawnPosition(dataRef.current, null);
    addAt(pos.x, pos.y, []);
  };
  const addParentTo = (childId: string) => {
    const r = MM.addParentNode(dataRef.current, childId);
    if ('error' in r) { say(r.error); warn(); return; }
    commit(r.data);
    // a starting idea that just got a parent moves down a level: follow it, so the card does not seem to vanish
    if (!MM.layerStep(r.data, MM.layerPath(r.data, layerTrail)).kids.includes(childId)) setLayerTrail(MM.layerTrailTo(r.data, childId).slice(0, -1));
    setSelectedId(r.node.id);
    setEditId(r.node.id);
    tap();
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
  const fit = () => setView(MM.fitView(dataRef.current.nodes.filter((n) => !hidden.has(n.id)), size.w, size.h, 24, growFor(dataRef.current)));
  const doTidy = () => {
    commit(MM.tidy(dataRef.current));
    setTimeout(() => setView(MM.fitView(dataRef.current.nodes, size.w, size.h, 24, growFor(dataRef.current))), 0);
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

  const btn = 'shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform';
  const icon = 'w-8 h-8 rounded-lg bg-white/80 flex items-center justify-center text-slate-600 disabled:opacity-30 active:bg-white shrink-0';

  return (
    // The editor fills the screen between the status bar and the tab bar, so the page itself never scrolls;
    // only the map inside moves (pan, zoom).
    <div
      className="fixed left-0 right-0 z-[45] flex flex-col gap-1 px-2 pb-1 bg-slate-50"
      style={{ top: 0, paddingTop: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))', bottom: frameBottom, overscrollBehavior: 'none' }}
    >
      {/* top bar: one slim row */}
      <div className="flex items-center gap-1">
        <button onClick={async () => { await flush(); onBack({ id: initial.id, title: title.trim() || 'Untitled map', data: dataRef.current, updatedAt: Date.now() }); }} className={icon} aria-label="Back to maps">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <input
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-transparent text-[13px] font-bold text-slate-800 outline-none focus:bg-white/80"
          aria-label="Map name"
        />
        <button onClick={doUndo} disabled={!hist.past.length} className={icon} aria-label="Undo"><Undo2 className="w-4 h-4" /></button>
        <button onClick={doRedo} disabled={!hist.future.length} className={icon} aria-label="Redo"><Redo2 className="w-4 h-4" /></button>
        <button
          onClick={() => { setLayerMode((v) => !v); setLinkMode(null); setSelectedId(null); setEditId(null); tap(); }}
          className={`${icon} ${layerMode ? '!bg-neutral-800 !text-white' : ''}`}
          aria-label={layerMode ? 'Back to the free canvas' : 'Layered view'}
          title={layerMode ? 'Free canvas' : 'Layered view (L1, L2, L3...)'}
        ><Layers className="w-4 h-4" /></button>
        <button onClick={fit} className={icon} aria-label="Fit to screen"><Maximize2 className="w-4 h-4" /></button>
        <button onClick={doTidy} className={icon} aria-label="Tidy layout" title="Tidy layout"><LayoutGrid className="w-4 h-4" /></button>
        <button onClick={() => { setEditId(null); setShowSubs(true); }} className={icon} aria-label="Sub-info of each node" title="Sub-info of each node"><Settings2 className="w-4 h-4" /></button>
      </div>

      {/* canvas: the map fills the space, with no frame */}
      <div
        ref={boxRef}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e)}
        onPointerCancel={(e) => endPointer(e, true)}
        className="relative flex-1 min-h-0 overflow-hidden rounded-xl outline-none select-none"
        style={{ touchAction: 'none', background: CANVAS_BG }}
      >
        <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${view.x}px, ${view.y}px) scale(${k})`, transformOrigin: '0 0' }}>
          <svg style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible', pointerEvents: 'none' }}>
            <defs>
              <marker id="mm-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M1.5,1.5 L8.5,5 L1.5,8.5" fill="none" stroke="#a3a3a3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
              <marker id="mm-arrow-on" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M1.5,1.5 L8.5,5 L1.5,8.5" fill="none" stroke="#262626" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            </defs>
            {shownLinks.map((l) => {
              const a = byId.get(l.from)!, b = byId.get(l.to)!;
              const pa = posOf(a), pb = posOf(b);
              const e = MM.edgeEndpoints({ ...a, ...pa }, { ...b, ...pb });
              if (!e) return null;
              const on = l.from === selectedId || l.to === selectedId;
              return (
                <line key={`${l.from}>${l.to}`} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={on ? '#262626' : '#a3a3a3'} strokeWidth={on ? 1.8 : 1.5} strokeLinecap="round" markerEnd={on ? 'url(#mm-arrow-on)' : 'url(#mm-arrow)'} />
              );
            })}
            {rubber && rubberFrom && (
              <line x1={rubberFrom.x + MM.nodeSize(rubberFrom).w / 2} y1={rubberFrom.y + MM.nodeSize(rubberFrom).h / 2} x2={rubber.x} y2={rubber.y} stroke="#0ea5e9" strokeWidth={2} strokeDasharray="6 4" />
            )}
          </svg>
          {shownNodes.map((n) => {
            const p = posOf(n);
            return <NodeBox key={n.id} node={n} x={p.x} y={p.y} selected={n.id === selectedId} anchor={linkMode?.anchor === n.id} hiddenBelow={hiddenBelow.get(n.id) || 0} subs={subs} />;
          })}
        </div>

        {data.nodes.length === 0 && !editNode && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-8 pointer-events-none">
            <Network className="w-9 h-9 text-slate-400" />
            <p className="text-[14px] font-bold text-slate-500">A blank space for your ideas</p>
            <p className="text-[12px] text-slate-500">Tap “Add node”, or double-tap anywhere. Drag nodes to move them, drag the dark handle on a selected node to another node to link them.</p>
          </div>
        )}

        {layerMode && (
          <MindMapLayers
            data={data}
            path={trail}
            onPath={setLayerTrail}
            onEdit={(id) => { setSelectedId(id); setEditId(id); }}
            onAdd={addInLayer}
            onAddChild={addChild}
            onAddParent={addParentTo}
            onJump={(id) => setLayerTrail(MM.layerTrailTo(dataRef.current, id).slice(0, -1))}
            tone={(c) => (TONE[c] || TONE.slate).bg}
            status={saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved'}
          />
        )}

        {/* small status, bottom left (like a watermark) */}
        <div className="absolute left-2 bottom-1.5 z-10 text-[10px] font-semibold text-slate-500/80 flex items-center gap-1.5 pointer-events-none">
          <span>{stats.nodes} nodes</span>
          <button
            data-ui
            onClick={() => { if (saveState === 'error') { dirty.current = true; flush(); } }}
            className={`pointer-events-auto ${saveState === 'error' ? 'text-rose-600 underline' : saveState === 'saving' ? 'text-amber-600' : 'text-emerald-700/80'}`}
          >
            {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved, tap to retry'}
          </button>
        </div>
        <button
          data-ui
          onClick={() => setWithKids((v) => !v)}
          className={`absolute right-2 top-2 z-10 px-2 py-0.5 rounded-full text-[10px] font-bold ${withKids ? 'bg-neutral-800 text-white' : 'bg-white/70 text-slate-500'}`}
        >
          Move with children
        </button>
        {stats.level !== 'ok' && (
          <div data-ui className={`absolute top-8 inset-x-2 z-10 px-3 py-1 rounded-lg text-[11px] font-semibold ${stats.level === 'full' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}>{stats.message}</div>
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
        {!editNode && !linkMode && !showSubs && !layerMode && (
          <div data-ui className="absolute bottom-5 inset-x-2 z-20 flex items-center gap-1.5 overflow-x-auto scrollbar-hide justify-center">
            {selected ? (
              <>
                <button onClick={() => addChild(selected.id)} className={`${btn} bg-neutral-800 text-white`}><Plus className="w-3.5 h-3.5" /> Child</button>
                <button onClick={() => setEditId(selected.id)} className={`${btn} bg-white text-slate-700 shadow`}><Pencil className="w-3 h-3" /> Edit</button>
                <button onClick={() => setLinkMode({ kind: 'child', anchor: selected.id })} className={`${btn} bg-white text-slate-700 shadow`}><Link2 className="w-3 h-3" /> Link child</button>
                <button onClick={() => setLinkMode({ kind: 'parent', anchor: selected.id })} className={`${btn} bg-white text-slate-700 shadow`}><Link2 className="w-3 h-3" /> Link parent</button>
                {MM.childrenOf(data, selected.id).length > 0 && (
                  <button onClick={() => toggleCollapse(selected.id)} className={`${btn} bg-white text-slate-700 shadow`}>
                    {selected.collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    {selected.collapsed ? 'Show' : 'Hide'}
                  </button>
                )}
                <button onClick={() => deleteNode(selected.id)} className={`${btn} bg-white text-rose-600 shadow`} aria-label="Delete"><Trash2 className="w-3 h-3" /></button>
              </>
            ) : (
              <button onClick={addNodeCenter} className={`${btn} bg-neutral-800 text-white shadow-lg px-4`}><Plus className="w-3.5 h-3.5" /> Add node</button>
            )}
          </div>
        )}

        {editNode && (
          <EditSheet
            key={editNode.id}
            node={editNode}
            subs={subs}
            parents={MM.parentsOf(data, editNode.id).map((id) => byId.get(id)).filter(Boolean) as MM.MapNode[]}
            kids={MM.childrenOf(data, editNode.id).map((id) => byId.get(id)).filter(Boolean) as MM.MapNode[]}
            onDone={(patch) => {
              const cur = dataRef.current.nodes.find((n) => n.id === editNode.id);
              const sameInfo = JSON.stringify(MM.sanitize({ nodes: [{ id: 'x', info: cur?.info }], links: [] }).nodes[0].info || {}) === JSON.stringify(MM.sanitize({ nodes: [{ id: 'x', info: patch.info }], links: [] }).nodes[0].info || {});
              if (cur && (cur.text !== patch.text || (cur.note || '') !== patch.note || cur.color !== patch.color || !sameInfo)) {
                commit(MM.updateNode(dataRef.current, editNode.id, { text: patch.text, note: patch.note, color: patch.color, info: patch.info }));
              }
              setEditId(null);
            }}
            onUnlink={(from, to) => commit(MM.removeLink(dataRef.current, from, to))}
            onLink={(kind) => { setLayerMode(false); setLinkMode({ kind, anchor: editNode.id }); setEditId(null); }}
            onToggleCollapse={() => toggleCollapse(editNode.id)}
            onDelete={() => deleteNode(editNode.id)}
          />
        )}

        {showSubs && (
          <SubsSheet
            value={subs}
            uses={(id) => MM.subUse(dataRef.current, id)}
            onCancel={() => setShowSubs(false)}
            onSave={(c) => {
              commit(MM.setSubs(dataRef.current, c));
              setShowSubs(false);
              say(c.length ? `${c.length} sub-info${c.length === 1 ? '' : 's'} saved.` : 'Sub-info is off.');
              setTimeout(() => setView(MM.fitView(dataRef.current.nodes.filter((n) => !hidden.has(n.id)), size.w, size.h, 24, growFor(dataRef.current))), 0);
            }}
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
  useBackLayer(openId !== null, () => setOpenId(null));
  const [naming, setNaming] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubs, setNewSubs] = useState<MM.SubInfo[]>([]);
  const [useSubs, setUseSubs] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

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
    const base = useSubs ? MM.setSubs(MM.emptyMap(), newSubs) : MM.emptyMap();
    const first = (MM.addNode(base, { text: title, x: 0, y: 0 }) as { data: MM.MapData }).data;
    try {
      const ref = await addDoc(collection(db, 'mindmaps'), { userId: uid, title, nodes: first.nodes, links: first.links, subs: first.subs ?? [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      setMaps((m) => [{ id: ref.id, title, data: first, updatedAt: Date.now() }, ...(m || [])]);
      setNaming(false);
      setNewTitle('');
      setNewSubs([]);
      setUseSubs(false);
      setOpenId(ref.id);
    } catch (err: any) {
      console.error(err);
      setError(err?.code === 'permission-denied' ? 'Mind maps need one Firestore rules update first. See MINDMAP_MATHLAB.md, step "Publish the rules".' : 'Could not create the map.');
    }
  };

  // The science concept map (from the Claude lessons) as a ready-made map: added once, and updated in place later.
  const concepts = (scienceData as unknown as { concepts: Concept[] }).concepts;
  const conceptsDate = (scienceData as unknown as { meta?: { updated?: string } }).meta?.updated;
  const science = maps?.find((m) => m.title === SCIENCE_MAP_TITLE);
  const addScience = async () => {
    if (!uid || importing) return;
    setImporting(true);
    try {
      if (science) {
        const data = conceptsToMap(concepts, science.data);
        await updateDoc(doc(db, 'mindmaps', science.id), { nodes: data.nodes, links: data.links, subs: data.subs ?? [], updatedAt: serverTimestamp() });
        setMaps((m) => (m || []).map((x) => (x.id === science.id ? { ...x, data, updatedAt: Date.now() } : x)));
        setOpenId(science.id);
      } else {
        const data = conceptsToMap(concepts);
        const ref = await addDoc(collection(db, 'mindmaps'), { userId: uid, title: SCIENCE_MAP_TITLE, nodes: data.nodes, links: data.links, subs: data.subs ?? [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        setMaps((m) => [{ id: ref.id, title: SCIENCE_MAP_TITLE, data, updatedAt: Date.now() }, ...(m || [])]);
        setOpenId(ref.id);
      }
      setError(null);
    } catch (err: any) {
      console.error(err);
      setError(err?.code === 'permission-denied' ? 'Mind maps need one Firestore rules update first. See MINDMAP_MATHLAB.md, step "Publish the rules".' : 'Could not add the science concept map.');
    } finally {
      setImporting(false);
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
        <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-sm">
          <div className="flex items-center gap-2">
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
            <button onClick={() => { setNaming(false); setNewTitle(''); setNewSubs([]); setUseSubs(false); }} className="px-2 py-2 text-slate-400" aria-label="Cancel"><X className="w-4 h-4" /></button>
          </div>
          <label className="flex items-center gap-2 text-[12px] font-bold text-slate-600">
            <input type="checkbox" checked={useSubs} onChange={(e) => { setUseSubs(e.target.checked); if (e.target.checked && newSubs.length === 0) setNewSubs([{ id: MM.newSubId([]), label: '' }]); }} className="w-4 h-4" />
            Add sub-info bubbles around each node (optional)
          </label>
          {useSubs && <SubsForm value={newSubs} onChange={setNewSubs} />}
          {useSubs && <p className="text-[11px] text-slate-400">You can add, remove or reorder them later with the gear button inside the map.</p>}
        </div>
      )}

      {error && <div className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 text-[12px] font-semibold">{error}</div>}

      {maps !== null && (
        <div className="bg-sky-50/70 border border-sky-100 rounded-2xl p-3 flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-white text-sky-500 flex items-center justify-center shrink-0"><Network className="w-5 h-5" /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold text-slate-800">{SCIENCE_MAP_TITLE}</span>
            <span className="block text-[12px] text-slate-500">
              {concepts.length} concepts from your lessons{conceptsDate ? `, as of ${new Date(conceptsDate).toLocaleDateString()}` : ''}. Open the Layers view to go from basics upwards.
              {science ? ' Updating keeps your own nodes and positions.' : ''}
            </span>
          </span>
          <button onClick={addScience} disabled={importing} className="shrink-0 px-3 py-2 rounded-xl bg-sky-600 text-white text-[13px] font-bold active:bg-sky-700 disabled:opacity-50">
            {importing ? 'Working…' : science ? 'Update' : 'Add'}
          </button>
        </div>
      )}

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
