import React, { useState, useEffect, useMemo } from 'react';
import { useBackLayer } from '../utils/backNav';
import { takeIntent } from '../utils/todayIntent';
import { motion, AnimatePresence } from 'motion/react';
import {
  Flame,
  Plus,
  Clock,
  Utensils,
  Trash2,
  Edit2,
  Search,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronUp,
  Info,
  Calendar,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Apple,
  ShieldCheck,
  Pill,
  Activity
} from 'lucide-react';
import { Meal } from '../types';
import { caloriesService } from '../services/caloriesService';
import { auth } from '../firebase';
import { format, isSameDay, subDays, addDays } from 'date-fns';
import { AiBandwidthWidget } from './AiBandwidthWidget';

// Indian Population Normalized Daily Intake Reference Values (ICMR / NIN / FDA 2000 kcal baseline)
const RDA_INDIAN_POPULATION: Record<
  string,
  { target: number; unit: string; name: string; category: 'macro' | 'vitamin' | 'mineral' }
> = {
  // Macronutrients
  calories: { target: 2000, unit: 'kcal', name: 'Calories (Energy)', category: 'macro' },
  protein: { target: 60, unit: 'g', name: 'Protein', category: 'macro' },
  carbs: { target: 275, unit: 'g', name: 'Carbohydrates', category: 'macro' },
  fat: { target: 60, unit: 'g', name: 'Total Fat', category: 'macro' },
  saturatedFat: { target: 20, unit: 'g', name: 'Saturated Fat', category: 'macro' },
  transFat: { target: 2, unit: 'g', name: 'Trans Fat', category: 'macro' },
  fiber: { target: 30, unit: 'g', name: 'Dietary Fiber', category: 'macro' },
  sugar: { target: 25, unit: 'g', name: 'Added Sugar', category: 'macro' },
  cholesterol: { target: 300, unit: 'mg', name: 'Cholesterol', category: 'macro' },

  // Vitamins
  vitaminA: { target: 1000, unit: 'mcg', name: 'Vitamin A', category: 'vitamin' },
  vitaminB1: { target: 1.4, unit: 'mg', name: 'Vitamin B1 (Thiamine)', category: 'vitamin' },
  vitaminB2: { target: 1.6, unit: 'mg', name: 'Vitamin B2 (Riboflavin)', category: 'vitamin' },
  vitaminB3: { target: 18, unit: 'mg', name: 'Vitamin B3 (Niacin)', category: 'vitamin' },
  vitaminB5: { target: 5, unit: 'mg', name: 'Vitamin B5 (Pantothenic Acid)', category: 'vitamin' },
  vitaminB6: { target: 2.0, unit: 'mg', name: 'Vitamin B6 (Pyridoxine)', category: 'vitamin' },
  vitaminB7: { target: 30, unit: 'mcg', name: 'Vitamin B7 (Biotin)', category: 'vitamin' },
  vitaminB9: { target: 300, unit: 'mcg', name: 'Vitamin B9 (Folate)', category: 'vitamin' },
  vitaminB12: { target: 2.2, unit: 'mcg', name: 'Vitamin B12 (Cobalamin)', category: 'vitamin' },
  vitaminC: { target: 80, unit: 'mg', name: 'Vitamin C', category: 'vitamin' },
  vitaminD: { target: 15, unit: 'mcg', name: 'Vitamin D', category: 'vitamin' },
  vitaminE: { target: 10, unit: 'mg', name: 'Vitamin E', category: 'vitamin' },
  vitaminK: { target: 55, unit: 'mcg', name: 'Vitamin K', category: 'vitamin' },

  // Minerals & Trace Elements
  calcium: { target: 1000, unit: 'mg', name: 'Calcium', category: 'mineral' },
  iron: { target: 19, unit: 'mg', name: 'Iron', category: 'mineral' },
  magnesium: { target: 440, unit: 'mg', name: 'Magnesium', category: 'mineral' },
  potassium: { target: 3500, unit: 'mg', name: 'Potassium', category: 'mineral' },
  sodium: { target: 2000, unit: 'mg', name: 'Sodium', category: 'mineral' },
  zinc: { target: 12, unit: 'mg', name: 'Zinc', category: 'mineral' },
  phosphorus: { target: 1000, unit: 'mg', name: 'Phosphorus', category: 'mineral' },
  copper: { target: 1.7, unit: 'mg', name: 'Copper', category: 'mineral' },
  manganese: { target: 4, unit: 'mg', name: 'Manganese', category: 'mineral' },
  selenium: { target: 40, unit: 'mcg', name: 'Selenium', category: 'mineral' }
};

import { recentDistinctMeals, popularMeals, copyMealForNow } from '../utils/mealLogic';

