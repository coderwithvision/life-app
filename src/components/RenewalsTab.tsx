import React, { useState, useEffect, useMemo } from 'react';
import { useBackLayer } from '../utils/backNav';
import { takeIntent } from '../utils/todayIntent';
import { motion, AnimatePresence } from 'motion/react';
import {
  CreditCard,
  Plus,
  Search,
  Sparkles,
  Calendar,
  AlertCircle,
  Clock,
  Shield,
  FileText,
  User,
  Building,
  Trash2,
  Lock,
  Edit2,
  Upload,
  Camera,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Tag,
  RefreshCw,
  RotateCcw,
  History,
  Eye,
  Download,
  X,
  FileCheck,
  ArrowRight,
  ShieldCheck,
  Loader2,
  FileImage,
  Layers,
  Table,
  Receipt,
  ListFilter,
  MoreHorizontal,
} from 'lucide-react';
import { Renewal, RenewalCategory, RenewalCustomField, RenewalHistoryInstance } from '../types';
import { isLinkedRenewal } from '../utils/linkedRenewals';
import { renewalsService } from '../services/renewalsService';
import { auth } from '../firebase';
import { differenceInDays, format, parseISO } from 'date-fns';
import { AiBandwidthWidget } from './AiBandwidthWidget';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useCurrencySymbol } from '../lib/currency';
import { expiryRing, TONE_COLORS } from '../utils/renewalRing';
import { getAllRenewalCategories, getRenewalCategoryLabel, saveCustomCategory } from '../utils/categoryManager';

const CATEGORY_LABELS: Record<RenewalCategory, string> = {
  credit_card: 'Credit Card',
  debit_card: 'Debit Card',
  id_card: 'Identity Card',
  insurance: 'Insurance Policy',
  license: 'Driving License',
  passport: 'Passport',
  other: 'Other Document'
};

const CATEGORY_ICONS: Record<RenewalCategory, React.ElementType> = {
  credit_card: CreditCard,
  debit_card: CreditCard,
  id_card: User,
  insurance: Shield,
  license: FileText,
  passport: FileText,
  other: Tag
};

// Helper to compress base64 images so they fit comfortably inside Firestore (<100KB)
async function compressImageBase64(base64Str: string, maxDimension = 600, quality = 0.6): Promise<string> {
  if (!base64Str || !base64Str.startsWith('data:image')) return base64Str || '';
  if (base64Str.length < 80000) return base64Str; // Already small

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(base64Str.length > 300000 ? '' : base64Str);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const resized = canvas.toDataURL('image/jpeg', quality);
      resolve(resized);
    };
    img.onerror = () => {
      resolve(base64Str.length > 300000 ? '' : base64Str);
    };
    img.src = base64Str;
  });
}

// Normalizes various date strings (e.g. MM/YY, MM/YYYY, DD/MM/YYYY) to strict YYYY-MM-DD for HTML input[type="date"]
function normalizeToYYYYMMDD(str: string): string {
  if (!str) return format(new Date(), 'yyyy-MM-dd');
  str = str.trim();

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  // Matches MM/YY or MM/YYYY or MM-YY or MM-YYYY
  const mmyy = str.match(/^(\d{1,2})[\/\-](\d{2,4})$/);
  if (mmyy) {
    let month = parseInt(mmyy[1], 10);
    let year = parseInt(mmyy[2], 10);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12) {
      const lastDay = new Date(year, month, 0).getDate();
      return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }
  }

  // Matches DD/MM/YYYY or DD-MM-YYYY
  const ddmmyyyy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (ddmmyyyy) {
    let day = parseInt(ddmmyyyy[1], 10);
    let month = parseInt(ddmmyyyy[2], 10);
    let year = parseInt(ddmmyyyy[3], 10);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Fallback parsing with Date
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return format(parsed, 'yyyy-MM-dd');
  }

  return format(new Date(), 'yyyy-MM-dd');
}

