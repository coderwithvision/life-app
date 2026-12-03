import React, { useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Upload, X } from 'lucide-react';
import { metaService } from '../services/dataService';
import { parseCategoryImport, MAX_CATEGORIES_PER_IMPORT } from '../utils/categoryImport';
import type { Tag } from '../types';

interface Props {
  tags: Tag[];
  onClose: () => void;
}

/** Add task categories (tags) in bulk, including ones that have no tasks yet. */
export default function CategoryImporter({ tags, onClose }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => parseCategoryImport(text, tags.map((t) => t.name)), [text, tags]);
  const newRows = rows.filter((r) => r.status === 'new');
  const skipped = rows.length - newRows.length;

  const readFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ''));
    reader.onerror = () => setError('Could not read that file.');
    reader.readAsText(file);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      let created = 0;
      for (const r of newRows) {
        await metaService.addTag(r.name, r.color, r.icon);
        created++;
      }
      setDone(created);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong while creating categories.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white shadow-2xl border border-slate-200 flex flex-col">
        <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
          <div>
            <h2 className="text-xs font-black tracking-widest uppercase">Import Categories</h2>
            <p className="text-[9px] text-slate-400 font-bold uppercase mt-0.5 tracking-wider">Add categories even if no task uses them yet</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 flex items-center justify-center border border-slate-700 hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {done !== null ? (
          <div className="p-6 space-y-4 text-center">
            <Check className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              {done} categor{done === 1 ? 'y' : 'ies'} added{skipped ? `, ${skipped} skipped (already exist)` : ''}.
            </p>
            <button onClick={onClose} className="bg-slate-900 text-white px-6 py-2 text-[10px] font-black uppercase tracking-wider">Done</button>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              One category per line, or separated by commas. Optionally add a colour and an icon name:
              <code className="block mt-1 bg-slate-50 border border-slate-200 p-2 text-[10px] whitespace-pre">{`Travel
Health, #f43f5e, Heart
Hobbies, Learning, Pets`}</code>
              Names you already have are skipped.
            </p>

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste your categories here"
              rows={6}
              className="w-full border border-slate-200 p-3 font-mono text-[11px] outline-none focus:border-slate-500 resize-none"
            />

            <div className="flex items-center justify-between">
              <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 text-[10px] font-black uppercase text-slate-600 border border-slate-300 px-3 py-1.5 hover:bg-slate-50">
                <Upload className="w-3.5 h-3.5" /> Load .csv / .txt
              </button>
              <input ref={fileRef} type="file" accept=".csv,.tsv,.txt" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} />
              {rows.length >= MAX_CATEGORIES_PER_IMPORT && (
                <span className="text-[10px] text-amber-600 font-bold">Only the first {MAX_CATEGORIES_PER_IMPORT} are used</span>
              )}
            </div>

            {rows.length > 0 && (
              <div className="border border-slate-200 max-h-48 overflow-y-auto divide-y divide-slate-100">
                {rows.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                    <span className={`flex-1 font-bold truncate ${r.status === 'new' ? 'text-slate-800' : 'text-slate-400 line-through'}`}>{r.name}</span>
                    <span className="text-[9px] uppercase font-black text-slate-400">
                      {r.status === 'new' ? 'new' : 'already there'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {error && <p className="text-xs text-rose-600 font-bold">{error}</p>}

            <button
              type="button"
              disabled={busy || newRows.length === 0}
              onClick={create}
              className={`w-full py-2.5 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-2 ${newRows.length && !busy ? 'bg-slate-900 text-white hover:bg-slate-800' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {newRows.length ? `Add ${newRows.length} categor${newRows.length === 1 ? 'y' : 'ies'}` : 'Nothing new to add'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