export function CalorieTab() {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(() => takeIntent('add-meal') !== null); // the + on the Today screen opens the form straight away
  const [editingMeal, setEditingMeal] = useState<Meal | null>(null);
  useBackLayer(showAddModal, () => { setShowAddModal(false); setEditingMeal(null); });

  // Selected date for daily nutrition chart (Defaults to Today)
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [showDetails, setShowDetails] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [eatAgainTab, setEatAgainTab] = useState<'recent' | 'popular'>('recent');
  const [visibleMeals, setVisibleMeals] = useState(15);
  const [relogBusy, setRelogBusy] = useState<string | null>(null);
  const [activeNutrientTab, setActiveNutrientTab] = useState<'all' | 'macro' | 'vitamin' | 'mineral'>('all');

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const unsub = caloriesService.subscribeMeals(user.uid, (items) => {
      setMeals(items);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  const safeMealDate = (m: Meal): Date => {
    if (!m.dateTime) return new Date();
    if (m.dateTime.toDate && typeof m.dateTime.toDate === 'function') {
      return m.dateTime.toDate();
    }
    if (m.dateTime.seconds) {
      return new Date(m.dateTime.seconds * 1000);
    }
    return new Date(m.dateTime);
  };

  // Filter meals for selected day
  const dayMeals = useMemo(() => {
    return meals.filter((m) => isSameDay(safeMealDate(m), selectedDate));
  }, [meals, selectedDate]);

  // Aggregate consumed daily nutrients across all properties
  const dailyTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    Object.keys(RDA_INDIAN_POPULATION).forEach((key) => {
      totals[key] = 0;
    });

    dayMeals.forEach((m) => {
      Object.keys(RDA_INDIAN_POPULATION).forEach((key) => {
        totals[key] += (m as any)[key] || 0;
      });
    });

    return totals;
  }, [dayMeals]);

  const filteredMeals = useMemo(() => {
    return meals.filter(
      (m) =>
        m.mealName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.description && m.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (m.notes && m.notes.toLowerCase().includes(searchQuery.toLowerCase()))
    );
  }, [meals, searchQuery]);

  const recentMeals = useMemo(() => recentDistinctMeals(meals, 10), [meals]);
  const popular = useMemo(() => popularMeals(meals, 10), [meals]);
  const eatAgainList = eatAgainTab === 'recent' ? recentMeals.map(m => ({ meal: m, count: 0 })) : popular;
  const isSelectedToday = isSameDay(selectedDate, new Date());

  // Last 7 days ending today: calories per day (tap a bar to jump to that day)
  const weekStrip = useMemo(() => {
    const t = new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const d = subDays(t, 6 - i);
      const kcal = meals.filter(m => isSameDay(safeMealDate(m), d)).reduce((a, m) => a + (m.calories || 0), 0);
      return { d, kcal };
    });
  }, [meals]);
  const loggedDays = weekStrip.filter(x => x.kcal > 0).length;

  return (
    <div className="space-y-3 pb-8">
      {/* Day picker + log button */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center bg-white border border-slate-100 rounded-2xl shadow-sm">
          <button onClick={() => setSelectedDate((prev) => subDays(prev, 1))} className="p-2.5 text-slate-500 active:bg-slate-50 rounded-l-2xl" aria-label="Previous day">
            <ChevronLeft size={18} />
          </button>
          <button onClick={() => setSelectedDate(new Date())} className="px-2 text-[14px] font-bold text-slate-800 min-w-[8.5rem] text-center">
            {isSelectedToday ? 'Today' : format(selectedDate, 'EEE, d MMM')}
          </button>
          <button onClick={() => setSelectedDate((prev) => addDays(prev, 1))} className="p-2.5 text-slate-500 active:bg-slate-50 rounded-r-2xl" aria-label="Next day">
            <ChevronRight size={18} />
          </button>
        </div>
        <button
          onClick={() => { setEditingMeal(null); setShowAddModal(true); }}
          className="bg-slate-900 text-white font-bold px-4 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition"
        >
          <Sparkles size={16} className="text-emerald-300" /> Log meal
        </button>
      </div>

      {/* Week strip: tap a day */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm px-3 pt-3 pb-2">
        <div className="flex items-end justify-between gap-1.5 h-14">
          {weekStrip.map(({ d, kcal }) => {
            const on = isSameDay(d, selectedDate);
            const h = kcal === 0 ? 4 : Math.max(8, Math.min(100, (kcal / RDA_INDIAN_POPULATION.calories.target) * 100));
            const over = kcal > RDA_INDIAN_POPULATION.calories.target;
            return (
              <button key={d.toISOString()} onClick={() => setSelectedDate(d)} aria-label={format(d, 'EEEE d MMM')} className="flex-1 h-full flex items-end justify-center">
                <span className={`w-full max-w-[1.75rem] rounded-md transition-all ${kcal === 0 ? 'bg-slate-100' : over ? 'bg-orange-400' : on ? 'bg-emerald-500' : 'bg-emerald-200'} ${on ? 'ring-2 ring-slate-900/80 ring-offset-1' : ''}`} style={{ height: `${h}%` }} />
              </button>
            );
          })}
        </div>
        <div className="flex justify-between gap-1.5 mt-1">
          {weekStrip.map(({ d }) => (
            <span key={d.toISOString()} className={`flex-1 text-center text-[12px] font-bold ${isSameDay(d, selectedDate) ? 'text-slate-900' : 'text-slate-400'}`}>{format(d, 'EEEEE')}</span>
          ))}
        </div>
        <p className="text-[12px] text-slate-400 font-semibold text-center mt-0.5">
          {loggedDays === 7 ? 'Logged all 7 days — brilliant!' : `Logged ${loggedDays} of the last 7 days`}
        </p>
      </div>

      {/* Today at a glance: calories ring + 4 key nutrients */}
      {(() => {
        const kcal = dailyTotals.calories || 0;
        const target = RDA_INDIAN_POPULATION.calories.target;
        const pct = Math.min(1, kcal / target);
        const size = 112, stroke = 12, r = (size - stroke) / 2, circ = 2 * Math.PI * r;
        const over = kcal > target;
        const bars: { key: string; label: string; color: string }[] = [
          { key: 'protein', label: 'Protein', color: 'bg-indigo-500' },
          { key: 'carbs', label: 'Carbs', color: 'bg-sky-500' },
          { key: 'fat', label: 'Fat', color: 'bg-rose-500' },
          { key: 'fiber', label: 'Fibre', color: 'bg-emerald-500' },
        ];
        return (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0" style={{ width: size, height: size }}>
                <svg width={size} height={size} className="-rotate-90">
                  <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
                  <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
                    stroke={over ? '#f97316' : '#10b981'} strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)}
                    style={{ transition: 'stroke-dashoffset .6s ease' }} />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                  <span className="text-2xl font-black text-slate-900">{Math.round(kcal)}</span>
                  <span className="text-[12px] font-semibold text-slate-400 mt-1">
                    {over ? `${Math.round(kcal - target)} over` : `${Math.round(target - kcal)} left`}
                  </span>
                </div>
              </div>
              <div className="flex-1 min-w-0 space-y-2.5">
                {bars.map(({ key, label, color }) => {
                  const info = RDA_INDIAN_POPULATION[key];
                  const val = dailyTotals[key] || 0;
                  return (
                    <div key={key}>
                      <div className="flex items-baseline justify-between text-[13px]">
                        <span className="font-bold text-slate-700">{label}</span>
                        <span className="font-semibold text-slate-500 tabular-nums">
                          {Math.round(val)}<span className="text-slate-300"> / {info.target} g</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-1">
                        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, (val / info.target) * 100)}%`, transition: 'width .5s ease' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
              <span className="text-[12px] text-slate-400 font-semibold">
                {dayMeals.length} meal{dayMeals.length === 1 ? '' : 's'} logged · targets based on 2,000 kcal
              </span>
              <button onClick={() => setShowDetails(v => !v)} className="text-[13px] font-bold text-sky-600 flex items-center gap-0.5">
                {showDetails ? 'Hide details' : 'Vitamins & minerals'} <ChevronRight size={14} className={`transition-transform ${showDetails ? 'rotate-90' : ''}`} />
              </button>
            </div>
          </div>
        );
      })()}

      {/* One-tap re-log: recent 10 or most popular 10 */}
      {meals.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[13px] font-extrabold text-slate-800">Eat again</p>
            <div className="flex bg-slate-100 rounded-full p-0.5">
              {(['recent', 'popular'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setEatAgainTab(t)}
                  className={`px-3 py-1 rounded-full text-[12px] font-bold transition-colors ${eatAgainTab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                >
                  {t === 'recent' ? 'Recent' : 'Popular'}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
            {eatAgainList.map(({ meal: m, count }, i) => (
              <button
                key={m.id}
                disabled={relogBusy === m.id}
                onClick={async () => {
                  setRelogBusy(m.id);
                  try { await caloriesService.addMeal(copyMealForNow(m, isSelectedToday ? new Date() : new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate(), 12, 0))); }
                  finally { setRelogBusy(null); }
                }}
                className="shrink-0 bg-white border border-slate-100 shadow-sm rounded-2xl px-3.5 py-2.5 text-left active:scale-95 transition disabled:opacity-50"
              >
                <span className="flex items-center gap-1.5 max-w-[10.5rem]">
                  {eatAgainTab === 'popular' && <span className="text-[12px] font-black text-amber-500">#{i + 1}</span>}
                  <span className="text-[13px] font-bold text-slate-800 truncate">{m.mealName}</span>
                </span>
                <span className="block text-[12px] text-slate-400 font-semibold">
                  {Math.round(m.calories || 0)} kcal{eatAgainTab === 'popular' ? ` · eaten ${count}×` : ' · tap to add'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Details: full vitamin & mineral chart */}
      {showDetails && (
      <div className="bg-white rounded-2xl sm:rounded-3xl p-3 sm:p-5 border border-slate-200/90 shadow-sm space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-2.5 sm:pb-3 border-slate-100">
          <div>
            <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
              <TrendingUp size={15} className="text-emerald-600" />
              <span>Full Nutrient & Vitamin Daily Intake vs %DV</span>
            </h3>
            <p className="text-[10px] sm:text-[11px] font-medium text-slate-500">
              Normalized for ICMR-NIN & FDA Daily Values (2,000 kcal baseline)
            </p>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-0.5 sm:p-1 rounded-xl self-start flex-wrap">
            <button
              onClick={() => setActiveNutrientTab('all')}
              className={`px-2 sm:px-2.5 py-1 text-[9.5px] sm:text-[10px] font-extrabold rounded-lg transition-all ${
                activeNutrientTab === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              All ({Object.keys(RDA_INDIAN_POPULATION).length})
            </button>
            <button
              onClick={() => setActiveNutrientTab('macro')}
              className={`px-2 sm:px-2.5 py-1 text-[9.5px] sm:text-[10px] font-extrabold rounded-lg transition-all ${
                activeNutrientTab === 'macro'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Macros
            </button>
            <button
              onClick={() => setActiveNutrientTab('vitamin')}
              className={`px-2 sm:px-2.5 py-1 text-[9.5px] sm:text-[10px] font-extrabold rounded-lg transition-all ${
                activeNutrientTab === 'vitamin'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Vitamins
            </button>
            <button
              onClick={() => setActiveNutrientTab('mineral')}
              className={`px-2 sm:px-2.5 py-1 text-[9.5px] sm:text-[10px] font-extrabold rounded-lg transition-all ${
                activeNutrientTab === 'mineral'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Minerals & Micro
            </button>
          </div>
        </div>

        {/* Nutritional Progress Bars Grid - Compressed Space-Saving Layout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-0.5">
          {Object.entries(RDA_INDIAN_POPULATION)
            .filter(([_, info]) => activeNutrientTab === 'all' || info.category === activeNutrientTab)
            .map(([key, info]) => {
              const consumed = dailyTotals[key] || 0;
              const percent = Math.min(Math.round((consumed / info.target) * 100), 250);
              const isOverTarget = consumed > info.target;
              const isWarningExcess =
                (key === 'sodium' || key === 'sugar' || key === 'saturatedFat' || key === 'transFat' || key === 'cholesterol') &&
                isOverTarget;

              let barColor = 'bg-emerald-500';
              let badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';

              if (info.category === 'vitamin') {
                barColor = 'bg-purple-500';
                badgeColor = 'bg-purple-50 text-purple-700 border-purple-200';
              } else if (info.category === 'mineral') {
                barColor = 'bg-teal-500';
                badgeColor = 'bg-teal-50 text-teal-700 border-teal-200';
              } else if (key === 'calories') {
                barColor = 'bg-amber-500';
                badgeColor = 'bg-amber-50 text-amber-700 border-amber-200';
              } else if (key === 'protein') {
                barColor = 'bg-indigo-500';
                badgeColor = 'bg-indigo-50 text-indigo-700 border-indigo-200';
              } else if (key === 'carbs') {
                barColor = 'bg-sky-500';
                badgeColor = 'bg-sky-50 text-sky-700 border-sky-200';
              } else if (key === 'fat') {
                barColor = 'bg-rose-500';
                badgeColor = 'bg-rose-50 text-rose-700 border-rose-200';
              }

              if (isWarningExcess) {
                barColor = 'bg-rose-600';
                badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
              }

              return (
                <div
                  key={key}
                  className="bg-slate-50/90 p-2 sm:p-2.5 rounded-xl border border-slate-200/70 hover:border-slate-300 transition-colors space-y-1.5"
                >
                  {/* Top Line: Name + Category & %DV badge */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11.5px] font-black text-slate-800 truncate">{info.name}</span>
                      <span className="text-[8.5px] font-bold text-slate-400 capitalize shrink-0">
                        ({info.category === 'macro' ? 'Macro' : info.category})
                      </span>
                    </div>

                    <span className={`text-[9.5px] font-black px-1.5 py-0.2 rounded-md border shrink-0 ${badgeColor}`}>
                      {percent}% DV
                    </span>
                  </div>

                  {/* Middle Line: Consumed vs RDA Target */}
                  <div className="flex items-baseline justify-between text-[10.5px] font-extrabold text-slate-700 tabular-nums">
                    <span>
                      {consumed.toLocaleString(undefined, { maximumFractionDigits: 1 })} {info.unit}{' '}
                      <span className="text-[8.5px] font-normal text-slate-400">eaten</span>
                    </span>
                    <span className="text-[9px] font-bold text-slate-400">
                      RDA: {info.target.toLocaleString()} {info.unit}
                    </span>
                  </div>

                  {/* Bottom Line: Slim Progress Bar */}
                  <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(percent, 100)}%` }}
                      transition={{ duration: 0.5, ease: 'easeOut' }}
                      className={`h-full rounded-full ${barColor}`}
                    />
                  </div>
                </div>
              );
            })}
        </div>
      </div>
      )}

      {/* This day's meals */}
      <div className="flex items-center justify-between pt-1">
        <h3 className="text-[15px] font-black text-slate-900">{isSelectedToday ? "Today's meals" : `Meals on ${format(selectedDate, 'd MMM')}`}</h3>
        <span className="text-[12px] font-semibold text-slate-400">{dayMeals.length} logged</span>
      </div>
      {loading ? (
        <div className="p-6 text-center text-slate-400 text-[13px] font-semibold">Loading meals…</div>
      ) : dayMeals.length === 0 ? (
        <button onClick={() => { setEditingMeal(null); setShowAddModal(true); }}
          className="w-full bg-white border border-dashed border-slate-200 rounded-2xl py-6 text-center active:bg-slate-50">
          <Utensils className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-[14px] font-black text-slate-700 mt-1">Nothing logged {isSelectedToday ? 'yet today' : 'this day'}</p>
          <p className="text-[12px] text-slate-400">Tap to describe a meal. Calories and nutrients are worked out for you.</p>
        </button>
      ) : (
        <div className="space-y-2">
          {[...dayMeals].sort((x, y) => safeMealDate(x).getTime() - safeMealDate(y).getTime()).map((meal) => (
            <MealCard
              key={meal.id}
              meal={meal}
              safeMealDate={safeMealDate}
              onEdit={() => { setEditingMeal(meal); setShowAddModal(true); }}
              onDelete={async () => { if (confirm(`Delete "${meal.mealName}"?`)) await caloriesService.deleteMeal(meal.id); }}
            />
          ))}
        </div>
      )}

      {/* Older meals, tucked away */}
      {!loading && meals.length > dayMeals.length && (
        <div className="pt-1">
          <button onClick={() => setShowHistory(v => !v)} className="w-full flex items-center justify-between bg-white border border-slate-100 rounded-2xl px-3.5 py-3 shadow-sm active:bg-slate-50">
            <span className="text-[14px] font-bold text-slate-800">Meal history <span className="text-slate-400 font-semibold">· {meals.length - dayMeals.length} older</span></span>
            <ChevronDown size={18} className={`text-slate-400 transition-transform ${showHistory ? 'rotate-180' : ''}`} />
          </button>
          {showHistory && (
            <div className="mt-2 space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-3 text-slate-400 w-4 h-4" />
                <input type="text" placeholder="Search meals…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-[14px] font-semibold outline-none focus:border-slate-900" />
              </div>
              {filteredMeals.filter(m => !isSameDay(safeMealDate(m), selectedDate)).slice(0, visibleMeals).map((meal) => (
                <div key={meal.id}>
                  <MealCard
                    meal={meal}
                    safeMealDate={safeMealDate}
                    onEdit={() => { setEditingMeal(meal); setShowAddModal(true); }}
                    onDelete={async () => { if (confirm(`Delete "${meal.mealName}"?`)) await caloriesService.deleteMeal(meal.id); }}
                  />
                  <p className="text-[12px] text-slate-400 font-semibold px-1 pt-0.5">{format(safeMealDate(meal), 'EEE, d MMM yyyy')}</p>
                </div>
              ))}
              {filteredMeals.filter(m => !isSameDay(safeMealDate(m), selectedDate)).length > visibleMeals && (
                <button onClick={() => setVisibleMeals(v => v + 15)} className="w-full py-3 text-[13px] font-bold text-sky-600 bg-white border border-slate-100 rounded-2xl">
                  Show more
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Meal Form Modal */}
      <AnimatePresence>
        {showAddModal && (
          <MealFormModal
            meal={editingMeal}
            onClose={() => {
              setShowAddModal(false);
              setEditingMeal(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function MealCard({
  meal,
  safeMealDate,
  onEdit,
  onDelete
}: {
  key?: string | number;
  meal: Meal;
  safeMealDate: (m: Meal) => Date;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'macros' | 'vitamins' | 'minerals'>('macros');

  const mealDate = safeMealDate(meal);
  const formattedDate = format(mealDate, 'EEEE, MMM d, yyyy');
  const formattedTime = format(mealDate, 'h:mm a');

  return (
    <motion.div layout className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <button type="button" onClick={() => setExpanded(!expanded)} className="w-full flex items-center gap-3 p-3 text-left active:bg-slate-50">
        <span className="w-11 shrink-0 text-center">
          <span className="block text-[13px] font-black text-slate-800 leading-tight">{format(mealDate, 'h:mm')}</span>
          <span className="block text-[12px] font-semibold text-slate-400 leading-tight">{format(mealDate, 'a').toLowerCase()}</span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-black text-slate-900 truncate">{meal.mealName}</span>
          <span className="block text-[12px] font-semibold text-slate-400 truncate">
            P {Math.round(meal.protein ?? 0)} · C {Math.round(meal.carbs ?? 0)} · F {Math.round(meal.fat ?? 0)} g
          </span>
        </span>
        <span className="text-right shrink-0">
          <span className="block text-[17px] font-black text-emerald-600 leading-tight tabular-nums">{Math.round(meal.calories || 0)}</span>
          <span className="block text-[12px] font-semibold text-slate-400 leading-tight">kcal</span>
        </span>
        {expanded ? <ChevronUp size={18} className="text-slate-300 shrink-0" /> : <ChevronDown size={18} className="text-slate-300 shrink-0" />}
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-2.5 border-t border-slate-50 pt-2.5">
          <p className="text-[12px] font-semibold text-slate-400">{formattedDate}</p>
          {meal.description && meal.description !== meal.mealName && (
            <p className="text-[14px] text-slate-600 bg-slate-50 p-2.5 rounded-xl">"{meal.description}"</p>
          )}
          <div className="flex gap-2">
            <button onClick={onEdit} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95"><Edit2 size={14} /> Edit</button>
            <button onClick={onDelete} className="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 active:scale-95" aria-label="Delete meal"><Trash2 size={15} /></button>
          </div>
        </div>
      )}

      {/* Expandable Full Nutrients (Macros, Vitamins, Minerals) & AI Insight */}
      {expanded && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="bg-slate-50/90 p-3 mx-3 mb-3 rounded-2xl border border-slate-200 space-y-3 text-xs"
        >
          {/* Sub Tab Switcher */}
          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
            <button
              onClick={() => setActiveSubTab('macros')}
              className={`flex-1 py-1 text-[10px] font-bold rounded-lg transition-all ${
                activeSubTab === 'macros' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Macronutrients
            </button>
            <button
              onClick={() => setActiveSubTab('vitamins')}
              className={`flex-1 py-1 text-[10px] font-bold rounded-lg transition-all ${
                activeSubTab === 'vitamins' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Vitamins
            </button>
            <button
              onClick={() => setActiveSubTab('minerals')}
              className={`flex-1 py-1 text-[10px] font-bold rounded-lg transition-all ${
                activeSubTab === 'minerals' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Minerals & Micro
            </button>
          </div>

          {/* Sub Tab Content */}
          {activeSubTab === 'macros' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-medium text-slate-700 bg-white p-3 rounded-xl border border-slate-200/80">
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Protein</span>
                <span className="font-bold">{meal.protein ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Carbohydrates</span>
                <span className="font-bold">{meal.carbs ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Total Fat</span>
                <span className="font-bold">{meal.fat ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Saturated Fat</span>
                <span className="font-bold">{meal.saturatedFat ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Trans Fat</span>
                <span className="font-bold">{meal.transFat ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Dietary Fiber</span>
                <span className="font-bold">{meal.fiber ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Added Sugar</span>
                <span className="font-bold">{meal.sugar ?? 0} g</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Cholesterol</span>
                <span className="font-bold">{meal.cholesterol ?? 0} mg</span>
              </div>
            </div>
          )}

          {activeSubTab === 'vitamins' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-medium text-slate-700 bg-white p-3 rounded-xl border border-slate-200/80">
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit A</span>
                <span className="font-bold">{meal.vitaminA ?? 0} mcg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B1 (Thiamine)</span>
                <span className="font-bold">{meal.vitaminB1 ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B2 (Riboflavin)</span>
                <span className="font-bold">{meal.vitaminB2 ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B3 (Niacin)</span>
                <span className="font-bold">{meal.vitaminB3 ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B5</span>
                <span className="font-bold">{meal.vitaminB5 ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B6</span>
                <span className="font-bold">{meal.vitaminB6 ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B7 (Biotin)</span>
                <span className="font-bold">{meal.vitaminB7 ?? 0} mcg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B9 (Folate)</span>
                <span className="font-bold">{meal.vitaminB9 ?? 0} mcg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit B12</span>
                <span className="font-bold">{meal.vitaminB12 ?? 0} mcg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit C</span>
                <span className="font-bold">{meal.vitaminC ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit D</span>
                <span className="font-bold">{meal.vitaminD ?? 0} mcg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit E</span>
                <span className="font-bold">{meal.vitaminE ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Vit K</span>
                <span className="font-bold">{meal.vitaminK ?? 0} mcg</span>
              </div>
            </div>
          )}

          {activeSubTab === 'minerals' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-medium text-slate-700 bg-white p-3 rounded-xl border border-slate-200/80">
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Calcium</span>
                <span className="font-bold">{meal.calcium ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Iron</span>
                <span className="font-bold">{meal.iron ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Magnesium</span>
                <span className="font-bold">{meal.magnesium ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Potassium</span>
                <span className="font-bold">{meal.potassium ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Sodium</span>
                <span className="font-bold">{meal.sodium ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Zinc</span>
                <span className="font-bold">{meal.zinc ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Phosphorus</span>
                <span className="font-bold">{meal.phosphorus ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Copper</span>
                <span className="font-bold">{meal.copper ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Manganese</span>
                <span className="font-bold">{meal.manganese ?? 0} mg</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase font-bold">Selenium</span>
                <span className="font-bold">{meal.selenium ?? 0} mcg</span>
              </div>
            </div>
          )}

          {meal.calorieBreakdown && (
            <p className="text-[11px] text-emerald-900 bg-emerald-50/80 border border-emerald-200 p-2 rounded-lg font-medium leading-relaxed">
              ✨ <strong>AI Clinical Insight:</strong> {meal.calorieBreakdown}
            </p>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}

// Single Input Meal Form Modal
function MealFormModal({
  meal,
  onClose
}: {
  meal: Meal | null;
  onClose: () => void;
}) {
  const [description, setDescription] = useState(
    meal?.description || meal?.mealName || ''
  );
  const [dateTimeStr, setDateTimeStr] = useState(() => {
    if (meal?.dateTime) {
      const d = meal.dateTime.toDate ? meal.dateTime.toDate() : new Date(meal.dateTime);
      return format(d, "yyyy-MM-dd'T'HH:mm");
    }
    return format(new Date(), "yyyy-MM-dd'T'HH:mm");
  });

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Computed / Analyzed result state
  const [analyzedData, setAnalyzedData] = useState<any>(
    meal
      ? {
          mealTitle: meal.mealName,
          calories: meal.calories,
          protein: meal.protein || 0,
          carbs: meal.carbs || 0,
          fat: meal.fat || 0,
          saturatedFat: meal.saturatedFat || 0,
          transFat: meal.transFat || 0,
          fiber: meal.fiber || 0,
          sugar: meal.sugar || 0,
          cholesterol: meal.cholesterol || 0,
          vitaminA: meal.vitaminA || 0,
          vitaminB1: meal.vitaminB1 || 0,
          vitaminB2: meal.vitaminB2 || 0,
          vitaminB3: meal.vitaminB3 || 0,
          vitaminB5: meal.vitaminB5 || 0,
          vitaminB6: meal.vitaminB6 || 0,
          vitaminB7: meal.vitaminB7 || 0,
          vitaminB9: meal.vitaminB9 || 0,
          vitaminB12: meal.vitaminB12 || 0,
          vitaminC: meal.vitaminC || 0,
          vitaminD: meal.vitaminD || 0,
          vitaminE: meal.vitaminE || 0,
          vitaminK: meal.vitaminK || 0,
          calcium: meal.calcium || 0,
          iron: meal.iron || 0,
          magnesium: meal.magnesium || 0,
          potassium: meal.potassium || 0,
          sodium: meal.sodium || 0,
          zinc: meal.zinc || 0,
          phosphorus: meal.phosphorus || 0,
          copper: meal.copper || 0,
          manganese: meal.manganese || 0,
          selenium: meal.selenium || 0,
          summary: meal.calorieBreakdown || ''
        }
      : null
  );

  const handleAnalyze = async () => {
    if (!description.trim()) {
      setError('Please enter a description of what you ate.');
      return;
    }
    setError(null);
    setIsAnalyzing(true);

    try {
      const result = await caloriesService.analyzeNutritionWithAI(description.trim());
      setAnalyzedData(result);
    } catch (err: any) {
      console.error('Nutrition analysis error:', err);
      setError(err?.message || 'Failed to analyze nutrition with AI');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setError('Please enter a description of what you ate.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let finalNutrition = analyzedData;

      // If not analyzed yet, run AI analysis before saving
      if (!finalNutrition) {
        finalNutrition = await caloriesService.analyzeNutritionWithAI(description.trim());
      }

      const parsedDate = new Date(dateTimeStr);

      const data: Omit<Meal, 'createdAt' | 'userId' | 'id'> = {
        mealName: finalNutrition.mealTitle || description.trim().slice(0, 40),
        description: description.trim(),
        calories: finalNutrition.calories || 0,
        protein: finalNutrition.protein || 0,
        carbs: finalNutrition.carbs || 0,
        fat: finalNutrition.fat || 0,
        saturatedFat: finalNutrition.saturatedFat || 0,
        transFat: finalNutrition.transFat || 0,
        fiber: finalNutrition.fiber || 0,
        sugar: finalNutrition.sugar || 0,
        cholesterol: finalNutrition.cholesterol || 0,
        vitaminA: finalNutrition.vitaminA || 0,
        vitaminB1: finalNutrition.vitaminB1 || 0,
        vitaminB2: finalNutrition.vitaminB2 || 0,
        vitaminB3: finalNutrition.vitaminB3 || 0,
        vitaminB5: finalNutrition.vitaminB5 || 0,
        vitaminB6: finalNutrition.vitaminB6 || 0,
        vitaminB7: finalNutrition.vitaminB7 || 0,
        vitaminB9: finalNutrition.vitaminB9 || 0,
        vitaminB12: finalNutrition.vitaminB12 || 0,
        vitaminC: finalNutrition.vitaminC || 0,
        vitaminD: finalNutrition.vitaminD || 0,
        vitaminE: finalNutrition.vitaminE || 0,
        vitaminK: finalNutrition.vitaminK || 0,
        calcium: finalNutrition.calcium || 0,
        iron: finalNutrition.iron || 0,
        magnesium: finalNutrition.magnesium || 0,
        potassium: finalNutrition.potassium || 0,
        sodium: finalNutrition.sodium || 0,
        zinc: finalNutrition.zinc || 0,
        phosphorus: finalNutrition.phosphorus || 0,
        copper: finalNutrition.copper || 0,
        manganese: finalNutrition.manganese || 0,
        selenium: finalNutrition.selenium || 0,
        calorieBreakdown: finalNutrition.summary || '',
        dateTime: parsedDate
      };

      if (meal?.id) {
        await caloriesService.updateMeal(meal.id, data);
      } else {
        await caloriesService.addMeal(data);
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to save meal', err);
      setError(err?.message || 'Failed to save meal');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-lg w-full overflow-hidden p-6 space-y-4 my-8"
      >
        <div className="flex items-center justify-between border-b pb-3 border-slate-100">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-emerald-100 text-emerald-600 rounded-xl">
              <Apple size={16} />
            </span>
            <h3 className="text-base font-black text-slate-900">
              {meal?.id ? 'Edit Meal Description' : 'Log Meal'}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 text-lg font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold p-2.5 rounded-xl">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Single Main Input: Description of meal only */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
              Meal Description *
            </label>
            <textarea
              rows={4}
              required
              placeholder="e.g. 2 butter rotis with a bowl of dal tadka, 100g paneer butter masala, and a small glass of sweet lassi"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setAnalyzedData(null); // Reset calculated nutrition when description changes
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-slate-900 focus:bg-white transition-all resize-none leading-relaxed"
            />
            <p className="text-[10px] font-semibold text-slate-400">
              Only describe what you ate in plain text. AI automatically calculates all macros, vitamins (A, B-complex, C, D, E, K), and minerals!
            </p>
          </div>

          {/* Optional Date & Time Selector */}
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
              Date & Time
            </label>
            <input
              type="datetime-local"
              required
              value={dateTimeStr}
              onChange={(e) => setDateTimeStr(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 outline-none"
            />
          </div>

          {/* AI Nutrition Analysis Preview Card */}
          <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200/80 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles size={14} className="text-emerald-600" />
                <span className="text-[10px] font-black uppercase text-emerald-950 tracking-wider">
                  AI Full Nutrition & Vitamin Analysis
                </span>
              </div>

              <button
                type="button"
                onClick={handleAnalyze}
                disabled={isAnalyzing || !description.trim()}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1 rounded-lg text-[10px] flex items-center gap-1 transition-all disabled:opacity-50 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 size={12} className="animate-spin" />
                    <span>Analyzing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={11} />
                    <span>{analyzedData ? 'Re-analyze AI' : 'Analyze Nutrition'}</span>
                  </>
                )}
              </button>
            </div>

            {analyzedData ? (
              <div className="space-y-2 bg-white/90 p-3 rounded-xl border border-emerald-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-900">
                    {analyzedData.mealTitle}
                  </span>
                  <span className="text-sm font-black text-emerald-600 tabular-nums">
                    {analyzedData.calories} kcal
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold text-slate-700 pt-1 border-t border-slate-100">
                  <div className="bg-indigo-50 p-1.5 rounded-lg border border-indigo-100">
                    <span className="text-indigo-600 block text-[9px]">Protein</span>
                    <span>{analyzedData.protein ?? 0}g</span>
                  </div>
                  <div className="bg-sky-50 p-1.5 rounded-lg border border-sky-100">
                    <span className="text-sky-600 block text-[9px]">Carbs</span>
                    <span>{analyzedData.carbs ?? 0}g</span>
                  </div>
                  <div className="bg-rose-50 p-1.5 rounded-lg border border-rose-100">
                    <span className="text-rose-600 block text-[9px]">Fat</span>
                    <span>{analyzedData.fat ?? 0}g</span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1 text-[9px] font-semibold text-slate-600 pt-1">
                  <div>Vit C: {analyzedData.vitaminC ?? 0}mg</div>
                  <div>Vit D: {analyzedData.vitaminD ?? 0}mcg</div>
                  <div>Calcium: {analyzedData.calcium ?? 0}mg</div>
                  <div>Iron: {analyzedData.iron ?? 0}mg</div>
                </div>

                {analyzedData.summary && (
                  <p className="text-[10px] text-slate-600 font-medium leading-tight pt-1">
                    {analyzedData.summary}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[10px] text-emerald-900/80 font-medium leading-tight">
                Click "Analyze Nutrition" to preview full macro, vitamin, and mineral breakdowns before saving.
              </p>
            )}
          </div>

          {/* Form Actions */}
          <div className="pt-2 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 text-slate-500 font-bold text-xs hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isAnalyzing}
              className="flex-[2] bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-xs shadow-md flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Calculating & Saving...</span>
                </>
              ) : (
                <span>Save Meal Log</span>
              )}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
