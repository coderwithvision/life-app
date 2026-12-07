import React from 'react';
import UpdateStatus from './UpdateStatus';
import { Bell, ChevronRight, Sparkles, LogOut, Settings as SettingsIcon, Trash2 } from 'lucide-react';

interface Props {
  email?: string | null;
  onSettings: () => void;
  onReplayTour: () => void;
  remindersAvailable: boolean;
  remindersOn: boolean;
  onToggleReminders: (on: boolean) => void;
  onDeleteAccount: () => void;
  onLogout: () => void;
}

const Row = ({ icon, label, hint, onClick, danger }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void; danger?: boolean }) => (
  <button
    onClick={onClick}
    className="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50 border-b border-slate-100 last:border-b-0"
  >
    <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${danger ? 'bg-rose-50 text-rose-500' : 'bg-slate-100 text-slate-500'}`}>{icon}</span>
    <span className="flex-1 min-w-0">
      <span className={`block text-[14px] font-semibold ${danger ? 'text-rose-600' : 'text-slate-800'}`}>{label}</span>
      {hint && <span className="block text-[12px] text-slate-400">{hint}</span>}
    </span>
    <ChevronRight className="w-4 h-4 text-slate-300" />
  </button>
);

export default function MoreView({ email, onSettings, onReplayTour, remindersAvailable, remindersOn, onToggleReminders, onDeleteAccount, onLogout }: Props) {
  return (
    <div className="space-y-3">
      {email && (
        <div className="px-1 pt-1">
          <p className="text-[12px] font-semibold text-slate-400">Signed in as</p>
          <p className="text-[14px] font-bold text-slate-800 break-all">{email}</p>
        </div>
      )}
      <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
        <Row icon={<SettingsIcon className="w-4.5 h-4.5" />} label="Settings" hint="Modules, currency, categories" onClick={onSettings} />
        {remindersAvailable && (
          <div className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-slate-100">
            <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-slate-100 text-slate-500"><Bell className="w-4.5 h-4.5" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-[14px] font-semibold text-slate-800">Reminders</span>
              <span className="block text-[12px] text-slate-400">Due tasks, and documents 30, 7 and 1 days before they expire</span>
            </span>
            <button
              role="switch"
              aria-checked={remindersOn}
              onClick={() => onToggleReminders(!remindersOn)}
              className={`w-12 h-7 rounded-full p-0.5 transition-colors ${remindersOn ? 'bg-emerald-500' : 'bg-slate-300'}`}
            >
              <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${remindersOn ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        )}
        <Row icon={<Sparkles className="w-4.5 h-4.5" />} label="App tour" hint="Replay the intro to features and navigation" onClick={onReplayTour} />
      </div>
      <UpdateStatus />
      <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
        <Row icon={<LogOut className="w-4.5 h-4.5" />} label="Log out" onClick={onLogout} />
        <Row icon={<Trash2 className="w-4.5 h-4.5" />} label="Delete account and data" hint="Removes everything permanently" onClick={onDeleteAccount} danger />
      </div>
    </div>
  );
}
