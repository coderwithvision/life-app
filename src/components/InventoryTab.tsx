import React, { useState, useEffect, useMemo } from 'react';
import { useBackLayer } from '../utils/backNav';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Package, 
  Plus, 
  Users as UsersIcon, 
  Camera, 
  Search, 
  Filter, 
  ArrowUpDown, 
  Calendar, 
  Tag, 
  User, 
  CheckCircle, 
  Clock, 
  Trash2, 
  Edit3, 
  Copy,
  Sparkles, 
  AlertCircle,
  FileText,
  Shield,
  Layers,
  ChevronRight,
  ChevronDown,
  ShoppingBag,
  Zap,
  Archive,
  Check,
  X
} from 'lucide-react';
import { InventoryItem, InventoryUser } from '../types';
import { collection, addDoc, updateDoc, deleteDoc, doc, query, where, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType } from '../types';
import { AiBandwidthWidget } from './AiBandwidthWidget';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { calculateCommissionedDuration, getEffectiveInventoryStatus } from '../utils/commissionedDuration';
import { getAllCategories, saveCustomCategory } from '../utils/categoryManager';
import { recordAiCall } from '../utils/aiUsageTracker';
import { downscaleForAi } from '../utils/imageScale';
import { checkPreflightAiLimits, recordCloudAiUsage } from '../services/aiUsageCloudService';
import { apiFetch } from '../lib/api';

const DEFAULT_INVENTORY_CATEGORIES = [
  'Electronics',
  'Appliances',
  'Furniture',
  'Tools',
  'IT Equipment',
  'Hardware',
  'Office Supplies',
  'Kitchenware',
  'Vehicles & Parts',
  'Machinery',
  'Safety Gear',
  'Other'
];

