import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { deleteAccountAndData } from '../services/accountService';

interface Props {
  onClose: () => void;
  onDeleted: () => void;
}

export const DeleteAccountModal: React.FC<Props> = ({ onClose, onDeleted }) => {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDelete = confirmText.trim().toUpperCase() === 'DELETE' && !busy;

  const handleDelete = async () => {
    if (!canDelete) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccountAndData();
      onDeleted();
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (/cancel/i.test(msg) || /popup-closed/i.test(msg)) {
        setError('Deletion cancelled. Nothing was deleted.');
      } else {
        setError(msg || 'Could not delete the account. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2 text-rose-600">
            <AlertTriangle className="w-5 h-5" />
            <h2 className="text-lg font-bold">Delete account</h2>
          </div>
          <button onClick={onClose} disabled={busy} className="text-slate-400 hover:text-slate-700" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          This permanently deletes your account and <strong>all</strong> of your data (tasks, documents and scans,
          vehicles, meals, inventory, settings). It cannot be undone. You will be asked to sign in again to confirm.
        </p>

        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-500">Type DELETE to confirm</label>
          <input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            disabled={busy}
            autoCapitalize="characters"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-rose-400"
            placeholder="DELETE"
          />
        </div>

        {error && <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl p-3">{error}</p>}

        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 rounded-xl border border-slate-200 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={!canDelete}
            className="flex-1 rounded-xl bg-rose-600 py-3 text-sm font-bold text-white disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? 'Deleting…' : 'Delete forever'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
