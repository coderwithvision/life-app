import React, { useMemo, useState } from 'react';
import { useBackLayer } from '../utils/backNav';
import { AnimatePresence, motion, Reorder } from 'motion/react';
import { ArrowLeft, Check, Copy, Shuffle, GripVertical, Plus, Search, Trash2, X } from 'lucide-react';
import { listService } from '../services/dataService';
import { tap, success } from '../utils/haptics';
import { listAsText, listEmoji } from '../utils/listEmoji';
import type { ListItem, UserList } from '../types';

/**
 * Lists are for keeping information: places to eat, books, gift ideas, packing notes.
 * There is no done / not-done here; entries are simply kept, edited and revisited.
 */

const ACCENTS = [
  { grad: 'from-sky-500 to-cyan-400', soft: 'bg-sky-50', text: 'text-sky-700', btn: 'bg-sky-600' },
  { grad: 'from-emerald-500 to-teal-400', soft: 'bg-emerald-50', text: 'text-emerald-700', btn: 'bg-emerald-600' },
  { grad: 'from-amber-500 to-orange-400', soft: 'bg-amber-50', text: 'text-amber-700', btn: 'bg-amber-600' },
  { grad: 'from-rose-500 to-pink-400', soft: 'bg-rose-50', text: 'text-rose-700', btn: 'bg-rose-600' },
  { grad: 'from-violet-500 to-fuchsia-400', soft: 'bg-violet-50', text: 'text-violet-700', btn: 'bg-violet-600' },
  { grad: 'from-indigo-500 to-blue-400', soft: 'bg-indigo-50', text: 'text-indigo-700', btn: 'bg-indigo-600' },
];
const accentFor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
};
const newId = () => Math.random().toString(36).slice(2, 11);
const PREVIEW = 4;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

const sortedItems = (list: UserList): ListItem[] => [...(list.items || [])].sort((a, b) => a.order - b.order);

