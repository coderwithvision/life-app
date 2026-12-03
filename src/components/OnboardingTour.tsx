import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Check, CheckSquare, ChevronLeft, ChevronRight, Heart, Home, Menu, Sparkles, Wallet, X } from 'lucide-react';
import { Logo } from './Logo';

const SEEN_KEY = 'life.tour.v1';
export const tourSeen = (): boolean => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };

/* ---------- small animated scenes (pure CSS/SVG/motion, no video files) ---------- */

function WelcomeScene() {
  return (
    <div className="relative h-52 flex items-center justify-center">
      {[0, 1, 2].map(i => (
        <motion.span
          key={i}
          className="absolute rounded-full border-2 border-sky-300/60"
          initial={{ width: 80, height: 80, opacity: 0.7 }}
          animate={{ width: 220, height: 220, opacity: 0 }}
          transition={{ duration: 3, repeat: Infinity, delay: i, ease: 'easeOut' }}
        />
      ))}
      <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}>
        <Logo size={96} />
      </motion.div>
    </div>
  );
}

const TABS = [
  { id: 'today', label: 'Today', icon: Home, color: 'text-sky-500', title: 'Today', text: 'Your day on one screen: what is due, your habits, what you spent and ate.' },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, color: 'text-indigo-500', title: 'Tasks', text: 'Tasks by time range, Routines and Growth. Swipe the chips to switch.' },
  { id: 'money', label: 'Money', icon: Wallet, color: 'text-emerald-500', title: 'Money', text: 'Income and expenses, plus loan and SWP calculators.' },
  { id: 'life', label: 'Life', icon: Heart, color: 'text-rose-500', title: 'Life', text: 'Renewals, Nutrition, Vehicle, Inventory, Battery and Lists.' },
  { id: 'more', label: 'More', icon: Menu, color: 'text-slate-600', title: 'More', text: 'Settings, reminders on/off, log out. Turn modules on or off in Settings.' },
];

function TabsScene() {
  const [i, setI] = useState(0);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) return;
    const t = setInterval(() => setI(v => (v + 1) % TABS.length), 2200);
    return () => clearInterval(t);
  }, [touched]);
  const cur = TABS[i];
  return (
    <div className="h-52 flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center px-2">
        <AnimatePresence mode="wait">
          <motion.div key={cur.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }} className="text-center">
            <p className={`text-xl font-black ${cur.color}`}>{cur.title}</p>
            <p className="text-[14px] text-slate-500 mt-1 leading-snug">{cur.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm flex justify-around py-2">
        {TABS.map((t, idx) => {
          const Icon = t.icon;
          const on = idx === i;
          return (
            <button key={t.id} onClick={() => { setTouched(true); setI(idx); }} className="flex flex-col items-center gap-0.5 px-2">
              <motion.span animate={{ scale: on ? 1.2 : 1, y: on ? -3 : 0 }} className={on ? t.color : 'text-slate-300'}>
                <Icon className="w-6 h-6" />
              </motion.span>
              <span className={`text-[11px] font-bold ${on ? 'text-slate-800' : 'text-slate-400'}`}>{t.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[12px] text-slate-400 text-center mt-2">Tap a tab to try it</p>
    </div>
  );
}

function TodayScene() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep(s => (s + 1) % 5), 1100);
    return () => clearInterval(t);
  }, []);
  const done = Math.min(step, 3);
  const items = ['Call mom', 'Pay rent', 'Gym'];
  const r = 30, c = 2 * Math.PI * r;
  return (
    <div className="h-52 flex items-center">
      <div className="w-full bg-white border border-slate-100 rounded-2xl shadow p-3">
        <div className="flex items-center gap-3">
          <div className="relative w-[72px] h-[72px] shrink-0">
            <svg width="72" height="72" className="-rotate-90">
              <circle cx="36" cy="36" r={r} fill="none" stroke="#e2e8f0" strokeWidth="8" />
              <motion.circle cx="36" cy="36" r={r} fill="none" stroke="#0ea5e9" strokeWidth="8" strokeLinecap="round" strokeDasharray={c}
                animate={{ strokeDashoffset: c * (1 - done / 3) }} transition={{ duration: 0.5 }} />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-lg font-black text-slate-900">{done}/3</div>
          </div>
          <ul className="flex-1 space-y-1.5">
            {items.map((t, idx) => (
              <li key={t} className="flex items-center gap-2">
                <motion.span
                  animate={{ backgroundColor: idx < done ? '#10b981' : '#ffffff', borderColor: idx < done ? '#10b981' : '#e2e8f0' }}
                  className="w-6 h-6 rounded-full border-2 flex items-center justify-center"
                >
                  {idx < done && <Check className="w-3.5 h-3.5 text-white" strokeWidth={4} />}
                </motion.span>
                <span className={`text-[14px] font-semibold ${idx < done ? 'text-slate-300 line-through' : 'text-slate-800'}`}>{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex gap-2 mt-3">
          <span className="flex-1 bg-slate-50 rounded-xl p-2 text-[12px] text-slate-500 font-semibold">Spent today<br /><b className="text-slate-800 text-[14px]">₹420</b></span>
          <span className="flex-1 bg-slate-50 rounded-xl p-2 text-[12px] text-slate-500 font-semibold">Eaten today<br /><b className="text-slate-800 text-[14px]">1,240 kcal</b></span>
        </div>
      </div>
    </div>
  );
}

function QuickAddScene() {
  const phrase = 'Gym every mon wed fri 1h #Health';
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN(v => (v >= phrase.length + 14 ? 0 : v + 1)), 110);
    return () => clearInterval(t);
  }, []);
  const typed = phrase.slice(0, n);
  const chips = ['Every Mon, Wed, Fri', '1h', '#Health'];
  const showChips = n >= phrase.length;
  return (
    <div className="h-52 flex items-center">
      <div className="w-full bg-white border border-slate-100 rounded-2xl shadow p-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-500 ml-1" />
          <span className="flex-1 text-[14px] font-medium text-slate-800 min-h-[24px]">
            {typed}<span className="inline-block w-[2px] h-4 bg-sky-500 align-middle animate-pulse" />
          </span>
          <span className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center text-lg">↑</span>
        </div>
        <div className="flex flex-wrap gap-1.5 px-1 pt-2 min-h-[34px]">
          {showChips && chips.map((c, i) => (
            <motion.span key={c} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.18 }}
              className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">{c}</motion.span>
          ))}
        </div>
      </div>
    </div>
  );
}

