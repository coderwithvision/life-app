import React, { useState, useEffect } from 'react';
import { useBackLayer } from '../utils/backNav';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Zap, 
  Plus, 
  Clock, 
  Calendar, 
  Battery, 
  BatteryCharging, 
  Trash2, 
  Edit3, 
  RotateCcw, 
  MapPin, 
  AlertCircle, 
  CheckCircle,
  X,
  Shield,
  Layers,
  TrendingUp
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts';
import { BatteryDevice, BatteryReplacement } from '../types';
import { collection, addDoc, updateDoc, deleteDoc, doc, query, where, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export function BatteryTab() {
  const [devices, setDevices] = useState<BatteryDevice[]>([]);
  const [expandedDeviceId, setExpandedDeviceId] = useState<string | null>(null);
  const [replacements, setReplacements] = useState<BatteryReplacement[]>([]);
  
  // Modals
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [showReplaceModal, setShowReplaceModal] = useState(false);
  const [showHistoryModalDevice, setShowHistoryModalDevice] = useState<BatteryDevice | null>(null);
  const [deviceToDelete, setDeviceToDelete] = useState<BatteryDevice | null>(null);
  const [replacementToDelete, setReplacementToDelete] = useState<BatteryReplacement | null>(null);

  useBodyScrollLock(
    showDeviceModal || 
    showReplaceModal || 
    Boolean(showHistoryModalDevice) || 
    Boolean(deviceToDelete) || 
    Boolean(replacementToDelete)
  );
  const [selectedDevice, setSelectedDevice] = useState<BatteryDevice | null>(null);
  const [editingDevice, setEditingDevice] = useState<BatteryDevice | null>(null);
  useBackLayer(showDeviceModal, () => { setShowDeviceModal(false); setEditingDevice(null); });
  useBackLayer(showReplaceModal, () => setShowReplaceModal(false));
  useBackLayer(!!showHistoryModalDevice, () => setShowHistoryModalDevice(null));

  // Device form states
  const [deviceName, setDeviceName] = useState('');
  const [location, setLocation] = useState('');
  const [batteryType, setBatteryType] = useState('AA');
  const [batteryCount, setBatteryCount] = useState(2);
  const [deviceNotes, setDeviceNotes] = useState('');
  const [customBatteryType, setCustomBatteryType] = useState('');
  const [isCustomMode, setIsCustomMode] = useState(false);
  
  // Initial battery states for first device entry
  const [initialBatteryBrand, setInitialBatteryBrand] = useState('');
  const [initialBatteryModel, setInitialBatteryModel] = useState('');
  const [initialBatteryCondition, setInitialBatteryCondition] = useState<'new' | 'partially_used'>('new');

  // Replacement form states
  const [replacementDate, setReplacementDate] = useState(new Date().toISOString().split('T')[0]);
  const [batteryBrand, setBatteryBrand] = useState('');
  const [batteryModel, setBatteryModel] = useState('');
  const [replacementCondition, setReplacementCondition] = useState<'new' | 'partially_used'>('new');
  const [replaceNotes, setReplaceNotes] = useState('');

  const currentUserUid = auth.currentUser?.uid;

  const getSortedBatteryTypes = () => {
    const defaults = ['AA', 'AAA', 'C', 'D', '9V', 'CR2032', 'CR2025', 'Li-Ion 18650'];
    const counts: Record<string, number> = {};
    defaults.forEach(d => counts[d] = 0);
    devices.forEach(dev => {
      if (dev.batteryType) {
        counts[dev.batteryType] = (counts[dev.batteryType] || 0) + 1;
      }
    });

    const allTypes = Array.from(new Set([...defaults, ...devices.map(d => d.batteryType)]));
    return allTypes.sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
  };

  useEffect(() => {
    if (!currentUserUid) return;

    // Fetch Devices
    const devicesQuery = query(collection(db, 'batteryDevices'), where('userId', '==', currentUserUid));
    const unsubDevices = onSnapshot(devicesQuery, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as BatteryDevice));
      setDevices(fetched);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'batteryDevices'));

    // Fetch Replacements
    const replaceQuery = query(collection(db, 'batteryReplacements'), where('userId', '==', currentUserUid));
    const unsubReplace = onSnapshot(replaceQuery, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as BatteryReplacement));
      setReplacements(fetched);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'batteryReplacements'));

    return () => {
      unsubDevices();
      unsubReplace();
    };
  }, [currentUserUid]);

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserUid || !deviceName.trim()) return;

    const finalBatteryType = (isCustomMode && customBatteryType.trim()) 
      ? customBatteryType.trim() 
      : (batteryType || 'AA');

    try {
      const deviceData = {
        deviceName: deviceName.trim(),
        location: location.trim() || 'General Location',
        batteryType: finalBatteryType,
        batteryCount: Number(batteryCount) || 1,
        notes: deviceNotes.trim(),
        userId: currentUserUid
      };

      if (editingDevice) {
        await updateDoc(doc(db, 'batteryDevices', editingDevice.id), deviceData);
      } else {
        const docRef = await addDoc(collection(db, 'batteryDevices'), {
          ...deviceData,
          createdAt: serverTimestamp()
        });

        // Automatically record initial installation replacement log with brand, model and condition
        await addDoc(collection(db, 'batteryReplacements'), {
          deviceId: docRef.id,
          replacementDate: new Date().toISOString().split('T')[0],
          batteryBrand: initialBatteryBrand.trim() || 'Duracell',
          batteryModel: initialBatteryModel.trim() || 'Alkaline',
          condition: initialBatteryCondition,
          notes: initialBatteryCondition === 'new' ? 'Brand new battery installation' : 'Partially used battery installed',
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      }

      resetDeviceForm();
      setShowDeviceModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batteryDevices');
    }
  };

  const confirmDeleteDevice = async () => {
    if (!deviceToDelete) return;
    const id = deviceToDelete.id;
    setDeviceToDelete(null);
    try {
      await deleteDoc(doc(db, 'batteryDevices', id));
      // Also delete related replacements cleanly with Promise.all
      const toDeleteReplacements = replacements.filter(r => r.deviceId === id);
      if (toDeleteReplacements.length > 0) {
        await Promise.all(toDeleteReplacements.map(r => deleteDoc(doc(db, 'batteryReplacements', r.id))));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'batteryDevices');
    }
  };

  const confirmDeleteReplacement = async () => {
    if (!replacementToDelete) return;
    const id = replacementToDelete.id;
    setReplacementToDelete(null);
    try {
      await deleteDoc(doc(db, 'batteryReplacements', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'batteryReplacements');
    }
  };

  const handleRecordReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserUid || !selectedDevice || !batteryBrand.trim()) return;

    try {
      await addDoc(collection(db, 'batteryReplacements'), {
        deviceId: selectedDevice.id,
        replacementDate: replacementDate || new Date().toISOString().split('T')[0],
        batteryBrand: batteryBrand.trim(),
        batteryModel: batteryModel.trim() || 'Standard',
        condition: replacementCondition,
        notes: replaceNotes.trim(),
        userId: currentUserUid,
        createdAt: serverTimestamp()
      });

      setShowReplaceModal(false);
      resetReplaceForm();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batteryReplacements');
    }
  };

  const resetDeviceForm = () => {
    setDeviceName('');
    setLocation('');
    setBatteryType('AA');
    setBatteryCount(2);
    setDeviceNotes('');
    setCustomBatteryType('');
    setIsCustomMode(false);
    setInitialBatteryBrand('');
    setInitialBatteryModel('');
    setInitialBatteryCondition('new');
    setEditingDevice(null);
  };

  const resetReplaceForm = () => {
    setReplacementDate(new Date().toISOString().split('T')[0]);
    setBatteryBrand('');
    setBatteryModel('');
    setReplacementCondition('new');
    setReplaceNotes('');
    setSelectedDevice(null);
  };

  const openEditDevice = (device: BatteryDevice) => {
    setEditingDevice(device);
    setDeviceName(device.deviceName);
    setLocation(device.location);
    setBatteryCount(device.batteryCount);
    setDeviceNotes(device.notes || '');

    const defaults = ['AA', 'AAA', 'C', 'D', '9V', 'CR2032', 'CR2025', 'Li-Ion 18650'];
    const sorted = getSortedBatteryTypes();
    if (sorted.includes(device.batteryType) && defaults.includes(device.batteryType)) {
      setBatteryType(device.batteryType);
      setIsCustomMode(false);
      setCustomBatteryType('');
    } else {
      setBatteryType('__custom__');
      setIsCustomMode(true);
      setCustomBatteryType(device.batteryType);
    }

    setShowDeviceModal(true);
  };

  const openReplaceModal = (device: BatteryDevice) => {
    setSelectedDevice(device);
    setReplacementDate(new Date().toISOString().split('T')[0]);
    setBatteryBrand('');
    setBatteryModel('');
    setReplacementCondition('new');
    setReplaceNotes('');
    setShowReplaceModal(true);
  };

  // Calculate longevity / days active for device batteries
  const getDeviceStats = (deviceId: string) => {
    const devReplacements = replacements
      .filter(r => r.deviceId === deviceId)
      .sort((a, b) => new Date(b.replacementDate).getTime() - new Date(a.replacementDate).getTime());

    const latest = devReplacements[0];
    if (!latest) return { lastReplaced: 'Never', daysActive: 0, brand: 'None', model: '', condition: 'new' };

    const lastDate = new Date(latest.replacementDate);
    const today = new Date();
    const diffTime = Math.abs(today.getTime() - lastDate.getTime());
    const daysActive = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    return {
      lastReplaced: latest.replacementDate,
      daysActive,
      brand: latest.batteryBrand,
      model: latest.batteryModel,
      condition: latest.condition || 'new'
    };
  };

  const getDeviceHistoryData = (deviceId: string) => {
    const devReplacements = replacements
      .filter(r => r.deviceId === deviceId)
      .sort((a, b) => new Date(a.replacementDate).getTime() - new Date(b.replacementDate).getTime());

    return devReplacements.map((rep, idx) => {
      const startDate = new Date(rep.replacementDate);
      const nextRep = devReplacements[idx + 1];
      const endDate = nextRep ? new Date(nextRep.replacementDate) : new Date();
      const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
      const durationDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

      return {
        id: rep.id,
        date: rep.replacementDate,
        brand: rep.batteryBrand,
        model: rep.batteryModel || 'Standard',
        condition: rep.condition || 'new',
        conditionLabel: rep.condition === 'partially_used' ? 'Partially Used' : 'Brand New',
        durationDays,
        notes: rep.notes
      };
    });
  };

  // Life gauge: how far through an average battery life is the current set?
  const lifeInfo = (deviceId: string) => {
    const hist = getDeviceHistoryData(deviceId);
    const stats = getDeviceStats(deviceId);
    const done = hist.slice(0, -1).map(h => h.durationDays);
    const avg = done.length ? Math.round(done.reduce((x, y) => x + y, 0) / done.length) : null;
    const pct = avg && stats.lastReplaced !== 'Never' ? Math.min(1, stats.daysActive / avg) : null;
    const tone = pct === null ? 'none' : pct >= 1 ? 'due' : pct >= 0.85 ? 'soon' : 'ok';
    return { avg, pct, tone, days: stats.daysActive, never: stats.lastReplaced === 'Never', cycles: done.length };
  };
  const TONES: Record<string, { bar: string; chip: string; label: string }> = {
    ok: { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700', label: 'Healthy' },
    soon: { bar: 'bg-amber-400', chip: 'bg-amber-50 text-amber-700', label: 'Replace soon' },
    due: { bar: 'bg-rose-500', chip: 'bg-rose-50 text-rose-700', label: 'Due now' },
    none: { bar: 'bg-slate-300', chip: 'bg-slate-100 text-slate-600', label: 'Learning' },
  };
  const rank: Record<string, number> = { due: 0, soon: 1, ok: 2, none: 3 };
  const sortedDevices = [...devices].sort((x, y) => rank[lifeInfo(x.id).tone] - rank[lifeInfo(y.id).tone]);
  const dueCount = devices.filter(d => ['due', 'soon'].includes(lifeInfo(d.id).tone)).length;
  const allAvgs = devices.map(d => lifeInfo(d.id).avg).filter((x): x is number => !!x);
  const overallAvg = allAvgs.length ? Math.round(allAvgs.reduce((x, y) => x + y, 0) / allAvgs.length) : null;
  const totalCells = devices.reduce((x, d) => x + (d.batteryCount || 0), 0);

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-black text-slate-900 leading-tight">Batteries</h2>
          <p className="text-[13px] text-slate-400 font-semibold">{devices.length} device{devices.length === 1 ? '' : 's'} tracked</p>
        </div>
        <button
          onClick={() => { resetDeviceForm(); setShowDeviceModal(true); }}
          className="bg-slate-900 text-white font-bold px-3.5 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition"
        >
          <Plus size={16} /> Add device
        </button>
      </div>

      {devices.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Need attention', value: String(dueCount), tone: dueCount > 0 ? 'text-rose-600' : 'text-emerald-600' },
            { label: 'Avg. life', value: overallAvg ? (overallAvg >= 60 ? `${Math.round(overallAvg / 30)} mo` : `${overallAvg} d`) : '–', tone: 'text-slate-900' },
            { label: 'Cells in use', value: String(totalCells), tone: 'text-slate-900' },
          ].map(t => (
            <div key={t.label} className="bg-white border border-slate-100 rounded-2xl shadow-sm py-2.5 text-center">
              <p className={`text-xl font-black leading-none ${t.tone}`}>{t.value}</p>
              <p className="text-[12px] text-slate-400 font-semibold mt-1">{t.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Devices */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {sortedDevices.map(device => {
          const stats = getDeviceStats(device.id);
          const life = lifeInfo(device.id);
          const tone = TONES[life.tone];
          const open = expandedDeviceId === device.id;
          const reps = replacements
            .filter(r => r.deviceId === device.id)
            .sort((a, b) => new Date(b.replacementDate).getTime() - new Date(a.replacementDate).getTime());
          return (
            <div key={device.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
              <button type="button" onClick={() => setExpandedDeviceId(open ? null : device.id)} className="w-full text-left p-3 active:bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${life.tone === 'due' ? 'bg-rose-50 text-rose-500' : life.tone === 'soon' ? 'bg-amber-50 text-amber-500' : 'bg-emerald-50 text-emerald-600'}`}>
                    {life.tone === 'due' ? <BatteryCharging size={22} /> : <Battery size={22} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-black text-slate-900 truncate">{device.deviceName}</p>
                    <p className="text-[12px] text-slate-400 font-semibold truncate flex items-center gap-1">
                      <MapPin size={11} /> {device.location || 'No location'} · {device.batteryCount}× {device.batteryType}
                    </p>
                  </div>
                  <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full shrink-0 ${tone.chip}`}>{tone.label}</span>
                </div>
                <div className="mt-2.5">
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${life.pct === null ? (life.never ? 0 : 35) : Math.max(4, life.pct * 100)}%`, transition: 'width .6s ease' }} />
                  </div>
                  <p className="text-[12px] text-slate-500 font-semibold mt-1">
                    {life.never ? 'No replacement logged yet' : life.avg
                      ? `${life.days} of ~${life.avg} days used${life.pct !== null && life.pct < 1 ? ` · about ${Math.max(0, life.avg - life.days)} left` : ''}`
                      : `${life.days} days on this set · log one more swap to see a forecast`}
                  </p>
                </div>
              </button>

              <div className="px-3 pb-3 flex gap-2">
                <button onClick={() => openReplaceModal(device)} className="flex-1 bg-slate-900 text-white font-bold py-2.5 rounded-xl text-[14px] flex items-center justify-center gap-1.5 active:scale-95 transition">
                  <RotateCcw size={15} /> Replace batteries
                </button>
                <button onClick={() => setShowHistoryModalDevice(device)} className="px-3.5 rounded-xl bg-emerald-50 text-emerald-700 active:scale-95 transition" aria-label="Trend history"><TrendingUp size={17} /></button>
              </div>

              {open && (
                <div className="border-t border-slate-100 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                    <div><span className="text-[12px] text-slate-400 font-semibold block">Last replaced</span><span className="font-bold text-slate-800">{stats.lastReplaced}</span></div>
                    <div className="min-w-0"><span className="text-[12px] text-slate-400 font-semibold block">Current brand</span><span className="font-bold text-slate-800 truncate block">{stats.brand}{stats.model ? ` (${stats.model})` : ''}</span></div>
                  </div>
                  {device.notes && <p className="text-[13px] text-slate-500 italic bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/50">"{device.notes}"</p>}
                  {reps.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {reps.map(rep => (
                        <div key={rep.id} className="text-[13px] bg-slate-50 px-2.5 py-2 rounded-xl flex items-center justify-between border border-slate-100">
                          <span className="min-w-0 truncate"><span className="font-bold text-slate-800">{rep.replacementDate}</span><span className="text-slate-500"> · {rep.batteryBrand} {rep.batteryModel}</span></span>
                          <button type="button" onClick={() => setReplacementToDelete(rep)} className="text-slate-300 active:text-rose-600 p-1" aria-label="Delete entry"><Trash2 size={14} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => openEditDevice(device)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95"><Edit3 size={14} /> Edit</button>
                    <button type="button" onClick={() => setDeviceToDelete(device)} aria-label="Delete device" className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 active:scale-95"><Trash2 size={15} /></button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {devices.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl p-8 text-center border border-dashed border-slate-200 space-y-2">
            <Battery className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="text-[15px] font-black text-slate-800">No devices yet</h4>
            <p className="text-[13px] text-slate-400 max-w-xs mx-auto">Add remotes, locks or clocks and I'll learn how long their batteries last.</p>
            <button
              onClick={() => { resetDeviceForm(); setShowDeviceModal(true); }}
              className="mt-1 bg-slate-900 text-white font-bold px-4 py-2.5 rounded-xl text-[14px]"
            >
              Add first device
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit Device Modal */}
      {showDeviceModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingDevice ? 'Edit Battery Device' : 'Add Battery-Operated Device'}
                </h3>
                <p className="text-xs text-slate-500 font-medium">Configure device name, location, and battery specifications.</p>
              </div>
              <button 
                onClick={() => setShowDeviceModal(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveDevice} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Device Name *</label>
                  <input
                    type="text"
                    required
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="e.g. Living Room AC Remote, Smoke Detector"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Location / Room</label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Master Bedroom, Hallway, Kitchen"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Battery Type</label>
                    <select
                      value={batteryType}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setIsCustomMode(true);
                          setBatteryType('__custom__');
                        } else {
                          setIsCustomMode(false);
                          setBatteryType(val);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {getSortedBatteryTypes().map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                      <option value="__custom__">+ Add Custom Type...</option>
                    </select>

                    {isCustomMode && (
                      <div className="mt-2">
                        <input
                          type="text"
                          required
                          value={customBatteryType}
                          onChange={(e) => setCustomBatteryType(e.target.value)}
                          placeholder="Enter custom type (e.g. CR1632)"
                          className="w-full bg-slate-50 border border-emerald-300 rounded-2xl px-4 py-2 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Number Required</label>
                    <input
                      type="number"
                      min="1"
                      max="12"
                      required
                      value={batteryCount}
                      onChange={(e) => setBatteryCount(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Notes</label>
                  <textarea
                    rows={2}
                    value={deviceNotes}
                    onChange={(e) => setDeviceNotes(e.target.value)}
                    placeholder="Additional instructions or notes..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {!editingDevice && (
                  <div className="bg-emerald-50/60 p-4 rounded-2xl border border-emerald-100 space-y-3">
                    <span className="text-[11px] font-black uppercase text-emerald-900 tracking-wider block">Initial Battery Details</span>
                    
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold text-emerald-800 uppercase">Brand *</label>
                        <input
                          type="text"
                          required={!editingDevice}
                          value={initialBatteryBrand}
                          onChange={(e) => setInitialBatteryBrand(e.target.value)}
                          placeholder="e.g. Duracell, Energizer"
                          className="w-full bg-white border border-emerald-200 rounded-xl px-3 py-2 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold text-emerald-800 uppercase">Model / Series</label>
                        <input
                          type="text"
                          value={initialBatteryModel}
                          onChange={(e) => setInitialBatteryModel(e.target.value)}
                          placeholder="e.g. Alkaline, Optimum"
                          className="w-full bg-white border border-emerald-200 rounded-xl px-3 py-2 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold text-emerald-800 uppercase">Battery Condition</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setInitialBatteryCondition('new')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border cursor-pointer ${initialBatteryCondition === 'new' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white text-slate-700 border-emerald-200 hover:bg-emerald-100/50'}`}
                        >
                          Brand New Set
                        </button>
                        <button
                          type="button"
                          onClick={() => setInitialBatteryCondition('partially_used')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border cursor-pointer ${initialBatteryCondition === 'partially_used' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-white text-slate-700 border-emerald-200 hover:bg-emerald-100/50'}`}
                        >
                          Partially Used
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between p-4 px-6 border-t border-slate-100 bg-white shrink-0">
                {editingDevice ? (
                  <button
                    type="button"
                    onClick={() => {
                      const toDelete = editingDevice;
                      setShowDeviceModal(false);
                      setDeviceToDelete(toDelete);
                    }}
                    className="px-4 py-2.5 rounded-2xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1.5"
                    title="Delete Device"
                  >
                    <Trash2 size={14} />
                    <span>Delete Device</span>
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowDeviceModal(false)}
                    className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-2xl text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-all shadow-md cursor-pointer"
                  >
                    {editingDevice ? 'Save Changes' : 'Add Device'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Record Battery Replacement Modal */}
      {showReplaceModal && selectedDevice && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900">Record Battery Replacement</h3>
                <p className="text-xs text-slate-500 font-medium">For: {selectedDevice.deviceName} ({selectedDevice.batteryCount}x {selectedDevice.batteryType})</p>
              </div>
              <button 
                onClick={() => setShowReplaceModal(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleRecordReplacement} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Date Replaced *</label>
                  <input
                    type="date"
                    required
                    value={replacementDate}
                    onChange={(e) => setReplacementDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Battery Brand *</label>
                  <input
                    type="text"
                    required
                    value={batteryBrand}
                    onChange={(e) => setBatteryBrand(e.target.value)}
                    placeholder="e.g. Duracell, Energizer, Panasonic, Ikea"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Battery Model / Series</label>
                  <input
                    type="text"
                    value={batteryModel}
                    onChange={(e) => setBatteryModel(e.target.value)}
                    placeholder="e.g. Alkaline Plus, Optimum, Lithium"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Battery Condition</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReplacementCondition('new')}
                      className={`py-2 px-3 rounded-2xl text-xs font-bold transition-all border cursor-pointer ${replacementCondition === 'new' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}
                    >
                      Brand New Set
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplacementCondition('partially_used')}
                      className={`py-2 px-3 rounded-2xl text-xs font-bold transition-all border cursor-pointer ${replacementCondition === 'partially_used' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}
                    >
                      Partially Used
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Notes</label>
                  <textarea
                    rows={2}
                    value={replaceNotes}
                    onChange={(e) => setReplaceNotes(e.target.value)}
                    placeholder="Notes about battery performance..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 p-4 px-6 border-t border-slate-100 bg-white shrink-0">
                <button
                  type="button"
                  onClick={() => setShowReplaceModal(false)}
                  className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-2xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white transition-all shadow-md cursor-pointer"
                >
                  Save Replacement
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Battery Trend History & Chart Modal */}
      {showHistoryModalDevice && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <TrendingUp className="text-emerald-600" size={20} />
                  <span>Battery Longevity Trend & History</span>
                </h3>
                <p className="text-xs text-slate-500 font-medium">Device: {showHistoryModalDevice.deviceName} ({showHistoryModalDevice.batteryCount}x {showHistoryModalDevice.batteryType})</p>
              </div>
              <button 
                onClick={() => setShowHistoryModalDevice(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-6 overflow-y-auto overscroll-contain flex-1">

            {/* Legend & Summary */}
            <div className="flex items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
              <div className="space-y-0.5">
                <span className="text-[10px] font-black uppercase text-slate-400">Total Replacement Cycles</span>
                <p className="text-base font-black text-slate-800">{getDeviceHistoryData(showHistoryModalDevice.id).length} recorded sets</p>
              </div>
              <div className="flex items-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
                  <span className="text-slate-700">Brand New</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
                  <span className="text-slate-700">Partially Used</span>
                </div>
              </div>
            </div>

            {/* Recharts Bar Chart */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">Longevity by Battery Set (Days Active)</h4>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={getDeviceHistoryData(showHistoryModalDevice.id)} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis 
                      dataKey="date" 
                      tick={{ fontSize: 10, fill: '#64748b' }} 
                      angle={-25} 
                      textAnchor="end" 
                    />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip 
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          return (
                            <div className="bg-slate-900 text-white p-3 rounded-xl shadow-lg text-xs space-y-1">
                              <p className="font-bold">{data.date}</p>
                              <p className="text-emerald-400 font-semibold">{data.brand} {data.model}</p>
                              <p>Condition: <span className={data.condition === 'new' ? 'text-emerald-300' : 'text-amber-300'}>{data.conditionLabel}</span></p>
                              <p className="font-black text-amber-300">Longevity: {data.durationDays} days</p>
                              {data.notes && <p className="italic text-slate-300 text-[10px]">"{data.notes}"</p>}
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="durationDays" radius={[8, 8, 0, 0]}>
                      {getDeviceHistoryData(showHistoryModalDevice.id).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.condition === 'new' ? '#10b981' : '#f59e0b'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Detailed Table */}
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">Detailed Battery Lifecycle History</h4>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {getDeviceHistoryData(showHistoryModalDevice.id).map(cycle => (
                  <div key={cycle.id} className="bg-slate-50 border border-slate-200/80 p-3.5 rounded-2xl flex items-center justify-between text-xs group">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-slate-950">{cycle.date}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase border ${cycle.condition === 'new' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                          {cycle.conditionLabel}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-700">{cycle.brand} <span className="text-slate-400 font-normal">({cycle.model})</span></p>
                      {cycle.notes && <p className="text-[11px] text-slate-500 italic">"{cycle.notes}"</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Duration</span>
                        <span className="text-sm font-black text-slate-900">{cycle.durationDays} days</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const rep = replacements.find(r => r.id === cycle.id);
                          if (rep) setReplacementToDelete(rep);
                        }}
                        className="text-slate-300 hover:text-rose-600 p-1.5 rounded-xl hover:bg-rose-50 transition-all cursor-pointer"
                        title="Delete this replacement record"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end p-4 px-6 border-t border-slate-100 bg-white shrink-0">
              <button
                type="button"
                onClick={() => setShowHistoryModalDevice(null)}
                className="px-6 py-2.5 rounded-2xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white transition-all shadow-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Device Confirmation Modal */}
      {deviceToDelete && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 text-center my-auto max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Delete Battery Device?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{deviceToDelete.deviceName}</span> ({deviceToDelete.location})? All associated battery replacement cycles and history will also be permanently deleted.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeviceToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteDevice}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Device
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Replacement Confirmation Modal */}
      {replacementToDelete && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 text-center my-auto max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Delete Replacement Entry?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete the replacement entry from <span className="font-bold text-slate-800">{replacementToDelete.replacementDate}</span> ({replacementToDelete.batteryBrand} {replacementToDelete.batteryModel})?
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReplacementToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteReplacement}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Entry
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