function CountdownRing({ expiryDate, issueDate }: { expiryDate?: string; issueDate?: string }) {
  const info = expiryRing(expiryDate, issueDate);
  const c = TONE_COLORS[info.tone];
  const size = 64;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`${info.main} ${info.sub}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.track} strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.ring} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - (info.tone === 'expired' ? 1 : info.fraction))}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none" style={{ color: c.text }}>
        <span className="text-[17px] font-black">{info.main}</span>
        <span className="text-[11px] font-bold opacity-80 mt-0.5">{info.sub}</span>
      </div>
    </div>
  );
}

// Calculate days remaining and style classification
function getExpiryStatus(expiryDateStr: string) {
  if (!expiryDateStr) {
    return {
      daysRemaining: 9999,
      labelText: 'No Expiry Date',
      colorClass: 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100/70',
      badgeClass: 'bg-sky-100 text-sky-800 border-sky-300'
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const exp = new Date(expiryDateStr + 'T00:00:00');
  if (isNaN(exp.getTime())) {
    return {
      daysRemaining: 9999,
      labelText: 'Invalid Date',
      colorClass: 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100/70',
      badgeClass: 'bg-sky-100 text-sky-800 border-sky-300'
    };
  }

  const days = differenceInDays(exp, today);

  if (days < 0) {
    return {
      daysRemaining: days,
      labelText: `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`,
      // Pastel red for <= 3 months / expired
      colorClass: 'bg-rose-50 border-rose-200 text-rose-950 hover:bg-rose-100/80',
      badgeClass: 'bg-rose-200/80 text-rose-900 border-rose-300 font-black'
    };
  } else if (days <= 90) { // <= 3 months
    return {
      daysRemaining: days,
      labelText: days === 0 ? 'Expires Today!' : `Expires in ${days} day${days === 1 ? '' : 's'}`,
      // Pastel red for <= 3 months
      colorClass: 'bg-rose-50 border-rose-200 text-rose-950 hover:bg-rose-100/80',
      badgeClass: 'bg-rose-200/80 text-rose-900 border-rose-300 font-extrabold'
    };
  } else if (days <= 365) { // > 3 months up to 1 year
    const months = (days / 30.4).toFixed(1);
    return {
      daysRemaining: days,
      labelText: `Expires in ${months} mos (${days} days)`,
      // Pastel yellow for < 1 year
      colorClass: 'bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100/80',
      badgeClass: 'bg-amber-200/80 text-amber-900 border-amber-300 font-extrabold'
    };
  } else if (days <= 1095) { // > 1 year up to 3 years
    const years = (days / 365.25).toFixed(1);
    return {
      daysRemaining: days,
      labelText: `Valid for ${years} yrs`,
      // Pastel green for < 3 years
      colorClass: 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100/80',
      badgeClass: 'bg-emerald-200/80 text-emerald-900 border-emerald-300 font-extrabold'
    };
  } else {
    const years = (days / 365.25).toFixed(1);
    return {
      daysRemaining: days,
      labelText: `Valid for ${years} yrs`,
      // Pastel blue for others (> 3 years)
      colorClass: 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100/80',
      badgeClass: 'bg-sky-200/80 text-sky-900 border-sky-300 font-extrabold'
    };
  }
}

export function RenewalsTab() {
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showFormModal, setShowFormModal] = useState(() => takeIntent('add-renewal') !== null); // the Add button on the Today screen
  const [editingRenewal, setEditingRenewal] = useState<Renewal | null>(null);
  const [selectedRenewal, setSelectedRenewal] = useState<Renewal | null>(null);
  const [renewingRenewal, setRenewingRenewal] = useState<Renewal | null>(null);
  const [renewIntent, setRenewIntent] = useState(() => takeIntent('renew')); // the + on a document in the Today screen
  const [historyRenewal, setHistoryRenewal] = useState<Renewal | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string; fileName?: string } | null>(null);
  const [renewalToDelete, setRenewalToDelete] = useState<Renewal | null>(null);
  const [historyRecordToDelete, setHistoryRecordToDelete] = useState<{ renewal: Renewal; recordId: string } | null>(null);
  useBackLayer(showFormModal, () => { setShowFormModal(false); setEditingRenewal(null); });
  useBackLayer(!!selectedRenewal, () => setSelectedRenewal(null));
  useBackLayer(!!renewingRenewal, () => setRenewingRenewal(null));
  useBackLayer(!!historyRenewal, () => setHistoryRenewal(null));
  useBackLayer(!!previewImage, () => setPreviewImage(null));
  useBackLayer(!!renewalToDelete, () => setRenewalToDelete(null));
  useBackLayer(!!historyRecordToDelete, () => setHistoryRecordToDelete(null));
  const [scanErrorMsg, setScanErrorMsg] = useState<string | null>(null);

  useBodyScrollLock(
    showFormModal ||
    Boolean(selectedRenewal) ||
    Boolean(renewingRenewal) ||
    Boolean(historyRenewal) ||
    Boolean(previewImage) ||
    Boolean(renewalToDelete) ||
    Boolean(historyRecordToDelete)
  );

  // AI Scan State
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<string>('');
  const [frontImageBase64, setFrontImageBase64] = useState<string>('');
  const [backImageBase64, setBackImageBase64] = useState<string>('');

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const unsub = renewalsService.subscribeRenewals(user.uid, (items) => {
      setRenewals(items);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!renewIntent) return;
    const target = renewals.find((r) => r.id === renewIntent.id);
    if (target) { setRenewingRenewal(target); setRenewIntent(null); }
  }, [renewals, renewIntent]);

  const handleFileRead = (file: File, callback: (base64: string) => void) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      callback(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleScanImages = async (front: string, back?: string) => {
    setIsScanning(true);
    setScanStatus('Analyzing card / document with AI...');

    try {
      const scannedData = await renewalsService.scanCardWithGemini(front, back);
      
      const normalizedExpiry = normalizeToYYYYMMDD(scannedData.expiryDate);
      const normalizedIssue = scannedData.issueDate ? normalizeToYYYYMMDD(scannedData.issueDate) : '';

      const compressedFront = front ? await compressImageBase64(front) : '';
      const compressedBack = back ? await compressImageBase64(back) : '';

      // Auto-populate edit form with AI extracted data
      setEditingRenewal({
        id: '',
        title: scannedData.title || 'Scanned Document',
        category: (scannedData.category as RenewalCategory) || 'credit_card',
        issuer: scannedData.issuer || '',
        holderName: scannedData.holderName || '',
        documentNumber: scannedData.documentNumber || '',
        expiryDate: normalizedExpiry,
        issueDate: normalizedIssue,
        customFields: scannedData.customFields || [],
        notes: scannedData.notes || '',
        frontImageUrl: compressedFront,
        backImageUrl: compressedBack,
        userId: auth.currentUser?.uid || '',
        createdAt: new Date()
      });

      setShowFormModal(true);
    } catch (err: any) {
      setScanErrorMsg(err.message || 'Failed to scan document with AI. You can enter details manually.');
      setTimeout(() => setScanErrorMsg(null), 6000);
    } finally {
      setIsScanning(false);
      setScanStatus('');
    }
  };

  const availableCategories = useMemo(() => {
    return getAllRenewalCategories(renewals.map(r => r.category));
  }, [renewals]);

  const filteredRenewals = renewals.filter((item) => {
    const matchesSearch =
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.issuer && item.issuer.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.holderName && item.holderName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.documentNumber && item.documentNumber.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCat =
      selectedCategory === 'all' || item.category === selectedCategory;

    return matchesSearch && matchesCat;
  }).sort((x, y) => (x.expiryDate || '9999-99-99').localeCompare(y.expiryDate || '9999-99-99'));

  return (
    <div className="space-y-4">
      {/* Top Banner & Quick AI Scan */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-sky-950 rounded-2xl sm:rounded-3xl p-3 sm:p-5 text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 opacity-10 pointer-events-none">
          <CreditCard size={180} />
        </div>

        <div className="relative z-10 space-y-2 sm:space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="p-1 sm:p-1.5 bg-sky-500/20 text-sky-400 rounded-lg sm:rounded-xl border border-sky-400/30">
                <Sparkles size={14} />
              </span>
              <span className="text-[9px] sm:text-[10px] font-black tracking-widest text-sky-300 uppercase">
                Recurring Renewals Hub
              </span>
            </div>
            <span className="text-[9px] sm:text-[10px] font-extrabold bg-white/10 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-slate-200">
              {renewals.length} Item{renewals.length === 1 ? '' : 's'} Logged
            </span>
          </div>

          <div>
            <h2 className="text-base sm:text-xl font-black text-white tracking-tight">
              Cards, Policy & Document Renewals
            </h2>
            <p className="hidden sm:block text-xs text-slate-300 font-medium leading-relaxed mt-1 max-w-lg">
              Never miss a renewal date. Scans front/back card images automatically with AI, sorted by expiry date with color alerts.
            </p>
          </div>

          <AiBandwidthWidget />

          {/* AI Scan Trigger Bar */}
          <div className="pt-0.5 sm:pt-1.5 flex flex-wrap gap-2">
            <label className="flex-1 min-w-[170px] cursor-pointer bg-sky-500 hover:bg-sky-400 text-slate-950 font-black px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl transition-all shadow-md flex items-center justify-center gap-2 text-xs">
              <Camera size={15} />
              <span className="truncate">{isScanning ? scanStatus : 'Scan Card / Doc / PDF with AI'}</span>
              <input
                type="file"
                accept="image/*,application/pdf,.pdf"
                className="hidden"
                disabled={isScanning}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleFileRead(file, (base64) => {
                      setFrontImageBase64(base64);
                      handleScanImages(base64);
                    });
                  }
                }}
              />
            </label>

            <button
              onClick={() => {
                setEditingRenewal(null);
                setShowFormModal(true);
              }}
              className="bg-white/15 hover:bg-white/25 text-white font-bold px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl transition-all border border-white/20 text-xs flex items-center justify-center gap-1.5 shrink-0"
            >
              <Plus size={15} />
              <span>Manual Entry</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row gap-2 items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 text-slate-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search cards, policies, issuers..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-slate-900"
          />
        </div>

        {/* Category Pills */}
        <div className="flex gap-1 overflow-x-auto scrollbar-hide w-full sm:w-auto py-1">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all border ${
              selectedCategory === 'all'
                ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
            }`}
          >
            All Items ({renewals.length})
          </button>
          {availableCategories.map((cat) => {
            const count = renewals.filter((r) => r.category === cat.id).length;
            if (count === 0 && selectedCategory !== cat.id) return null;

            return (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all border ${
                  selectedCategory === cat.id
                    ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                    : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Renewals Card List */}
      {loading ? (
        <div className="p-8 text-center text-slate-400 text-xs font-bold">Loading renewals...</div>
      ) : filteredRenewals.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-3">
          <CreditCard className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No Renewal Documents Found</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Scan your credit card, license, ID, or policy document with AI to auto-extract details and validity date.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredRenewals.map((item) => {
            const info = expiryRing(item.expiryDate, item.issueDate);
            const tone = TONE_COLORS[info.tone];
            const CatIcon = CATEGORY_ICONS[item.category] || CreditCard;
            const open = menuOpenId === item.id;

            return (
              <motion.div
                key={item.id}
                layout
                onClick={() => setSelectedRenewal(item)}
                className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3.5 cursor-pointer active:scale-[0.99] transition-transform"
              >
                <div className="flex items-center gap-3.5">
                  <CountdownRing expiryDate={item.expiryDate} issueDate={item.issueDate} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <CatIcon size={13} />
                      <span className="text-[12px] font-bold truncate">
                        {CATEGORY_LABELS[item.category] || item.category}
                        {item.issuer ? ` · ${item.issuer}` : ''}
                        {isLinkedRenewal(item) ? ' · vehicle' : ''}
                      </span>
                    </div>
                    <h4 className="text-[15px] font-black text-slate-900 leading-snug truncate">{item.title}</h4>
                    <p className="text-[12px] font-semibold text-slate-500 mt-0.5">
                      {info.tone === 'expired' ? 'Expired' : 'Expires'} {item.expiryDate ? format(parseISO(item.expiryDate), 'd MMM yyyy') : '—'}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                      {item.pdfUrl ? (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setPreviewImage({ url: item.pdfUrl!, title: `${item.title} - PDF`, fileName: item.pdfFileName }); }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                        >
                          <FileText size={11} /> PDF
                        </button>
                      ) : (item.frontImageUrl || item.backImageUrl) ? (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setPreviewImage({ url: item.frontImageUrl || item.backImageUrl!, title: `${item.title} - Scans` }); }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                        >
                          <FileImage size={11} /> Scan
                        </button>
                      ) : null}
                      {item.renewalHistory && item.renewalHistory.length > 0 && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                          Renewed {item.renewalHistory.length}×
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setRenewingRenewal(item)}
                      className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1 text-[12px] ${
                        info.tone === 'expired' || info.tone === 'urgent' ? 'bg-slate-900 text-white' : `${tone.chip}`
                      }`}
                    >
                      <RotateCcw size={13} /> Renew
                    </button>
                    <button
                      type="button"
                      aria-label="More actions"
                      onClick={() => setMenuOpenId(open ? null : item.id)}
                      className="p-1.5 rounded-lg text-slate-400 active:bg-slate-100"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                  </div>
                </div>

                {open && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => { setHistoryRenewal(item); setMenuOpenId(null); }} className="flex-1 py-2 rounded-xl bg-slate-50 text-slate-700 text-[12px] font-bold flex items-center justify-center gap-1.5">
                      <History size={14} /> History
                    </button>
                    <button type="button" onClick={() => { setEditingRenewal(item); setShowFormModal(true); setMenuOpenId(null); }} className="flex-1 py-2 rounded-xl bg-slate-50 text-slate-700 text-[12px] font-bold flex items-center justify-center gap-1.5">
                      <Edit2 size={14} /> Edit
                    </button>
                    {isLinkedRenewal(item) ? (
                      <span className="flex-1 py-2 rounded-xl bg-slate-50 text-slate-400 text-[11px] font-bold flex items-center justify-center gap-1.5 text-center leading-tight px-1">
                        <Lock size={13} /> Stays with its vehicle
                      </span>
                    ) : (
                      <button type="button" onClick={() => { setRenewalToDelete(item); setMenuOpenId(null); }} className="flex-1 py-2 rounded-xl bg-rose-50 text-rose-600 text-[12px] font-bold flex items-center justify-center gap-1.5">
                        <Trash2 size={14} /> Delete
                      </button>
                    )}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Modal: Renewal Form (Add / Edit) */}
      <AnimatePresence>
        {showFormModal && (
          <RenewalFormModal
            renewal={editingRenewal}
            availableCategories={availableCategories}
            onClose={() => {
              setShowFormModal(false);
              setEditingRenewal(null);
            }}
          />
        )}
      </AnimatePresence>

      {/* Modal: Renewal Detail Drawer */}
      <AnimatePresence>
        {selectedRenewal && (
          <RenewalDetailModal
            renewal={renewals.find(r => r.id === selectedRenewal.id) || selectedRenewal}
            onClose={() => setSelectedRenewal(null)}
            onEdit={() => {
              setEditingRenewal(selectedRenewal);
              setSelectedRenewal(null);
              setShowFormModal(true);
            }}
            onRenew={() => {
              const target = selectedRenewal;
              setSelectedRenewal(null);
              setRenewingRenewal(target);
            }}
            onViewHistory={() => {
              const target = selectedRenewal;
              setSelectedRenewal(null);
              setHistoryRenewal(target);
            }}
            onPreviewImage={(url, title, fileName) => setPreviewImage({ url, title, fileName })}
          />
        )}
      </AnimatePresence>

      {/* Modal: Execute New Renewal */}
      <AnimatePresence>
        {renewingRenewal && (
          <RenewDocumentModal
            renewal={renewals.find(r => r.id === renewingRenewal.id) || renewingRenewal}
            onClose={() => setRenewingRenewal(null)}
            onViewHistory={() => {
              const target = renewingRenewal;
              setRenewingRenewal(null);
              setHistoryRenewal(target);
            }}
            onPreviewImage={(url, title, fileName) => setPreviewImage({ url, title, fileName })}
          />
        )}
      </AnimatePresence>

      {/* Modal: Renewal History Log & Past Instances */}
      <AnimatePresence>
        {historyRenewal && (
          <RenewalHistoryModal
            renewal={renewals.find(r => r.id === historyRenewal.id) || historyRenewal}
            onClose={() => setHistoryRenewal(null)}
            onRenew={() => {
              const target = historyRenewal;
              setHistoryRenewal(null);
              setRenewingRenewal(target);
            }}
            onPreviewImage={(url, title, fileName) => setPreviewImage({ url, title, fileName })}
            onDeleteRecord={(recId) => setHistoryRecordToDelete({ renewal: historyRenewal, recordId: recId })}
          />
        )}
      </AnimatePresence>

      {/* Modal: Image Lightbox Preview */}
      <AnimatePresence>
        {previewImage && (
          <ImageViewerModal
            preview={previewImage}
            onClose={() => setPreviewImage(null)}
          />
        )}
      </AnimatePresence>

      {/* Modal: Delete Renewal Confirmation */}
      {renewalToDelete && (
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
              <h3 className="text-lg font-black text-slate-900">Delete Renewal Document?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{renewalToDelete.title}</span>? All previous renewal history cycles and attached scans will also be permanently deleted.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRenewalToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = renewalToDelete.id;
                  setRenewalToDelete(null);
                  try {
                    await renewalsService.deleteRenewal(id);
                  } catch (error) {
                    // handled by service
                  }
                }}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Document
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Modal: Delete History Record Confirmation */}
      {historyRecordToDelete && (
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
              <h3 className="text-lg font-black text-slate-900">Delete History Log Entry?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to remove this past renewal record from <span className="font-bold text-slate-800">{historyRecordToDelete.renewal.title}</span>?
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setHistoryRecordToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { renewal, recordId } = historyRecordToDelete;
                  setHistoryRecordToDelete(null);
                  try {
                    await renewalsService.deleteRenewalHistoryRecord(renewal.id, recordId, renewal);
                  } catch (error) {
                    // handled by service
                  }
                }}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Log Entry
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

// Add/Edit Renewal Modal Component
// Add/Edit Renewal Modal Component
function RenewalFormModal({
  renewal,
  availableCategories = [],
  onClose
}: {
  renewal: Renewal | null;
  availableCategories?: { id: string; label: string }[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(renewal?.title || '');
  const [category, setCategory] = useState<RenewalCategory>(renewal?.category || 'credit_card');
  const [isCustomCategoryMode, setIsCustomCategoryMode] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [issuer, setIssuer] = useState(renewal?.issuer || '');
  const [holderName, setHolderName] = useState(renewal?.holderName || '');
  const [documentNumber, setDocumentNumber] = useState(renewal?.documentNumber || '');
  const [expiryDate, setExpiryDate] = useState(
    renewal?.expiryDate ? normalizeToYYYYMMDD(renewal.expiryDate) : format(new Date(), 'yyyy-MM-dd')
  );
  const [issueDate, setIssueDate] = useState(
    renewal?.issueDate ? normalizeToYYYYMMDD(renewal.issueDate) : ''
  );
  const [notes, setNotes] = useState(renewal?.notes || '');
  const [customFields, setCustomFields] = useState<RenewalCustomField[]>(renewal?.customFields || []);

  // Upload mode: 'images' or 'pdf'
  const [uploadMode, setUploadMode] = useState<'images' | 'pdf'>(
    renewal?.uploadType === 'pdf' || renewal?.pdfUrl ? 'pdf' : 'images'
  );
  const [frontImageUrl, setFrontImageUrl] = useState(renewal?.frontImageUrl || '');
  const [backImageUrl, setBackImageUrl] = useState(renewal?.backImageUrl || '');
  const [pdfUrl, setPdfUrl] = useState(renewal?.pdfUrl || '');
  const [pdfFileName, setPdfFileName] = useState(renewal?.pdfFileName || '');
  const [pdfFileSize, setPdfFileSize] = useState<number | null>(null);

  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAddCustomField = () => {
    if (!newKey.trim()) return;
    setCustomFields([...customFields, { key: newKey.trim(), value: newValue.trim() }]);
    setNewKey('');
    setNewValue('');
  };

  const handleRemoveCustomField = (index: number) => {
    setCustomFields(customFields.filter((_, i) => i !== index));
  };

  const handleImageFile = (file: File, setter: (base64: string) => void) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      setter(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handlePdfFile = (file: File) => {
    if (file.size > 700 * 1024) {
      setErrorMsg('PDF file exceeds 700KB (Firestore 1MB limit). Please upload a smaller PDF or use document image scans.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      setPdfUrl(e.target?.result as string);
      setPdfFileName(file.name);
      setPdfFileSize(file.size);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !expiryDate) {
      setErrorMsg('Please enter both Title and Expiry Date');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const compressedFront = (uploadMode === 'images' && frontImageUrl) ? await compressImageBase64(frontImageUrl) : '';
      const compressedBack = (uploadMode === 'images' && backImageUrl) ? await compressImageBase64(backImageUrl) : '';

      let finalCategory: RenewalCategory = category;
      if (isCustomCategoryMode && customCategoryInput.trim()) {
        finalCategory = customCategoryInput.trim() as RenewalCategory;
        saveCustomCategory('renewals', finalCategory);
      } else if (finalCategory && finalCategory !== '__custom__') {
        saveCustomCategory('renewals', finalCategory);
      }
      if (!finalCategory || finalCategory === '__custom__') {
        finalCategory = 'other';
      }

      const data = {
        title: title.trim(),
        category: finalCategory,
        issuer: issuer.trim(),
        holderName: holderName.trim(),
        documentNumber: documentNumber.trim(),
        expiryDate: normalizeToYYYYMMDD(expiryDate),
        issueDate: issueDate ? normalizeToYYYYMMDD(issueDate) : '',
        customFields,
        notes: notes.trim(),
        frontImageUrl: uploadMode === 'images' ? compressedFront : '',
        backImageUrl: uploadMode === 'images' ? compressedBack : '',
        pdfUrl: uploadMode === 'pdf' ? pdfUrl : '',
        pdfFileName: uploadMode === 'pdf' ? pdfFileName : '',
        uploadType: uploadMode
      };

      if (renewal?.id) {
        await renewalsService.updateRenewal(renewal.id, data);
      } else {
        await renewalsService.addRenewal(data);
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to save renewal', err);
      setErrorMsg(err?.message || 'Failed to save renewal document. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-lg w-full overflow-hidden flex flex-col my-auto max-h-[92dvh]"
      >
        <div className="p-6 pb-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <span className="text-[10px] font-black tracking-widest text-sky-400 uppercase">
              {renewal?.id ? 'Edit Renewal' : 'New Renewal Document'}
            </span>
            <h3 className="text-xl font-black text-white">{title || 'Document Details'}</h3>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-white text-lg cursor-pointer">
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold p-3 rounded-xl flex items-center gap-2">
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 col-span-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Document / Card Title *</label>
              <input
                type="text"
                required
                placeholder="e.g., HDFC Credit Card, LIC Health Policy"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-slate-400 uppercase">Category</label>
                {!isCustomCategoryMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomCategoryMode(true);
                      setCustomCategoryInput('');
                    }}
                    className="text-[10px] font-bold text-sky-600 hover:text-sky-700 hover:underline flex items-center gap-1"
                  >
                    + Add Category
                  </button>
                )}
              </div>
              {isCustomCategoryMode ? (
                <div className="space-y-1.5 bg-sky-50/60 p-2 rounded-xl border border-sky-200">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      autoFocus
                      placeholder="e.g. Club Membership, Warranty"
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      className="flex-1 bg-white border border-sky-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:ring-1 focus:ring-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = customCategoryInput.trim();
                        if (val) {
                          setCategory(val);
                          saveCustomCategory('renewals', val);
                          setIsCustomCategoryMode(false);
                        }
                      }}
                      className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold rounded-lg shadow-xs"
                    >
                      Use
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomCategoryMode(false);
                        setCustomCategoryInput('');
                      }}
                      className="p-1 text-slate-400 hover:text-slate-600"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <span className="text-[9px] text-sky-800 font-semibold block">
                    ✨ Entered category will be remembered and listed in options next time.
                  </span>
                </div>
              ) : (
                <select
                  value={category}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setIsCustomCategoryMode(true);
                      setCustomCategoryInput('');
                    } else {
                      setCategory(e.target.value as RenewalCategory);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none"
                >
                  {availableCategories.length > 0
                    ? availableCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))
                    : Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                  {!availableCategories.some((c) => c.id === category) && category && (
                    <option value={category}>{getRenewalCategoryLabel(category)}</option>
                  )}
                  <option value="__custom__">+ Enter Other / New Category...</option>
                </select>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Issuer / Bank</label>
              <input
                type="text"
                placeholder="e.g., Chase, LIC, Govt"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Doc / Card #</label>
              <input
                type="text"
                placeholder="XXXX-XXXX-XXXX"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-mono font-bold outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Holder Name</label>
              <input
                type="text"
                placeholder="Full Name"
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Expiry Date *</label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">Issue Date</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none"
              />
            </div>
          </div>

          {/* Attached Document Scans / PDF Mode Selection */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-bold text-slate-400 uppercase block">
                Attach Document / Scans
              </label>
              <span className="text-[10px] text-slate-400 font-medium">
                Choose Images or PDF Document
              </span>
            </div>

            {/* Alternating Mode Switcher */}
            <div className="flex bg-slate-100 p-1 rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setUploadMode('images')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'images'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileImage size={14} className={uploadMode === 'images' ? 'text-sky-600' : ''} />
                <span>Front & Back Scans</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('pdf')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'pdf'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText size={14} className={uploadMode === 'pdf' ? 'text-rose-600' : ''} />
                <span>PDF Document Upload</span>
              </button>
            </div>

            {/* Alternating View: PDF Upload */}
            {uploadMode === 'pdf' ? (
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                {pdfUrl ? (
                  <div className="bg-white p-3 rounded-xl border border-rose-200 flex items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-rose-100 text-rose-700 rounded-lg shrink-0">
                        <FileText size={20} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-900 block truncate">
                          {pdfFileName || 'Attached_Document.pdf'}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {pdfFileSize ? `${Math.round(pdfFileSize / 1024)} KB • ` : ''}PDF Ready
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfUrl('');
                        setPdfFileName('');
                        setPdfFileSize(null);
                      }}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                      title="Remove PDF"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-slate-300 hover:border-rose-500 rounded-xl p-5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-all bg-white hover:bg-rose-50/40">
                    <FileText size={26} className="text-rose-500" />
                    <span className="text-xs font-bold text-slate-800">Upload Policy / Document PDF</span>
                    <span className="text-[10px] text-slate-400">Select single or multi-page PDF (under 1.8MB)</span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handlePdfFile(file);
                      }}
                    />
                  </label>
                )}
              </div>
            ) : (
              /* Alternating View: Front & Back Images */
              <div className="grid grid-cols-2 gap-3">
                {/* Front Image */}
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-700 block mb-1.5 flex items-center gap-1">
                      <FileImage size={12} className="text-sky-600" />
                      Front Scan / Photo
                    </span>
                    {frontImageUrl ? (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 group aspect-video bg-slate-900 flex items-center justify-center">
                        <img src={frontImageUrl} alt="Front preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setFrontImageUrl('')}
                          className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-lg opacity-90 hover:opacity-100 text-[10px]"
                          title="Remove image"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <label className="border border-dashed border-slate-300 hover:border-sky-500 rounded-xl p-3 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all bg-white hover:bg-sky-50/50 aspect-video">
                        <Camera size={18} className="text-slate-400" />
                        <span className="text-[10px] font-bold text-slate-500">Attach Front</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleImageFile(file, setFrontImageUrl);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Back Image */}
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-700 block mb-1.5 flex items-center gap-1">
                      <FileImage size={12} className="text-slate-500" />
                      Back Scan / Photo
                    </span>
                    {backImageUrl ? (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 group aspect-video bg-slate-900 flex items-center justify-center">
                        <img src={backImageUrl} alt="Back preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setBackImageUrl('')}
                          className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-lg opacity-90 hover:opacity-100 text-[10px]"
                          title="Remove image"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <label className="border border-dashed border-slate-300 hover:border-sky-500 rounded-xl p-3 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all bg-white hover:bg-sky-50/50 aspect-video">
                        <Camera size={18} className="text-slate-400" />
                        <span className="text-[10px] font-bold text-slate-500">Attach Back</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleImageFile(file, setBackImageUrl);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Custom Parameters section */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-[10px] font-bold text-slate-400 uppercase block">
              Custom Extra Parameters
            </label>
            {customFields.map((field, i) => (
              <div key={i} className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-xl text-xs font-semibold">
                <span>
                  <strong className="text-slate-900">{field.key}:</strong> {field.value}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveCustomField(i)}
                  className="text-rose-500 hover:text-rose-700 font-bold text-xs cursor-pointer"
                >
                  &times;
                </button>
              </div>
            ))}

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Parameter Name (e.g., CVV, Sum Assured)"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold"
              />
              <input
                type="text"
                placeholder="Value"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs font-bold"
              />
              <button
                type="button"
                onClick={handleAddCustomField}
                className="bg-slate-900 text-white px-3 py-2 rounded-xl text-xs font-bold hover:bg-slate-800 cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          <div className="space-y-1 pt-2">
            <label className="text-[10px] font-bold text-slate-400 uppercase">Notes / Reminder Memo</label>
            <textarea
              rows={2}
              placeholder="Add renewal notes, support email, phone numbers..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium outline-none resize-none"
            />
          </div>

          <div className="pt-3 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 text-slate-500 font-bold text-xs hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-[2] bg-slate-900 hover:bg-slate-800 text-white font-bold py-3 rounded-xl shadow-md text-xs cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : 'Save Renewal Document'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// Detail View Modal with full document preview, PDF card, renewal history trigger, and renew CTA
function RenewalDetailModal({
  renewal,
  onClose,
  onEdit,
  onRenew,
  onViewHistory,
  onPreviewImage
}: {
  renewal: Renewal;
  onClose: () => void;
  onEdit: () => void;
  onRenew: () => void;
  onViewHistory: () => void;
  onPreviewImage: (url: string, title: string, fileName?: string) => void;
}) {
  const status = getExpiryStatus(renewal.expiryDate);
  const historyCount = renewal.renewalHistory?.length || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-lg w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        <div className={`p-6 border-b shrink-0 ${status.colorClass}`}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full bg-white/80 border border-black/10 text-slate-800">
              {CATEGORY_LABELS[renewal.category]}
            </span>
            <button onClick={onClose} className="p-1 hover:bg-black/10 rounded-full transition-colors text-slate-700 text-lg cursor-pointer">
              &times;
            </button>
          </div>
          <h3 className="text-xl font-black text-slate-900 mt-2">{renewal.title}</h3>
          <p className="text-xs font-extrabold mt-1 text-slate-800">{status.labelText}</p>

          {historyCount > 0 && (
            <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 bg-white/90 rounded-full border border-black/5 text-[11px] font-black text-slate-800">
              <History size={12} className="text-emerald-600" />
              <span>Renewed {historyCount} cycle{historyCount === 1 ? '' : 's'}</span>
              {renewal.lastRenewedAt && (
                <span className="text-slate-500 font-medium">| Last: {renewal.lastRenewedAt}</span>
              )}
            </div>
          )}
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
          <div className="grid grid-cols-2 gap-3 text-xs">
            {renewal.issuer && (
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[9px] text-slate-400 font-bold block uppercase">Issuer</span>
                <span className="font-bold text-slate-900">{renewal.issuer}</span>
              </div>
            )}
            {renewal.documentNumber && (
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[9px] text-slate-400 font-bold block uppercase">Doc / Card #</span>
                <span className="font-mono font-bold text-slate-900">{renewal.documentNumber}</span>
              </div>
            )}
            {renewal.holderName && (
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[9px] text-slate-400 font-bold block uppercase">Holder</span>
                <span className="font-bold text-slate-900">{renewal.holderName}</span>
              </div>
            )}
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <span className="text-[9px] text-slate-400 font-bold block uppercase">Expiry Date</span>
              <span className="font-bold text-rose-600">{renewal.expiryDate}</span>
            </div>
            {renewal.issueDate && (
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <span className="text-[9px] text-slate-400 font-bold block uppercase">Issue Date</span>
                <span className="font-bold text-slate-900">{renewal.issueDate}</span>
              </div>
            )}
          </div>

          {/* Attached Document PDF or Images */}
          {renewal.pdfUrl ? (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Attached PDF Document</span>
              <div className="bg-rose-50/80 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2.5 bg-rose-100 text-rose-700 rounded-xl shrink-0">
                    <FileText size={22} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-black text-slate-900 block truncate">
                      {renewal.pdfFileName || `${renewal.title} - Document.pdf`}
                    </span>
                    <span className="text-[10px] text-rose-700 font-bold">PDF Document File</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewImage(renewal.pdfUrl!, `${renewal.title} - PDF`, renewal.pdfFileName)}
                    className="p-2 bg-white hover:bg-slate-50 text-slate-800 rounded-xl border border-slate-200 text-xs font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                    title="View PDF"
                  >
                    <Eye size={13} />
                    <span>View</span>
                  </button>
                  <a
                    href={renewal.pdfUrl}
                    download={renewal.pdfFileName || `${renewal.title.toLowerCase().replace(/\s+/g, '_')}_document.pdf`}
                    className="p-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                    title="Download PDF"
                  >
                    <Download size={13} />
                    <span>Download</span>
                  </a>
                </div>
              </div>
            </div>
          ) : (renewal.frontImageUrl || renewal.backImageUrl) ? (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Attached Document Scans</span>
              <div className="grid grid-cols-2 gap-3">
                {renewal.frontImageUrl && (
                  <div
                    onClick={() => onPreviewImage(renewal.frontImageUrl!, `${renewal.title} - Front Scan`)}
                    className="group relative bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 cursor-pointer aspect-video flex items-center justify-center hover:shadow-md transition-all"
                  >
                    <img src={renewal.frontImageUrl} alt="Front Scan" className="w-full h-full object-cover group-hover:scale-105 transition-all" />
                    <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                      <Eye size={14} />
                      <span>View Front</span>
                    </div>
                    <span className="absolute bottom-1 left-1.5 text-[9px] font-bold bg-slate-900/80 text-white px-1.5 py-0.5 rounded-md">
                      Front
                    </span>
                  </div>
                )}
                {renewal.backImageUrl && (
                  <div
                    onClick={() => onPreviewImage(renewal.backImageUrl!, `${renewal.title} - Back Scan`)}
                    className="group relative bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 cursor-pointer aspect-video flex items-center justify-center hover:shadow-md transition-all"
                  >
                    <img src={renewal.backImageUrl} alt="Back Scan" className="w-full h-full object-cover group-hover:scale-105 transition-all" />
                    <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                      <Eye size={14} />
                      <span>View Back</span>
                    </div>
                    <span className="absolute bottom-1 left-1.5 text-[9px] font-bold bg-slate-900/80 text-white px-1.5 py-0.5 rounded-md">
                      Back
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {renewal.customFields && renewal.customFields.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Extra Attributes</span>
              <div className="space-y-1">
                {renewal.customFields.map((f, idx) => (
                  <div key={idx} className="flex justify-between text-xs bg-slate-50 p-2 rounded-xl">
                    <span className="text-slate-500 font-bold">{f.key}</span>
                    <span className="font-bold text-slate-900">{f.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {renewal.notes && (
            <div className="space-y-1 pt-2 border-t border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Memo</span>
              <p className="text-xs text-slate-700 font-medium bg-slate-50 p-3 rounded-xl whitespace-pre-wrap">
                {renewal.notes}
              </p>
            </div>
          )}

          {/* Quick Action buttons */}
          <div className="pt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRenew}
              className="py-3 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
            >
              <RotateCcw size={15} />
              <span>Renew Document</span>
            </button>
            <button
              type="button"
              onClick={onViewHistory}
              className="py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
            >
              <History size={15} />
              <span>History Log ({historyCount})</span>
            </button>
          </div>

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-200 transition-all cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={onEdit}
              className="flex-1 py-2.5 border border-slate-300 text-slate-800 font-bold rounded-xl text-xs hover:bg-slate-50 transition-all cursor-pointer"
            >
              Edit Details
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// Modal for executing a new renewal & attaching the renewed document (Images OR PDF)
function RenewDocumentModal({
  renewal,
  onClose,
  onViewHistory,
  onPreviewImage
}: {
  renewal: Renewal;
  onClose: () => void;
  onViewHistory: () => void;
  onPreviewImage?: (url: string, title: string, fileName?: string) => void;
}) {
  const calculateDefaultNewExpiry = () => {
    try {
      const base = renewal.expiryDate ? new Date(renewal.expiryDate + 'T00:00:00') : new Date();
      if (!isNaN(base.getTime())) {
        base.setFullYear(base.getFullYear() + 1);
        return format(base, 'yyyy-MM-dd');
      }
    } catch {
      // fallback
    }
    const fallback = new Date();
    fallback.setFullYear(fallback.getFullYear() + 1);
    return format(fallback, 'yyyy-MM-dd');
  };

  const [renewalDate, setRenewalDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [expiryDate, setExpiryDate] = useState(calculateDefaultNewExpiry());
  const [issueDate, setIssueDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [documentNumber, setDocumentNumber] = useState(renewal.documentNumber || '');
  const [renewalCost, setRenewalCost] = useState<number | ''>('');
  const [renewalNotes, setRenewalNotes] = useState('');
  const [notes, setNotes] = useState(renewal.notes || '');

  // Alternating Upload Mode: 'images' or 'pdf'
  const [uploadMode, setUploadMode] = useState<'images' | 'pdf'>(
    renewal.uploadType === 'pdf' || renewal.pdfUrl ? 'pdf' : 'images'
  );

  // Renewed document scans (front & back)
  const [frontImageUrl, setFrontImageUrl] = useState('');
  const [backImageUrl, setBackImageUrl] = useState('');

  // Renewed document PDF
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfFileSize, setPdfFileSize] = useState<number | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick Extender buttons
  const extendExpiry = (yearsToAdd: number, monthsToAdd: number = 0) => {
    try {
      const base = new Date((renewalDate || format(new Date(), 'yyyy-MM-dd')) + 'T00:00:00');
      if (yearsToAdd) base.setFullYear(base.getFullYear() + yearsToAdd);
      if (monthsToAdd) base.setMonth(base.getMonth() + monthsToAdd);
      setExpiryDate(format(base, 'yyyy-MM-dd'));
    } catch {
      // ignore
    }
  };

  const handleImageFile = (file: File, setter: (base64: string) => void) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      setter(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handlePdfFile = (file: File) => {
    if (file.size > 700 * 1024) {
      setErrorMsg('PDF file exceeds 700KB (Firestore 1MB limit). Please upload a smaller PDF or use document image scans.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const b64 = e.target?.result as string;
      setPdfUrl(b64);
      setPdfFileName(file.name);
      setPdfFileSize(file.size);
      handleScanRenewedDoc(b64);
    };
    reader.readAsDataURL(file);
  };

  // Quick AI Scan for the renewed document (handles image base64 or PDF base64)
  const handleScanRenewedDoc = async (dataUrl: string, backUrl?: string) => {
    if (!dataUrl) return;
    setIsScanning(true);
    setScanStatus('Scanning renewed document with AI...');
    try {
      const data = await renewalsService.scanCardWithGemini(dataUrl, backUrl);
      if (data.expiryDate) {
        setExpiryDate(normalizeToYYYYMMDD(data.expiryDate));
      }
      if (data.issueDate) {
        setIssueDate(normalizeToYYYYMMDD(data.issueDate));
      }
      if (data.documentNumber) {
        setDocumentNumber(data.documentNumber);
      }
      if (data.notes && !renewalNotes) {
        setRenewalNotes(`Scanned AI remarks: ${data.notes}`);
      }
    } catch (err: any) {
      console.warn('AI scan error:', err);
      setErrorMsg(err.message || 'Could not auto-extract fields. Please verify dates manually.');
      setTimeout(() => setErrorMsg(null), 5000);
    } finally {
      setIsScanning(false);
      setScanStatus('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expiryDate) {
      setErrorMsg('Please specify the new Expiry Date for the renewed document.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const compressedFront = (uploadMode === 'images' && frontImageUrl) ? await compressImageBase64(frontImageUrl) : undefined;
      const compressedBack = (uploadMode === 'images' && backImageUrl) ? await compressImageBase64(backImageUrl) : undefined;

      await renewalsService.executeRenewal(renewal.id, renewal, {
        renewalDate: normalizeToYYYYMMDD(renewalDate),
        expiryDate: normalizeToYYYYMMDD(expiryDate),
        issueDate: issueDate ? normalizeToYYYYMMDD(issueDate) : undefined,
        documentNumber: documentNumber.trim() || undefined,
        frontImageUrl: uploadMode === 'images' ? compressedFront : undefined,
        backImageUrl: uploadMode === 'images' ? compressedBack : undefined,
        pdfUrl: uploadMode === 'pdf' ? (pdfUrl || undefined) : undefined,
        pdfFileName: uploadMode === 'pdf' ? (pdfFileName || undefined) : undefined,
        uploadType: uploadMode,
        renewalCost: typeof renewalCost === 'number' ? renewalCost : undefined,
        renewalNotes: renewalNotes.trim() || undefined,
        notes: notes.trim() || undefined
      });

      onClose();
    } catch (err: any) {
      console.error('Failed to execute renewal:', err);
      setErrorMsg(err?.message || 'Failed to execute renewal. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-lg w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="p-6 pb-4 bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-1.5 text-emerald-400">
              <RotateCcw size={15} />
              <span className="text-[10px] font-black tracking-widest uppercase">
                Execute Renewal
              </span>
            </div>
            <h3 className="text-xl font-black text-white mt-0.5">{renewal.title}</h3>
            <p className="text-xs text-slate-300 font-medium">
              Record new renewal cycle and upload renewed document scans or a PDF file.
            </p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-white text-lg cursor-pointer">
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold p-3 rounded-xl flex items-center gap-2">
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Current vs New Validity Banner */}
          <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between text-xs font-bold">
            <div>
              <span className="text-[9px] uppercase tracking-wider text-slate-500 block">Previous Expiry</span>
              <span className="text-slate-900 font-black">{renewal.expiryDate || 'N/A'}</span>
            </div>
            <ArrowRight size={16} className="text-emerald-600" />
            <div>
              <span className="text-[9px] uppercase tracking-wider text-emerald-700 block">New Expiry</span>
              <span className="text-emerald-700 font-black">{expiryDate || 'Set below'}</span>
            </div>
          </div>

          {/* Dates & Numbers */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                Renewal Execution Date *
              </label>
              <input
                type="date"
                required
                value={renewalDate}
                onChange={(e) => setRenewalDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                New Expiry Date *
              </label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            {/* Quick Expiry Extenders */}
            <div className="col-span-2 flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold text-slate-400">Quick Extend:</span>
              <button
                type="button"
                onClick={() => extendExpiry(0, 6)}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
              >
                +6 Months
              </button>
              <button
                type="button"
                onClick={() => extendExpiry(1, 0)}
                className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
              >
                +1 Year
              </button>
              <button
                type="button"
                onClick={() => extendExpiry(2, 0)}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
              >
                +2 Years
              </button>
              <button
                type="button"
                onClick={() => extendExpiry(3, 0)}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
              >
                +3 Years
              </button>
              <button
                type="button"
                onClick={() => extendExpiry(5, 0)}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
              >
                +5 Years
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                New Issue Date
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                New / Updated Doc #
              </label>
              <input
                type="text"
                placeholder={renewal.documentNumber || 'New document number'}
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-mono font-bold outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                Renewal Fee / Premium Paid
              </label>
              <input
                type="number"
                step="any"
                placeholder="0.00"
                value={renewalCost}
                onChange={(e) => setRenewalCost(e.target.value === '' ? '' : parseFloat(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase">
                Receipt / Ref #
              </label>
              <input
                type="text"
                placeholder="Transaction or receipt #"
                value={renewalNotes}
                onChange={(e) => setRenewalNotes(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold outline-none"
              />
            </div>
          </div>

          {/* Renewed Document Upload Section: Alternating between Images and PDF */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block">
                  Add Renewed Document
                </label>
                <span className="text-[10px] text-slate-400 font-medium">
                  Upload card photos OR a renewed PDF document.
                </span>
              </div>
            </div>

            {/* Alternating Tab Selector */}
            <div className="flex bg-slate-100 p-1 rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setUploadMode('images')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'images'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileImage size={14} className={uploadMode === 'images' ? 'text-emerald-600' : ''} />
                <span>Front & Back Scans</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadMode('pdf')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  uploadMode === 'pdf'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText size={14} className={uploadMode === 'pdf' ? 'text-rose-600' : ''} />
                <span>PDF Document Upload</span>
              </button>
            </div>

            {isScanning && (
              <div className="p-2.5 bg-sky-50 rounded-xl text-sky-800 text-[11px] font-bold flex items-center gap-2 border border-sky-200">
                <Loader2 size={14} className="animate-spin text-sky-600" />
                <span>{scanStatus}</span>
              </div>
            )}

            {/* View 1: PDF Document Upload */}
            {uploadMode === 'pdf' ? (
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                {pdfUrl ? (
                  <div className="bg-white p-3.5 rounded-xl border border-rose-200 flex items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2.5 bg-rose-100 text-rose-700 rounded-xl shrink-0">
                        <FileText size={22} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-black text-slate-900 block truncate max-w-[200px]">
                          {pdfFileName || 'Renewed_Document.pdf'}
                        </span>
                        <span className="text-[10px] text-slate-500 font-bold">
                          {pdfFileSize ? `${Math.round(pdfFileSize / 1024)} KB • ` : ''}PDF Ready
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onPreviewImage && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(pdfUrl, 'Renewed Document PDF', pdfFileName)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-all cursor-pointer"
                          title="Preview PDF"
                        >
                          View
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={() => handleScanRenewedDoc(pdfUrl)}
                        className="px-2.5 py-1.5 bg-sky-100 hover:bg-sky-200 text-sky-800 rounded-lg text-xs font-black flex items-center gap-1 transition-all cursor-pointer"
                        title="Extract data with AI"
                      >
                        <Sparkles size={11} />
                        <span>Autofill</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfUrl('');
                          setPdfFileName('');
                          setPdfFileSize(null);
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove PDF"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-slate-300 hover:border-rose-500 rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all bg-white hover:bg-rose-50/30">
                    <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100">
                      <FileText size={24} />
                    </div>
                    <div className="text-center">
                      <span className="text-xs font-black text-slate-800 block">Upload Renewed Document PDF</span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">
                        Select renewed policy schedule, certificate, or receipt PDF (under 1.8MB)
                      </span>
                    </div>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handlePdfFile(file);
                      }}
                    />
                  </label>
                )}
              </div>
            ) : (
              /* View 2: Front & Back Image Upload */
              <div className="space-y-2">
                <div className="flex justify-end">
                  {frontImageUrl && (
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => handleScanRenewedDoc(frontImageUrl, backImageUrl)}
                      className="px-2.5 py-1 bg-sky-100 hover:bg-sky-200 text-sky-800 rounded-xl text-[10px] font-black flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Sparkles size={11} />
                      <span>{isScanning ? 'Scanning...' : 'AI Autofill'}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {/* Front Renewed Image */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-700 block mb-1.5 flex items-center gap-1">
                        <FileImage size={12} className="text-emerald-600" />
                        Renewed Front Scan
                      </span>
                      {frontImageUrl ? (
                        <div className="relative rounded-xl overflow-hidden border border-slate-200 group aspect-video bg-slate-900 flex items-center justify-center">
                          <img src={frontImageUrl} alt="Renewed front" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                            {onPreviewImage && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(frontImageUrl, 'Renewed Front Scan')}
                                className="p-1 bg-white/80 hover:bg-white text-slate-900 rounded-lg text-[10px] cursor-pointer"
                                title="Preview"
                              >
                                <Eye size={12} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setFrontImageUrl('')}
                              className="p-1 bg-rose-600 text-white rounded-lg text-[10px] cursor-pointer"
                              title="Remove"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label className="border border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-3 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all bg-white hover:bg-emerald-50/50 aspect-video">
                          <Camera size={18} className="text-slate-400" />
                          <span className="text-[10px] font-bold text-slate-500">Upload Front</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                handleImageFile(file, (b64) => {
                                  setFrontImageUrl(b64);
                                  handleScanRenewedDoc(b64, backImageUrl);
                                });
                              }
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Back Renewed Image */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-700 block mb-1.5 flex items-center gap-1">
                        <FileImage size={12} className="text-slate-500" />
                        Renewed Back Scan (Optional)
                      </span>
                      {backImageUrl ? (
                        <div className="relative rounded-xl overflow-hidden border border-slate-200 group aspect-video bg-slate-900 flex items-center justify-center">
                          <img src={backImageUrl} alt="Renewed back" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                            {onPreviewImage && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(backImageUrl, 'Renewed Back Scan')}
                                className="p-1 bg-white/80 hover:bg-white text-slate-900 rounded-lg text-[10px] cursor-pointer"
                                title="Preview"
                              >
                                <Eye size={12} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setBackImageUrl('')}
                              className="p-1 bg-rose-600 text-white rounded-lg text-[10px] cursor-pointer"
                              title="Remove"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label className="border border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-3 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all bg-white hover:bg-emerald-50/50 aspect-video">
                          <Camera size={18} className="text-slate-400" />
                          <span className="text-[10px] font-bold text-slate-500">Upload Back</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleImageFile(file, setBackImageUrl);
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1 pt-2">
            <label className="text-[10px] font-bold text-slate-400 uppercase">
              Renewal Memo & Remarks
            </label>
            <textarea
              rows={2}
              placeholder="e.g., Renewed via online banking portal, received acknowledgment #..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-medium outline-none resize-none"
            />
          </div>

          {/* Retention notice */}
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-[10px] text-slate-500 flex items-start gap-2">
            <ShieldCheck size={14} className="text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Automatic History Archive:</strong> Current details (Expiry: {renewal.expiryDate}) and attached files will be preserved in the previous instances audit log table.
            </span>
          </div>

          <div className="pt-2 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 text-slate-500 font-bold text-xs hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-[2] bg-emerald-600 hover:bg-emerald-500 text-white font-black py-3 rounded-xl shadow-md text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Executing Renewal...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} />
                  <span>Execute Renewal & Save</span>
                </>
              )}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// Modal for retaining and inspecting previous instances of renewals in a log and table
function RenewalHistoryModal({
  renewal,
  onClose,
  onRenew,
  onPreviewImage,
  onDeleteRecord
}: {
  renewal: Renewal;
  onClose: () => void;
  onRenew: () => void;
  onPreviewImage: (url: string, title: string, fileName?: string) => void;
  onDeleteRecord: (recId: string) => void;
}) {
  const sym = useCurrencySymbol();
  const [viewMode, setViewMode] = useState<'table' | 'timeline'>('table');
  const [searchTerm, setSearchTerm] = useState('');

  const history = Array.isArray(renewal.renewalHistory) ? renewal.renewalHistory : [];

  // Filter history items by search
  const filteredHistory = history.filter((item) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      (item.renewalDate && item.renewalDate.toLowerCase().includes(term)) ||
      (item.newExpiryDate && item.newExpiryDate.toLowerCase().includes(term)) ||
      (item.previousExpiryDate && item.previousExpiryDate.toLowerCase().includes(term)) ||
      (item.newDocumentNumber && item.newDocumentNumber.toLowerCase().includes(term)) ||
      (item.pdfFileName && item.pdfFileName.toLowerCase().includes(term)) ||
      (item.renewalNotes && item.renewalNotes.toLowerCase().includes(term))
    );
  });

  // Calculate total renewal expenses
  const totalCost = history.reduce((acc, curr) => acc + (typeof curr.renewalCost === 'number' ? curr.renewalCost : 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-md overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-[2rem] shadow-2xl max-w-4xl w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        {/* Top Header */}
        <div className="p-6 pb-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-1.5 text-sky-400">
              <History size={16} />
              <span className="text-[10px] font-black tracking-widest uppercase">
                Renewal History & Audit Log
              </span>
            </div>
            <h3 className="text-xl font-black text-white mt-0.5">{renewal.title}</h3>
            <p className="text-xs text-slate-300 font-medium">
              Historical record of past renewal executions, validity periods, and attached PDF/image documents.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRenew}
              className="hidden sm:flex items-center gap-1 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition-all shadow-sm cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Renew Again</span>
            </button>
            <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-white text-lg cursor-pointer">
              &times;
            </button>
          </div>
        </div>

        {/* Summary Metrics Bar */}
        <div className="bg-slate-50 border-b border-slate-200/80 p-4 px-6 grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[9px] text-slate-400 font-bold uppercase block">Total Cycles</span>
            <span className="text-base font-black text-slate-900">{history.length} renewal{history.length === 1 ? '' : 's'}</span>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[9px] text-slate-400 font-bold uppercase block">Current Expiry</span>
            <span className="text-base font-black text-rose-600">{renewal.expiryDate}</span>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[9px] text-slate-400 font-bold uppercase block">Total Spent</span>
            <span className="text-base font-black text-emerald-700">
              {totalCost > 0 ? `${sym}${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${sym}0.00`}
            </span>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[9px] text-slate-400 font-bold uppercase block">Last Renewed</span>
            <span className="text-base font-black text-slate-900">{renewal.lastRenewedAt || 'Never'}</span>
          </div>
        </div>

        {/* View Toggle & Filter Search Bar */}
        <div className="p-4 px-6 border-b border-slate-100 flex flex-col sm:flex-row gap-3 items-center justify-between shrink-0">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Table size={13} />
              <span>Log Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                viewMode === 'timeline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Layers size={13} />
              <span>Timeline View</span>
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 text-slate-400 w-3.5 h-3.5" />
            <input
              type="text"
              placeholder="Search history entries..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 overflow-y-auto flex-1 overscroll-contain">
          {history.length === 0 ? (
            <div className="text-center py-12 space-y-4 max-w-md mx-auto">
              <div className="w-14 h-14 rounded-3xl bg-sky-50 text-sky-600 flex items-center justify-center mx-auto border border-sky-100">
                <History size={28} />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900">No Past Renewal Instances Yet</h4>
                <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">
                  When you execute renewals for this entry using the <strong>Renew</strong> button, each cycle will automatically retain the previous expiry date, document number, cost, notes, and attached PDF/image files here.
                </p>
              </div>
              <button
                type="button"
                onClick={onRenew}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition-all shadow-md cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Execute First Renewal</span>
              </button>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="text-center py-8 text-xs font-bold text-slate-400">
              No renewal instances matched your search &quot;{searchTerm}&quot;.
            </div>
          ) : viewMode === 'table' ? (
            /* Table View */
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                    <th className="py-3 px-3.5">Cycle #</th>
                    <th className="py-3 px-3.5">Renewal Date</th>
                    <th className="py-3 px-3.5">Validity Transition</th>
                    <th className="py-3 px-3.5">Document #</th>
                    <th className="py-3 px-3.5">Cost / Fee</th>
                    <th className="py-3 px-3.5">Renewed Document</th>
                    <th className="py-3 px-3.5">Archived Prior Document</th>
                    <th className="py-3 px-3.5">Notes / Ref</th>
                    <th className="py-3 px-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                  {filteredHistory.map((item, index) => {
                    const cycleNumber = history.length - index;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                        {/* Cycle Number */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black">
                            Cycle #{cycleNumber}
                          </span>
                        </td>

                        {/* Renewal Execution Date */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <span className="font-bold text-slate-900 block">{item.renewalDate}</span>
                          <span className="text-[10px] text-slate-400 block">
                            {item.archivedAt ? format(new Date(item.archivedAt), 'HH:mm') : ''}
                          </span>
                        </td>

                        {/* Validity Transition */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-500 line-through text-[11px]">
                              {item.previousExpiryDate || 'N/A'}
                            </span>
                            <ArrowRight size={12} className="text-emerald-600" />
                            <span className="text-emerald-700 font-black">
                              {item.newExpiryDate}
                            </span>
                          </div>
                        </td>

                        {/* Document Number */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <span className="font-mono text-[11px] font-bold text-slate-900">
                            {item.newDocumentNumber || item.previousDocumentNumber || '-'}
                          </span>
                        </td>

                        {/* Cost */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {typeof item.renewalCost === 'number' && item.renewalCost > 0 ? (
                            <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                              {sym}{item.renewalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        {/* Renewed Document (PDF or Images) */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {item.pdfUrl ? (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.pdfUrl!, `Cycle #${cycleNumber} - Renewed PDF`, item.pdfFileName)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer transition-all shadow-xs"
                              title={item.pdfFileName || 'View Renewed PDF'}
                            >
                              <FileText size={13} className="text-rose-600" />
                              <span className="truncate max-w-[90px]">{item.pdfFileName || 'PDF Document'}</span>
                            </button>
                          ) : (item.frontImageUrl || item.backImageUrl) ? (
                            <div className="flex items-center gap-1.5">
                              {item.frontImageUrl ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewImage(item.frontImageUrl!, `Cycle #${cycleNumber} - Renewed Front`)}
                                  className="group relative w-8 h-8 rounded-lg overflow-hidden border border-slate-200 bg-slate-900 shrink-0 cursor-pointer shadow-xs"
                                  title="View Renewed Front"
                                >
                                  <img src={item.frontImageUrl} alt="Front" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                </button>
                              ) : null}
                              {item.backImageUrl ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewImage(item.backImageUrl!, `Cycle #${cycleNumber} - Renewed Back`)}
                                  className="group relative w-8 h-8 rounded-lg overflow-hidden border border-slate-200 bg-slate-900 shrink-0 cursor-pointer shadow-xs"
                                  title="View Renewed Back"
                                >
                                  <img src={item.backImageUrl} alt="Back" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                </button>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[10px] italic">None</span>
                          )}
                        </td>

                        {/* Archived Prior Document (PDF or Images) */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {item.previousPdfUrl ? (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.previousPdfUrl!, `Cycle #${cycleNumber} - Prior PDF`, item.previousPdfFileName)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-medium cursor-pointer transition-all shadow-xs"
                              title={item.previousPdfFileName || 'View Prior PDF'}
                            >
                              <FileText size={12} className="text-slate-500" />
                              <span className="truncate max-w-[85px]">{item.previousPdfFileName || 'Prior PDF'}</span>
                            </button>
                          ) : (item.previousFrontImageUrl || item.previousBackImageUrl) ? (
                            <div className="flex items-center gap-1.5">
                              {item.previousFrontImageUrl ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewImage(item.previousFrontImageUrl!, `Cycle #${cycleNumber} - Prior Front`)}
                                  className="group relative w-8 h-8 rounded-lg overflow-hidden border border-slate-200 bg-slate-800 opacity-80 hover:opacity-100 shrink-0 cursor-pointer shadow-xs"
                                  title="View Prior Front"
                                >
                                  <img src={item.previousFrontImageUrl} alt="Prior Front" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                </button>
                              ) : null}
                              {item.previousBackImageUrl ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewImage(item.previousBackImageUrl!, `Cycle #${cycleNumber} - Prior Back`)}
                                  className="group relative w-8 h-8 rounded-lg overflow-hidden border border-slate-200 bg-slate-800 opacity-80 hover:opacity-100 shrink-0 cursor-pointer shadow-xs"
                                  title="View Prior Back"
                                >
                                  <img src={item.previousBackImageUrl} alt="Prior Back" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                </button>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[10px] italic">None</span>
                          )}
                        </td>

                        {/* Notes / Ref */}
                        <td className="py-3 px-3.5 max-w-[200px]">
                          <span className="truncate block text-slate-600 text-[11px]" title={item.renewalNotes || ''}>
                            {item.renewalNotes || '-'}
                          </span>
                        </td>

                        {/* Action: Delete */}
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onDeleteRecord(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete this history record"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* Timeline View */
            <div className="space-y-4">
              {filteredHistory.map((item, index) => {
                const cycleNumber = history.length - index;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-3xl bg-slate-50 border border-slate-200 space-y-3 relative hover:shadow-sm transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white text-xs font-black">
                          Cycle #{cycleNumber}
                        </span>
                        <span className="text-xs font-bold text-slate-500">
                          Executed on {item.renewalDate}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {typeof item.renewalCost === 'number' && item.renewalCost > 0 && (
                          <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-xl text-xs font-black border border-emerald-200">
                            {sym}{item.renewalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                          title="Delete history log entry"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white p-3 rounded-2xl border border-slate-200/80">
                      <div>
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">Validity Period</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-slate-400 line-through">{item.previousExpiryDate || 'N/A'}</span>
                          <ArrowRight size={12} className="text-emerald-600" />
                          <span className="text-emerald-700 font-black">{item.newExpiryDate}</span>
                        </div>
                      </div>

                      {item.newDocumentNumber && (
                        <div>
                          <span className="text-[9px] uppercase font-bold text-slate-400 block">Document Number</span>
                          <span className="font-mono font-bold text-slate-900">{item.newDocumentNumber}</span>
                        </div>
                      )}

                      {item.renewalNotes && (
                        <div className="col-span-full">
                          <span className="text-[9px] uppercase font-bold text-slate-400 block">Remarks / Receipt</span>
                          <p className="text-slate-700 font-medium text-xs mt-0.5">{item.renewalNotes}</p>
                        </div>
                      )}
                    </div>

                    {/* Files & Scans gallery for this cycle */}
                    {(item.pdfUrl || item.previousPdfUrl || item.frontImageUrl || item.backImageUrl || item.previousFrontImageUrl || item.previousBackImageUrl) && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">Cycle Documents</span>
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.pdfUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.pdfUrl!, `Cycle #${cycleNumber} - Renewed PDF`, item.pdfFileName)}
                              className="flex items-center gap-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 p-2 pr-3 rounded-xl text-xs font-bold text-rose-800 transition-all cursor-pointer shadow-xs"
                            >
                              <FileText size={16} className="text-rose-600" />
                              <span>{item.pdfFileName || 'Renewed PDF Document'}</span>
                            </button>
                          )}
                          {item.frontImageUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.frontImageUrl!, `Cycle #${cycleNumber} - Renewed Front Scan`)}
                              className="flex items-center gap-1.5 bg-white border border-slate-200 hover:border-emerald-500 p-1.5 pr-2.5 rounded-xl text-xs font-bold text-slate-800 transition-all cursor-pointer shadow-xs"
                            >
                              <img src={item.frontImageUrl} alt="Front" className="w-6 h-6 object-cover rounded-lg bg-slate-900" />
                              <span>Renewed Front</span>
                            </button>
                          )}
                          {item.backImageUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.backImageUrl!, `Cycle #${cycleNumber} - Renewed Back Scan`)}
                              className="flex items-center gap-1.5 bg-white border border-slate-200 hover:border-emerald-500 p-1.5 pr-2.5 rounded-xl text-xs font-bold text-slate-800 transition-all cursor-pointer shadow-xs"
                            >
                              <img src={item.backImageUrl} alt="Back" className="w-6 h-6 object-cover rounded-lg bg-slate-900" />
                              <span>Renewed Back</span>
                            </button>
                          )}
                          {item.previousPdfUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.previousPdfUrl!, `Cycle #${cycleNumber} - Prior PDF`, item.previousPdfFileName)}
                              className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 p-2 pr-3 rounded-xl text-xs font-medium text-slate-700 transition-all cursor-pointer shadow-xs"
                            >
                              <FileText size={15} className="text-slate-500" />
                              <span>{item.previousPdfFileName || 'Prior PDF'}</span>
                            </button>
                          )}
                          {item.previousFrontImageUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.previousFrontImageUrl!, `Cycle #${cycleNumber} - Prior Front Scan`)}
                              className="flex items-center gap-1.5 bg-white/70 border border-slate-200 hover:border-slate-400 p-1.5 pr-2.5 rounded-xl text-xs font-medium text-slate-600 transition-all cursor-pointer shadow-xs"
                            >
                              <img src={item.previousFrontImageUrl} alt="Prior Front" className="w-6 h-6 object-cover rounded-lg bg-slate-800" />
                              <span>Prior Front</span>
                            </button>
                          )}
                          {item.previousBackImageUrl && (
                            <button
                              type="button"
                              onClick={() => onPreviewImage(item.previousBackImageUrl!, `Cycle #${cycleNumber} - Prior Back Scan`)}
                              className="flex items-center gap-1.5 bg-white/70 border border-slate-200 hover:border-slate-400 p-1.5 pr-2.5 rounded-xl text-xs font-medium text-slate-600 transition-all cursor-pointer shadow-xs"
                            >
                              <img src={item.previousBackImageUrl} alt="Prior Back" className="w-6 h-6 object-cover rounded-lg bg-slate-800" />
                              <span>Prior Back</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 px-6 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] font-bold text-slate-500">
            {history.length} instance{history.length === 1 ? '' : 's'} retained
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRenew}
              className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Renew Document</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-all cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// Lightbox Modal for Previewing Attached Document Scans (Images & PDF documents)