function SwipeScene() {
  // 0 idle, 1 right (done), 2 idle, 3 left (snooze)
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPhase(p => (p + 1) % 4), 1400);
    return () => clearInterval(t);
  }, []);
  const x = phase === 1 ? 90 : phase === 3 ? -90 : 0;
  return (
    <div className="h-52 flex flex-col justify-center gap-3">
      <div className="relative rounded-2xl overflow-hidden">
        <div className={`absolute inset-0 flex items-center px-4 text-white font-bold text-[14px] justify-between transition-colors ${phase === 1 ? 'bg-emerald-500' : phase === 3 ? 'bg-amber-500' : 'bg-slate-100'}`}>
          <span className={phase === 1 ? '' : 'opacity-0'}>✓ Done</span>
          <span className={phase === 3 ? '' : 'opacity-0'}>Tomorrow →</span>
        </div>
        <motion.div animate={{ x }} transition={{ type: 'spring', stiffness: 160, damping: 18 }}
          className="relative bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-[15px] font-semibold text-slate-800 shadow-sm">
          Submit report
        </motion.div>
      </div>
      <div className="flex justify-between text-[13px] font-bold px-1">
        <span className="text-emerald-600">Swipe right = done</span>
        <span className="text-amber-600">Swipe left = snooze</span>
      </div>
    </div>
  );
}

function RenewScene() {
  const [d, setD] = useState(90);
  useEffect(() => {
    const t = setInterval(() => setD(v => (v <= 3 ? 90 : v - 3)), 90);
    return () => clearInterval(t);
  }, []);
  const tone = d > 60 ? '#10b981' : d > 30 ? '#f59e0b' : '#f43f5e';
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className="h-52 flex items-center justify-center relative">
      <div className="bg-white border border-slate-100 rounded-2xl shadow p-3.5 flex items-center gap-3.5 w-full">
        <div className="relative w-[80px] h-[80px] shrink-0">
          <svg width="80" height="80" className="-rotate-90">
            <circle cx="40" cy="40" r={r} fill="none" stroke="#e2e8f0" strokeWidth="8" />
            <circle cx="40" cy="40" r={r} fill="none" stroke={tone} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - d / 90)} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
            <span className="text-xl font-black" style={{ color: tone }}>{d}</span>
            <span className="text-[12px] text-slate-400 font-bold">days</span>
          </div>
        </div>
        <div>
          <p className="text-[12px] text-slate-400 font-bold">Insurance</p>
          <p className="text-[16px] font-black text-slate-900">Car policy</p>
          <p className="text-[12px] text-slate-500 font-semibold">Ring drains as expiry nears</p>
        </div>
      </div>
      <motion.div
        className="absolute -top-1 right-0 bg-slate-900 text-white rounded-xl px-3 py-2 text-[12px] font-semibold flex items-center gap-2 shadow-lg"
        animate={{ y: [-30, 0, 0, -30], opacity: [0, 1, 1, 0] }}
        transition={{ duration: 4, repeat: Infinity, times: [0, 0.15, 0.8, 1] }}
      >
        <Bell className="w-4 h-4 text-amber-300" /> Renew: Car policy · 7 days
      </motion.div>
    </div>
  );
}

