import React, { useState, useRef } from 'react';
import { useCurrencySymbol } from '../lib/currency';
import { motion } from 'motion/react';
import {
  X,
  Fuel,
  FileSpreadsheet,
  FileText,
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Loader2,
  Car,
  Check,
  HelpCircle,
  Copy,
  Sparkles
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { collection, doc, serverTimestamp } from 'firebase/firestore';
import { writeBatch, updateDoc, addDoc } from '../services/firestoreMeter';
import { db } from '../firebase';
import { Vehicle, OperationType } from '../types';
import { handleFirestoreError } from '../lib/error-handler';
import { format } from 'date-fns';
import { USER_FUEL_DATASET_RAW } from '../data/userFuelDataset';
import { saveFile } from '../lib/saveFile';

export interface BatchRefuelRow {
  id: string;
  entryNo?: string;
  refuelDate: string;        // YYYY-MM-DD for indexing / querying
  logTimestamp: string;      // YYYY-MM-DD HH:mm:ss or full ISO date time
  displayTimestamp: string;  // Preserved raw or formatted timestamp string
  vehicleName?: string;      // Vehicle model name e.g. "Meteor 350", "Toyota Glanza V CVT"
  odometerReading: number;   // Trip meter or Odometer reading in km
  avgKml?: number;           // Average km/L recorded
  rangeKm?: number;          // Recorded range
  density: number;           // Fuel density in kg/m3
  pricePerLiter: number;     // Rate in INR/L
  totalAmount: number;       // Amount in INR
  quantity: number;          // Quantity in Liters
  distanceKm?: number;       // Distance in km
  calcAvgKml?: number;       // Calculated Average in km/L
  cumulativeDistanceKm?: number;     // Cumulative Distance in km
  cumulativeQuantityL?: number;      // Cumulative Quantity in Liters
  cumulativeAverageKml?: number;     // Cumulative Actual Average in km/L
  cumulativeExpenditureInr?: number; // Cumulative Expenditure in INR
  runningCostPerKm?: number;         // Running Cost Per km
  fuelLeftInTank?: number;           // Fuel Left in Tank
  mileageLeft?: number;              // Mileage Left
  location: string;          // GPS coordinates or fuel station name
  fullTank: boolean;
  notes: string;
  isValid: boolean;
  error?: string;
}

interface BatchRefuelModalProps {
  vehicles: Vehicle[];
  selectedVehicleId: string | null;
  currentUserUid: string;
  onClose: () => void;
  onSuccess: (count: number) => void;
}

export function parseFlexibleDateTime(raw: any): {
  refuelDate: string;
  logTimestamp: string;
  displayTimestamp: string;
} {
  const defaultDate = format(new Date(), 'yyyy-MM-dd');
  const defaultTs = `${defaultDate} 12:00:00`;

  if (raw === null || raw === undefined || raw === '') {
    return { refuelDate: defaultDate, logTimestamp: defaultTs, displayTimestamp: defaultDate };
  }

  // 1. Excel serial number
  if (typeof raw === 'number') {
    try {
      const totalMs = Math.round((raw - 25569) * 86400 * 1000);
      const dateObj = new Date(totalMs);
      if (!isNaN(dateObj.getTime())) {
        const refuelDate = format(dateObj, 'yyyy-MM-dd');
        const timePart = format(dateObj, 'HH:mm:ss');
        const logTimestamp = `${refuelDate} ${timePart}`;
        const hasTime = raw % 1 !== 0;
        return {
          refuelDate,
          logTimestamp,
          displayTimestamp: hasTime ? `${refuelDate} ${timePart}` : refuelDate
        };
      }
    } catch {
      // ignore
    }
  }

  const str = String(raw).trim();

  // 2. Format: DD/MM/YYYY HH:mm:ss or DD/MM/YYYY HH:mm or DD/MM/YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    const refuelDate = `${year}-${month}-${day}`;

    const hh = dmyMatch[4] ? dmyMatch[4].padStart(2, '0') : '12';
    const mm = dmyMatch[5] ? dmyMatch[5].padStart(2, '0') : '00';
    const ss = dmyMatch[6] ? dmyMatch[6].padStart(2, '0') : '00';
    const timeStr = `${hh}:${mm}:${ss}`;
    const logTimestamp = `${refuelDate} ${timeStr}`;

    return {
      refuelDate,
      logTimestamp,
      displayTimestamp: dmyMatch[4] ? `${day}/${month}/${year} ${hh}:${mm}:${ss}` : `${day}/${month}/${year}`
    };
  }

  // 3. Format: YYYY-MM-DD HH:mm:ss or YYYY-MM-DD HH:mm or YYYY-MM-DD
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const month = ymdMatch[2].padStart(2, '0');
    const day = ymdMatch[3].padStart(2, '0');
    const refuelDate = `${year}-${month}-${day}`;

    const hh = ymdMatch[4] ? ymdMatch[4].padStart(2, '0') : '12';
    const mm = ymdMatch[5] ? ymdMatch[5].padStart(2, '0') : '00';
    const ss = ymdMatch[6] ? ymdMatch[6].padStart(2, '0') : '00';
    const logTimestamp = `${refuelDate} ${hh}:${mm}:${ss}`;

    return {
      refuelDate,
      logTimestamp,
      displayTimestamp: ymdMatch[4] ? `${refuelDate} ${hh}:${mm}:${ss}` : refuelDate
    };
  }

  // 4. Try JS Date parsing
  const parsedDate = new Date(str);
  if (!isNaN(parsedDate.getTime())) {
    const refuelDate = format(parsedDate, 'yyyy-MM-dd');
    const logTimestamp = format(parsedDate, 'yyyy-MM-dd HH:mm:ss');
    return {
      refuelDate,
      logTimestamp,
      displayTimestamp: str
    };
  }

  return { refuelDate: defaultDate, logTimestamp: defaultTs, displayTimestamp: str || defaultDate };
}