function ImageViewerModal({
  preview,
  onClose
}: {
  preview: { url: string; title: string; fileName?: string };
  onClose: () => void;
}) {
  const isPdf = preview.url.startsWith('data:application/pdf') || preview.url.includes('application/pdf') || preview.url.endsWith('.pdf');
  const downloadFileName = preview.fileName || `${preview.title.toLowerCase().replace(/\s+/g, '_')}.${isPdf ? 'pdf' : 'jpg'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-slate-900 rounded-3xl max-w-4xl w-full overflow-hidden shadow-2xl flex flex-col my-auto border border-white/10"
      >
        <div className="p-4 px-6 bg-slate-950 text-white flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {isPdf ? (
              <FileText size={18} className="text-rose-500 shrink-0" />
            ) : (
              <FileImage size={18} className="text-sky-400 shrink-0" />
            )}
            <h4 className="text-sm font-black text-white truncate">{preview.fileName || preview.title}</h4>
            {isPdf && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 shrink-0">
                PDF Document
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={preview.url}
              download={downloadFileName}
              className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-slate-200 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-bold"
              title="Download file"
            >
              <Download size={15} />
              <span className="hidden sm:inline">Download</span>
            </a>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-full text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 flex items-center justify-center bg-black/60 min-h-[350px] max-h-[82vh] overflow-hidden">
          {isPdf ? (
            <div className="w-full h-[72vh] flex flex-col items-center justify-center">
              <object
                data={preview.url}
                type="application/pdf"
                className="w-full h-full rounded-2xl bg-slate-950 border border-white/10"
              >
                <div className="text-center p-8 space-y-4">
                  <FileText size={48} className="text-rose-500 mx-auto" />
                  <p className="text-sm font-bold text-white">PDF Document Ready</p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    In-browser embedded PDF preview is not supported by your browser. You can download and open the document directly.
                  </p>
                  <a
                    href={preview.url}
                    download={downloadFileName}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
                  >
                    <Download size={15} />
                    <span>Download & Open PDF</span>
                  </a>
                </div>
              </object>
            </div>
          ) : (
            <img
              src={preview.url}
              alt={preview.title}
              className="max-w-full max-h-[72vh] object-contain rounded-2xl shadow-lg"
            />
          )}
        </div>
      </motion.div>
    </div>
  );
}

