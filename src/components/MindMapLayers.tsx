import React, { useMemo } from 'react';
import { ArrowLeft, ChevronRight, Pencil, Plus, Network } from 'lucide-react';
import * as MM from '../utils/mindMap';
import { tap } from '../utils/haptics';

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
  tone: (color: string) => string;
  status: string;
}) {
  const { data, path } = p;
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const parent = path.length ? byId.get(path[path.length - 1]) || null : null;
  const ids = useMemo(() => (parent ? MM.layerChildren(data, parent.id) : MM.layerRoots(data)), [data, parent]);
  const level = path.length + 1;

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
      <div className="px-3 pb-2">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Level {level} · {parent ? `under “${parent.text || 'New idea'}”` : 'starting ideas'} · {ids.length}
        </p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-24">
        {ids.length === 0 ? (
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
              const kids = MM.layerChildren(data, id).length;
              const others = MM.parentsOf(data, id).filter((x) => x !== parent?.id && byId.has(x));
              return (
                <div
                  key={id}
                  role="button"
                  tabIndex={0}
                  onClick={() => { if (kids > 0) { tap(); p.onPath([...path, id]); } else { tap(); p.onEdit(id); } }}
                  className="relative min-h-[92px] rounded-2xl p-3 pr-9 flex flex-col justify-between text-left shadow-sm active:scale-[0.97] transition-transform cursor-pointer"
                  style={{ background: p.tone(n.color) }}
                >
                  <span className="text-[14px] font-bold leading-snug text-neutral-900 line-clamp-4 break-words">
                    {n.text || <span className="opacity-50">New idea</span>}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-neutral-800/70 min-w-0">
                    {kids > 0
                      ? <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/10">{kids} below <ChevronRight className="w-3 h-3" /></span>
                      : <span className="opacity-60">end of branch</span>}
                    {others.length > 0 && (
                      <span className="truncate opacity-80" title="Also a child of another node">
                        also under {byId.get(others[0])?.text || 'New idea'}{others.length > 1 ? ` +${others.length - 1}` : ''}
                      </span>
                    )}
                  </span>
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
      </div>

      <div className="absolute bottom-3 inset-x-3 flex items-center gap-2">
        <button onClick={() => { tap(); p.onAdd(parent ? parent.id : null); }} className="flex-1 flex items-center justify-center gap-1.5 py-3 rounded-2xl bg-neutral-800 text-white text-[14px] font-bold shadow-lg active:scale-[0.98] transition-transform">
          <Plus className="w-4 h-4" /> {parent ? `Add under “${(parent.text || 'New idea').slice(0, 18)}”` : 'Add a starting idea'}
        </button>
        <span className="text-[10px] font-semibold text-slate-500/90 w-14 text-center leading-tight">{p.status}</span>
      </div>
    </div>
  );
}
