import React, { useState, useEffect } from 'react';
import { useBackLayer } from '../utils/backNav';
import { useCurrencySymbol } from '../lib/currency';
import { motion, AnimatePresence } from 'motion/react';
import {
  Car,
  Wrench,
  Fuel,
  ShieldCheck,
  Plus,
  Clock,
  Sparkles,
  AlertCircle,
  Upload,
  FileText,
  CheckCircle,
  Trash2,
  Edit3,
  Calendar,
  Gauge,
  User,
  Check,
  X,
  ChevronRight,
  ChevronDown,
  Loader2,
  Compass,
  Activity,
  Shield,
  MapPin,
  PhoneCall,
  ShoppingBag,
  FileSpreadsheet
} from 'lucide-react';
import { 
  Vehicle, 
  Renewal, 
  OperationType,
  VehicleTyrePressureLog,
  VehiclePollutionLog,
  VehicleAccessoryLog,
  VehicleParkingLog,
  VehicleInsuranceRenewalLog,
  VehicleRoadsideAssistanceLog,
  VehicleServiceLog,
  VehicleBodyShopLog,
  VehicleFuelLog
} from '../types';
import { expiryRing, TONE_COLORS } from '../utils/renewalRing';
import { renewalsService } from '../services/renewalsService';
import { collection, addDoc, updateDoc, deleteDoc, doc, query, where, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { handleFirestoreError } from '../lib/error-handler';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { recordAiCall } from '../utils/aiUsageTracker';
import { downscaleForAi } from '../utils/imageScale';
import { checkPreflightAiLimits, recordCloudAiUsage } from '../services/aiUsageCloudService';
import { AiBandwidthWidget } from './AiBandwidthWidget';
import { BatchRefuelModal } from './BatchRefuelModal';
import { SheetMigrationModal } from './SheetMigrationModal';
import { apiFetch } from '../lib/api';

export function VehicleTab() {
  const sym = useCurrencySymbol();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Form states
  const [vehicleName, setVehicleName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [vehicleType, setVehicleType] = useState<Vehicle['vehicleType']>('car');
  const [fuelType, setFuelType] = useState<Vehicle['fuelType']>('petrol');
  const [makeYear, setMakeYear] = useState<number>(new Date().getFullYear());
  const [odometerReading, setOdometerReading] = useState<number>(0);
  const [insuranceExpiryDate, setInsuranceExpiryDate] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [vinNumber, setVinNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [rcDocumentUrl, setRcDocumentUrl] = useState('');

  const currentUserUid = auth.currentUser?.uid;
  const [userRenewals, setUserRenewals] = useState<Renewal[]>([]);
  const [showRenewalSelector, setShowRenewalSelector] = useState(false);
  const [vehicleToDelete, setVehicleToDelete] = useState<Vehicle | null>(null);
  const [subLogToDelete, setSubLogToDelete] = useState<{ collName: string; id: string } | null>(null);

  useEffect(() => {
    if (!currentUserUid) return;
    const unsubRenewals = renewalsService.subscribeRenewals(currentUserUid, (items) => {
      setUserRenewals(items);
    });
    return () => unsubRenewals();
  }, [currentUserUid]);

  const handleSelectRenewal = async (renewal: Renewal) => {
    setShowRenewalSelector(false);
    if (renewal.frontImageUrl || renewal.backImageUrl) {
      const imgUrl = renewal.frontImageUrl || renewal.backImageUrl || '';
      setRcDocumentUrl(imgUrl);
      setIsScanning(true);
      setScanError(null);
      try {
        const response = await apiFetch('/api/scan-vehicle-rc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ documentImage: await downscaleForAi(imgUrl) })
        });
        const result = await response.json();
        if (result.usage?.totalTokenCount) {
          recordAiCall('/api/scan-vehicle-rc', result.usage.totalTokenCount, result.usage.promptTokenCount, result.usage.candidatesTokenCount);
        } else {
          recordAiCall('/api/scan-vehicle-rc');
        }
        if (result.success && result.data) {
          const d = result.data;
          if (d.vehicleName) setVehicleName(d.vehicleName);
          if (d.registrationNumber) setRegistrationNumber(d.registrationNumber);
          if (d.vehicleType) setVehicleType(d.vehicleType);
          if (d.fuelType) setFuelType(d.fuelType);
          if (d.makeYear) setMakeYear(Number(d.makeYear));
          if (d.odometerReading) setOdometerReading(Number(d.odometerReading));
          if (d.insuranceExpiryDate) setInsuranceExpiryDate(d.insuranceExpiryDate);
          if (d.ownerName) setOwnerName(d.ownerName);
          if (d.vinNumber) setVinNumber(d.vinNumber);
          if (d.notes) setNotes(d.notes);
        } else {
          setVehicleName(renewal.title);
          if (renewal.documentNumber) setRegistrationNumber(renewal.documentNumber);
          if (renewal.expiryDate) setInsuranceExpiryDate(renewal.expiryDate);
          if (renewal.holderName) setOwnerName(renewal.holderName);
        }
      } catch (err) {
        setVehicleName(renewal.title);
        if (renewal.documentNumber) setRegistrationNumber(renewal.documentNumber);
        if (renewal.expiryDate) setInsuranceExpiryDate(renewal.expiryDate);
        if (renewal.holderName) setOwnerName(renewal.holderName);
      } finally {
        setIsScanning(false);
      }
    } else {
      setVehicleName(renewal.title);
      if (renewal.documentNumber) setRegistrationNumber(renewal.documentNumber);
      if (renewal.expiryDate) setInsuranceExpiryDate(renewal.expiryDate);
      if (renewal.holderName) setOwnerName(renewal.holderName);
      if (renewal.notes) setNotes(renewal.notes);
    }
  };

  // Active log modal type & lists
  const [activeLogModal, setActiveLogModal] = useState<
    'tyre' | 'pollution' | 'accessory' | 'parking' | 'insurance' | 'roadside' | 'service' | 'bodyshop' | 'fuel' | null
  >(null);
  const [showBatchRefuelModal, setShowBatchRefuelModal] = useState(false);
  const [showMigrate, setShowMigrate] = useState(false);
  useBackLayer(activeLogModal !== null, () => setActiveLogModal(null));
  useBackLayer(showBatchRefuelModal, () => setShowBatchRefuelModal(false));
  useBackLayer(showMigrate, () => setShowMigrate(false));
  useBackLayer(showRegisterModal, () => { setShowRegisterModal(false); setEditingVehicle(null); });

  useBodyScrollLock(showRegisterModal || Boolean(activeLogModal) || Boolean(vehicleToDelete) || Boolean(subLogToDelete) || showBatchRefuelModal || showMigrate);

  const [tyreLogs, setTyreLogs] = useState<VehicleTyrePressureLog[]>([]);
  const [pollutionLogs, setPollutionLogs] = useState<VehiclePollutionLog[]>([]);
  const [accessoryLogs, setAccessoryLogs] = useState<VehicleAccessoryLog[]>([]);
  const [parkingLogs, setParkingLogs] = useState<VehicleParkingLog[]>([]);
  const [insuranceLogs, setInsuranceLogs] = useState<VehicleInsuranceRenewalLog[]>([]);
  const [roadsideLogs, setRoadsideLogs] = useState<VehicleRoadsideAssistanceLog[]>([]);
  const [serviceLogs, setServiceLogs] = useState<VehicleServiceLog[]>([]);
  const [bodyShopLogs, setBodyShopLogs] = useState<VehicleBodyShopLog[]>([]);
  const [fuelLogs, setFuelLogs] = useState<VehicleFuelLog[]>([]);

  // Log form states
  const [refuelOdo, setRefuelOdo] = useState<number>(0);
  const [refuelDensity, setRefuelDensity] = useState<number>(0.745);
  const [refuelPrice, setRefuelPrice] = useState<number>(100);
  const [refuelQuantity, setRefuelQuantity] = useState<number>(10);

  const [serviceOdo, setServiceOdo] = useState<number>(0);
  const [servicePrice, setServicePrice] = useState<number>(0);
  const [serviceRemarks, setServiceRemarks] = useState('');

  const [bodyOdo, setBodyOdo] = useState<number>(0);
  const [bodyPrice, setBodyPrice] = useState<number>(0);
  const [bodyRemarks, setBodyRemarks] = useState('');

  const [insRenewalDate, setInsRenewalDate] = useState(new Date().toISOString().split('T')[0]);
  const defaultExpiry = new Date();
  defaultExpiry.setFullYear(defaultExpiry.getFullYear() + 1);
  const [insExpiryDate, setInsExpiryDate] = useState(defaultExpiry.toISOString().split('T')[0]);
  const [insCompany, setInsCompany] = useState('');
  const [insPrice, setInsPrice] = useState<number>(0);
  const [insRemarks, setInsRemarks] = useState('');

  const [tyrePsi, setTyrePsi] = useState<number>(32);
  const [tyrePricePaid, setTyrePricePaid] = useState<number>(20);
  const [customTyrePrice, setCustomTyrePrice] = useState(false);

  const [parkingLocation, setParkingLocation] = useState('');
  const [parkingPricePaid, setParkingPricePaid] = useState<number>(20);
  const [customParkingPrice, setCustomParkingPrice] = useState(false);

  const [accDescription, setAccDescription] = useState('');
  const [accPrice, setAccPrice] = useState<number>(0);
  const [accSource, setAccSource] = useState('');
  const [accDate, setAccDate] = useState(new Date().toISOString().split('T')[0]);

  const [pucTestDate, setPucTestDate] = useState(new Date().toISOString().split('T')[0]);
  const [pucExpiryDate, setPucExpiryDate] = useState('');
  const [pucCertNum, setPucCertNum] = useState('');
  const [pucStation, setPucStation] = useState('');
  const [pucCost, setPucCost] = useState<number>(100);
  const [pucNotes, setPucNotes] = useState('');

  const [rsProvider, setRsProvider] = useState('');
  const [rsPlan, setRsPlan] = useState('');
  const [rsStartDate, setRsStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [rsExpiryDate, setRsExpiryDate] = useState('');
  const [rsCost, setRsCost] = useState<number>(0);
  const [rsContact, setRsContact] = useState('');
  const [rsNotes, setRsNotes] = useState('');

  const fetchGeoAndTimestamp = async () => {
    const logTimestamp = new Date().toLocaleString();
    let location = 'Current Location';
    try {
      if (navigator.geolocation) {
        await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              location = `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`;
              resolve(null);
            },
            () => resolve(null),
            { timeout: 4000 }
          );
        });
      }
    } catch (e) {
      // ignore
    }
    return { logTimestamp, location };
  };

  useEffect(() => {
    if (!selectedVehicleId || !currentUserUid) {
      setTyreLogs([]);
      setPollutionLogs([]);
      setAccessoryLogs([]);
      setParkingLogs([]);
      setInsuranceLogs([]);
      setRoadsideLogs([]);
      setServiceLogs([]);
      setBodyShopLogs([]);
      setFuelLogs([]);
      return;
    }

    const unsub1 = onSnapshot(
      query(collection(db, 'vehicle_tyre_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setTyreLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleTyrePressureLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_tyre_logs')
    );
    const unsub2 = onSnapshot(
      query(collection(db, 'vehicle_pollution_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setPollutionLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehiclePollutionLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_pollution_logs')
    );
    const unsub3 = onSnapshot(
      query(collection(db, 'vehicle_accessory_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setAccessoryLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleAccessoryLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_accessory_logs')
    );
    const unsub4 = onSnapshot(
      query(collection(db, 'vehicle_parking_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setParkingLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleParkingLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_parking_logs')
    );
    const unsub5 = onSnapshot(
      query(collection(db, 'vehicle_insurance_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setInsuranceLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleInsuranceRenewalLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_insurance_logs')
    );
    const unsub6 = onSnapshot(
      query(collection(db, 'vehicle_roadside_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setRoadsideLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleRoadsideAssistanceLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_roadside_logs')
    );
    const unsub7 = onSnapshot(
      query(collection(db, 'vehicle_service_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setServiceLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleServiceLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_service_logs')
    );
    const unsub8 = onSnapshot(
      query(collection(db, 'vehicle_bodyshop_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setBodyShopLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleBodyShopLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_bodyshop_logs')
    );
    const unsub9 = onSnapshot(
      query(collection(db, 'vehicle_fuel_logs'), where('userId', '==', currentUserUid), where('vehicleId', '==', selectedVehicleId)),
      snap => {
        setFuelLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as VehicleFuelLog)));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'vehicle_fuel_logs')
    );

    return () => {
      unsub1(); unsub2(); unsub3(); unsub4(); unsub5(); unsub6(); unsub7(); unsub8(); unsub9();
    };
  }, [selectedVehicleId, currentUserUid]);

  const handleSaveLog = async (e: React.FormEvent, type: string) => {
    e.preventDefault();
    if (!selectedVehicleId || !currentUserUid) return;

    try {
      const { logTimestamp, location } = await fetchGeoAndTimestamp();

      if (type === 'fuel') {
        const totalAmount = Number(refuelPrice) * Number(refuelQuantity);
        await addDoc(collection(db, 'vehicle_fuel_logs'), {
          vehicleId: selectedVehicleId,
          odometerReading: Number(refuelOdo),
          density: Number(refuelDensity),
          pricePerLiter: Number(refuelPrice),
          quantity: Number(refuelQuantity),
          totalAmount,
          logTimestamp,
          location,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'service') {
        await addDoc(collection(db, 'vehicle_service_logs'), {
          vehicleId: selectedVehicleId,
          odometerReading: Number(serviceOdo),
          price: Number(servicePrice),
          remarks: serviceRemarks,
          logTimestamp,
          location,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'bodyshop') {
        await addDoc(collection(db, 'vehicle_bodyshop_logs'), {
          vehicleId: selectedVehicleId,
          odometerReading: Number(bodyOdo),
          price: Number(bodyPrice),
          remarks: bodyRemarks,
          logTimestamp,
          location,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'insurance') {
        const validUpto = new Date(insRenewalDate);
        validUpto.setFullYear(validUpto.getFullYear() + 1);
        const validUptoDate = validUpto.toISOString().split('T')[0];

        await addDoc(collection(db, 'vehicle_insurance_logs'), {
          vehicleId: selectedVehicleId,
          renewalDate: insRenewalDate,
          validUptoDate,
          insuranceCompany: insCompany,
          price: Number(insPrice),
          remarks: insRemarks,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'tyre') {
        await addDoc(collection(db, 'vehicle_tyre_logs'), {
          vehicleId: selectedVehicleId,
          tyrePressurePsi: Number(tyrePsi),
          pricePaid: Number(tyrePricePaid),
          logTimestamp,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'parking') {
        await addDoc(collection(db, 'vehicle_parking_logs'), {
          vehicleId: selectedVehicleId,
          location: parkingLocation,
          pricePaid: Number(parkingPricePaid),
          logTimestamp,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'accessory') {
        await addDoc(collection(db, 'vehicle_accessory_logs'), {
          vehicleId: selectedVehicleId,
          description: accDescription,
          price: Number(accPrice),
          source: accSource,
          purchaseDate: accDate,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'pollution') {
        await addDoc(collection(db, 'vehicle_pollution_logs'), {
          vehicleId: selectedVehicleId,
          testDate: pucTestDate,
          expiryDate: pucExpiryDate,
          certificateNumber: pucCertNum,
          testingStation: pucStation,
          cost: Number(pucCost),
          notes: pucNotes,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      } else if (type === 'roadside') {
        await addDoc(collection(db, 'vehicle_roadside_logs'), {
          vehicleId: selectedVehicleId,
          provider: rsProvider,
          planName: rsPlan,
          startDate: rsStartDate,
          expiryDate: rsExpiryDate,
          cost: Number(rsCost),
          contactNumber: rsContact,
          notes: rsNotes,
          userId: currentUserUid,
          createdAt: serverTimestamp()
        });
      }

      setActiveLogModal(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `vehicle_${type}_logs`);
    }
  };

  const handleDeleteSubLog = (collName: string, id: string) => {
    setSubLogToDelete({ collName, id });
  };

  const confirmDeleteSubLog = async () => {
    if (!subLogToDelete) return;
    const { collName, id } = subLogToDelete;
    setSubLogToDelete(null);
    try {
      await deleteDoc(doc(db, collName, id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, collName);
    }
  };

  useEffect(() => {
    if (!currentUserUid) return;

    const q = query(collection(db, 'vehicles'), where('userId', '==', currentUserUid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched: Vehicle[] = [];
      snapshot.forEach((docSnap) => {
        fetched.push({ id: docSnap.id, ...docSnap.data() } as Vehicle);
      });
      setVehicles(fetched);

      // Auto-select first vehicle if none selected and vehicles exist
      if (fetched.length > 0 && (!selectedVehicleId || !fetched.some(v => v.id === selectedVehicleId))) {
        setSelectedVehicleId(fetched[0].id);
      }
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'vehicles'));

    return () => unsubscribe();
  }, [currentUserUid]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    setScanError(null);

    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = reader.result as string;
      setRcDocumentUrl(base64Data);

      try {
        // 1. Pre-flight check against cloud database (15 RPM, 1,500 RPD, 1.5B TPD)
        const uid = currentUserUid || auth.currentUser?.uid;
        await checkPreflightAiLimits(uid);

        const response = await apiFetch('/api/scan-vehicle-rc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ documentImage: await downscaleForAi(base64Data) })
        });

        const result = await response.json();
        const tokenCount = result.usage?.totalTokenCount || 900;

        // 2. Update cloud database with the new token and request counts
        if (uid) {
          await recordCloudAiUsage(
            uid,
            '/api/scan-vehicle-rc',
            tokenCount,
            result.usage?.promptTokenCount,
            result.usage?.candidatesTokenCount
          ).catch(console.warn);
        }
        recordAiCall('/api/scan-vehicle-rc', tokenCount, result.usage?.promptTokenCount, result.usage?.candidatesTokenCount);

        if (result.success && result.data) {
          const d = result.data;
          if (d.vehicleName) setVehicleName(d.vehicleName);
          if (d.registrationNumber) setRegistrationNumber(d.registrationNumber);
          if (d.vehicleType) setVehicleType(d.vehicleType);
          if (d.fuelType) setFuelType(d.fuelType);
          if (d.makeYear) setMakeYear(Number(d.makeYear));
          if (d.odometerReading) setOdometerReading(Number(d.odometerReading));
          if (d.insuranceExpiryDate) setInsuranceExpiryDate(d.insuranceExpiryDate);
          if (d.ownerName) setOwnerName(d.ownerName);
          if (d.vinNumber) setVinNumber(d.vinNumber);
          if (d.notes) setNotes(d.notes);
        } else {
          setScanError(result.error || 'Failed to extract vehicle details from document.');
        }
      } catch (err: any) {
        console.error('RC Scan error:', err);
        setScanError(err.message || 'Failed to communicate with AI scanner.');
      } finally {
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserUid || !vehicleName.trim() || !registrationNumber.trim()) return;

    try {
      const vehicleData = {
        vehicleName: vehicleName.trim(),
        registrationNumber: registrationNumber.trim().toUpperCase(),
        vehicleType,
        fuelType,
        makeYear: Number(makeYear) || new Date().getFullYear(),
        odometerReading: Number(odometerReading) || 0,
        insuranceExpiryDate: insuranceExpiryDate || '',
        ownerName: ownerName.trim(),
        vinNumber: vinNumber.trim(),
        notes: notes.trim(),
        rcDocumentUrl,
        userId: currentUserUid
      };

      if (editingVehicle) {
        await updateDoc(doc(db, 'vehicles', editingVehicle.id), vehicleData);
      } else {
        const docRef = await addDoc(collection(db, 'vehicles'), {
          ...vehicleData,
          createdAt: serverTimestamp()
        });
        setSelectedVehicleId(docRef.id);
      }

      resetForm();
      setShowRegisterModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'vehicles');
    }
  };

  const handleDeleteVehicle = (vehicle: Vehicle) => {
    setVehicleToDelete(vehicle);
  };

  const resetForm = () => {
    setVehicleName('');
    setRegistrationNumber('');
    setVehicleType('car');
    setFuelType('petrol');
    setMakeYear(new Date().getFullYear());
    setOdometerReading(0);
    setInsuranceExpiryDate('');
    setOwnerName('');
    setVinNumber('');
    setNotes('');
    setRcDocumentUrl('');
    setEditingVehicle(null);
    setScanError(null);
  };

  const openEditModal = (vehicle: Vehicle) => {
    setEditingVehicle(vehicle);
    setVehicleName(vehicle.vehicleName);
    setRegistrationNumber(vehicle.registrationNumber);
    setVehicleType(vehicle.vehicleType);
    setFuelType(vehicle.fuelType);
    setMakeYear(vehicle.makeYear || new Date().getFullYear());
    setOdometerReading(vehicle.odometerReading || 0);
    setInsuranceExpiryDate(vehicle.insuranceExpiryDate || '');
    setOwnerName(vehicle.ownerName || '');
    setVinNumber(vehicle.vinNumber || '');
    setNotes(vehicle.notes || '');
    setRcDocumentUrl(vehicle.rcDocumentUrl || '');
    setShowRegisterModal(true);
  };

  const selectedVehicle = vehicles.find(v => v.id === selectedVehicleId);

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-black text-slate-900 leading-tight">My garage</h2>
          <p className="text-[13px] text-slate-400 font-semibold">{vehicles.length === 0 ? 'No vehicles yet' : `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}`}</p>
        </div>
        <button
          onClick={() => setShowMigrate(true)}
          aria-label="Import from my old sheet"
          className="bg-white border border-slate-200 text-slate-700 font-bold px-3 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition"
        >
          <FileSpreadsheet size={16} className="text-emerald-600" /> Import
        </button>
        <button
          onClick={() => { resetForm(); setShowRegisterModal(true); }}
          className="bg-slate-900 text-white font-bold px-3.5 py-2.5 rounded-2xl text-[14px] flex items-center gap-1.5 active:scale-95 transition"
        >
          <Plus size={16} /> Add vehicle
        </button>
      </div>

      {/* Vehicle cards: swipe sideways, tap to open */}
      {vehicles.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1 snap-x">
          {vehicles.map(vehicle => {
            const isSelected = selectedVehicleId === vehicle.id;
            const ring = expiryRing(vehicle.insuranceExpiryDate);
            const tone = TONE_COLORS[ring.tone];
            return (
              <button
                key={vehicle.id}
                onClick={() => setSelectedVehicleId(vehicle.id)}
                className={`snap-start shrink-0 w-[11.5rem] text-left rounded-2xl p-3 border transition-all active:scale-[0.98] ${isSelected ? 'bg-slate-900 border-slate-900 text-white shadow-md' : 'bg-white border-slate-100 text-slate-800 shadow-sm'}`}
              >
                <span className="flex items-center justify-between">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${isSelected ? 'bg-white/15' : 'bg-slate-100 text-slate-600'}`}><Car size={19} /></span>
                  {vehicle.insuranceExpiryDate && (
                    <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${isSelected ? 'bg-white/15 text-white' : tone.chip}`}>
                      {ring.tone === 'expired' ? 'Insurance expired' : `${ring.main} ${ring.sub}`}
                    </span>
                  )}
                </span>
                <span className="block text-[15px] font-black truncate mt-2">{vehicle.vehicleName}</span>
                <span className={`block text-[12px] font-semibold truncate ${isSelected ? 'text-white/70' : 'text-slate-400'}`}>
                  {vehicle.registrationNumber}{vehicle.odometerReading ? ` · ${vehicle.odometerReading.toLocaleString()} km` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {vehicles.length === 0 && (
        <div className="bg-white rounded-2xl p-8 text-center border border-dashed border-slate-200 space-y-2">
          <Car className="w-10 h-10 text-slate-300 mx-auto" />
          <h4 className="text-[15px] font-black text-slate-800">Your garage is empty</h4>
          <p className="text-[13px] text-slate-400 max-w-xs mx-auto">Add a vehicle by scanning its RC. Details are filled in for you.</p>
          <button
            onClick={() => { resetForm(); setShowRegisterModal(true); }}
            className="mt-1 bg-slate-900 text-white font-bold px-4 py-2.5 rounded-xl text-[14px] inline-flex items-center gap-1.5"
          >
            <Plus size={16} /> Add first vehicle
          </button>
        </div>
      )}

      {/* Selected Vehicle Dashboard & Further Processing */}
      {selectedVehicle && (
        <div className="space-y-3">
          {(() => {
            const kmls = fuelLogs.map(l => l.calcAvgKml || 0).filter(x => x > 0 && isFinite(x));
            const avg = kmls.length ? kmls.reduce((x, y) => x + y, 0) / kmls.length : 0;
            const fuelSpend = fuelLogs.reduce((x, l) => x + (l.totalAmount || l.totalCost || 0), 0);
            const serviceSpend = serviceLogs.reduce((x, l) => x + (l.price || 0), 0);
            const ring = expiryRing(selectedVehicle.insuranceExpiryDate);
            const tone = TONE_COLORS[ring.tone];
            const tiles: { label: string; value: string; sub?: string }[] = [
              { label: 'Odometer', value: selectedVehicle.odometerReading ? `${selectedVehicle.odometerReading.toLocaleString()}` : '0', sub: 'km' },
              { label: 'Mileage', value: avg ? avg.toFixed(1) : '–', sub: 'km/l avg' },
              { label: 'Fuel spend', value: `${sym}${Math.round(fuelSpend).toLocaleString()}`, sub: `${fuelLogs.length} fill-ups` },
              { label: 'Service', value: `${sym}${Math.round(serviceSpend).toLocaleString()}`, sub: `${serviceLogs.length} visits` },
            ];
            return (
              <div className="bg-gradient-to-br from-slate-900 to-indigo-900 text-white rounded-2xl p-3.5 shadow-sm">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[17px] font-black truncate">{selectedVehicle.vehicleName}</h3>
                    <p className="text-[12px] text-white/70 font-semibold capitalize truncate">
                      {selectedVehicle.registrationNumber} · {selectedVehicle.fuelType} {selectedVehicle.vehicleType}{selectedVehicle.makeYear ? ` · ${selectedVehicle.makeYear}` : ''}
                    </p>
                  </div>
                  <button onClick={() => openEditModal(selectedVehicle)} aria-label="Edit vehicle" className="p-2 rounded-lg bg-white/10 active:bg-white/20"><Edit3 size={16} /></button>
                  <button onClick={() => handleDeleteVehicle(selectedVehicle)} aria-label="Delete vehicle" className="p-2 rounded-lg bg-white/10 active:bg-rose-500/60"><Trash2 size={16} /></button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 mt-3">
                  {tiles.map(t => (
                    <div key={t.label} className="bg-white/10 rounded-xl px-2 py-2 text-center min-w-0">
                      <p className="text-[12px] text-white/60 font-semibold truncate">{t.label}</p>
                      <p className="text-[15px] font-black truncate leading-tight mt-0.5">{t.value}</p>
                      <p className="text-[12px] text-white/60 truncate">{t.sub}</p>
                    </div>
                  ))}
                </div>
                {selectedVehicle.insuranceExpiryDate && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2">
                    <ShieldCheck size={16} style={{ color: tone.ring }} />
                    <span className="text-[13px] font-semibold flex-1">
                      Insurance {ring.tone === 'expired' ? 'expired' : 'valid'} · {selectedVehicle.insuranceExpiryDate}
                    </span>
                    <span className="text-[12px] font-black px-2 py-0.5 rounded-full" style={{ background: tone.track, color: tone.text }}>
                      {ring.tone === 'expired' ? 'Renew now' : `${ring.main} ${ring.sub}`}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Maintenance & Logs Toolbar */}
          <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[15px] font-black text-slate-900">Log something</h4>
              <button type="button" onClick={() => setShowBatchRefuelModal(true)}
                className="text-[13px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95 transition">
                <FileSpreadsheet size={15} /> Import refuels
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
              <button
                onClick={() => setActiveLogModal('fuel')}
                className="bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group shadow-sm cursor-pointer"
              >
                <Fuel size={20} className="text-emerald-400 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Refuel Log</span>
                <span className="text-[12px] text-slate-300 font-bold">({fuelLogs.length})</span>
              </button>
              <button
                onClick={() => setActiveLogModal('service')}
                className="bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <Wrench size={20} className="text-rose-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Service Log</span>
                <span className="text-[12px] text-rose-700 font-bold">({serviceLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('bodyshop')}
                className="bg-orange-50 hover:bg-orange-100 text-orange-900 border border-orange-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <Car size={20} className="text-orange-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Body & Shop</span>
                <span className="text-[12px] text-orange-700 font-bold">({bodyShopLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('insurance')}
                className="bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <ShieldCheck size={20} className="text-blue-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Insurance</span>
                <span className="text-[12px] text-blue-700 font-bold">({insuranceLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('tyre')}
                className="bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <Compass size={20} className="text-sky-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Tyre Pressure</span>
                <span className="text-[12px] text-sky-700 font-bold">({tyreLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('parking')}
                className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <MapPin size={20} className="text-amber-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Parking Log</span>
                <span className="text-[12px] text-amber-700 font-bold">({parkingLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('accessory')}
                className="bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <ShoppingBag size={20} className="text-indigo-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Accessories</span>
                <span className="text-[12px] text-indigo-700 font-bold">({accessoryLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('pollution')}
                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <Activity size={20} className="text-emerald-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Pollution Check</span>
                <span className="text-[12px] text-emerald-700 font-bold">({pollutionLogs.length})</span>
              </button>

              <button
                onClick={() => setActiveLogModal('roadside')}
                className="bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200/80 p-2.5 rounded-2xl flex flex-col items-center text-center active:scale-95 transition-all group cursor-pointer"
              >
                <PhoneCall size={20} className="text-purple-600 mb-1 group-hover:scale-110 transition-transform" />
                <span className="text-[13px] font-black">Roadside</span>
                <span className="text-[12px] text-purple-700 font-bold">({roadsideLogs.length})</span>
              </button>
            </div>

            {/* Recent Logs Summary Accordion / Lists */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
              {/* Recent Tyre Pressure */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Compass size={14} className="text-sky-600" />
                    <span>Tyre Pressure Logs ({tyreLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {tyreLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No tyre pressure entries recorded yet.</p>
                  ) : (
                    tyreLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.tyrePressurePsi} PSI</p>
                          <p className="text-[10px] text-slate-400">{String(l.logTimestamp || '').slice(0, 10)} • {sym}{l.pricePaid}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_tyre_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Recent Pollution Checks */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Activity size={14} className="text-emerald-600" />
                    <span>Pollution Check (PUC) Logs ({pollutionLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {pollutionLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No pollution test entries recorded yet.</p>
                  ) : (
                    pollutionLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">PUC Test: {l.testDate} (Expires: {l.expiryDate})</p>
                          <p className="text-[10px] text-slate-400">{l.testingStation || 'Station N/A'} • {sym}{l.cost}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_pollution_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Accessories */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <ShoppingBag size={14} className="text-indigo-600" />
                    <span>Accessories Purchases ({accessoryLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {accessoryLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No accessories recorded yet.</p>
                  ) : (
                    accessoryLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.description}</p>
                          <p className="text-[10px] text-slate-400">{l.purchaseDate} • {sym}{l.price} {l.source ? `• ${l.source}` : ''}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_accessory_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Parking Logs */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <MapPin size={14} className="text-amber-600" />
                    <span>Parking Logs ({parkingLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {parkingLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No parking logs recorded yet.</p>
                  ) : (
                    parkingLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.location}</p>
                          <p className="text-[10px] text-slate-400">{String(l.logTimestamp || '').slice(0, 10)} • {sym}{l.pricePaid}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_parking_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Insurance Renewals */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-blue-600" />
                    <span>Insurance Renewal Logs ({insuranceLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {insuranceLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No insurance renewal logs recorded yet.</p>
                  ) : (
                    insuranceLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.insuranceCompany} (Valid to: {l.validUptoDate})</p>
                          <p className="text-[10px] text-slate-400">Renewed {l.renewalDate} • {sym}{l.price}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_insurance_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Roadside Assistance */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <PhoneCall size={14} className="text-purple-600" />
                    <span>Roadside Assistance Logs ({roadsideLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {roadsideLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No roadside assistance logs recorded yet.</p>
                  ) : (
                    roadsideLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.provider} - {l.planName}</p>
                          <p className="text-[10px] text-slate-400">Exp: {l.expiryDate} • {sym}{l.cost}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_roadside_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Service Logs */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Wrench size={14} className="text-rose-600" />
                    <span>Service Logs ({serviceLogs.length})</span>
                  </h5>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {serviceLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">No service logs recorded yet.</p>
                  ) : (
                    serviceLogs.map(l => (
                      <div key={l.id} className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div>
                          <p className="font-bold text-slate-800">{l.remarks || 'Service'} ({l.location || 'Place N/A'})</p>
                          <p className="text-[10px] text-slate-400">{String(l.logTimestamp || '').slice(0, 10)} • {l.odometerReading} km • {sym}{l.price}</p>
                        </div>
                        <button onClick={() => handleDeleteSubLog('vehicle_service_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1 cursor-pointer">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Fuel Refuel & Fuel Economy Logs */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3 col-span-1 md:col-span-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Fuel size={14} className="text-emerald-600" />
                      <span>Fuel Economy & Refuel Logs ({fuelLogs.length})</span>
                    </h5>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBatchRefuelModal(true)}
                    className="text-xs font-black text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-3 py-1 rounded-xl border border-emerald-300 flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                  >
                    <FileSpreadsheet size={13} />
                    <span>Batch Fill Fuel Economy</span>
                  </button>
                </div>

                {/* Summary Metrics Banner if Fuel Logs exist */}
                {fuelLogs.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-3 rounded-xl border border-slate-200 text-xs">
                    <div>
                      <span className="text-[9.5px] font-bold text-slate-400 uppercase block">Total Spent</span>
                      <span className="font-black text-slate-900">
                        {sym}{fuelLogs.reduce((acc, l) => acc + (l.totalAmount || l.totalCost || 0), 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] font-bold text-slate-400 uppercase block">Total Fuel</span>
                      <span className="font-black text-emerald-700">
                        {fuelLogs.reduce((acc, l) => acc + (l.quantity || l.liters || 0), 0).toFixed(1)} L
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] font-bold text-slate-400 uppercase block">Avg Mileage</span>
                      <span className="font-extrabold text-indigo-700">
                        {(() => {
                          const validAvgs = fuelLogs.map(l => l.calcAvgKml).filter((a): a is number => Boolean(a && a > 0));
                          if (validAvgs.length === 0) return 'N/A';
                          const avg = validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length;
                          return `${avg.toFixed(1)} km/L`;
                        })()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] font-bold text-slate-400 uppercase block">Avg Cost/km</span>
                      <span className="font-black text-slate-700">
                        {(() => {
                          const validCosts = fuelLogs.map(l => l.runningCostPerKm).filter((c): c is number => Boolean(c && c > 0));
                          if (validCosts.length === 0) return 'N/A';
                          const avgCost = validCosts.reduce((a, b) => a + b, 0) / validCosts.length;
                          return `${sym}${avgCost.toFixed(2)}/km`;
                        })()}
                      </span>
                    </div>
                  </div>
                )}

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {fuelLogs.length === 0 ? (
                    <div className="text-center py-6 bg-white rounded-xl border border-dashed border-slate-200 space-y-2">
                      <p className="text-xs text-slate-500 font-medium">No fuel logs recorded yet for this vehicle.</p>
                      <button
                        type="button"
                        onClick={() => setShowBatchRefuelModal(true)}
                        className="text-xs font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-xl border border-emerald-200 inline-flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <FileSpreadsheet size={13} />
                        <span>Batch Fill Fuel Economy Option</span>
                      </button>
                    </div>
                  ) : (
                    fuelLogs.map(l => (
                      <div key={l.id} className="bg-white p-3 rounded-xl border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs hover:border-emerald-300 transition-colors">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {l.entryNo && (
                              <span className="text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                #{l.entryNo}
                              </span>
                            )}
                            <span className="font-black text-slate-900">
                              {l.quantity || l.liters} L • {sym}{(l.totalAmount || l.totalCost || 0).toLocaleString()}
                            </span>
                            {l.calcAvgKml ? (
                              <span className="text-[10px] font-black bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-100">
                                {l.calcAvgKml.toFixed(1)} km/L
                              </span>
                            ) : null}
                            {l.fullTank ? (
                              <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded">
                                Full Tank
                              </span>
                            ) : null}
                          </div>

                          <div className="text-[10.5px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>📅 {l.refuelDate || l.logTimestamp}</span>
                            {l.location || l.station ? <span>📍 {l.location || l.station}</span> : null}
                            {l.odometerReading ? <span>⏱️ {l.odometerReading.toLocaleString()} km</span> : null}
                            {l.density ? <span>⚖️ {l.density} kg/m³</span> : null}
                            {l.pricePerLiter ? <span>{sym}{l.pricePerLiter}/L</span> : null}
                            {l.runningCostPerKm ? <span>{sym}{l.runningCostPerKm.toFixed(2)}/km</span> : null}
                          </div>
                        </div>

                        <button onClick={() => handleDeleteSubLog('vehicle_fuel_logs', l.id)} className="text-slate-400 hover:text-red-600 p-1.5 cursor-pointer rounded-lg hover:bg-slate-100 self-end sm:self-center transition-colors">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Register / Edit Vehicle Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-xl w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingVehicle ? 'Edit Vehicle Details' : 'Register Vehicle via RC Upload'}
                </h3>
                <p className="text-xs text-slate-500 font-medium">Upload a registration certificate (RC) or fill in details manually.</p>
              </div>
              <button 
                onClick={() => setShowRegisterModal(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveVehicle} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
              <div className="space-y-3 mb-4">
                <button
                  type="button"
                  onClick={() => setShowRenewalSelector(!showRenewalSelector)}
                  className="w-full bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-600 hover:to-indigo-700 text-white font-black px-4 py-3 rounded-2xl transition-all shadow-md flex items-center justify-between text-xs cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileText size={16} />
                    <span>Fetch Vehicle from Uploaded Renewals ({userRenewals.length})</span>
                  </span>
                  <ChevronDown size={14} className={`transition-transform ${showRenewalSelector ? 'rotate-180' : ''}`} />
                </button>

                {showRenewalSelector && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 max-h-60 overflow-y-auto space-y-2">
                    {userRenewals.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-4">No documents or RCs uploaded in Renewals yet.</p>
                    ) : (
                      userRenewals.map(r => (
                        <div
                          key={r.id}
                          onClick={() => handleSelectRenewal(r)}
                          className="bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 p-3 rounded-xl cursor-pointer transition-all flex items-center justify-between gap-3 shadow-xs"
                        >
                          <div>
                            <h5 className="text-xs font-black text-slate-900">{r.title}</h5>
                            <p className="text-[10px] text-slate-500 font-medium">
                              {r.issuer ? `${r.issuer} • ` : ''}Expiry: {r.expiryDate || 'N/A'} {r.documentNumber ? `• Doc#: ${r.documentNumber}` : ''}
                            </p>
                          </div>
                          <span className="text-[10px] font-extrabold bg-sky-100 text-sky-800 px-2.5 py-1 rounded-lg shrink-0">
                            Select & Import
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

            {!editingVehicle && (
              <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-5 rounded-2xl border border-blue-200/80 space-y-3">
                <div className="flex items-center gap-2 text-blue-900 font-bold text-xs">
                  <Sparkles size={16} className="text-blue-600" />
                  <span>AI Registration Certificate (RC) Scanner</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Upload an image or scan of your Vehicle Registration Certificate (RC). AI will automatically extract the vehicle name, registration number, fuel type, and make year.
                </p>

                <label className="border-2 border-dashed border-blue-300 hover:border-blue-500 bg-white/80 hover:bg-white rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition-all text-center group">
                  {isScanning ? (
                    <div className="space-y-2 py-3">
                      <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
                      <p className="text-xs font-bold text-blue-900">Scanning RC with AI...</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center mx-auto group-hover:scale-110 transition-transform">
                        <Upload size={20} />
                      </div>
                      <span className="text-xs font-bold text-slate-800 block">Click to upload RC image or PDF</span>
                      <span className="text-[10px] text-slate-400 block">Supports PNG, JPG, WEBP, PDF</span>
                    </div>
                  )}
                  <input type="file" accept="image/*,application/pdf" onChange={handleFileUpload} className="hidden" />
                </label>

                {rcDocumentUrl && !isScanning && (
                  <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-xs font-bold">
                    <CheckCircle size={16} />
                    <span>RC Document Uploaded & Extracted Successfully!</span>
                  </div>
                )}

                {scanError && (
                  <div className="text-red-600 bg-red-50 p-3 rounded-xl border border-red-200 text-xs font-bold">
                    {scanError}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Vehicle Name / Make & Model *</label>
                  <input
                    type="text"
                    required
                    value={vehicleName}
                    onChange={(e) => setVehicleName(e.target.value)}
                    placeholder="e.g. Honda Civic, Hyundai Creta"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Registration Number *</label>
                  <input
                    type="text"
                    required
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="e.g. MH-12-AB-1234"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">Vehicle Type</label>
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="car">Car</option>
                    <option value="suv">SUV</option>
                    <option value="motorcycle">Motorcycle</option>
                    <option value="scooter">Scooter</option>
                    <option value="ev">EV</option>
                    <option value="truck">Truck</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">Fuel Type</label>
                  <select
                    value={fuelType}
                    onChange={(e) => setFuelType(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="petrol">Petrol</option>
                    <option value="diesel">Diesel</option>
                    <option value="electric">Electric</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="cng">CNG</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">Make Year</label>
                  <input
                    type="number"
                    value={makeYear}
                    onChange={(e) => setMakeYear(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">Odometer (km)</label>
                  <input
                    type="number"
                    value={odometerReading}
                    onChange={(e) => setOdometerReading(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Vehicle Life</label>
                  <input
                    type="date"
                    value={insuranceExpiryDate}
                    onChange={(e) => setInsuranceExpiryDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Registered Owner Name</label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">VIN / Chassis Number</label>
                <input
                  type="text"
                  value={vinNumber}
                  onChange={(e) => setVinNumber(e.target.value)}
                  placeholder="e.g. MA3E... "
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold text-slate-800 uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Additional notes about insurance, PUC, tires, etc..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-base sm:text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 p-4 px-6 border-t border-slate-100 bg-white shrink-0">
            <button
              type="button"
              onClick={() => setShowRegisterModal(false)}
              className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-2xl text-xs font-black bg-blue-600 hover:bg-blue-500 text-white transition-all shadow-md cursor-pointer"
            >
              {editingVehicle ? 'Save Changes' : 'Register Vehicle'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )}

      {/* Log Modals */}
      {activeLogModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-xl w-full shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[88vh] my-auto overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5 sm:p-6 pb-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-black text-slate-900 capitalize">
                  {activeLogModal === 'tyre' && 'Log Tyre Pressure (PSI)'}
                  {activeLogModal === 'pollution' && 'Pollution Check (PUC) Entry'}
                  {activeLogModal === 'accessory' && 'Accessories Purchase Entry'}
                  {activeLogModal === 'parking' && 'Parking Log Entry'}
                  {activeLogModal === 'insurance' && 'Insurance Renewal Log'}
                  {activeLogModal === 'roadside' && 'Roadside Assistance Renewal Log'}
                  {activeLogModal === 'service' && 'Vehicle Service Log'}
                  {activeLogModal === 'fuel' && 'Fuel Refuel Log'}
                </h3>
                <p className="text-xs text-slate-500 font-medium">Record and track maintenance details for {selectedVehicle?.vehicleName}.</p>
              </div>
              <button 
                onClick={() => setActiveLogModal(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6">
              {/* Tyre Pressure Form */}
            {activeLogModal === 'tyre' && (
              <form onSubmit={(e) => handleSaveLog(e, 'tyre')} className="space-y-4">
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Tyre Pressure (PSI)</label>
                  <input type="number" value={tyrePsi} onChange={e => setTyrePsi(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase mb-1 block">Price Paid ({sym})</label>
                  <div className="grid grid-cols-6 gap-2 mb-2">
                    {[10, 20, 50, 100, 200].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => { setTyrePricePaid(val); setCustomTyrePrice(false); }}
                        className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                          !customTyrePrice && tyrePricePaid === val
                            ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {sym}{val}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setCustomTyrePrice(true)}
                      className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                        customTyrePrice
                          ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {customTyrePrice && (
                    <input
                      type="number"
                      value={tyrePricePaid}
                      onChange={e => setTyrePricePaid(Number(e.target.value))}
                      placeholder="Enter custom price"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold"
                      required
                    />
                  )}
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-sky-600 hover:bg-sky-500 text-white shadow-md cursor-pointer">Save Tyre Log</button>
                </div>
              </form>
            )}

            {/* Pollution Check Form */}
            {activeLogModal === 'pollution' && (
              <form onSubmit={(e) => handleSaveLog(e, 'pollution')} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Test Date</label>
                    <input type="date" value={pucTestDate} onChange={e => setPucTestDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Expiry Date</label>
                    <input type="date" value={pucExpiryDate} onChange={e => setPucExpiryDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Certificate Number</label>
                    <input type="text" value={pucCertNum} onChange={e => setPucCertNum(e.target.value)} placeholder="e.g. PUC-998231" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Testing Station / Center</label>
                    <input type="text" value={pucStation} onChange={e => setPucStation(e.target.value)} placeholder="e.g. HP Petrol Pump Station" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Cost ({sym})</label>
                  <input type="number" value={pucCost} onChange={e => setPucCost(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-md cursor-pointer">Save PUC Entry</button>
                </div>
              </form>
            )}

            {/* Accessory Form */}
            {activeLogModal === 'accessory' && (
              <form onSubmit={(e) => handleSaveLog(e, 'accessory')} className="space-y-4">
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Description / Accessory Name *</label>
                  <input type="text" value={accDescription} onChange={e => setAccDescription(e.target.value)} placeholder="e.g. Dual Dashcam 4K, All-Weather Floor Mats" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Price ({sym}) *</label>
                    <input type="number" value={accPrice} onChange={e => setAccPrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Source / Vendor *</label>
                    <input type="text" value={accSource} onChange={e => setAccSource(e.target.value)} placeholder="e.g. Amazon / CarSpa Store" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-indigo-600 hover:bg-indigo-500 text-white shadow-md cursor-pointer">Save Accessory</button>
                </div>
              </form>
            )}

            {/* Parking Form */}
            {activeLogModal === 'parking' && (
              <form onSubmit={(e) => handleSaveLog(e, 'parking')} className="space-y-4">
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Parking Location *</label>
                  <input type="text" value={parkingLocation} onChange={e => setParkingLocation(e.target.value)} placeholder="e.g. Phoenix Mall Basement B2" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase mb-1 block">Price Paid ({sym})</label>
                  <div className="grid grid-cols-7 gap-2 mb-2">
                    {[10, 20, 40, 50, 100, 200].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => { setParkingPricePaid(val); setCustomParkingPrice(false); }}
                        className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                          !customParkingPrice && parkingPricePaid === val
                            ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {sym}{val}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setCustomParkingPrice(true)}
                      className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                        customParkingPrice
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {customParkingPrice && (
                    <input
                      type="number"
                      value={parkingPricePaid}
                      onChange={e => setParkingPricePaid(Number(e.target.value))}
                      placeholder="Enter custom price"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold"
                      required
                    />
                  )}
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-amber-600 hover:bg-amber-500 text-white shadow-md cursor-pointer">Save Parking Log</button>
                </div>
              </form>
            )}

            {/* Insurance Renewal Form */}
            {activeLogModal === 'insurance' && (
              <form onSubmit={(e) => handleSaveLog(e, 'insurance')} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Insurance Renewal Date *</label>
                    <input 
                      type="date" 
                      value={insRenewalDate} 
                      onChange={e => {
                        const newDate = e.target.value;
                        setInsRenewalDate(newDate);
                        const d = new Date(newDate);
                        if (!isNaN(d.getTime())) {
                          d.setFullYear(d.getFullYear() + 1);
                          setInsExpiryDate(d.toISOString().split('T')[0]);
                        }
                      }} 
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" 
                      required 
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Valid Upto (Expiry Date)</label>
                    <input type="date" value={insExpiryDate} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-slate-600" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Insurance Company *</label>
                    <input type="text" value={insCompany} onChange={e => setInsCompany(e.target.value)} placeholder="e.g. HDFC Ergo / ICICI Lombard" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Price / Premium ({sym}) *</label>
                    <input type="number" value={insPrice} onChange={e => setInsPrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Remarks</label>
                  <input type="text" value={insRemarks} onChange={e => setInsRemarks(e.target.value)} placeholder="e.g. Comprehensive cover with zero depreciation" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" />
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-blue-600 hover:bg-blue-500 text-white shadow-md cursor-pointer">Save Insurance Log</button>
                </div>
              </form>
            )}

            {/* Roadside Assistance Form */}
            {activeLogModal === 'roadside' && (
              <form onSubmit={(e) => handleSaveLog(e, 'roadside')} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">RSA Provider *</label>
                    <input type="text" value={rsProvider} onChange={e => setRsProvider(e.target.value)} placeholder="e.g. TVS Auto Assist / Allianz" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Plan Name</label>
                    <input type="text" value={rsPlan} onChange={e => setRsPlan(e.target.value)} placeholder="e.g. Nationwide Platinum 24x7" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Start Date</label>
                    <input type="date" value={rsStartDate} onChange={e => setRsStartDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Expiry Date</label>
                    <input type="date" value={rsExpiryDate} onChange={e => setRsExpiryDate(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Cost ({sym})</label>
                    <input type="number" value={rsCost} onChange={e => setRsCost(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Emergency Helpline Number</label>
                  <input type="text" value={rsContact} onChange={e => setRsContact(e.target.value)} placeholder="e.g. 1800-419-5500" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" />
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-purple-600 hover:bg-purple-500 text-white shadow-md cursor-pointer">Save RSA Renewal</button>
                </div>
              </form>
            )}

            {/* Service Log Form */}
            {activeLogModal === 'service' && (
              <form onSubmit={(e) => handleSaveLog(e, 'service')} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Odometer Reading (km) *</label>
                    <input type="number" value={serviceOdo} onChange={e => setServiceOdo(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Price ({sym}) *</label>
                    <input type="number" value={servicePrice} onChange={e => setServicePrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Remarks / Work Done *</label>
                  <textarea rows={3} value={serviceRemarks} onChange={e => setServiceRemarks(e.target.value)} placeholder="e.g. Engine oil change, oil filter replacement, coolant top-up" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-rose-600 hover:bg-rose-500 text-white shadow-md cursor-pointer">Save Service Log</button>
                </div>
              </form>
            )}

            {/* Body & Shop Log Form */}
            {activeLogModal === 'bodyshop' && (
              <form onSubmit={(e) => handleSaveLog(e, 'bodyshop')} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Odometer Reading (km) *</label>
                    <input type="number" value={bodyOdo} onChange={e => setBodyOdo(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Price ({sym}) *</label>
                    <input type="number" value={bodyPrice} onChange={e => setBodyPrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-black text-slate-700 uppercase">Remarks / Body Repair Work *</label>
                  <textarea rows={3} value={bodyRemarks} onChange={e => setBodyRemarks(e.target.value)} placeholder="e.g. Dent removal and bumper repaint at workshop" className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-orange-600 hover:bg-orange-500 text-white shadow-md cursor-pointer">Save Body & Shop Log</button>
                </div>
              </form>
            )}

            {/* Fuel Log Form */}
            {activeLogModal === 'fuel' && (
              <form onSubmit={(e) => handleSaveLog(e, 'fuel')} className="space-y-4">
                <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3 flex items-center justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet size={18} className="text-emerald-600 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-emerald-950">Have multiple refuel entries to add?</p>
                      <p className="text-[10.5px] text-emerald-700 font-medium">Batch import in bulk via Excel spreadsheet or copy-pasted text.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLogModal(null);
                      setShowBatchRefuelModal(true);
                    }}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-black px-3.5 py-1.5 rounded-xl text-xs transition-all shadow-xs shrink-0 cursor-pointer"
                  >
                    Batch Add
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Odometer Reading (km) *</label>
                    <input type="number" value={refuelOdo} onChange={e => setRefuelOdo(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Density (g/ml)</label>
                    <input type="number" step="0.001" value={refuelDensity} onChange={e => setRefuelDensity(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Price / Unit ({sym}) *</label>
                    <input type="number" step="0.01" value={refuelPrice} onChange={e => setRefuelPrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Quantity (L) *</label>
                    <input type="number" step="0.01" value={refuelQuantity} onChange={e => setRefuelQuantity(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-semibold" required />
                  </div>
                  <div>
                    <label className="text-[11px] font-black text-slate-700 uppercase">Total Amount ({sym})</label>
                    <input type="number" step="0.01" value={(refuelPrice * refuelQuantity).toFixed(2)} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-slate-600" />
                  </div>
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setActiveLogModal(null)} className="px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                  <button type="submit" className="px-6 py-2.5 rounded-2xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white shadow-md cursor-pointer">Save Refuel Log</button>
                </div>
              </form>
            )}
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {vehicleToDelete && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 text-center my-auto max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Delete Vehicle Record?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{vehicleToDelete.vehicleName} ({vehicleToDelete.registrationNumber})</span>? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setVehicleToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = vehicleToDelete.id;
                  setVehicleToDelete(null);
                  try {
                    await deleteDoc(doc(db, 'vehicles', id));
                    if (selectedVehicleId === id) {
                      const remaining = vehicles.filter(v => v.id !== id);
                      setSelectedVehicleId(remaining.length > 0 ? remaining[0].id : null);
                    }
                  } catch (error) {
                    handleFirestoreError(error, OperationType.DELETE, 'vehicles');
                  }
                }}
                className="flex-1 bg-red-600 hover:bg-red-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md"
              >
                Delete Vehicle
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Sub-Log Entry Confirmation Modal */}
      {subLogToDelete && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 text-center my-auto max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Delete Log Entry?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to permanently delete this log entry? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSubLogToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-3 rounded-2xl text-xs transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteSubLog}
                className="flex-1 bg-red-600 hover:bg-red-500 text-white font-black py-3 rounded-2xl text-xs transition-all shadow-md cursor-pointer"
              >
                Delete Entry
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Batch Refuel Import Modal */}
      {showMigrate && (
        <SheetMigrationModal
          vehicles={vehicles}
          currentUserUid={currentUserUid || ''}
          onClose={() => setShowMigrate(false)}
          onDone={() => {}}
        />
      )}

      {showBatchRefuelModal && (
        <BatchRefuelModal
          vehicles={vehicles}
          selectedVehicleId={selectedVehicleId}
          currentUserUid={currentUserUid || ''}
          onClose={() => setShowBatchRefuelModal(false)}
          onSuccess={() => {
            setShowBatchRefuelModal(false);
          }}
        />
      )}
    </div>
  );
}