function DoneScene() {
  return (
    <div className="h-52 flex items-center justify-center">
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 12 }}
        className="w-28 h-28 rounded-full bg-emerald-500 flex items-center justify-center shadow-lg">
        <Check className="w-14 h-14 text-white" strokeWidth={4} />
      </motion.div>
    </div>
  );
}

const SLIDES = [
  { title: 'Welcome to Life', text: 'Tasks, money, documents, food and more, in one calm place. A 30-second tour.', Scene: WelcomeScene },
  { title: 'Five tabs, everything inside', text: 'The bottom bar groups your modules. Chips under the title switch between modules in a group.', Scene: TabsScene },
  { title: 'Your day at a glance', text: 'Today shows what is due, your daily habits, spending and food. Tick things off right there.', Scene: TodayScene },
  { title: 'Add a task in one line', text: 'Type it the way you say it. Dates, repeats, time, priority and #category are understood on your phone.', Scene: QuickAddScene },
  { title: 'Swipe to act', text: 'Swipe a task right to finish it, left to push it to tomorrow.', Scene: SwipeScene },
  { title: 'Never miss a renewal', text: 'Documents get a countdown ring. You are reminded 30, 7 and 1 days before, and on the day.', Scene: RenewScene },
  { title: 'You are all set', text: 'Replay this tour any time: More → App tour, or in Settings.', Scene: DoneScene },
];

export default function OnboardingTour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const last = i === SLIDES.length - 1;
  const go = (n: number) => { if (n < 0 || n >= SLIDES.length) return; setDir(n > i ? 1 : -1); setI(n); };
  const finish = () => { markSeen(); onClose(); };
  const { Scene, title, text } = SLIDES[i];

  return (
    <div className="fixed inset-0 z-[100] bg-gradient-to-b from-sky-50 via-white to-slate-50 flex flex-col"
      style={{ paddingTop: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))', paddingBottom: 'var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))' }}>
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-[12px] font-bold text-slate-400">{i + 1} / {SLIDES.length}</span>
        <button onClick={finish} className="flex items-center gap-1 text-[13px] font-bold text-slate-500 px-2 py-1.5">
          {last ? 'Close' : 'Skip'} <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center px-6 overflow-hidden">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={i}
            custom={dir}
            initial={{ opacity: 0, x: 60 * dir }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -60 * dir }}
            transition={{ duration: 0.25 }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.3}
            onDragEnd={(_, info) => { if (info.offset.x < -70) go(i + 1); else if (info.offset.x > 70) go(i - 1); }}
            className="w-full max-w-sm"
          >
            <Scene />
            <h2 className="text-2xl font-black text-slate-900 text-center mt-5">{title}</h2>
            <p className="text-[15px] text-slate-500 text-center mt-2 leading-snug">{text}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="px-6 pb-5 pt-2">
        <div className="flex justify-center gap-1.5 mb-4">
          {SLIDES.map((_, idx) => (
            <button key={idx} aria-label={`Go to step ${idx + 1}`} onClick={() => go(idx)}
              className={`h-2 rounded-full transition-all ${idx === i ? 'w-6 bg-sky-500' : 'w-2 bg-slate-300'}`} />
          ))}
        </div>
        <div className="flex items-center gap-3 max-w-sm mx-auto">
          <button onClick={() => go(i - 1)} disabled={i === 0}
            className="w-12 h-12 rounded-2xl border border-slate-200 bg-white flex items-center justify-center disabled:opacity-30" aria-label="Back">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button onClick={last ? finish : () => go(i + 1)}
            className="flex-1 h-12 rounded-2xl bg-slate-900 text-white font-bold text-[15px] flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            {last ? 'Get started' : 'Next'} {!last && <ChevronRight className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
