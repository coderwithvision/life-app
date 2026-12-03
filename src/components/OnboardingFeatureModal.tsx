import React, { useState } from 'react';
import { motion } from 'motion/react';
import { 
  CheckSquare, 
  Wallet, 
  ListTodo, 
  CreditCard, 
  Flame, 
  Car, 
  Package,
  Zap,
  Check, 
  Sparkles,
  Sliders
} from 'lucide-react';
import { AppFeature, UserSettings } from '../types';
import { settingsService } from '../services/dataService';
import { auth } from '../firebase';

interface FeatureOption {
  id: AppFeature;
  title: string;
  description: string;
  icon: React.ElementType;
  badge: string;
}

const FEATURE_OPTIONS: FeatureOption[] = [
  {
    id: 'tasks',
    title: 'Task Management',
    description: 'Consolidated hub for Tasks, Routines, Goals, Projects, and Vault analytics.',
    icon: CheckSquare,
    badge: 'Core'
  },
  {
    id: 'finance',
    title: 'Finance Management',
    description: 'Track income, expenses, transactions, cash flow, and life sphere allocations.',
    icon: Wallet,
    badge: 'Finance'
  },
  {
    id: 'lists',
    title: 'Lists Management',
    description: 'Custom registers, inventories, shopping lists, and interactive checklists.',
    icon: ListTodo,
    badge: 'Lists'
  },
  {
    id: 'renewals',
    title: 'Recurring Renewals',
    description: 'Scan credit cards, IDs & policies with AI. Auto-sorted by expiry date with color alerts.',
    icon: CreditCard,
    badge: 'AI Smart'
  },
  {
    id: 'calories',
    title: 'Nutrition',
    description: 'Describe what you ate in natural language. AI calculates complete macros, micros & Indian RDA daily value charts.',
    icon: Flame,
    badge: 'Health'
  },
  {
    id: 'vehicle',
    title: 'Vehicle Management',
    description: 'Dedicated workspace for vehicle maintenance logs, service history, and fuel records.',
    icon: Car,
    badge: 'Utility'
  },
  {
    id: 'inventory',
    title: 'Inventory Management',
    description: 'AI product label scanning, user linking, purchase/commission/decommission tracking, and smart sorting.',
    icon: Package,
    badge: 'Inventory'
  },
  {
    id: 'battery',
    title: 'Battery Cell Management',
    description: 'Track battery-operated devices, cell counts, replacement history, and longevity before replacement.',
    icon: Zap,
    badge: 'Utility'
  }
];

export function OnboardingFeatureModal({
  settings,
  onClose,
  onSave
}: {
  settings: UserSettings;
  onClose?: () => void;
  onSave: (enabledFeatures: AppFeature[]) => void;
}) {
  const initialFeatures: AppFeature[] = settings.enabledFeatures && settings.enabledFeatures.length > 0
    ? settings.enabledFeatures
    : ['tasks', 'finance', 'lists', 'renewals', 'calories', 'vehicle', 'inventory', 'battery'];

  const [selectedFeatures, setSelectedFeatures] = useState<AppFeature[]>(initialFeatures);
  const [isSaving, setIsSaving] = useState(false);

  const toggleFeature = (id: AppFeature) => {
    setSelectedFeatures((prev) => {
      if (prev.includes(id)) {
        // Prevent unchecking if it's the last selected item
        if (prev.length <= 1) return prev;
        return prev.filter((f) => f !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const handleSave = async () => {
    const userId = auth.currentUser?.uid;
    if (!userId) return;

    setIsSaving(true);
    try {
      const updatedSettings: UserSettings = {
        ...settings,
        enabledFeatures: selectedFeatures,
        hasConfiguredFeatures: true
      };
      await settingsService.updateSettings(userId, updatedSettings);
      onSave(selectedFeatures);
      if (onClose) onClose();
    } catch (error) {
      console.error('Failed to save enabled features', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-6 pb-4 bg-slate-900 text-white flex flex-col gap-2 relative">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-400/30">
              <Sliders className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-black tracking-widest text-sky-400 uppercase">
              Feature Activation
            </span>
          </div>
          <h2 className="text-xl font-black text-white tracking-tight">
            Customize Your App Features
          </h2>
          <p className="text-xs text-slate-300 font-medium leading-relaxed">
            Select the modules you want active in your workspace. Check or uncheck features to customize your bottom navigation bar.
          </p>
        </div>

        {/* Feature Checkbox List */}
        <div className="p-5 space-y-3 overflow-y-auto flex-1">
          {FEATURE_OPTIONS.map((feat) => {
            const isChecked = selectedFeatures.includes(feat.id);
            const Icon = feat.icon;

            return (
              <div
                key={feat.id}
                onClick={() => toggleFeature(feat.id)}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                  isChecked
                    ? 'bg-slate-900/5 border-slate-900 shadow-sm'
                    : 'bg-slate-50/50 border-slate-200 hover:border-slate-300 opacity-70'
                }`}
              >
                <div
                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                    isChecked
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 ${isChecked ? 'text-slate-900' : 'text-slate-400'}`} />
                    <span className="text-sm font-bold text-slate-900 tracking-tight">
                      {feat.title}
                    </span>
                    <span className="ml-auto text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {feat.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium mt-1 leading-snug">
                    {feat.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-3">
          <span className="text-[11px] font-bold text-slate-400">
            {selectedFeatures.length} feature{selectedFeatures.length === 1 ? '' : 's'} active
          </span>
          <div className="flex items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition-all"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || selectedFeatures.length === 0}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 active:scale-95 transition-all shadow-md flex items-center gap-2"
            >
              {isSaving ? 'Saving...' : 'Activate Features'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