export function BatchRefuelModal({
  vehicles,
  selectedVehicleId,
  currentUserUid,
  onClose,
  onSuccess
}: BatchRefuelModalProps) {
  const sym = useCurrencySymbol();
  const [targetVehicleId, setTargetVehicleId] = useState<string>(
    selectedVehicleId || (vehicles.length > 0 ? vehicles[0].id : '')
  );
  const [autoCreateVehicles, setAutoCreateVehicles] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'excel' | 'text'>('excel');
  const [rawText, setRawText] = useState('');
  const [parsedRows, setParsedRows] = useState<BatchRefuelRow[]>([]);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const targetVehicle = vehicles.find((v) => v.id === targetVehicleId) || vehicles[0];

  // Safely parse numbers from Excel or raw text string
  const parseNum = (val: any): number => {
    if (val === undefined || val === null || val === '') return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    const str = String(val).trim();
    if (str.includes('#DIV') || str.includes('ERR') || str.includes('N/A')) return 0;
    const num = parseFloat(str.replace(/[^0-9.\-]/g, ''));
    return isNaN(num) ? 0 : num;
  };

  // Convert raw row object or array to validated BatchRefuelRow
  const normalizeRow = (rowObj: Record<string, any>, idx: number): BatchRefuelRow => {
    // Look up fields case-insensitively with stripped key matching
    const getVal = (aliases: string[]): any => {
      for (const [k, v] of Object.entries(rowObj)) {
        const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, '');
        for (const alias of aliases) {
          if (cleanKey === alias.toLowerCase().replace(/[^a-z0-9]/g, '')) {
            return v;
          }
        }
      }
      return undefined;
    };

    const entryNo = String(getVal(['entryno', 'entry', 'no', 'id']) || '').trim();
    const rawDate = getVal(['timestamp', 'refueltimestamp', 'logtimestamp', 'date', 'refueldate', 'refuel_date', 'day', 'time', 'datetime']);
    const rawStation = getVal(['location', 'station', 'pump', 'fuelstation', 'place', 'city', 'gps', 'coords', 'coordinates']);
    const rawVehicleName = String(getVal(['vehiclename', 'vehicle', 'car', 'bike', 'model']) || '').trim();
    const rawOdo = getVal(['tripmeterreadingkm', 'tripmeterreading', 'tripmeter', 'trip', 'odometer', 'odometerreading', 'odo', 'km', 'mileage', 'reading']);
    const rawAvg = getVal(['avgkml', 'avg']);
    const rawRange = getVal(['rangekm', 'range']);
    const rawDensity = getVal(['densitykgm3', 'densitykgm', 'density', 'fueldensity']);
    const rawPrice = getVal(['rateinrl', 'rateinr', 'rate', 'price', 'priceperliter', 'price_per_liter', 'unitprice', 'costperliter']);
    const rawTotal = getVal(['amountinr', 'amount', 'totalamount', 'total', 'total_amount', 'totalcost', 'cost', 'totalinr']);
    const rawQty = getVal(['quantityl', 'quantity', 'quantity_l', 'qty', 'liters', 'litre', 'litres', 'volume']);
    const rawDistance = getVal(['distancekm', 'distance']);
    const rawCalcAvg = getVal(['calcavgkml', 'calcavg']);
    const rawCumDist = getVal(['cumulativedistancekm', 'cumulativedistance']);
    const rawCumQty = getVal(['cumulativepetrolquantityl', 'cumulativepetrolquantity', 'cumulativequantity']);
    const rawCumAvg = getVal(['cumulativeactualaveragekml', 'cumulativeactualaverage', 'cumulativeavg']);
    const rawCumExp = getVal(['cumulativeexpenditureinr', 'cumulativeexpenditure']);
    const rawRunningCost = getVal(['runningcostperkm', 'runningcost']);
    const rawFuelLeft = getVal(['fuelleftintank', 'fuelleft']);
    const rawMileageLeft = getVal(['mileageleft']);
    const rawFull = getVal(['fulltank', 'full_tank', 'full', 'tankfull']);
    const rawNotes = getVal(['notes', 'remarks', 'comment']);

    const { refuelDate, logTimestamp, displayTimestamp } = parseFlexibleDateTime(rawDate);
    const odometerReading = parseNum(rawOdo);
    const quantity = parseNum(rawQty);
    const pricePerLiter = parseNum(rawPrice);
    let totalAmount = parseNum(rawTotal);

    // Auto-compute total if omitted or zero
    if (totalAmount <= 0 && quantity > 0 && pricePerLiter > 0) {
      totalAmount = Number((quantity * pricePerLiter).toFixed(2));
    }

    // Auto-compute price per liter if total & quantity given
    let finalPricePerLiter = pricePerLiter;
    if (finalPricePerLiter <= 0 && quantity > 0 && totalAmount > 0) {
      finalPricePerLiter = Number((totalAmount / quantity).toFixed(2));
    }

    const density = parseNum(rawDensity);
    const location = String(rawStation || 'Fuel Station').trim();
    const fullTank = Boolean(
      rawFull === true ||
      rawFull === 1 ||
      String(rawFull).toLowerCase() === 'yes' ||
      String(rawFull).toLowerCase() === 'y' ||
      String(rawFull).toLowerCase() === 'true'
    );
    const notes = String(rawNotes || '').trim();

    const distanceKm = parseNum(rawDistance);
    let calcAvgKml = parseNum(rawCalcAvg);
    if (calcAvgKml <= 0 && distanceKm > 0 && quantity > 0) {
      calcAvgKml = Number((distanceKm / quantity).toFixed(2));
    }

    const cumulativeDistanceKm = parseNum(rawCumDist);
    const cumulativeQuantityL = parseNum(rawCumQty);
    const cumulativeAverageKml = parseNum(rawCumAvg);
    const cumulativeExpenditureInr = parseNum(rawCumExp);
    const runningCostPerKm = parseNum(rawRunningCost);
    const fuelLeftInTank = parseNum(rawFuelLeft);
    const mileageLeft = parseNum(rawMileageLeft);

    // Validation logic
    let isValid = true;
    let error: string | undefined;

    if (quantity <= 0 && odometerReading <= 0 && totalAmount <= 0) {
      isValid = false;
      error = 'Row contains invalid or zero fuel log data';
    }

    return {
      id: `row-${idx}-${Date.now()}`,
      entryNo,
      refuelDate,
      logTimestamp,
      displayTimestamp,
      vehicleName: rawVehicleName,
      odometerReading,
      avgKml: parseNum(rawAvg),
      rangeKm: parseNum(rawRange),
      quantity,
      pricePerLiter: finalPricePerLiter,
      totalAmount,
      density,
      distanceKm,
      calcAvgKml,
      cumulativeDistanceKm,
      cumulativeQuantityL,
      cumulativeAverageKml,
      cumulativeExpenditureInr,
      runningCostPerKm,
      fuelLeftInTank,
      mileageLeft,
      location,
      fullTank,
      notes,
      isValid,
      error
    };
  };

  // 1. Process Excel / CSV File
  const handleFileUpload = (file: File) => {
    setIsProcessingFile(true);
    setErrorMessage(null);
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawJson = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (!rawJson || rawJson.length === 0) {
          setErrorMessage('The uploaded spreadsheet contains no data rows.');
          setParsedRows([]);
          return;
        }

        const normalized = rawJson.map((item: any, i: number) => normalizeRow(item, i));
        setParsedRows(normalized);
      } catch (err: any) {
        console.error('Failed to parse excel:', err);
        setErrorMessage(err.message || 'Failed to read Excel/CSV file. Please check format.');
      } finally {
        setIsProcessingFile(false);
      }
    };

    reader.onerror = () => {
      setErrorMessage('Failed to read file from disk.');
      setIsProcessingFile(false);
    };

    reader.readAsArrayBuffer(file);
  };

  // Parse lines with delimiter detection
  const parseTextRows = (text: string) => {
    setErrorMessage(null);
    if (!text.trim()) {
      setErrorMessage('Please paste or enter refuel log text rows first.');
      return;
    }

    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

    if (lines.length === 0) {
      setErrorMessage('No valid lines found to parse.');
      return;
    }

    // Check if line 0 is a header
    const firstLineLower = lines[0].toLowerCase();
    const isHeader =
      firstLineLower.includes('timestamp') ||
      firstLineLower.includes('date') ||
      firstLineLower.includes('trip') ||
      firstLineLower.includes('odo') ||
      firstLineLower.includes('qty') ||
      firstLineLower.includes('quantity') ||
      firstLineLower.includes('rate') ||
      firstLineLower.includes('entry') ||
      firstLineLower.includes('vehicle');

    // Detect delimiter: tab, pipe, semicolon, comma
    const detectDelimiter = (line: string): string => {
      if (line.includes('\t')) return '\t';
      if (line.includes('|')) return '|';
      if (line.includes(';')) return ';';
      return ',';
    };

    const delimiter = detectDelimiter(lines[0]);
    let headers: string[] = [];
    let dataLines = lines;

    if (isHeader) {
      headers = lines[0].split(delimiter).map((h) => h.trim());
      dataLines = lines.slice(1);
    } else {
      headers = ['Entry No', 'Timestamp', 'Location', 'Vehicle Name', 'Trip Meter Reading (km)', 'Avg (km/L)', 'Range (km)', 'Density (kg/m3)', 'Rate (INR/L)', 'Amount (INR)', 'Quantity (L)', 'Distance (km)', 'Calc Avg (km/L)'];
    }

    const normalizedRows: BatchRefuelRow[] = dataLines.map((line, idx) => {
      const parts = line.split(delimiter).map((p) => p.trim());
      const rowObj: Record<string, any> = {};

      headers.forEach((h, hIdx) => {
        rowObj[h] = parts[hIdx] !== undefined ? parts[hIdx] : '';
      });

      return normalizeRow(rowObj, idx);
    });

    setParsedRows(normalizedRows);
  };

  const handleParseText = () => {
    parseTextRows(rawText);
  };

  // Load sample dataset provided by user
  const handleLoadProvidedDataset = () => {
    setRawText(USER_FUEL_DATASET_RAW);
    setActiveTab('text');
    parseTextRows(USER_FUEL_DATASET_RAW);
  };

  // Generate & Download Excel Template matching headers
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        'Entry No': '2.10',
        'Timestamp': '16/11/2023 08:54:33',
        'Location': '28.716704, 77.139103',
        'Vehicle Name': targetVehicle?.vehicleName || 'Meteor 350',
        'Trip Meter Reading (km)': 4433.9,
        'Avg (km/L)': 0,
        'Range (km)': 0,
        'Density (kg/m3)': 746.2,
        'Rate (INR/L)': 96.72,
        'Amount (INR)': 1241.88,
        'Quantity (L)': 12.84,
        'Distance (km)': 445.5,
        'Calc Avg (km/L)': 34.69,
        'Cumulative Distance (km)': 3941.9,
        'Cumulative Petrol Quantity (L)': 104.15,
        'Cumulative Actual Average(km/L)': 37.84,
        'Cumulative Expenditure (INR)': 10073.37,
        'Running Cost Per km': 2.55,
        'Fuel Left in Tank': 1.16,
        'Mileage Left': 40.24
      }
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Refuel_Fuel_Economy_Logs');

    const reg = targetVehicle?.registrationNumber ? `_${targetVehicle.registrationNumber}` : '';
    const xlsxBytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    void saveFile(
      `Fuel_Economy_Batch_Template${reg}.xlsx`,
      new Blob([xlsxBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  };

  const handleDeleteRow = (id: string) => {
    setParsedRows((prev) => prev.filter((r) => r.id !== id));
  };

  // Submit all valid rows to Firestore
  const handleBatchSubmit = async () => {
    if (!currentUserUid) {
      setErrorMessage('User session expired. Please re-login.');
      return;
    }

    const validRows = parsedRows.filter((r) => r.isValid);
    if (validRows.length === 0) {
      setErrorMessage('No valid refuel rows to import.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      // Map of vehicleName -> vehicleId
      const vehicleMap = new Map<string, string>();
      vehicles.forEach((v) => {
        vehicleMap.set(v.vehicleName.toLowerCase().trim(), v.id);
      });

      // Auto create missing vehicles if requested
      if (autoCreateVehicles) {
        const uniqueNames = new Set<string>(validRows.map((r) => String(r.vehicleName || '').trim()).filter(Boolean));

        for (const name of uniqueNames) {
          const nameLower = name.toLowerCase();
          if (name && !vehicleMap.has(nameLower)) {
            const isCar = nameLower.includes('glanza') || nameLower.includes('car') || nameLower.includes('toyota');
            const vType = isCar ? 'car' : 'motorcycle';
            
            try {
              const newVehDoc = await addDoc(collection(db, 'vehicles'), {
                vehicleName: name,
                registrationNumber: `${name.substring(0, 3).toUpperCase()}-AUTO-${Math.floor(Math.random() * 1000)}`,
                vehicleType: vType,
                fuelType: 'petrol',
                makeYear: new Date().getFullYear(),
                odometerReading: 0,
                userId: currentUserUid,
                createdAt: serverTimestamp()
              });
              vehicleMap.set(nameLower, newVehDoc.id);
            } catch (err) {
              console.warn(`Failed to auto-create vehicle ${name}:`, err);
            }
          }
        }
      }

      // Chunk batches of up to 400 operations
      const chunkSize = 400;
      const vehicleHighestOdometer = new Map<string, number>();

      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize);
        const batch = writeBatch(db);

        chunk.forEach((row) => {
          const vNameKey = row.vehicleName?.toLowerCase().trim();
          const mappedVehId = (vNameKey && vehicleMap.get(vNameKey)) || targetVehicleId || (vehicles[0]?.id || '');

          if (!mappedVehId) return;

          const newDocRef = doc(collection(db, 'vehicle_fuel_logs'));

          const curHighest = vehicleHighestOdometer.get(mappedVehId) || 0;
          if (row.odometerReading > curHighest) {
            vehicleHighestOdometer.set(mappedVehId, row.odometerReading);
          }

          batch.set(newDocRef, {
            vehicleId: mappedVehId,
            vehicleName: row.vehicleName || targetVehicle?.vehicleName || 'Vehicle',
            entryNo: row.entryNo || '',
            odometerReading: row.odometerReading || 0,
            avgKml: row.avgKml || 0,
            rangeKm: row.rangeKm || 0,
            density: row.density || 0,
            pricePerLiter: row.pricePerLiter || 0,
            quantity: row.quantity || 0,
            liters: row.quantity || 0,
            totalAmount: row.totalAmount || 0,
            totalCost: row.totalAmount || 0,
            distanceKm: row.distanceKm || 0,
            calcAvgKml: row.calcAvgKml || 0,
            cumulativeDistanceKm: row.cumulativeDistanceKm || 0,
            cumulativeQuantityL: row.cumulativeQuantityL || 0,
            cumulativeAverageKml: row.cumulativeAverageKml || 0,
            cumulativeExpenditureInr: row.cumulativeExpenditureInr || 0,
            runningCostPerKm: row.runningCostPerKm || 0,
            fuelLeftInTank: row.fuelLeftInTank || 0,
            mileageLeft: row.mileageLeft || 0,
            logTimestamp: row.logTimestamp,
            refuelDate: row.refuelDate,
            location: row.location || 'Batch Import',
            station: row.location || 'Batch Import',
            fullTank: row.fullTank,
            notes: row.notes || `Entry ${row.entryNo || 'Imported'}`,
            userId: currentUserUid,
            createdAt: serverTimestamp()
          });
        });

        await batch.commit();
      }

      // Update vehicle odometers
      for (const [vId, maxOdo] of vehicleHighestOdometer.entries()) {
        const curV = vehicles.find((v) => v.id === vId);
        if (curV && maxOdo > (curV.odometerReading || 0)) {
          try {
            await updateDoc(doc(db, 'vehicles', vId), {
              odometerReading: maxOdo
            });
          } catch {
            // Non-blocking update
          }
        }
      }

      setSuccessInfo(`Successfully imported ${validRows.length} fuel economy logs across garage!`);
      setTimeout(() => {
        onSuccess(validRows.length);
      }, 1200);
    } catch (err: any) {
      console.error('Batch save error:', err);
      handleFirestoreError(err, OperationType.WRITE, 'vehicle_fuel_logs');
      setErrorMessage(err.message || 'Failed to batch save refuel logs to Firestore.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const validCount = parsedRows.filter((r) => r.isValid).length;
  const invalidCount = parsedRows.filter((r) => !r.isValid).length;

  // Summary stats
  const totalQuantity = parsedRows.reduce((acc, r) => acc + (r.quantity || 0), 0);
  const totalCost = parsedRows.reduce((acc, r) => acc + (r.totalAmount || 0), 0);
  const detectedVehicles = Array.from(new Set(parsedRows.map((r) => r.vehicleName).filter(Boolean)));

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto overscroll-contain">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-2xl sm:rounded-3xl max-w-5xl w-full shadow-2xl flex flex-col max-h-[94dvh] sm:max-h-[90vh] my-auto overflow-hidden border border-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 p-4 sm:p-6 pb-3 sm:pb-4 shrink-0 bg-white">
          <div className="flex items-center gap-3">
            <div className="p-2 sm:p-2.5 bg-emerald-50 text-emerald-600 rounded-xl sm:rounded-2xl border border-emerald-100">
              <Fuel size={20} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
                <span>Batch Fill Fuel Economy Option</span>
                <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md">
                  Full Dataset & Multi-Vehicle
                </span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 font-medium">
                Import fuel economy entries with distance, calc avg (km/L), cumulative distance, density, rate, running cost & vehicle auto-routing.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-all cursor-pointer"
            title="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Target Vehicle & Auto Route Selector */}
        <div className="bg-slate-50/90 px-4 sm:px-6 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-black uppercase text-slate-700 tracking-wider flex items-center gap-1.5 shrink-0">
              <Car size={14} className="text-blue-600" />
              <span>Default Vehicle:</span>
            </label>
            <select
              value={targetVehicleId}
              onChange={(e) => setTargetVehicleId(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500 transition-all w-full sm:w-64 shadow-2xs"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.vehicleName} ({v.registrationNumber})
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
            <input
              type="checkbox"
              checked={autoCreateVehicles}
              onChange={(e) => setAutoCreateVehicles(e.target.checked)}
              className="rounded text-emerald-600 focus:ring-emerald-500"
            />
            <span>Auto-route & create vehicles by name (e.g. Meteor 350, Toyota Glanza)</span>
          </label>
        </div>

        {/* Quick Dataset Loader Preset Bar */}
        <div className="bg-emerald-900 text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-emerald-300" />
            <span className="text-xs font-black tracking-wide">
              Quick Option for Your Data:
            </span>
            <span className="text-[11px] text-emerald-200 font-medium">
              Load 100+ fuel economy logs (Meteor 350 & Toyota Glanza)
            </span>
          </div>

          <button
            type="button"
            onClick={handleLoadProvidedDataset}
            className="bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black px-3.5 py-1 rounded-xl text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
          >
            <Copy size={13} />
            <span>Load Provided Fuel Economy Dataset</span>
          </button>
        </div>

        {/* Tab Navigation: Excel vs Text */}
        <div className="flex border-b border-slate-100 px-4 sm:px-6 pt-2 shrink-0 bg-white gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('excel')}
            className={`flex items-center gap-2 pb-2.5 px-3 border-b-2 font-black text-xs transition-all cursor-pointer ${
              activeTab === 'excel'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            <FileSpreadsheet size={15} />
            <span>Excel / CSV File Upload</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex items-center gap-2 pb-2.5 px-3 border-b-2 font-black text-xs transition-all cursor-pointer ${
              activeTab === 'text'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            <FileText size={15} />
            <span>Copy-Paste Text / TSV / CSV</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
          {/* TAB 1: EXCEL / CSV UPLOAD */}
          {activeTab === 'excel' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-100">
                <div className="flex items-start gap-2.5">
                  <HelpCircle size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="text-[11px] text-emerald-900 leading-relaxed font-medium">
                    <p className="font-bold">Full Fuel Economy Data Schema Supported</p>
                    <p className="text-emerald-700">
                      Supports Entry No, Timestamp, Location, Vehicle Name, Trip Meter, Density, Rate, Amount, Quantity, Distance, Calc Avg, Cumulative Distance, Cost/km.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="bg-white hover:bg-emerald-100/60 text-emerald-800 border border-emerald-200 text-xs font-black px-3.5 py-1.5 rounded-xl transition-all shadow-2xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Download size={14} />
                  <span>Download Template</span>
                </button>
              </div>

              {/* Upload Dropzone */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-200 hover:border-emerald-500 bg-slate-50/50 hover:bg-emerald-50/20 rounded-2xl p-6 text-center cursor-pointer transition-all space-y-2 group"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />
                <div className="w-12 h-12 bg-white rounded-2xl border border-slate-200 flex items-center justify-center mx-auto shadow-2xs group-hover:scale-105 transition-transform text-slate-400 group-hover:text-emerald-600">
                  {isProcessingFile ? (
                    <Loader2 size={22} className="animate-spin text-emerald-600" />
                  ) : (
                    <Upload size={22} />
                  )}
                </div>
                <div>
                  <p className="text-xs font-black text-slate-800">
                    {fileName ? fileName : 'Click or drag & drop Excel / CSV file here'}
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                    Supports Microsoft Excel (.xlsx, .xls) and CSV (.csv) files
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TEXT FORMAT */}
          {activeTab === 'text' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-black text-slate-700 uppercase tracking-wider text-[11px]">
                  Paste Text Lines (Tab or Comma Separated Table Data):
                </span>
                <button
                  type="button"
                  onClick={handleLoadProvidedDataset}
                  className="text-emerald-700 hover:text-emerald-800 font-black text-[11px] flex items-center gap-1 hover:underline cursor-pointer bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg"
                >
                  <Sparkles size={12} />
                  <span>Fill With Your Fuel Economy Dataset</span>
                </button>
              </div>

              <textarea
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Entry No\tTimestamp\tLocation\tVehicle Name\tTrip Meter Reading (km)\tAvg (km/L)\tDensity (kg/m3)\tRate (INR/L)\tAmount (INR)\tQuantity (L)\tDistance (km)\tCalc Avg (km/L)\n2.10\t16/11/2023 08:54:33\t28.716704, 77.139103\tMeteor 350\t4433.9\t0\t746.2\t96.72\t1241.88\t12.84\t445.5\t34.69`}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-[11px] font-mono font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-inner"
              />

              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-[10.5px] text-slate-500 font-medium">
                <span>Supports tab-separated table rows pasted directly from Excel / Google Sheets or text logs.</span>
                <button
                  type="button"
                  onClick={handleParseText}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-black px-4 py-2 rounded-xl text-xs transition-all shadow-sm cursor-pointer self-end sm:self-auto"
                >
                  Parse Fuel Economy Data
                </button>
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMessage && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-2xl text-xs flex items-center gap-2">
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
              <span className="font-semibold">{errorMessage}</span>
            </div>
          )}

          {/* Success Info */}
          {successInfo && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-2xl text-xs flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span className="font-bold">{successInfo}</span>
            </div>
          )}

          {/* Summary Badges if Parsed */}
          {parsedRows.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200/80 text-xs">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Entries</span>
                <span className="font-black text-slate-900">{parsedRows.length} logs</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Fuel Fill</span>
                <span className="font-black text-emerald-700">{totalQuantity.toFixed(2)} L</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Cost</span>
                <span className="font-black text-slate-900">{sym}{totalCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Vehicles Identified</span>
                <span className="font-extrabold text-blue-700 truncate block">
                  {detectedVehicles.length > 0 ? detectedVehicles.join(', ') : targetVehicle?.vehicleName || 'Default'}
                </span>
              </div>
            </div>
          )}

          {/* Parsed Preview Table */}
          {parsedRows.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Parsed Preview ({parsedRows.length} logs)
                  </h4>
                  <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.2 rounded-md">
                    {validCount} Ready
                  </span>
                  {invalidCount > 0 && (
                    <span className="text-[10px] font-black bg-rose-100 text-rose-800 px-2 py-0.2 rounded-md">
                      {invalidCount} Skipped
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setParsedRows([])}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Clear all
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/90 text-[10px] font-black uppercase text-slate-600 border-b border-slate-200 sticky top-0 backdrop-blur-sm">
                    <tr>
                      <th className="p-2 pl-3">Entry / Date</th>
                      <th className="p-2">Vehicle</th>
                      <th className="p-2">Location</th>
                      <th className="p-2">Trip / Odo</th>
                      <th className="p-2">Density</th>
                      <th className="p-2">Rate ({sym})</th>
                      <th className="p-2">Quantity (L)</th>
                      <th className="p-2">Amount ({sym})</th>
                      <th className="p-2">Calc Avg (km/L)</th>
                      <th className="p-2 text-right pr-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.map((row) => (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          !row.isValid ? 'bg-rose-50/40 text-rose-900' : ''
                        }`}
                      >
                        <td className="p-2 pl-3 font-semibold text-slate-800 whitespace-nowrap">
                          <span className="text-[10px] font-black text-slate-400 block">{row.entryNo ? `#${row.entryNo}` : ''}</span>
                          <span>{row.displayTimestamp || row.refuelDate}</span>
                        </td>
                        <td className="p-2 font-black text-blue-700 whitespace-nowrap">
                          {row.vehicleName || targetVehicle?.vehicleName || 'Default'}
                        </td>
                        <td className="p-2 text-slate-600 truncate max-w-[120px]" title={row.location}>
                          {row.location}
                        </td>
                        <td className="p-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {row.odometerReading ? `${row.odometerReading.toLocaleString()} km` : '-'}
                        </td>
                        <td className="p-2 font-mono tabular-nums text-slate-500">
                          {row.density || '-'}
                        </td>
                        <td className="p-2 font-mono tabular-nums text-slate-600">
                          {sym}{row.pricePerLiter.toFixed(2)}
                        </td>
                        <td className="p-2 font-black tabular-nums text-emerald-700 whitespace-nowrap">
                          {row.quantity} L
                        </td>
                        <td className="p-2 font-black tabular-nums text-slate-900 whitespace-nowrap">
                          {sym}{row.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="p-2 font-extrabold tabular-nums text-indigo-700 whitespace-nowrap">
                          {row.calcAvgKml ? `${row.calcAvgKml.toFixed(2)} km/L` : '-'}
                        </td>
                        <td className="p-2 pr-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer transition-colors"
                            title="Remove row"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between gap-3 p-4 px-6 border-t border-slate-100 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 sm:px-5 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={validCount === 0 || isSubmitting}
              onClick={handleBatchSubmit}
              className={`px-5 sm:px-6 py-2.5 rounded-2xl text-xs font-black transition-all shadow-md flex items-center gap-2 ${
                validCount > 0 && !isSubmitting
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-emerald-600/20'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Importing {validCount} logs...</span>
                </>
              ) : (
                <>
                  <Check size={15} />
                  <span>
                    Import {validCount} Fuel Economy Log{validCount === 1 ? '' : 's'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