export function InventoryTab() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [users, setUsers] = useState<InventoryUser[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'purchased' | 'commissioned' | 'decommissioned' | 'users'>('commissioned');
  const [sortBy, setSortBy] = useState<'date-asc' | 'date-desc' | 'name-asc' | 'category' | 'commissioned-duration'>('date-asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  
  // Modal states
  const [showItemModal, setShowItemModal] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<InventoryItem | null>(null);
  const [userToDelete, setUserToDelete] = useState<InventoryUser | null>(null);

  useBodyScrollLock(showItemModal || showUserModal || Boolean(itemToDelete) || Boolean(userToDelete));
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [editingUser, setEditingUser] = useState<InventoryUser | null>(null);
  useBackLayer(showItemModal, () => { setShowItemModal(false); setEditingItem(null); });
  useBackLayer(showUserModal, () => { setShowUserModal(false); setEditingUser(null); });
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');

  // Form states for item
  const [title, setTitle] = useState('');
  const [productType, setProductType] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [size, setSize] = useState('');
  const [grade, setGrade] = useState('');
  const [color, setColor] = useState('');
  const [category, setCategory] = useState('Electronics');
  const [isCustomCategoryMode, setIsCustomCategoryMode] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');

  // Assignee states (existing or on-the-fly new user creation)
  const [assignedUserId, setAssignedUserId] = useState('');
  const [isInlineUserMode, setIsInlineUserMode] = useState(false);
  const [inlineUserName, setInlineUserName] = useState('');
  const [inlineUserRole, setInlineUserRole] = useState('Team Member');
  const [inlineUserDept, setInlineUserDept] = useState('');
  const [inlineUserEmail, setInlineUserEmail] = useState('');

  const [dateOfPurchase, setDateOfPurchase] = useState(new Date().toISOString().split('T')[0]);
  const [dateOfCommissioning, setDateOfCommissioning] = useState('');
  const [dateOfDecommissioning, setDateOfDecommissioning] = useState('');
  const [status, setStatus] = useState<'purchased' | 'commissioned' | 'decommissioned'>('purchased');
  const [otherFeatures, setOtherFeatures] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [notes, setNotes] = useState('');

  // Form states for user
  const [userName, setUserName] = useState('');
  const [userRole, setUserRole] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userDept, setUserDept] = useState('');

  const currentUserUid = auth.currentUser?.uid;

  // Dynamically pooled categories: defaults + database records + user custom categories
  const availableCategories = useMemo(() => {
    return getAllCategories('inventory', DEFAULT_INVENTORY_CATEGORIES, items.map(i => i.category));
  }, [items]);

  useEffect(() => {
    if (!currentUserUid) return;

    // Fetch Inventory Items
    const itemsQuery = query(collection(db, 'inventoryItems'), where('userId', '==', currentUserUid));
    const unsubscribeItems = onSnapshot(itemsQuery, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryItem));
      setItems(fetched);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'inventoryItems'));

    // Fetch Inventory Users
    const usersQuery = query(collection(db, 'inventoryUsers'), where('userId', '==', currentUserUid));
    const unsubscribeUsers = onSnapshot(usersQuery, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryUser));
      setUsers(fetched);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'inventoryUsers'));

    return () => {
      unsubscribeItems();
      unsubscribeUsers();
    };
  }, [currentUserUid]);

  const handleScanLabel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    setScanStatus('Reading product label/tag...');

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = reader.result as string;
        setScanStatus('AI analyzing label details...');

        // 1. Pre-flight check against cloud database (15 RPM, 1,500 RPD, 1.5B TPD)
        const uid = currentUserUid || auth.currentUser?.uid;
        await checkPreflightAiLimits(uid);

        const res = await apiFetch('/api/scan-inventory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: await downscaleForAi(base64) })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to scan label');
        
        const tokenCount = data.usage?.totalTokenCount || 750;

        // 2. Update cloud database with the new token and request counts
        if (uid) {
          await recordCloudAiUsage(
            uid,
            '/api/scan-inventory',
            tokenCount,
            data.usage?.promptTokenCount,
            data.usage?.candidatesTokenCount
          ).catch(console.warn);
        }
        recordAiCall('/api/scan-inventory', tokenCount, data.usage?.promptTokenCount, data.usage?.candidatesTokenCount);

        const parsed = data.data;
        if (parsed.title) setTitle(parsed.title);
        if (parsed.productType) setProductType(parsed.productType);
        if (parsed.brand) setBrand(parsed.brand);
        if (parsed.model) setModel(parsed.model);
        if (parsed.size) setSize(parsed.size);
        if (parsed.grade) setGrade(parsed.grade);
        if (parsed.color) setColor(parsed.color);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.otherFeatures) setOtherFeatures(parsed.otherFeatures);
        if (parsed.notes) setNotes(parsed.notes);
        setImageUrl(base64);

        setScanStatus('Label scanned successfully!');
        setTimeout(() => setIsScanning(false), 1500);
      } catch (err: any) {
        console.error(err);
        setScanStatus(`Scan failed: ${err.message}`);
        setTimeout(() => setIsScanning(false), 2500);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleQuickCreateUser = async () => {
    if (!currentUserUid || !inlineUserName.trim()) return;
    try {
      const docRef = await addDoc(collection(db, 'inventoryUsers'), {
        name: inlineUserName.trim(),
        role: inlineUserRole.trim() || 'Team Member',
        department: inlineUserDept.trim() || 'General',
        email: inlineUserEmail.trim() || '',
        userId: currentUserUid,
        createdAt: serverTimestamp()
      });
      setAssignedUserId(docRef.id);
      setIsInlineUserMode(false);
      setInlineUserName('');
      setInlineUserRole('Team Member');
      setInlineUserDept('');
      setInlineUserEmail('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'inventoryUsers');
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserUid || !title.trim()) return;

    try {
      // Determine final category (custom input or selected)
      let finalCategory = category.trim();
      if (isCustomCategoryMode && customCategoryInput.trim()) {
        finalCategory = customCategoryInput.trim();
        saveCustomCategory('inventory', finalCategory);
      } else if (finalCategory && finalCategory !== '__custom__') {
        saveCustomCategory('inventory', finalCategory);
      }
      if (!finalCategory || finalCategory === '__custom__') {
        finalCategory = 'General';
      }

      // If user entered inline new user details, create user in inventoryUsers
      let finalAssignedUserId = assignedUserId || null;
      if (isInlineUserMode && inlineUserName.trim()) {
        try {
          const userDoc = await addDoc(collection(db, 'inventoryUsers'), {
            name: inlineUserName.trim(),
            role: inlineUserRole.trim() || 'Team Member',
            department: inlineUserDept.trim() || 'General',
            email: inlineUserEmail.trim() || '',
            userId: currentUserUid,
            createdAt: serverTimestamp()
          });
          finalAssignedUserId = userDoc.id;
        } catch (uErr) {
          console.error('Failed to auto-create user', uErr);
        }
      }

      // Auto-derive effective status if commissioning or decommissioning date is entered
      let finalStatus: 'purchased' | 'commissioned' | 'decommissioned' = status;
      if (dateOfDecommissioning && dateOfDecommissioning.trim() !== '') {
        finalStatus = 'decommissioned';
      } else if (dateOfCommissioning && dateOfCommissioning.trim() !== '') {
        finalStatus = 'commissioned';
      } else if (status === 'commissioned') {
        finalStatus = 'commissioned';
      }

      const finalCommissioningDate = dateOfCommissioning && dateOfCommissioning.trim() !== ''
        ? dateOfCommissioning.trim()
        : (finalStatus === 'commissioned' ? (dateOfPurchase || new Date().toISOString().split('T')[0]) : null);

      const finalDecommissioningDate = dateOfDecommissioning && dateOfDecommissioning.trim() !== ''
        ? dateOfDecommissioning.trim()
        : null;

      const itemData = {
        title: title.trim(),
        productType: productType.trim() || 'General Product',
        brand: brand.trim() || 'Unknown Brand',
        model: model.trim() || '-',
        size: size.trim(),
        grade: grade.trim(),
        color: color.trim(),
        category: finalCategory,
        assignedUserId: finalAssignedUserId,
        dateOfPurchase: dateOfPurchase || new Date().toISOString().split('T')[0],
        dateOfCommissioning: finalCommissioningDate,
        dateOfDecommissioning: finalDecommissioningDate,
        status: finalStatus,
        otherFeatures: otherFeatures.trim(),
        imageUrl: imageUrl || null,
        notes: notes.trim(),
        userId: currentUserUid
      };

      if (editingItem) {
        await updateDoc(doc(db, 'inventoryItems', editingItem.id), itemData);
      } else {
        await addDoc(collection(db, 'inventoryItems'), {
          ...itemData,
          createdAt: serverTimestamp()
        });
      }

      resetItemForm();
      setShowItemModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'inventoryItems');
    }
  };

  const confirmDeleteItem = async () => {
    if (!itemToDelete) return;
    const id = itemToDelete.id;
    setItemToDelete(null);
    try {
      await deleteDoc(doc(db, 'inventoryItems', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'inventoryItems');
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserUid || !userName.trim()) return;

    try {
      const userData = {
        name: userName.trim(),
        role: userRole.trim() || 'Team Member',
        email: userEmail.trim(),
        department: userDept.trim() || 'General',
        userId: currentUserUid
      };

      if (editingUser) {
        await updateDoc(doc(db, 'inventoryUsers', editingUser.id), userData);
      } else {
        await addDoc(collection(db, 'inventoryUsers'), {
          ...userData,
          createdAt: serverTimestamp()
        });
      }

      resetUserForm();
      setShowUserModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'inventoryUsers');
    }
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    const id = userToDelete.id;
    setUserToDelete(null);
    try {
      await deleteDoc(doc(db, 'inventoryUsers', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'inventoryUsers');
    }
  };

  const resetItemForm = () => {
    setTitle('');
    setProductType('');
    setBrand('');
    setModel('');
    setSize('');
    setGrade('');
    setColor('');
    setCategory('Electronics');
    setIsCustomCategoryMode(false);
    setCustomCategoryInput('');
    setAssignedUserId('');
    setIsInlineUserMode(false);
    setInlineUserName('');
    setInlineUserRole('Team Member');
    setInlineUserDept('');
    setInlineUserEmail('');
    setDateOfPurchase(new Date().toISOString().split('T')[0]);
    setDateOfCommissioning('');
    setDateOfDecommissioning('');
    setStatus('purchased');
    setOtherFeatures('');
    setImageUrl('');
    setNotes('');
    setEditingItem(null);
  };

  const resetUserForm = () => {
    setUserName('');
    setUserRole('');
    setUserEmail('');
    setUserDept('');
    setEditingUser(null);
  };

  const openEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setTitle(item.title);
    setProductType(item.productType);
    setBrand(item.brand);
    setModel(item.model);
    setSize(item.size || '');
    setGrade(item.grade || '');
    setColor(item.color || '');
    setCategory(item.category || 'Electronics');
    setIsCustomCategoryMode(false);
    setCustomCategoryInput('');
    setAssignedUserId(item.assignedUserId || '');
    setIsInlineUserMode(false);
    setInlineUserName('');
    setInlineUserRole('Team Member');
    setInlineUserDept('');
    setInlineUserEmail('');
    setDateOfPurchase(item.dateOfPurchase);
    setDateOfCommissioning(item.dateOfCommissioning || '');
    setDateOfDecommissioning(item.dateOfDecommissioning || '');
    setStatus(getEffectiveInventoryStatus(item));
    setOtherFeatures(item.otherFeatures || '');
    setImageUrl(item.imageUrl || '');
    setNotes(item.notes || '');
    setShowItemModal(true);
  };

  const handleCloneItem = (item: InventoryItem) => {
    setEditingItem(null);
    setTitle(item.title ? `${item.title} (Copy)` : 'Cloned Product');
    setProductType(item.productType || '');
    setBrand(item.brand || '');
    setModel(item.model || '');
    setSize(item.size || '');
    setGrade(item.grade || '');
    setColor(item.color || '');
    setCategory(item.category || 'Electronics');
    setIsCustomCategoryMode(false);
    setCustomCategoryInput('');
    setAssignedUserId(item.assignedUserId || '');
    setIsInlineUserMode(false);
    setInlineUserName('');
    setInlineUserRole('Team Member');
    setInlineUserDept('');
    setInlineUserEmail('');
    setDateOfPurchase(item.dateOfPurchase || new Date().toISOString().split('T')[0]);
    setDateOfCommissioning(item.dateOfCommissioning || '');
    setDateOfDecommissioning(item.dateOfDecommissioning || '');
    setStatus(getEffectiveInventoryStatus(item));
    setOtherFeatures(item.otherFeatures || '');
    setImageUrl(item.imageUrl || '');
    setNotes(item.notes || '');
    setShowItemModal(true);
  };

  const openEditUser = (u: InventoryUser) => {
    setEditingUser(u);
    setUserName(u.name);
    setUserRole(u.role);
    setUserEmail(u.email || '');
    setUserDept(u.department || '');
    setShowUserModal(true);
  };

  // Filter and Sort Items
  const filteredItems = items.filter(item => {
    const effectiveStatus = getEffectiveInventoryStatus(item);
    if (activeSubTab === 'purchased' && effectiveStatus !== 'purchased') return false;
    if (activeSubTab === 'commissioned' && effectiveStatus !== 'commissioned') return false;
    if (activeSubTab === 'decommissioned' && effectiveStatus !== 'decommissioned') return false;

    if (selectedCategoryFilter !== 'all' && item.category !== selectedCategoryFilter) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.productType.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const sortedItems = [...filteredItems].sort((a, b) => {
    if (sortBy === 'commissioned-duration') {
      const durA = calculateCommissionedDuration(a.dateOfCommissioning, a.dateOfDecommissioning, getEffectiveInventoryStatus(a), a.dateOfPurchase).totalDays;
      const durB = calculateCommissionedDuration(b.dateOfCommissioning, b.dateOfDecommissioning, getEffectiveInventoryStatus(b), b.dateOfPurchase).totalDays;
      return durB - durA; // Longest in service first
    } else if (sortBy === 'date-asc') {
      const dateA = a.dateOfCommissioning || a.dateOfPurchase;
      const dateB = b.dateOfCommissioning || b.dateOfPurchase;
      return dateA.localeCompare(dateB);
    } else if (sortBy === 'date-desc') {
      const dateA = a.dateOfCommissioning || a.dateOfPurchase;
      const dateB = b.dateOfCommissioning || b.dateOfPurchase;
      return dateB.localeCompare(dateA);
    } else if (sortBy === 'name-asc') {
      return a.title.localeCompare(b.title);
    } else if (sortBy === 'category') {
      return a.category.localeCompare(b.category);
    }
    return 0;
  });

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-black text-slate-900 leading-tight">Inventory</h2>
          <p className="text-[13px] text-slate-400 font-semibold">{items.length} item{items.length === 1 ? '' : 's'} · {users.length} {users.length === 1 ? 'person' : 'people'}</p>
        </div>
        <button
          onClick={() => { resetItemForm(); setShowItemModal(true); }}
          className="bg-slate-900 text-white font-bold px-3.5 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition"
        >
          <Plus size={16} /> Add item
        </button>
      </div>

      {/* Status tiles double as the tabs */}
      <div className="grid grid-cols-4 gap-2">
        {([
          { id: 'purchased', label: 'Bought', icon: ShoppingBag, color: 'text-sky-600 bg-sky-50', n: items.filter(i => getEffectiveInventoryStatus(i) === 'purchased').length },
          { id: 'commissioned', label: 'In use', icon: Zap, color: 'text-emerald-600 bg-emerald-50', n: items.filter(i => getEffectiveInventoryStatus(i) === 'commissioned').length },
          { id: 'decommissioned', label: 'Retired', icon: Archive, color: 'text-slate-600 bg-slate-100', n: items.filter(i => getEffectiveInventoryStatus(i) === 'decommissioned').length },
          { id: 'users', label: 'People', icon: UsersIcon, color: 'text-indigo-600 bg-indigo-50', n: users.length },
        ] as const).map(t => {
          const on = activeSubTab === t.id;
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => { setActiveSubTab(t.id as any); setSelectedCategoryFilter('all'); }}
              className={`rounded-2xl border p-2 flex flex-col items-center gap-0.5 transition-all active:scale-95 ${on ? 'bg-slate-900 border-slate-900 text-white shadow-md' : 'bg-white border-slate-100 text-slate-700 shadow-sm'}`}>
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${on ? 'bg-white/15 text-white' : t.color}`}><Icon size={15} /></span>
              <span className="text-[17px] font-black leading-none mt-0.5">{t.n}</span>
              <span className={`text-[12px] font-semibold ${on ? 'text-white/70' : 'text-slate-400'}`}>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search + sort */}
      {activeSubTab !== 'users' && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Search items…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-2xl pl-9 pr-3 py-2.5 text-[14px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-2xl px-2.5 py-2.5">
            <ArrowUpDown size={14} className="text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-transparent text-[13px] font-bold text-slate-700 focus:outline-none w-[5.5rem]"
              aria-label="Sort"
            >
              <option value="date-asc">Oldest</option>
              <option value="date-desc">Newest</option>
              <option value="commissioned-duration">Longest in use</option>
              <option value="name-asc">A–Z</option>
              <option value="category">Category</option>
            </select>
          </div>
        </div>
      )}

      {/* Category pills */}
      {activeSubTab !== 'users' && availableCategories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-0.5">
          {['all', ...availableCategories].map(cat => {
            const inTab = (i: InventoryItem) => getEffectiveInventoryStatus(i) === activeSubTab;
            const count = cat === 'all' ? items.filter(inTab).length : items.filter(i => inTab(i) && i.category === cat).length;
            if (cat !== 'all' && count === 0 && selectedCategoryFilter !== cat) return null;
            const on = selectedCategoryFilter === cat;
            return (
              <button key={cat} onClick={() => setSelectedCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-full text-[13px] font-bold whitespace-nowrap shrink-0 border transition-colors ${on ? 'bg-sky-500 border-sky-500 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
                {cat === 'all' ? 'All' : cat} <span className={on ? 'text-white/80' : 'text-slate-400'}>{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      {activeSubTab === 'users' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <UsersIcon size={18} className="text-sky-500" />
              <span>Registered Users & Assignees</span>
            </h3>
            <button
              onClick={() => { resetUserForm(); setShowUserModal(true); }}
              className="text-xs font-bold text-sky-600 hover:text-sky-700 flex items-center gap-1"
            >
              <Plus size={14} /> Add New User
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {users.map(u => {
              const assignedCount = items.filter(i => i.assignedUserId === u.id).length;
              return (
                <div key={u.id} className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center font-black text-sm uppercase">
                        {u.name.slice(0, 2)}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openEditUser(u)}
                          className="p-1.5 text-slate-400 hover:text-sky-600 hover:bg-slate-100 rounded-xl transition-all"
                        >
                          <Edit3 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserToDelete(u)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                          title="Delete User"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-base font-black text-slate-900">{u.name}</h4>
                      <p className="text-xs font-semibold text-sky-600">{u.role} • {u.department}</p>
                      {u.email && <p className="text-[11px] text-slate-400 font-medium mt-0.5">{u.email}</p>}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>Assigned Products:</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-900">{assignedCount} items</span>
                  </div>
                </div>
              );
            })}
            {users.length === 0 && (
              <div className="col-span-full bg-white rounded-3xl p-12 text-center border border-slate-200 space-y-3">
                <UsersIcon className="w-12 h-12 text-slate-300 mx-auto" />
                <h4 className="text-base font-bold text-slate-800">No users added yet</h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Add team members or product users to link them to inventory assets.
                </p>
                <button
                  onClick={() => { resetUserForm(); setShowUserModal(true); }}
                  className="mt-2 bg-slate-900 text-white font-bold px-4 py-2.5 rounded-2xl text-xs"
                >
                  Add First User
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {sortedItems.map(item => {
            const assignedUser = users.find(u => u.id === item.assignedUserId);
            const effStatus = getEffectiveInventoryStatus(item);
            const durationInfo = calculateCommissionedDuration(item.dateOfCommissioning, item.dateOfDecommissioning, effStatus, item.dateOfPurchase);
            const open = expandedItemId === item.id;
            const statusChip = effStatus === 'commissioned' ? 'bg-emerald-100 text-emerald-800' : effStatus === 'purchased' ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-700';
            return (
              <div key={item.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                <button type="button" onClick={() => setExpandedItemId(open ? null : item.id)} className="w-full flex items-center gap-3 p-3 text-left active:bg-slate-50">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-sky-50 text-sky-400 flex items-center justify-center shrink-0">
                    {item.imageUrl
                      ? <img src={item.imageUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      : <Package size={24} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-black text-slate-900 truncate">{item.title}</p>
                    <p className="text-[12px] text-slate-400 font-semibold truncate">{[item.brand, item.category].filter(Boolean).join(' · ')}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full capitalize ${statusChip}`}>{effStatus === 'purchased' ? 'bought' : effStatus === 'commissioned' ? 'in use' : 'retired'}</span>
                      {assignedUser && <span className="text-[12px] font-semibold text-slate-500 flex items-center gap-1 truncate"><UsersIcon size={12} />{assignedUser.name}</span>}
                    </div>
                  </div>
                  <ChevronDown size={18} className={`text-slate-300 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>

                <div className={`mx-3 mb-3 px-3 py-2 rounded-xl border flex items-center gap-2 ${durationInfo.badgeColorClass}`}>
                  <Clock size={14} className="shrink-0" />
                  <span className="text-[13px] font-black truncate flex-1">{durationInfo.durationText}</span>
                  <span className="text-[12px] font-bold opacity-70 shrink-0">{durationInfo.statusLabel}</span>
                </div>

                {open && (
                  <div className="border-t border-slate-100 p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                      {[
                        ['Type', `${item.productType}${item.model ? ` (${item.model})` : ''}`],
                        ['Size', item.size], ['Colour', item.color], ['Grade', item.grade],
                        ['Bought', item.dateOfPurchase], ['In use since', item.dateOfCommissioning], ['Retired', item.dateOfDecommissioning],
                      ].filter(([, v]) => !!v).map(([k, v]) => (
                        <div key={k as string} className="min-w-0">
                          <span className="text-[12px] text-slate-400 font-semibold block">{k}</span>
                          <span className="font-bold text-slate-800 truncate block">{v}</span>
                        </div>
                      ))}
                    </div>
                    {item.notes && <p className="text-[13px] text-slate-500 italic bg-amber-50/60 p-2.5 rounded-xl border border-amber-200/50">"{item.notes}"</p>}
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => handleCloneItem(item)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95"><Copy size={14} /> Duplicate</button>
                      <button type="button" onClick={() => openEditItem(item)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95"><Edit3 size={14} /> Edit</button>
                      <button type="button" onClick={() => setItemToDelete(item)} aria-label="Delete" className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 active:scale-95"><Trash2 size={15} /></button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {sortedItems.length === 0 && (
            <div className="col-span-full bg-white rounded-3xl p-16 text-center border border-slate-200 space-y-3">
              <Package className="w-12 h-12 text-slate-300 mx-auto" />
              <h4 className="text-base font-bold text-slate-800">No {activeSubTab} products found</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Click "Add Product" or scan a product label/tag with AI to add items to this category.
              </p>
              <button
                onClick={() => { resetItemForm(); setShowItemModal(true); }}
                className="mt-2 bg-sky-500 text-slate-950 font-black px-4 py-2.5 rounded-2xl text-xs"
              >
                Add Product Now
              </button>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Item Modal */}
      {showItemModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingItem ? 'Edit Inventory Item' : (title.endsWith('(Copy)') ? 'Clone & Edit Product' : 'Add New Inventory Product')}
                </h3>
                <p className="text-xs text-slate-500 font-medium">Scan label with AI or fill in product specifications manually.</p>
              </div>
              <button 
                onClick={() => setShowItemModal(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
                {/* AI Scan Label Banner */}
                <div className="bg-gradient-to-r from-sky-500/10 via-indigo-500/10 to-blue-500/10 p-4 rounded-2xl border border-sky-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-500 text-slate-950 flex items-center justify-center font-bold shrink-0">
                      <Sparkles size={20} />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900">AI Label / Tag Scanner</h4>
                      <p className="text-[11px] text-slate-600">
                        {isScanning ? scanStatus : 'Upload a photo or PDF of product label/tag to auto-fill details'}
                      </p>
                    </div>
                  </div>
                  <label className="cursor-pointer bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-all flex items-center gap-2 shadow-sm shrink-0">
                    <Camera size={15} />
                    <span>{isScanning ? 'Scanning...' : 'Scan Label / PDF'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf,.pdf"
                      className="hidden"
                      disabled={isScanning}
                      onChange={handleScanLabel}
                    />
                  </label>
                </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Product Title *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Dell UltraSharp 27 Monitor"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Category</label>
                    {!isCustomCategoryMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomCategoryMode(true);
                          setCustomCategoryInput('');
                        }}
                        className="text-[11px] font-bold text-sky-600 hover:text-sky-700 hover:underline flex items-center gap-1"
                      >
                        + Add New Category
                      </button>
                    )}
                  </div>
                  {isCustomCategoryMode ? (
                    <div className="space-y-1.5 bg-sky-50/60 p-2.5 rounded-2xl border border-sky-200">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          autoFocus
                          value={customCategoryInput}
                          onChange={(e) => setCustomCategoryInput(e.target.value)}
                          placeholder="Type new category name..."
                          className="flex-1 bg-white border border-sky-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = customCategoryInput.trim();
                            if (val) {
                              setCategory(val);
                              saveCustomCategory('inventory', val);
                              setIsCustomCategoryMode(false);
                            }
                          }}
                          className="px-3 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl shadow-xs transition-colors shrink-0"
                        >
                          Use
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomCategoryMode(false);
                            setCustomCategoryInput('');
                          }}
                          className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-200/50 transition-colors"
                          title="Cancel"
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <p className="text-[10px] text-sky-800 font-medium">
                        ✨ Entered category will be permanently remembered and available across your inventory.
                      </p>
                    </div>
                  ) : (
                    <select
                      value={category}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setIsCustomCategoryMode(true);
                          setCustomCategoryInput('');
                        } else {
                          setCategory(e.target.value);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      {availableCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      {!availableCategories.includes(category) && category && (
                        <option value={category}>{category}</option>
                      )}
                      <option value="__custom__">+ Enter Other / New Category...</option>
                    </select>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g. Dell, Sony, Bosch"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Model</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g. U2723QE"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Product Type</label>
                  <input
                    type="text"
                    value={productType}
                    onChange={(e) => setProductType(e.target.value)}
                    placeholder="e.g. Monitor, Drill, Air Conditioner"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Product User / Assignee</label>
                    {!isInlineUserMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsInlineUserMode(true);
                          setInlineUserName('');
                          setInlineUserRole('Team Member');
                          setInlineUserDept('');
                          setInlineUserEmail('');
                        }}
                        className="text-[11px] font-bold text-sky-600 hover:text-sky-700 hover:underline flex items-center gap-1"
                      >
                        + Add New User
                      </button>
                    )}
                  </div>

                  {isInlineUserMode ? (
                    <div className="bg-sky-50/60 p-3 rounded-2xl border border-sky-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black text-sky-900 uppercase tracking-wider">
                          Enter New User Details
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsInlineUserMode(false)}
                          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50"
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <input
                        type="text"
                        autoFocus
                        required
                        value={inlineUserName}
                        onChange={(e) => setInlineUserName(e.target.value)}
                        placeholder="User Full Name (e.g. Rahul Sharma) *"
                        className="w-full bg-white border border-sky-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={inlineUserRole}
                          onChange={(e) => setInlineUserRole(e.target.value)}
                          placeholder="Role (e.g. Lead Engineer)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                        <input
                          type="text"
                          value={inlineUserDept}
                          onChange={(e) => setInlineUserDept(e.target.value)}
                          placeholder="Department (e.g. R&D)"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <input
                        type="email"
                        value={inlineUserEmail}
                        onChange={(e) => setInlineUserEmail(e.target.value)}
                        placeholder="Email (optional)"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <p className="text-[10px] text-sky-800 font-medium">
                          Will be added to User Directory and selected next time.
                        </p>
                        <button
                          type="button"
                          disabled={!inlineUserName.trim()}
                          onClick={handleQuickCreateUser}
                          className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs shrink-0 transition-colors"
                        >
                          Create & Assign
                        </button>
                      </div>
                    </div>
                  ) : (
                    <select
                      value={assignedUserId}
                      onChange={(e) => {
                        if (e.target.value === '__new_user__') {
                          setIsInlineUserMode(true);
                          setInlineUserName('');
                          setInlineUserRole('Team Member');
                          setInlineUserDept('');
                          setInlineUserEmail('');
                        } else {
                          setAssignedUserId(e.target.value);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="">-- Unassigned --</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} {u.role ? `(${u.role})` : ''} {u.department ? `• ${u.department}` : ''}
                        </option>
                      ))}
                      <option value="__new_user__">+ Add New User / Assignee...</option>
                    </select>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Size / Dimensions</label>
                  <input
                    type="text"
                    value={size}
                    onChange={(e) => setSize(e.target.value)}
                    placeholder="e.g. 27 inch, 10kg"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Grade & Color</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={grade}
                      onChange={(e) => setGrade(e.target.value)}
                      placeholder="Grade A"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <input
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      placeholder="Silver"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Date of Purchase</label>
                  <input
                    type="date"
                    required
                    value={dateOfPurchase}
                    onChange={(e) => setDateOfPurchase(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Lifecycle Status</label>
                  <select
                    value={status}
                    onChange={(e) => {
                      const newStatus = e.target.value as 'purchased' | 'commissioned' | 'decommissioned';
                      setStatus(newStatus);
                      if (newStatus === 'commissioned') {
                        if (!dateOfCommissioning) {
                          setDateOfCommissioning(dateOfPurchase || new Date().toISOString().split('T')[0]);
                        }
                        setDateOfDecommissioning('');
                      } else if (newStatus === 'purchased') {
                        setDateOfCommissioning('');
                        setDateOfDecommissioning('');
                      } else if (newStatus === 'decommissioned') {
                        if (!dateOfCommissioning) {
                          setDateOfCommissioning(dateOfPurchase || new Date().toISOString().split('T')[0]);
                        }
                        if (!dateOfDecommissioning) {
                          setDateOfDecommissioning(new Date().toISOString().split('T')[0]);
                        }
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="purchased">Purchased</option>
                    <option value="commissioned">Commissioned (In Use)</option>
                    <option value="decommissioned">De-commissioned (Retired)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Date of Commissioning</label>
                    {dateOfCommissioning && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                        {calculateCommissionedDuration(dateOfCommissioning, dateOfDecommissioning, status, dateOfPurchase).durationText}
                      </span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={dateOfCommissioning}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDateOfCommissioning(val);
                      if (val && val.trim() !== '') {
                        if (!dateOfDecommissioning) {
                          setStatus('commissioned');
                        }
                      } else if (!val && status === 'commissioned' && !dateOfDecommissioning) {
                        setStatus('purchased');
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Date of De-commissioning</label>
                  <input
                    type="date"
                    value={dateOfDecommissioning}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDateOfDecommissioning(val);
                      if (val && val.trim() !== '') {
                        setStatus('decommissioned');
                      } else if (!val && status === 'decommissioned') {
                        setStatus(dateOfCommissioning ? 'commissioned' : 'purchased');
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Other Features & Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Additional specification notes, warranty details, or location in facility..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-4 px-6 border-t border-slate-100 bg-white shrink-0">
              {editingItem ? (
                <button
                  type="button"
                  onClick={() => {
                    const toDelete = editingItem;
                    setShowItemModal(false);
                    setItemToDelete(toDelete);
                  }}
                  className="px-4 py-2.5 rounded-2xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1.5"
                  title="Delete Product"
                >
                  <Trash2 size={14} />
                  <span>Delete Product</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-2xl text-xs font-black bg-sky-500 hover:bg-sky-400 text-slate-950 transition-all shadow-md cursor-pointer"
                >
                  {editingItem ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </div>
          </form>
        </motion.div>
      </div>
    )}

      {/* Add / Edit User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingUser ? 'Edit User' : 'Add New Inventory User'}
                </h3>
                <p className="text-xs text-slate-500 font-medium">Add team members to link with products.</p>
              </div>
              <button 
                onClick={() => setShowUserModal(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">User Full Name *</label>
                <input
                  type="text"
                  required
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="e.g. Alex Morgan"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Role / Title</label>
                <input
                  type="text"
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value)}
                  placeholder="e.g. Facilities Manager, IT Admin"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Department</label>
                <input
                  type="text"
                  value={userDept}
                  onChange={(e) => setUserDept(e.target.value)}
                  placeholder="e.g. Engineering, Operations"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Email Address</label>
                <input
                  type="email"
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="alex@company.com"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-4 px-6 border-t border-slate-100 bg-white shrink-0">
              {editingUser ? (
                <button
                  type="button"
                  onClick={() => {
                    const toDelete = editingUser;
                    setShowUserModal(false);
                    setUserToDelete(toDelete);
                  }}
                  className="px-4 py-2.5 rounded-2xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1.5"
                  title="Delete User"
                >
                  <Trash2 size={14} />
                  <span>Delete User</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-2xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white transition-all shadow-md cursor-pointer"
                >
                  {editingUser ? 'Save User' : 'Create User'}
                </button>
              </div>
            </div>
          </form>
        </motion.div>
      </div>
    )}

      {/* Delete Item Confirmation Modal */}
      {itemToDelete && (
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
              <h3 className="text-lg font-black text-slate-900">Delete Inventory Item?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{itemToDelete.title}</span>? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteItem}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Item
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {userToDelete && (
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
              <h3 className="text-lg font-black text-slate-900">Delete Team Member?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{userToDelete.name}</span>? Any products assigned to them will be unassigned.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteUser}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete User
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