function ListCard({ list, onOpen }: { list: UserList; onOpen: () => void }) {
  const accent = accentFor(list.id);
  const items = useMemo(() => sortedItems(list), [list]);
  const [text, setText] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);

  const add = async () => {
    const content = text.trim();
    if (!content) return;
    setText('');
    tap();
    await listService.updateList(list.id, { items: [...(list.items || []), { id: newId(), content, completed: false, order: items.length }] });
  };

  const surprise = () => {
    if (items.length === 0) return;
    tap();
    setRolling(true);
    let n = 0;
    const timer = setInterval(() => {
      setPick(items[Math.floor(Math.random() * items.length)].content);
      if (++n >= 7) { clearInterval(timer); setRolling(false); success(); }
    }, 90);
  };

  return (
    <motion.div layout className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
      <button onClick={onOpen} className={`w-full text-left bg-gradient-to-r ${accent.grad} text-white px-3.5 py-3 flex items-center gap-3 active:opacity-90`}>
        <span className="w-10 h-10 rounded-xl bg-white/25 flex items-center justify-center text-[22px] shrink-0">{listEmoji(list.title)}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-black truncate">{list.title}</span>
          <span className="block text-[12px] font-semibold text-white/85">{items.length === 0 ? 'Nothing here yet' : `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`}</span>
        </span>
        <span className="text-[12px] font-bold bg-white/25 rounded-full px-2.5 py-1">Open</span>
      </button>

      <div className="p-3.5">
        <AnimatePresence>
          {pick && (
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
              className={`mb-2.5 rounded-xl ${accent.soft} ${accent.text} px-3 py-2.5 flex items-center gap-2`}>
              <Shuffle className={`w-5 h-5 shrink-0 ${rolling ? 'animate-spin' : ''}`} />
              <span className="text-[15px] font-black flex-1 min-w-0 truncate">{pick}</span>
              {!rolling && <button onClick={() => setPick(null)} aria-label="Dismiss" className="p-1"><X className="w-4 h-4" /></button>}
            </motion.div>
          )}
        </AnimatePresence>

        {items.length > 0 && (
          <ul className="space-y-1">
            {items.slice(0, PREVIEW).map((it, i) => (
              <li key={it.id} className="flex items-start gap-2.5 text-[14px] text-slate-700 font-medium">
                <span className={`w-5 h-5 rounded-md ${accent.soft} ${accent.text} text-[12px] font-black flex items-center justify-center shrink-0 mt-0.5`}>{i + 1}</span>
                <span className="min-w-0 break-words">{it.content}</span>
              </li>
            ))}
          </ul>
        )}
        {items.length > PREVIEW && (
          <button onClick={onOpen} className={`mt-1.5 text-[13px] font-bold ${accent.text}`}>+{items.length - PREVIEW} more</button>
        )}

        <div className="flex items-center gap-2 mt-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
            enterKeyHint="done"
            placeholder="Add an entry…"
            className="flex-1 min-w-0 bg-slate-50 rounded-xl px-3 py-2.5 text-[14px] outline-none focus:ring-2 focus:ring-slate-900/10"
          />
          {text.trim() ? (
            <button onClick={add} aria-label="Add entry" className={`w-10 h-10 rounded-xl ${accent.btn} text-white flex items-center justify-center active:scale-90 transition`}>
              <Plus className="w-5 h-5" />
            </button>
          ) : (
            <button onClick={surprise} disabled={items.length < 2 || rolling} aria-label="Pick one for me"
              className={`w-10 h-10 rounded-xl ${accent.soft} ${accent.text} flex items-center justify-center disabled:opacity-30 active:scale-90 transition`}>
              <Shuffle className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function ListDetail({ list, onClose }: { list: UserList; onClose: () => void }) {
  const accent = accentFor(list.id);
  const items = useMemo(() => sortedItems(list), [list]);
  const [title, setTitle] = useState(list.title);
  const [text, setText] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [find, setFind] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = (next: ListItem[]) => listService.updateList(list.id, { items: next.map((it, i) => ({ ...it, order: i })) });
  const add = async () => {
    const content = text.trim();
    if (!content) return;
    setText(''); tap();
    await save([...items, { id: newId(), content, completed: false, order: items.length }]);
  };
  const saveEdit = async (id: string) => {
    const content = editText.trim();
    setEditId(null);
    if (!content) return;
    await save(items.map((i) => (i.id === id ? { ...i, content } : i)));
  };
  const saveTitle = async () => {
    const t = title.trim();
    if (!t) { setTitle(list.title); return; }
    if (t !== list.title) await listService.updateList(list.id, { title: t });
  };
  const copy = async () => {
    if (await copyText(listAsText(list.title, items))) { setCopied(true); success(); setTimeout(() => setCopied(false), 1800); }
  };

  const q = find.trim().toLowerCase();
  const shown = q ? items.filter((i) => i.content.toLowerCase().includes(q)) : items;

  return (
    <div className="bg-white rounded-2xl overflow-clip">
      <div className={`sticky top-0 z-10 bg-gradient-to-r ${accent.grad} text-white p-3.5 flex items-center gap-3`}>
        <button onClick={onClose} aria-label="Back to lists" className="p-2 -ml-1 rounded-xl bg-white/25 active:scale-95 shrink-0"><ArrowLeft className="w-5 h-5" /></button>
        <span className="w-11 h-11 rounded-xl bg-white/25 flex items-center justify-center text-[24px] shrink-0">{listEmoji(title)}</span>
        <div className="flex-1 min-w-0">
          <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            aria-label="List name"
            className="w-full bg-transparent text-[18px] font-black outline-none placeholder-white/60 truncate" />
          <p className="text-[12px] font-semibold text-white/85">{items.length} {items.length === 1 ? 'entry' : 'entries'} · tap a name to rename</p>
        </div>
        <button onClick={copy} className="px-3 py-2 rounded-xl bg-white/25 text-[13px] font-bold flex items-center gap-1.5 active:scale-95 transition">
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}
        </button>
        <button onClick={onClose} aria-label="Close" className="p-2 rounded-xl bg-white/25 active:scale-95"><X className="w-4 h-4" /></button>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
            enterKeyHint="done" placeholder="Add an entry…"
            className="flex-1 min-w-0 bg-slate-50 rounded-xl px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-slate-900/10" />
          <button onClick={add} disabled={!text.trim()} aria-label="Add entry" className={`w-11 h-11 rounded-xl ${accent.btn} text-white flex items-center justify-center disabled:opacity-30 active:scale-90 transition`}>
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {items.length > 8 && (
          <div className="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2">
            <Search className="w-4 h-4 text-slate-300" />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find in this list" className="flex-1 bg-transparent outline-none text-[14px]" />
            {find && <button onClick={() => setFind('')} aria-label="Clear"><X className="w-4 h-4 text-slate-400" /></button>}
          </div>
        )}

        {items.length === 0 ? (
          <p className="text-center text-[14px] text-slate-400 py-6">Nothing here yet. Add the first entry above.</p>
        ) : q ? (
          <ul className="space-y-1.5">
            {shown.map((it) => (
              <li key={it.id} className="px-3 py-2.5 bg-slate-50 rounded-xl text-[15px] text-slate-800">{it.content}</li>
            ))}
            {shown.length === 0 && <li className="text-center text-[14px] text-slate-400 py-4">No entry matches.</li>}
          </ul>
        ) : (
          <Reorder.Group axis="y" values={items} onReorder={(next) => save(next)} className="space-y-1.5">
            {items.map((it, i) => (
              <Reorder.Item key={it.id} value={it} dragListener={editId !== it.id} className="flex items-center gap-2.5 px-2.5 py-2.5 bg-slate-50 rounded-xl">
                <span className={`w-6 h-6 rounded-md ${accent.soft} ${accent.text} text-[12px] font-black flex items-center justify-center shrink-0`}>{i + 1}</span>
                {editId === it.id ? (
                  <input autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} onBlur={() => saveEdit(it.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(it.id); if (e.key === 'Escape') setEditId(null); }}
                    className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[15px] outline-none" />
                ) : (
                  <button onClick={() => { setEditId(it.id); setEditText(it.content); }} className="flex-1 min-w-0 text-left text-[15px] text-slate-800 font-medium break-words">{it.content}</button>
                )}
                {editId !== it.id && <GripVertical className="w-5 h-5 text-slate-300 shrink-0 touch-none cursor-grab" />}
                <button onClick={() => save(items.filter((x) => x.id !== it.id))} aria-label="Remove entry" className="p-1.5 text-slate-300 active:text-rose-500 shrink-0"><Trash2 className="w-4 h-4" /></button>
              </Reorder.Item>
            ))}
          </Reorder.Group>
        )}

        <div className="pt-1">
          {confirmDelete ? (
            <div className="flex gap-2">
              <button onClick={() => setConfirmDelete(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-[14px]">Keep it</button>
              <button onClick={async () => { await listService.deleteList(list.id); onClose(); }} className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-[14px]">Delete list</button>
            </div>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="w-full py-2 text-[13px] font-bold text-slate-400 active:text-rose-500">Delete this list</button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ListsPage({ lists, onAdd }: { lists: UserList[]; onAdd: () => void }) {
  const [query, setQuery] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  useBackLayer(detailId !== null, () => setDetailId(null));
  const totalEntries = useMemo(() => lists.reduce((n, l) => n + (l.items?.length || 0), 0), [lists]);
  const q = query.trim().toLowerCase();
  const visible = q ? lists.filter((l) => l.title.toLowerCase().includes(q) || (l.items || []).some((i) => i.content.toLowerCase().includes(q))) : lists;
  const detail = lists.find((l) => l.id === detailId) || null;
  const emojis = lists.slice(0, 5).map((l) => listEmoji(l.title));

  return (
    <div className="space-y-3 pb-4">
      <div className="bg-gradient-to-br from-violet-600 to-sky-600 text-white rounded-2xl p-4 shadow-sm flex items-center gap-3 relative overflow-hidden">
        <div className="absolute -right-2 -top-2 text-[64px] opacity-15 rotate-12 select-none pointer-events-none">{emojis[0] || '📝'}</div>
        <div className="flex-1 min-w-0 relative">
          <p className="text-[12px] font-bold text-white/70">Notes & collections</p>
          <p className="text-xl font-black leading-tight">{lists.length} list{lists.length === 1 ? '' : 's'}</p>
          <p className="text-[13px] text-white/85">{totalEntries} {totalEntries === 1 ? 'entry' : 'entries'} kept{emojis.length > 0 && <span className="ml-2 tracking-widest">{emojis.join(' ')}</span>}</p>
        </div>
        <button onClick={onAdd} className="relative bg-white text-violet-700 font-bold text-[14px] rounded-xl px-3.5 py-2.5 flex items-center gap-1 active:scale-95 transition">
          <Plus className="w-4 h-4" /> New
        </button>
      </div>

      {lists.length > 3 && (
        <div className="flex items-center gap-2 bg-white border border-slate-100 rounded-xl px-3 py-2.5">
          <Search className="w-4 h-4 text-slate-300" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search lists and entries" className="flex-1 bg-transparent outline-none text-[14px]" />
          {query && <button onClick={() => setQuery('')} aria-label="Clear"><X className="w-4 h-4 text-slate-400" /></button>}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-[34px]">📝</p>
          <p className="text-[15px] font-black text-slate-700 mt-1">{lists.length === 0 ? 'No lists yet' : 'Nothing matches'}</p>
          <p className="text-[13px] text-slate-400 mt-1">{lists.length === 0 ? 'Places to eat, books to read, gift ideas… keep it all here.' : 'Try a different word.'}</p>
          {lists.length === 0 && <button onClick={onAdd} className="mt-3 bg-slate-900 text-white font-bold text-[14px] rounded-xl px-4 py-2.5">Start a list</button>}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visible.map((l) => <ListCard key={l.id} list={l} onOpen={() => setDetailId(l.id)} />)}
        </div>
      )}

      <AnimatePresence>
        {detail && (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/50" onClick={() => setDetailId(null)} />
            <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }}
              className="relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl">
              <ListDetail key={detail.id} list={detail} onClose={() => setDetailId(null)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
