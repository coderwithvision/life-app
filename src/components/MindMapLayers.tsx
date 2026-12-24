import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Info, Pencil, Plus, Network, Repeat, X } from 'lucide-react';
import * as MM from '../utils/mindMap';
import { tap } from '../utils/haptics';
import { useBackLayer } from '../utils/backNav';

/**
 * Layered view of a mind map: level 1 is every node with no parent, tapping a node opens its children (level 2),
 * tapping one of those opens theirs, and so on. A node with several parents is listed under each of them.
 * It only reads the map; changes go through the callbacks, so the canvas and this view always agree.
 */
export function MindMapLayers(p: {
  data: MM.MapData;
  path: string[]; // already validated with MM.layerPath
  onPath: (path: string[]) => void;
  onEdit: (id: string) => void;
  onAdd: (parentId: string | null) => void;
  onAddChild: (id: string) => void; // a new node under this card
  onAddParent: (id: string) => void; // a new node above this card
  onJump: (id: string) => void; // open the level where this node is listed
  tone: (color: string) => string;
  status: string;
}) {
  const { data, path } = p;
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const parent = path.length ? byId.get(path[path.length - 1]) || null : null;
  const step = useMemo(() => MM.layerStep(data, path), [data, path]);
  const ids = step.kids;
  const loops = useMemo(() => MM.layerLoops(data), [data]);
  const [showLoops, setShowLoops] = useState(false);
  const level = path.length + 1;
  const subs = MM.subList(data);
  const [infoId, setInfoId] = useState<string | null>(null);
  const infoNode = infoId ? byId.get(infoId) || null : null;
  useBackLayer(!!infoNode, () => setInfoId(null));
  const hasInfo = (n: MM.MapNode) => subs.some((x) => !!n.info?.[x.id]);

  return (
    <div data-ui className="absolute inset-0 z-20 flex flex-col" style={{ background: '#efe8de' }}>
      {/* where you are: Top > A > B */}
      <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1">
        {path.length > 0 && (
          <button onClick={() => { tap(); p.onPath(path.slice(0, -1)); }} aria-label="Up one level" className="w-8 h-8 rounded-full bg-white/80 flex items-center justify-center text-slate-700 active:bg-white shrink-0">
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide min-w-0 flex-1">
          <button onClick={() => { tap(); p.onPath([]); }} className={`shrink-0 px-2.5 py-1 rounded-full text-[12px] font-bold ${path.length === 0 ? 'bg-slate-800 text-white' : 'bg-white/70 text-slate-600'}`}>L1</button>
          {path.map((id, i) => (
            <React.Fragment key={`${id}-${i}`}>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <button onClick={() => { tap(); p.onPath(path.slice(0, i + 1)); }}
                className={`shrink-0 max-w-[9rem] truncate px-2.5 py-1 rounded-full text-[12px] font-bold ${i === path.length - 1 ? 'bg-slate-800 text-white' : 'bg-white/70 text-slate-600'}`}>
                <span className="opacity-60 mr-1">L{i + 2}</span>{byId.get(id)?.text || 'New idea'}
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>
      <div className="px-3 pb-2 flex items-center gap-2">
        <p className="flex-1 min-w-0 truncate text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Level {level} · {parent ? `under “${parent.text || 'New idea'}”` : 'starting ideas'} · {ids.length}
        </p>
        {loops.length > 0 && (
          <button onClick={() => { tap(); setShowLoops((v) => !v); }}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${showLoops ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800'}`}>
            <Repeat className="w-3 h-3" /> {loops.length} loop{loops.length === 1 ? '' : 's'}
          </button>
        )}
      </div>
      {showLoops && (
        <div className="mx-3 mb-2 rounded-2xl bg-white/80 p-2.5 space-y-2 max-h-[34%] overflow-y-auto">
          <p className="text-[11px] text-slate-500 font-semibold">These nodes lead back to themselves. Tap one to see where it sits.</p>
          {loops.map((g, gi) => (
            <div key={gi} className="flex flex-wrap items-center gap-1">
              {g.map((id, i) => (
                <React.Fragment key={id}>
                  <button onClick={() => { tap(); setShowLoops(false); p.onJump(id); }}
                    className="max-w-[8.5rem] truncate px-2 py-1 rounded-lg text-[12px] font-bold text-neutral-900" style={{ background: p.tone(byId.get(id)?.color || 'slate') }}>
                    {byId.get(id)?.text || 'New idea'}
                  </button>
                  <span className="text-slate-400 text-[12px] font-bold">{i < g.length - 1 ? '→' : '↺'}</span>
                </React.Fragment>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-24">
        {ids.length === 0 && step.back.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-8">
            <Network className="w-9 h-9 text-slate-400" />
            <p className="text-[14px] font-bold text-slate-500">{parent ? `Nothing under “${parent.text || 'New idea'}” yet` : 'No ideas yet'}</p>
            <p className="text-[12px] text-slate-500">Tap “Add” to put the first one here.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {ids.map((id) => {
              const n = byId.get(id);
              if (!n) return null;
              const card = MM.layerCard(data, path, id);
              const kids = card.below + card.loops;
              const others = MM.parentsOf(data, id).filter((x) => x !== parent?.id && byId.has(x));
              return (
                <div
                  key={id}
                  role="button"
                  tabIndex={0}
                  onClick={() => { if (kids > 0) { tap(); p.onPath([...path, id]); } else { tap(); p.onEdit(id); } }}
                  className={`relative min-h-[92px] rounded-2xl p-3 ${hasInfo(n) ? 'pr-[4.25rem]' : 'pr-9'} flex flex-col justify-between text-left shadow-sm active:scale-[0.97] transition-transform cursor-pointer`}
                  style={{ background: p.tone(n.color) }}
                >
                  <span className="text-[14px] font-bold leading-snug text-neutral-900 line-clamp-4 break-words">
                    {n.text || <span className="opacity-50">New idea</span>}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-neutral-800/70 min-w-0">
                    {card.below > 0
                      ? <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/10">{card.below} below{card.loops > 0 ? ' · ↺' : ''} <ChevronRight className="w-3 h-3" /></span>
                      : card.loops > 0
                        ? <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/10">↺ loops back <ChevronRight className="w-3 h-3" /></span>
                        : <span className="opacity-60">end of branch</span>}
                    {others.length > 0 && (
                      <span className="truncate opacity-80" title="Also a child of another node">
                        also under {byId.get(others[0])?.text || 'New idea'}{others.length > 1 ? ` +${others.length - 1}` : ''}
                      </span>
                    )}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5">
                    <button onClick={(e) => { e.stopPropagation(); tap(); p.onAddParent(id); }} aria-label="Add a parent above this" title="Add a parent"
                      className="inline-flex items-center gap-0.5 h-7 pl-1.5 pr-2 rounded-full bg-white/55 text-[10.5px] font-extrabold text-neutral-800 active:bg-white/90">
                      <Plus className="w-3 h-3" /> Parent
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); tap(); p.onAddChild(id); }} aria-label="Add a child below this" title="Add a child"
                      className="inline-flex items-center gap-0.5 h-7 pl-1.5 pr-2 rounded-full bg-white/55 text-[10.5px] font-extrabold text-neutral-800 active:bg-white/90">
                      <Plus className="w-3 h-3" /> Child
                    </button>
                  </span>
                  {hasInfo(n) && (
                    <button
                      onClick={(e) => { e.stopPropagation(); tap(); setInfoId(id); }}
                      aria-label="Show sub-info"
                      title="Sub-info"
                      className="absolute top-1.5 right-10 w-7 h-7 rounded-full bg-white/50 flex items-center justify-center text-neutral-800 active:bg-white/80"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); tap(); p.onEdit(id); }}
                    aria-label="Edit"
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-white/50 flex items-center justify-center text-neutral-800 active:bg-white/80"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {step.back.length > 0 && (
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">↺ Loops back to</p>
            <div className="grid grid-cols-2 gap-2.5">
              {step.back.map((b) => {
                const n = byId.get(b.id);
                if (!n) return null;
                return (
                  <button
                    key={b.id}
                    onClick={() => { tap(); p.onPath(path.slice(0, b.at + 1)); }}
                    className="min-h-[64px] rounded-2xl p-3 text-left border-2 border-dashed border-neutral-500/50 active:scale-[0.97] transition-transform"
                    style={{ background: `${p.tone(n.color)}88` }}
                  >
                    <span className="block text-[13px] font-bold leading-snug text-neutral-900 line-clamp-2 break-words">{n.text || 'New idea'}</span>
                    <span className="block mt-1 text-[11px] font-bold text-neutral-700/80">already on this path · back to L{b.at + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {infoNode && (
        <div className="absolute inset-0 z-30 flex items-end sm:items-center justify-center bg-black/25 p-3" onClick={() => setInfoId(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Sub-info">
            <div className="flex items-center gap-2 px-3.5 py-2.5" style={{ background: p.tone(infoNode.color) }}>
              <p className="flex-1 min-w-0 text-[14px] font-extrabold text-neutral-900 leading-snug break-words">{infoNode.text || 'New idea'}</p>
              <button onClick={() => setInfoId(null)} aria-label="Close" className="w-7 h-7 rounded-full bg-white/50 flex items-center justify-center text-neutral-800 shrink-0"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-3.5 space-y-2.5 max-h-[55vh] overflow-y-auto">
              {subs.map((x, i) => {
                const v = infoNode.info?.[x.id];
                return (
                  <div key={x.id}>
                    <p className="text-[10.5px] font-extrabold uppercase tracking-wide text-slate-400">{x.label || `Sub-info ${i + 1}`}</p>
                    <p className={`text-[14px] leading-snug break-words ${v ? 'font-semibold text-slate-800' : 'text-slate-300'}`}>{v || '—'}</p>
                  </div>
                );
              })}
              <button onClick={() => { const id = infoNode.id; setInfoId(null); p.onEdit(id); }} className="w-full mt-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-100 text-[12px] font-bold text-slate-700 active:bg-slate-200">
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="absolute bottom-3 inset-x-3 flex items-center gap-2">
        <button onClick={() => { tap(); p.onAdd(parent ? parent.id : null); }} className="flex-1 flex items-center justify-center gap-1.5 py-3 rounded-2xl bg-neutral-800 text-white text-[14px] font-bold shadow-lg active:scale-[0.98] transition-transform">
          <Plus className="w-4 h-4" /> {parent ? `Add under “${(parent.text || 'New idea').slice(0, 18)}”` : 'Add a starting idea'}
        </button>
        <span className="text-[10px] font-semibold text-slate-500/90 w-14 text-center leading-tight">{p.status}</span>
      </div>
    </div>
  );
}
